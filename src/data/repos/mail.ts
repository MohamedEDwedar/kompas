import { and, asc, eq, inArray, isNotNull } from 'drizzle-orm';
import type { Db } from '../db';
import { mailAccounts, mailMessages, mailSenders, tasks } from '../schema';

// Phase 6c Task 3 (phone spec §25.5): mailboxes, the senders Kompas reads, and the messages it has seen.
export type MailAccountRow = typeof mailAccounts.$inferSelect;
export type MailSenderRow = typeof mailSenders.$inferSelect;
export type SenderStatus = MailSenderRow['status'];

export const listMailAccounts = (db: Db) => db.select().from(mailAccounts).orderBy(asc(mailAccounts.id));
export async function insertMailAccount(db: Db, a: Omit<typeof mailAccounts.$inferInsert, 'id'>): Promise<number> {
  const [r] = await db.insert(mailAccounts).values(a).returning({ id: mailAccounts.id });
  return r.id;
}
export async function updateMailAccount(db: Db, id: number, patch: Partial<Omit<MailAccountRow, 'id'>>): Promise<void> {
  await db.update(mailAccounts).set(patch).where(eq(mailAccounts.id, id));
}
export async function deleteMailAccount(db: Db, id: number): Promise<void> {
  await db.delete(mailAccounts).where(eq(mailAccounts.id, id));
}

/**
 * A removed mailbox's seen messages go; its tasks stay, without their mail link. Cleared here rather than left to
 * ON DELETE SET NULL, which does not fire on native (foreign keys are off there, review B9).
 */
export async function deleteMailboxMessages(db: Db, accountId: number): Promise<void> {
  const ids = db.select({ id: mailMessages.id }).from(mailMessages).where(eq(mailMessages.mailAccountId, accountId));
  await db.update(tasks).set({ mailMessageId: null }).where(inArray(tasks.mailMessageId, ids));
  await db.delete(mailMessages).where(eq(mailMessages.mailAccountId, accountId));
}

export const listSenders = (db: Db, status?: SenderStatus) =>
  db.select().from(mailSenders).where(status ? eq(mailSenders.status, status) : undefined).orderBy(asc(mailSenders.id));

/** By address pattern: a sender already known keeps its row (and its status). */
export async function upsertSender(db: Db, s: { addressPattern: string; displayName: string; kindHint: string | null; status: SenderStatus; seeded: number; mailAccountId?: number | null; sampleSubject?: string | null; sampleDate?: string | null; messageCount?: number }, now: string): Promise<number> {
  const [known] = await db.select({ id: mailSenders.id }).from(mailSenders).where(eq(mailSenders.addressPattern, s.addressPattern.toLowerCase()));
  if (known) return known.id;
  const [r] = await db.insert(mailSenders).values({ ...s, addressPattern: s.addressPattern.toLowerCase(), createdAt: now }).returning({ id: mailSenders.id });
  return r.id;
}
export async function setSenderStatus(db: Db, id: number, status: SenderStatus): Promise<void> {
  await db.update(mailSenders).set({ status }).where(eq(mailSenders.id, id));
}

export async function hasMessage(db: Db, accountId: number, messageId: string): Promise<boolean> {
  const [r] = await db.select({ id: mailMessages.id }).from(mailMessages).where(and(eq(mailMessages.mailAccountId, accountId), eq(mailMessages.messageId, messageId)));
  return !!r;
}
/** The stored row of a message, if seen: `processedAt` says whether the payment path read it (mail triage stores
 *  unknown senders' mail too, unread, so a sender confirmed later still gets its mail read). */
export async function findMessage(db: Db, accountId: number, messageId: string): Promise<{ id: number; processedAt: string | null } | null> {
  const [r] = await db.select({ id: mailMessages.id, processedAt: mailMessages.processedAt }).from(mailMessages).where(and(eq(mailMessages.mailAccountId, accountId), eq(mailMessages.messageId, messageId)));
  return r ?? null;
}
/** Which of these provider message ids this mailbox has stored (`processedOnly`: only those read for payments). */
export async function storedMessageIds(db: Db, accountId: number, messageIds: string[], processedOnly = false): Promise<Set<string>> {
  const out = new Set<string>();
  for (let i = 0; i < messageIds.length; i += 500) { // under SQLite's bound-variable limit
    const rows = await db.select({ messageId: mailMessages.messageId }).from(mailMessages)
      .where(and(eq(mailMessages.mailAccountId, accountId), inArray(mailMessages.messageId, messageIds.slice(i, i + 500)), processedOnly ? isNotNull(mailMessages.processedAt) : undefined));
    for (const r of rows) out.add(r.messageId);
  }
  return out;
}
export async function insertMessage(db: Db, m: { mailAccountId: number; messageId: string; sender: string; subject: string; receivedAt: string }): Promise<number> {
  const [r] = await db.insert(mailMessages).values(m).returning({ id: mailMessages.id });
  return r.id;
}
export async function markProcessed(db: Db, id: number, classification: string, purchaseId: number | null, now: string): Promise<void> {
  await db.update(mailMessages).set({ classification, purchaseId, processedAt: now }).where(eq(mailMessages.id, id));
}
