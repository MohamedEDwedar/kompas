import { and, asc, count, desc, eq, gte, inArray, isNull, lt, lte, sql } from 'drizzle-orm';
import type { Db } from '../db';
import { mailAccounts, mailMessages, tasks } from '../schema';

// Mail triage (spec §4.4): the "Te doen" items read out of mail, and the triage state of each mail message.
export type TaskRow = typeof tasks.$inferSelect;
export type NewTask = Omit<typeof tasks.$inferInsert, 'id' | 'status' | 'feedback' | 'doneAt'>;

/** One task per mail message (unique index): a second insert for the same mail returns null. */
export async function insertTask(db: Db, t: NewTask): Promise<number | null> {
  const [r] = await db.insert(tasks).values(t).onConflictDoNothing().returning({ id: tasks.id });
  return r?.id ?? null;
}

const shiftDay = (day: string, by: number) => {
  const d = new Date(`${day}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + by);
  return d.toISOString().slice(0, 10);
};

/** The open task a "changed or cancelled" mail refers to: same sender, starting on `day` ± 1 (the closest). */
export async function findChangeTarget(db: Db, sender: string, day: string): Promise<TaskRow | null> {
  const startDay = sql<string>`substr(${tasks.startsAt}, 1, 10)`;
  const [row] = await db.select().from(tasks)
    .where(and(eq(tasks.status, 'open'), eq(tasks.sender, sender), gte(startDay, shiftDay(day, -1)), lte(startDay, shiftDay(day, 1))))
    .orderBy(sql`abs(julianday(${startDay}) - julianday(${day}))`, desc(tasks.id))
    .limit(1);
  return row ?? null;
}

export async function getTask(db: Db, id: number): Promise<TaskRow | null> {
  const [row] = await db.select().from(tasks).where(eq(tasks.id, id)).limit(1);
  return row ?? null;
}

export async function updateTask(db: Db, id: number, patch: Partial<Omit<TaskRow, 'id'>>): Promise<void> {
  await db.update(tasks).set(patch).where(eq(tasks.id, id));
}

/** Open: by start or due date (no date last), then the most urgent. Done: the latest first. Dismissed: neither. */
export async function listTasks(db: Db, status: 'open' | 'done'): Promise<TaskRow[]> {
  const when = sql`coalesce(${tasks.startsAt}, ${tasks.dueAt})`;
  const order = status === 'open'
    ? [sql`${when} is null`, asc(when), desc(tasks.urgency), asc(tasks.id)]
    : [desc(tasks.doneAt), desc(tasks.id)];
  return db.select().from(tasks).where(eq(tasks.status, status)).orderBy(...order);
}

export interface TaskMailLink { provider: 'gmail_api' | 'graph'; messageId: string }
/** The mail each task was read from (its message id and mailbox provider), for "Open e-mail"; a task whose mail
 *  row or mailbox is gone has no entry. */
export async function taskMailLinks(db: Db, taskIds: number[]): Promise<Map<number, TaskMailLink>> {
  if (!taskIds.length) return new Map();
  const rows = await db.select({ id: tasks.id, messageId: mailMessages.messageId, provider: mailAccounts.provider })
    .from(tasks)
    .innerJoin(mailMessages, eq(mailMessages.id, tasks.mailMessageId))
    .innerJoin(mailAccounts, eq(mailAccounts.id, mailMessages.mailAccountId))
    .where(inArray(tasks.id, taskIds));
  return new Map(rows.map((r) => [r.id, { provider: r.provider, messageId: r.messageId }]));
}

export async function countOpenTasks(db: Db): Promise<number> {
  const [r] = await db.select({ n: count() }).from(tasks).where(eq(tasks.status, 'open'));
  return r?.n ?? 0;
}

/** `done_at` is set when a task is done and cleared otherwise. */
export async function setTaskStatus(db: Db, id: number, status: 'open' | 'done' | 'dismissed', now: Date): Promise<void> {
  await db.update(tasks).set({ status, doneAt: status === 'done' ? now.toISOString() : null }).where(eq(tasks.id, id));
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
