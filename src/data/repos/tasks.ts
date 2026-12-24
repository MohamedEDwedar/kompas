import { addDays } from '@/lib/dateMath';
import { and, asc, count, desc, eq, gte, inArray, isNotNull, isNull, lt, lte, ne, or, sql } from 'drizzle-orm';
import { getClock } from '@/lib/clock';
import { amsterdamDay } from '@/lib/dates';
import { sha256Hex } from '@/lib/hash';
import type { AlertMode } from '@/engine/agenda';
import type { Db } from '../db';
import { recordLocalChange } from '@/sharing/record';
import { assertShareable, onlyShareable } from '@/sharing/shareable';
import { mailAccounts, mailMessages, settings, tasks } from '../schema';

// Mail triage (spec §4.4): the "Te doen" items read out of mail, and the triage state of each mail message.
export type TaskRow = typeof tasks.$inferSelect;
export type NewTask = Omit<typeof tasks.$inferInsert, 'id' | 'status' | 'feedback' | 'doneAt'>;

/**
 * A task's source that outlives the local mail row (review B3): sha-256 hex of '<provider>:<provider message id>'.
 * A backup scrubs mail_messages and a reconnect renumbers them; this stays, and says nothing of the message id.
 */
export const taskSourceRef = (provider: string, messageId: string) => sha256Hex(`${provider}:${messageId}`);

const bookingKey = (ref: string) => ref.trim().toLowerCase();

/** The sender's tasks carrying this booking number, newest first: several when the number repeats (a customer number). */
export async function findTasksByRef(db: Db, sender: string, ref: string): Promise<TaskRow[]> {
  return db.select().from(tasks).where(and(eq(tasks.sender, sender), eq(tasks.bookingRef, bookingKey(ref)))).orderBy(desc(tasks.id));
}

/** A number that went on to a new item leaves the sender's finished ones. */
export async function releaseBookingRef(db: Db, sender: string, ref: string): Promise<void> {
  await db.update(tasks).set({ bookingRef: null }).where(and(eq(tasks.sender, sender), eq(tasks.bookingRef, bookingKey(ref)), ne(tasks.status, 'open')));
}

/**
 * One task per mail (unique indexes on the mail row and on the source reference): a second insert for the same
 * mail returns null — also after a restore or a reconnect, when the mail comes back under a new local row.
 */
export async function insertTask(db: Db, t: NewTask): Promise<number | null> {
  const [r] = await db.insert(tasks).values({ ...t, bookingRef: t.bookingRef ? bookingKey(t.bookingRef) : null }).onConflictDoNothing().returning({ id: tasks.id });
  return r?.id ?? null;
}


/** The day a task is on: its start's, else its due day (an appointment known by its day only). */
const taskDay = sql<string>`coalesce(substr(${tasks.startsAt}, 1, 10), ${tasks.dueAt})`;
/** How far ahead a change mail without a matching day looks for the sender's one open task. */
const CHANGE_FALLBACK_DAYS = 60;

/** The task from `sender` on `day` ± `slack` days, of any status: an open one first, then the closest day, then the newest.
 *  A day the owner moved the item away from still finds it (mail_day), so a later mail about the old day does not add a second. */
async function taskNear(db: Db, sender: string, day: string, slack: number): Promise<TaskRow | null> {
  const [lo, hi] = [addDays(day, -slack), addDays(day, slack)];
  const [row] = await db.select().from(tasks)
    .where(and(eq(tasks.sender, sender), or(and(gte(taskDay, lo), lte(taskDay, hi)), and(gte(tasks.mailDay, lo), lte(tasks.mailDay, hi)))))
    .orderBy(sql`${tasks.status} <> 'open'`, sql`abs(julianday(${taskDay}) - julianday(${day}))`, desc(tasks.id))
    .limit(1);
  return row ?? null;
}

/** The task from `sender` on `day` (any status, an open one first): what a reminder or a second confirmation repeats. */
export const findTaskOnDay = (db: Db, sender: string, day: string) => taskNear(db, sender, day, 0);

/**
 * The task a "changed or cancelled" mail refers to (spec §4.3): same sender, on `day` (the appointment's previous day)
 * ± 1. Without a day, or with nothing on it: the sender's tasks in the next 60 days, open ones first — the only open
 * one (several → null, which one is not known), else one already done or dismissed. A task returned that is no longer
 * open is returned as it is, so the caller leaves it alone (a change mail resynced after a restore adds nothing).
 */
export async function findChangeTarget(db: Db, sender: string, day: string | null, today: string): Promise<TaskRow | null> {
  const near = day ? await taskNear(db, sender, day, 1) : null;
  if (near) return near;
  const upcoming = await db.select().from(tasks)
    .where(and(eq(tasks.sender, sender), gte(taskDay, today), lte(taskDay, addDays(today, CHANGE_FALLBACK_DAYS))))
    .orderBy(sql`${tasks.status} <> 'open'`, asc(taskDay), desc(tasks.id));
  const open = upcoming.filter((t) => t.status === 'open');
  if (open.length) return open.length === 1 ? open[0] : null;
  return upcoming[0] ?? null;
}

/** Tasks made before migration 0019 get their source reference from the mail row they still point at; run before
 *  that link is lost (a backup's scrub, a removed mailbox) and at every mail step. Returns how many were filled. */
export async function backfillSourceRefs(db: Db): Promise<number> {
  const rows = await db.select({ id: tasks.id, provider: mailAccounts.provider, messageId: mailMessages.messageId })
    .from(tasks)
    .innerJoin(mailMessages, eq(mailMessages.id, tasks.mailMessageId))
    .innerJoin(mailAccounts, eq(mailAccounts.id, mailMessages.mailAccountId))
    .where(and(isNull(tasks.sourceRef), isNotNull(tasks.mailMessageId)));
  let filled = 0;
  for (const r of rows) {
    // A second task of the same source (possible before 0019) keeps no reference rather than breaking the index.
    const done = await db.update(tasks).set({ sourceRef: taskSourceRef(r.provider, r.messageId) }).where(and(eq(tasks.id, r.id), sql`not exists (select 1 from ${tasks} t2 where t2.source_ref = ${taskSourceRef(r.provider, r.messageId)})`)).returning({ id: tasks.id });
    filled += done.length;
  }
  return filled;
}

export async function getTask(db: Db, id: number): Promise<TaskRow | null> {
  const [row] = await db.select().from(tasks).where(eq(tasks.id, id)).limit(1);
  return row ?? null;
}

/** Records a shared change for an owner-typed to-do only: a mail task's text comes from mail and never leaves the phone. */
async function shareManual(db: Db, id: number, change: Record<string, unknown> | 'created' | 'deleted', now: Date): Promise<void> {
  const [t] = await db.select({ source: tasks.source }).from(tasks).where(eq(tasks.id, id)).limit(1);
  if (t?.source !== 'manual') return;
  if (typeof change === 'object') {
    assertShareable('task', change); // a forbidden field is a bug and throws, never dropped quietly
    if (!Object.keys(onlyShareable('task', change)).length) return; // nothing shareable: no query
  }
  await recordLocalChange(db, 'task', id, change, now);
}

export async function updateTask(db: Db, id: number, patch: Partial<Omit<TaskRow, 'id'>>, now: Date = new Date()): Promise<void> {
  await db.update(tasks).set({ ...patch, updatedAt: now.toISOString() }).where(eq(tasks.id, id));
  await shareManual(db, id, patch, now);
}

export interface ManualTaskInput {
  kind: 'appointment' | 'action'; title: string; summary?: string | null; startsAt?: string | null; endsAt?: string | null; dueAt?: string | null;
  dueTime?: string | null; place?: string | null; notes?: string | null; alertMode?: AlertMode | null;
}

/** A to-do or appointment the owner typed (no mail behind it, sender ''): the only kind that can be shared. */
export async function addManualTask(db: Db, t: ManualTaskInput, now: Date): Promise<number> {
  const at = now.toISOString();
  const [row] = await db.insert(tasks).values({
    source: 'manual', mailMessageId: null, sender: '', confidence: 1, needsCheck: 0, urgency: 0, sourceRef: null,
    kind: t.kind, title: t.title, summary: t.summary ?? null, startsAt: t.startsAt ?? null, endsAt: t.endsAt ?? null, dueAt: t.dueAt ?? null,
    dueTime: t.dueTime ?? null, place: t.place ?? null, notes: t.notes ?? null, alertMode: t.alertMode ?? null,
    createdAt: at, updatedAt: at,
  }).returning({ id: tasks.id });
  await shareManual(db, row.id, 'created', now);
  return row.id;
}

/**
 * The owner's edit of an item's own fields. A mail item is flagged owner-edited, so a later mail does not overwrite it, and
 * keeps the day its mail named (once) when the owner moves it, so a later mail about that day still finds it.
 */
export async function editTask(db: Db, id: number, patch: Partial<Pick<ManualTaskInput, 'kind' | 'title' | 'startsAt' | 'endsAt' | 'dueAt' | 'dueTime' | 'place' | 'notes' | 'alertMode'>>, now: Date): Promise<void> {
  const t = await getTask(db, id);
  if (!t) return;
  const mail = t.source === 'mail';
  const moved = mail && !t.mailDay && ('startsAt' in patch || 'dueAt' in patch);
  await db.update(tasks).set({
    ...patch,
    ...(mail ? { ownerEdited: 1 } : {}),
    ...(moved ? { mailDay: t.startsAt?.slice(0, 10) ?? t.dueAt } : {}),
    updatedAt: now.toISOString(),
  }).where(eq(tasks.id, id));
  await shareManual(db, id, patch, now); // alertMode is not in the allowlist: onlyShareable drops it
}

/** Delete: a typed item is removed (and the removal is shared); a mail item stays as a dismissed tombstone without its text, so its source reference keeps the mail from adding it again. */
export async function deleteTask(db: Db, id: number, now: Date): Promise<void> {
  const [t] = await db.select({ source: tasks.source }).from(tasks).where(eq(tasks.id, id)).limit(1);
  if (!t) return;
  if (t.source === 'manual') {
    await shareManual(db, id, 'deleted', now); // before the delete: the share link is still readable
    await db.delete(tasks).where(eq(tasks.id, id));
    return;
  }
  // Only what blocks re-adding stays (source_ref, mail_message_id, sender, booking_ref, mail_at, the day columns); the deleted text does not stay on the phone.
  await db.update(tasks).set({ status: 'dismissed', ownerEdited: 1, title: '', summary: null, place: null, notes: null, updatedAt: now.toISOString() }).where(eq(tasks.id, id));
}

/** Open: by start or due date (no date last), then the most urgent. Done: the latest first. Dismissed: neither. */
export async function listTasks(db: Db, status: 'open' | 'done'): Promise<TaskRow[]> {
  const when = sql`coalesce(${tasks.startsAt}, ${tasks.dueAt})`;
  const order = status === 'open'
    ? [sql`${when} is null`, asc(when), desc(tasks.urgency), asc(tasks.id)]
    : [desc(tasks.doneAt), desc(tasks.id)];
  return db.select().from(tasks).where(eq(tasks.status, status)).orderBy(...order);
}

// Performance A: the Past list, a page at a time (newest first); five years of mail make hundreds of them.
const DONE_PAGE = 50;
export interface DoneCursor { at: string; id: number }

/** What Past holds, and what its count counts: done to-dos, and appointments whose own day is before `today`, whatever their status. Dismissed never. */
export const pastWhere = (today: string) =>
  and(ne(tasks.status, 'dismissed'), or(and(eq(tasks.kind, 'action'), eq(tasks.status, 'done')), and(eq(tasks.kind, 'appointment'), lt(taskDay, today))));
/** Past's order: an appointment by its own day, a to-do by when it was done; latest first. */
const pastKey = sql<string>`case when ${tasks.kind} = 'appointment' then coalesce(${taskDay}, '') else coalesce(${tasks.doneAt}, '') end`;
const pastKeyOf = (t: TaskRow) => (t.kind === 'appointment' ? t.startsAt?.slice(0, 10) ?? t.dueAt ?? '' : t.doneAt ?? '');

export async function listDoneTasks(db: Db, cursor: DoneCursor | null, limit = DONE_PAGE, today: string = amsterdamDay(getClock()())): Promise<{ rows: TaskRow[]; next: DoneCursor | null }> {
  const after = cursor ? sql`(${pastKey}, ${tasks.id}) < (${cursor.at}, ${cursor.id})` : undefined;
  const rows = await db.select().from(tasks).where(and(pastWhere(today), after)).orderBy(desc(pastKey), desc(tasks.id)).limit(limit);
  const last = rows[rows.length - 1];
  return { rows, next: rows.length === limit ? { at: pastKeyOf(last), id: last.id } : null };
}
export async function countTasks(db: Db, status: 'open' | 'done'): Promise<number> {
  const [r] = await db.select({ n: count() }).from(tasks).where(eq(tasks.status, status));
  return r?.n ?? 0;
}

export interface TaskMailLink {
  provider: string;
  messageId: string;
  /** the mailbox's own address (null in the demo) */
  address: string | null;
  /** a Microsoft mailbox's kind as its sign-in told it (settings `mail.accountKind.<id>`); null when not known */
  kind: 'consumer' | 'work' | null;
}
/** The mail each task was read from (its message id and mailbox provider), for "Open e-mail"; a task whose mail
 *  row or mailbox is gone has no entry. */
export async function taskMailLinks(db: Db, taskIds: number[]): Promise<Map<number, TaskMailLink>> {
  if (!taskIds.length) return new Map();
  const rows = await db.select({ id: tasks.id, messageId: mailMessages.messageId, provider: mailAccounts.provider, address: mailAccounts.address, kind: settings.value })
    .from(tasks)
    .innerJoin(mailMessages, eq(mailMessages.id, tasks.mailMessageId))
    .innerJoin(mailAccounts, eq(mailAccounts.id, mailMessages.mailAccountId))
    .leftJoin(settings, eq(settings.key, sql`'mail.accountKind.' || ${mailAccounts.id}`))
    .where(inArray(tasks.id, taskIds));
  const kindOf = (v: string | null) => (v === '"consumer"' ? 'consumer' : v === '"work"' ? 'work' : null);
  return new Map(rows.map((r) => [r.id, { provider: r.provider, messageId: r.messageId, address: r.address, kind: kindOf(r.kind) }]));
}

/** Review B6: open appointments whose day (start, else due day) is before `today` (Amsterdam) are done as of `now`.
 *  Actions stay open when overdue. Returns the ids closed, so their pending alerts can be dropped. */
export async function closePastAppointments(db: Db, today: string, now: Date): Promise<number[]> {
  const rows = await db.update(tasks).set({ status: 'done', doneAt: now.toISOString() })
    .where(and(eq(tasks.status, 'open'), eq(tasks.kind, 'appointment'), lt(taskDay, today)))
    .returning({ id: tasks.id });
  return rows.map((r) => r.id);
}

export async function countOpenTasks(db: Db): Promise<number> {
  const [r] = await db.select({ n: count() }).from(tasks).where(eq(tasks.status, 'open'));
  return r?.n ?? 0;
}

/** `done_at` is set when a task is done and cleared otherwise. */
export async function setTaskStatus(db: Db, id: number, status: 'open' | 'done' | 'dismissed', now: Date): Promise<void> {
  const doneAt = status === 'done' ? now.toISOString() : null;
  await db.update(tasks).set({ status, doneAt, updatedAt: now.toISOString() }).where(eq(tasks.id, id));
  await shareManual(db, id, { status, doneAt }, now);
}

export async function setTaskFeedback(db: Db, id: number, feedback: 'right' | 'wrong'): Promise<void> {
  await db.update(tasks).set({ feedback }).where(eq(tasks.id, id));
}

/** Mail not yet triaged and under the try limit, newest first (spec §6: at most `maxTries` tries); one mailbox's with `accountId`. */
export async function pendingTriage(db: Db, maxTries: number, limit: number, accountId?: number): Promise<{ id: number; mailAccountId: number; messageId: string; sender: string; subject: string; receivedAt: string }[]> {
  return db.select({ id: mailMessages.id, mailAccountId: mailMessages.mailAccountId, messageId: mailMessages.messageId, sender: mailMessages.sender, subject: mailMessages.subject, receivedAt: mailMessages.receivedAt })
    .from(mailMessages)
    .where(and(isNull(mailMessages.triagedAt), lt(mailMessages.triageTries, maxTries), accountId === undefined ? undefined : eq(mailMessages.mailAccountId, accountId)))
    .orderBy(desc(mailMessages.receivedAt), desc(mailMessages.id))
    .limit(limit);
}

export async function markTriaged(db: Db, mailMessageId: number, now: Date): Promise<void> {
  await db.update(mailMessages).set({ triagedAt: now.toISOString() }).where(eq(mailMessages.id, mailMessageId));
}

export async function bumpTriageTries(db: Db, mailMessageId: number): Promise<void> {
  await db.update(mailMessages).set({ triageTries: sql`${mailMessages.triageTries} + 1` }).where(eq(mailMessages.id, mailMessageId));
}

/** Switching the mail check on (Settings → AI): untriaged mail received before `before` is marked triaged, so the
 *  first pass only checks recent mail. Returns how many rows it marked. */
export async function markOldMailTriaged(db: Db, before: string, now: Date): Promise<number> {
  const rows = await db.update(mailMessages).set({ triagedAt: now.toISOString() })
    .where(and(isNull(mailMessages.triagedAt), lt(mailMessages.receivedAt, before)))
    .returning({ id: mailMessages.id });
  return rows.length;
}
