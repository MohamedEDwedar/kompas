import { and, asc, count, desc, eq, inArray, isNotNull, isNull, lt, ne, or, sql } from 'drizzle-orm';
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

/**
 * `needs_check`: 0 no question; 1 the one mail that made the item was read with low confidence (No dismisses it); 2 a
 * doubtful change to an appointment known otherwise: matched by a guess, or read with low confidence (No undoes it).
 */
export const CHECK_READ = 1;
export const CHECK_GUESS = 2;

/** All of a sender's tasks, newest first: what a later mail of theirs can be about (the mail step decides which). */
export async function findTasksOfSender(db: Db, sender: string): Promise<TaskRow[]> {
  return db.select().from(tasks).where(eq(tasks.sender, sender)).orderBy(desc(tasks.id));
}

/** A number that went on to an item of a later day leaves the sender's finished ones of earlier days. */
export async function releaseBookingRef(db: Db, sender: string, ref: string, day: string): Promise<void> {
  await db.update(tasks).set({ bookingRef: null }).where(and(eq(tasks.sender, sender), eq(tasks.bookingRef, bookingKey(ref)), ne(tasks.status, 'open'), lt(taskDay, day)));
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
 * keeps the start its mail named (once; `mail_day`, the day alone when no time is known) when the owner moves it, so a later mail
 * about that start still finds it, and one about another time of that day does not.
 */
export async function editTask(db: Db, id: number, patch: Partial<Pick<ManualTaskInput, 'kind' | 'title' | 'startsAt' | 'endsAt' | 'dueAt' | 'dueTime' | 'place' | 'notes' | 'alertMode'>>, now: Date): Promise<void> {
  const t = await getTask(db, id);
  if (!t) return;
  const mail = t.source === 'mail';
  const moved = mail && !t.mailDay && ('startsAt' in patch || 'dueAt' in patch);
  await db.update(tasks).set({
    ...patch,
    ...(mail ? { ownerEdited: 1 } : {}),
    ...(moved ? { mailDay: t.startsAt ?? t.dueAt } : {}),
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

/**
 * "No" to a doubtful change (`CHECK_GUESS`): the item stays, without the chip and the question, at the start it had before the guesses
 * (`moved_from`, set by the first one; an owner-edited item keeps the start it has). An end that no longer fits goes. An
 * item closed only because its guessed day passed is open again when the restored day has not.
 */
export async function undoGuess(db: Db, t: TaskRow, now: Date): Promise<void> {
  // An edited item stands where the owner has it: only the chip says that an earlier mail, read with confidence, moved it (to `mail_day`).
  const movedBefore = !!t.ownerEdited && !!t.movedFrom && !!t.mailDay && t.mailDay !== t.movedFrom;
  const patch: Partial<TaskRow> = { change: movedBefore ? 'changed' : null, needsCheck: 0, updatedAt: now.toISOString() };
  if (!t.ownerEdited && t.movedFrom && t.movedFrom !== (t.startsAt ?? t.dueAt)) {
    const startsAt = t.movedFrom.length > 10 ? t.movedFrom : null;
    const fits = !!startsAt && !!t.endsAt && t.endsAt.slice(0, 10) === startsAt.slice(0, 10) && t.endsAt >= startsAt;
    Object.assign(patch, { startsAt, dueAt: startsAt ? null : t.movedFrom, endsAt: fits ? t.endsAt : null });
  }
  if (!t.ownerEdited) patch.movedFrom = null; // it is there again; its own start here would mark a double (removeDouble)
  const today = amsterdamDay(now);
  const day = (s: string | null | undefined) => s?.slice(0, 10) ?? '';
  const restored = patch.startsAt !== undefined ? patch.startsAt ?? patch.dueAt : t.startsAt ?? t.dueAt;
  if (t.status === 'done' && day(t.startsAt ?? t.dueAt) < today && day(restored) >= today) Object.assign(patch, { status: 'open', doneAt: null });
  await db.update(tasks).set(patch).where(eq(tasks.id, t.id));
}

/** A double that Yes removed. Unlike an item the owner deleted (`owner_edited`) it stops no other mail about its start. */
export const isRemovedDouble = (t: TaskRow) => t.status === 'dismissed' && !t.title && !t.ownerEdited;

/**
 * After a "Yes" to a doubtful move, or a move read with confidence: another item of the sender at exactly this start is this
 * appointment, whatever brought it there. So is the one that a later confirmation or reminder of the start, or of its day alone,
 * made while the question was open (`moved_from` is the start it was made with, set by the mail step). It goes, after giving what
 * the item lacks (an item the owner edited takes the number only; one known by its day takes the time) and the later mail time, and
 * stays as a tombstone so that its mail adds nothing. One the owner edited, that is cancelled or that asks for itself stays, and so
 * do several that know the day alone. Returns the id of the removed one.
 */
export async function removeDouble(db: Db, t: TaskRow, now: Date): Promise<number | null> {
  const start = t.startsAt ?? t.dueAt;
  if (!start || t.status !== 'open') return null;
  // Of a cancelled item only what a mail said before the cancellation: a later one is a new booking.
  const before = (d: TaskRow) => t.change !== 'cancelled' || (!!d.mailAt && !!t.mailAt && Date.parse(d.mailAt) < Date.parse(t.mailAt));
  // Another time is another appointment; one of the two may know the day alone.
  const same = (s: string | null) => !!s && s.slice(0, 10) === start.slice(0, 10) && (s.length === 10 || start.length === 10 || s === start);
  const others = (await findTasksOfSender(db, t.sender)).filter((d) => d.id !== t.id && d.source === 'mail' && d.kind === t.kind && d.status === 'open' && !d.ownerEdited && before(d)
    && !(d.bookingRef && t.bookingRef && d.bookingRef !== t.bookingRef));
  const here = others.find((d) => !!t.startsAt && d.startsAt === t.startsAt && d.change !== 'cancelled' && d.needsCheck !== CHECK_GUESS);
  const made = others.filter((d) => !d.change && same(d.startsAt ?? d.dueAt) && same(d.movedFrom));
  const d = here ?? (made.length === 1 ? made[0] : null);
  if (!d) return null;
  await db.update(tasks).set({
    bookingRef: t.bookingRef ?? d.bookingRef,
    ...(d.mailAt && (!t.mailAt || Date.parse(d.mailAt) > Date.parse(t.mailAt)) ? { mailAt: d.mailAt } : {}),
    ...(!t.ownerEdited && !t.startsAt && d.startsAt ? { startsAt: d.startsAt, dueAt: null } : {}),
    ...(t.ownerEdited ? {} : { endsAt: t.endsAt ?? d.endsAt, place: t.place ?? d.place, summary: t.summary ?? d.summary }),
    updatedAt: now.toISOString(),
  }).where(eq(tasks.id, t.id));
  await buryDouble(db, d.id, now);
  return d.id;
}

/** A tombstone: its mail adds nothing when it is read again. */
const buryDouble = (db: Db, id: number, now: Date) =>
  db.update(tasks).set({ status: 'dismissed', title: '', summary: null, place: null, notes: null, updatedAt: now.toISOString() }).where(eq(tasks.id, id));

/**
 * After a move read with confidence brought `t` to its start: an item the owner edited that stands at exactly this start is the same
 * appointment. It stays and `t` goes; it gets what it lacks and, as from any change mail, the chip and the starts the mail named. Not
 * when its own mail named another start (`mail_day`): then the owner moved another appointment here by hand, and both stay. Returns the
 * id of the one that stays, null when nothing was joined.
 */
export async function joinEdited(db: Db, t: TaskRow, now: Date): Promise<number | null> {
  const start = t.startsAt;
  if (!start || t.status !== 'open') return null;
  const e = (await findTasksOfSender(db, t.sender)).find((d) => d.id !== t.id && d.source === 'mail' && d.kind === t.kind && d.status === 'open' && !!d.ownerEdited && d.startsAt === start
    && d.change !== 'cancelled' && d.needsCheck !== CHECK_GUESS && (!d.mailDay || d.mailDay === start || d.mailDay === start.slice(0, 10)) && !(d.bookingRef && t.bookingRef && d.bookingRef !== t.bookingRef));
  if (!e) return null;
  await db.update(tasks).set({
    bookingRef: e.bookingRef ?? t.bookingRef, endsAt: e.endsAt ?? t.endsAt, place: e.place ?? t.place, summary: e.summary ?? t.summary,
    ...(t.mailAt && (!e.mailAt || Date.parse(t.mailAt) > Date.parse(e.mailAt)) ? { mailAt: t.mailAt } : {}),
    change: 'changed', mailDay: start, movedFrom: t.movedFrom ?? e.movedFrom, updatedAt: now.toISOString(),
  }).where(eq(tasks.id, e.id));
  await buryDouble(db, t.id, now);
  return e.id;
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
