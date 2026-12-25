import { and, asc, eq, isNotNull, isNull } from 'drizzle-orm';
import type { Db } from '../db';
import { categories, commitments, incomeSources, shareMembers, shareSettlements, shareSplits } from '../schema';
import { knownMemberIds, validatedSplit, viewOf } from '@/sharing/adapters/split';
import { validatedSettle } from '@/sharing/adapters/settle';
import { validIncome } from '@/sharing/members';
import { emitBatch, recordLocalChange } from '@/sharing/record';
import { getHousehold, linkFor } from '@/sharing/repo';
import { withShareLock } from '@/sharing/sync';
import { addDays, amsterdamDay } from '@/lib/dateMath';
import { dueDate } from '@/engine/budget';
import { behind } from '@/engine/split';
import { incomeMonthlyCents } from '@/engine/income';
import type { Cycle } from '@/engine/cycle';

// Household sharing S2: shared fixed costs and purchases (splits) and settle-ups. Local rows are written here; every write goes
// through recordLocalChange with shareable keys only (attachedId and transactionId never reach a change object).

type Row = typeof shareSplits.$inferSelect;
export interface SplitInput {
  kind: 'commitment' | 'purchase';
  /** The local commitment or purchase this split belongs to on this phone. */
  attachedId: number;
  label: string;
  amountCents: number;
  payerId: string;
  mode: 'equal' | 'income' | 'custom';
  percents?: Record<string, number> | null;
  shares?: Record<string, number> | null;
  purchaseShareId?: string | null;
  since?: string | null;
  /** The day sharing stopped; null while shared (marking a stopped cost shared again starts a new window: since today, until null). */
  until?: string | null;
  cadence?: 'monthly' | 'quarterly' | 'yearly' | null;
  dueDay?: number | null;
  dueMonth?: number | null;
  categoryKey?: string | null;
}

const valuesOf = (v: ReturnType<typeof validatedSplit>, now: Date) => ({
  kind: v.kind, label: v.label, amountCents: v.amountCents, payerId: v.payerId, mode: v.mode, percentsJson: v.percents ? JSON.stringify(v.percents) : null,
  sharesJson: v.shares ? JSON.stringify(v.shares) : null, purchaseShareId: v.purchaseShareId, since: v.since, until: v.until, cadence: v.cadence, dueDay: v.dueDay, dueMonth: v.dueMonth,
  categoryKey: v.categoryKey, updatedAt: now.toISOString(),
});

/** The fields of the shareable view that differ between two rows. */
function changedFields(before: Row, after: Row): Record<string, unknown> {
  const a = viewOf(before) as Record<string, unknown>, b = viewOf(after) as Record<string, unknown>;
  return Object.fromEntries(Object.keys(b).filter((k) => JSON.stringify(a[k]) !== JSON.stringify(b[k])).map((k) => [k, b[k]]));
}

/** True when the split has an occurrence due before today: that window is history (Task 4 reads balances from it) and is never edited in money terms or deleted. */
export function hasPastOccurrence(row: Pick<Row, 'since' | 'until' | 'cadence' | 'dueDay' | 'dueMonth'>, today: string): boolean {
  if (!row.since || !row.cadence || !behind(row.since, today)) return false; // the same rule as the balance (engine/split behind)
  const last = row.until && row.until < today ? addDays(row.until, -1) : addDays(today, -1);
  if (last < row.since) return false;
  return dueDate({ id: 0, label: '', amountCents: 0, cadence: row.cadence, dueDay: row.dueDay, dueMonth: row.dueMonth, categoryKey: '' }, { start: row.since, end: last } as Cycle) != null;
}

const MONEY = ['amountCents', 'payerId', 'mode', 'percentsJson', 'sharesJson', 'cadence', 'dueDay', 'dueMonth'] as const;
const moneyChanged = (a: Row, b: Partial<Pick<Row, (typeof MONEY)[number]>>) => MONEY.some((k) => k in b && JSON.stringify(a[k] ?? null) !== JSON.stringify(b[k] ?? null));

async function insertRow(db: Db, set: Omit<typeof shareSplits.$inferInsert, 'id' | 'shareId' | 'attachedId'>, attachedId: number, now: Date, priv = 0): Promise<number> {
  const id = (await db.insert(shareSplits).values({ ...set, attachedId, private: priv }).returning({ id: shareSplits.id }))[0].id;
  await db.update(shareSplits).set({ shareId: await linkFor(db, 'split', id, now) }).where(eq(shareSplits.id, id));
  await recordLocalChange(db, 'split', id, 'created', now);
  return id;
}

/** Ends a window today (a recorded change of `until`): its occurrences before today stay shared. */
async function endWindow(db: Db, row: Row, today: string, now: Date): Promise<void> {
  await db.update(shareSplits).set({ until: today, updatedAt: now.toISOString() }).where(eq(shareSplits.id, row.id));
  await recordLocalChange(db, 'split', row.id, { until: today }, now);
}

/** The live window of a commitment: the row not ended yet. */
const liveOf = async (db: Db, commitmentId: number): Promise<Row | undefined> =>
  (await db.select().from(shareSplits).where(and(eq(shareSplits.kind, 'commitment'), eq(shareSplits.attachedId, commitmentId), isNull(shareSplits.until))).orderBy(asc(shareSplits.id)).limit(1))[0];

/**
 * Marks a commitment or purchase shared (or edits its split). A commitment's split is a window [since, until): marking a stopped cost again
 * inserts a new row (since today); an edit of money (amount, payer, mode, percents, cadence, due day or month) of a window that has an occurrence
 * behind it ends that window today and starts a new row, so the past is never rewritten; otherwise (and for label and category) it edits in place.
 * A purchase's split is one row, edited in place. Returns the local id of the row now in force.
 */
export const setSplit = (db: Db, input: SplitInput, now: Date): Promise<number> => withShareLock(() => setSplitNow(db, input, now)); // read-then-insert: one at a time (a double tap)

async function setSplitNow(db: Db, input: SplitInput, now: Date): Promise<number> {
  const ids = await knownMemberIds(db);
  if (input.kind === 'commitment') {
    const today = amsterdamDay(now);
    const have = await liveOf(db, input.attachedId);
    if (!have) {
      // The first mark takes the day it was given; marking a stopped cost again starts at today (the stopped window is history and stays).
      const stopped = (await db.select({ id: shareSplits.id }).from(shareSplits).where(and(eq(shareSplits.kind, 'commitment'), eq(shareSplits.attachedId, input.attachedId))).limit(1)).length > 0;
      return insertRow(db, valuesOf(validatedSplit({ ...input, since: stopped ? today : input.since, until: null }, ids, amsterdamDay(now)), now), input.attachedId, now);
    }
    const set = valuesOf(validatedSplit({ ...input, since: have.since, until: null }, ids, amsterdamDay(now)), now);
    if (moneyChanged(have, set) && hasPastOccurrence(have, today)) {
      await endWindow(db, have, today, now);
      return insertRow(db, valuesOf(validatedSplit({ ...input, since: today, until: null }, ids, amsterdamDay(now)), now), input.attachedId, now, have.private); // a Private window stays Private
    }
    await db.update(shareSplits).set(set).where(eq(shareSplits.id, have.id));
    const after = (await db.select().from(shareSplits).where(eq(shareSplits.id, have.id)))[0];
    await recordLocalChange(db, 'split', have.id, changedFields(have, after), now);
    return have.id;
  }
  const set = valuesOf(validatedSplit({ ...input }, ids, amsterdamDay(now)), now);
  const have = (await db.select().from(shareSplits).where(and(eq(shareSplits.kind, input.kind), eq(shareSplits.attachedId, input.attachedId))).limit(1))[0];
  if (have) {
    await db.update(shareSplits).set(set).where(eq(shareSplits.id, have.id));
    const after = (await db.select().from(shareSplits).where(eq(shareSplits.id, have.id)))[0];
    await recordLocalChange(db, 'split', have.id, changedFields(have, after), now);
    return have.id;
  }
  return insertRow(db, set, input.attachedId, now);
}

/**
 * Stops sharing a cost. A window with an occurrence behind it is history: it gets `until` = today (a shareable field, so the others get it) and every
 * recompute of an older period keeps its figures. A mark that never had a due occurrence is retracted without a trace (a tombstone).
 */
export async function removeSplit(db: Db, shareId: string, now: Date): Promise<void> {
  const row = (await db.select().from(shareSplits).where(eq(shareSplits.shareId, shareId)).limit(1))[0];
  if (!row || row.until) return;
  const today = amsterdamDay(now);
  if (!hasPastOccurrence(row, today)) return deleteSplit(db, shareId, now);
  await endWindow(db, row, today, now);
}

/**
 * "Reset plan" deletes every fixed cost of this phone at once: each split that hangs on one ends first, as it does when the owner deletes that
 * cost. What a partner pays hangs on nothing here and is theirs to end. One select when nothing is shared.
 */
export async function endCommitmentSplits(db: Db, now: Date): Promise<void> {
  const live = await db.select({ shareId: shareSplits.shareId }).from(shareSplits).where(and(eq(shareSplits.kind, 'commitment'), isNotNull(shareSplits.attachedId), isNull(shareSplits.until))).orderBy(asc(shareSplits.id));
  for (const s of live) if (s.shareId) await removeSplit(db, s.shareId, now);
}

/** A real delete, only for a mark that never had a due occurrence: a tombstone for the others, then the row goes. */
export async function deleteSplit(db: Db, shareId: string, now: Date): Promise<void> {
  const row = (await db.select({ id: shareSplits.id }).from(shareSplits).where(eq(shareSplits.shareId, shareId)).limit(1))[0];
  if (!row) return;
  await recordLocalChange(db, 'split', row.id, 'deleted', now); // before the delete: the link is found by the local id
  await db.delete(shareSplits).where(eq(shareSplits.id, row.id));
}

export const listSplits = (db: Db): Promise<Row[]> => db.select().from(shareSplits).orderBy(asc(shareSplits.id));
export const listSettlements = (db: Db) => db.select().from(shareSettlements).orderBy(asc(shareSettlements.id));

/** Ruling 8: only the member who RECEIVED the money records the settle-up; the debtor's phone never does. Returns the local id. */
export const recordSettlement = (db: Db, s: { fromId: string; toId: string; amountCents: number; day: string }, now: Date): Promise<number> => withShareLock(() => recordSettlementNow(db, s, now));

const DUPLICATE_MS = 10_000; // the same settle-up again this soon is a double tap
async function recordSettlementNow(db: Db, s: { fromId: string; toId: string; amountCents: number; day: string }, now: Date): Promise<number> {
  const h = await getHousehold(db);
  if (!h) throw new Error('settle: no household');
  if (s.toId !== h.myMemberId) throw new Error('settle: only the member who received the money records it');
  const v = validatedSettle({ ...s }, await knownMemberIds(db), amsterdamDay(now));
  const same = await db.select({ at: shareSettlements.createdAt }).from(shareSettlements).where(and(eq(shareSettlements.fromId, v.fromId), eq(shareSettlements.toId, v.toId), eq(shareSettlements.amountCents, v.amountCents), eq(shareSettlements.day, v.day)));
  if (same.some((r) => Math.abs(now.getTime() - Date.parse(r.at)) < DUPLICATE_MS)) throw new Error('settle: duplicate');
  const id = (await db.insert(shareSettlements).values({ ...v, transactionId: null, createdAt: now.toISOString() }).returning({ id: shareSettlements.id }))[0].id;
  await db.update(shareSettlements).set({ shareId: await linkFor(db, 'settle', id, now) }).where(eq(shareSettlements.id, id));
  await recordLocalChange(db, 'settle', id, 'created', now);
  return id;
}

/** The main income source per month: where a member's income for splitting starts (null without one; a once-only source has no monthly figure). */
export async function mainIncomeCents(db: Db): Promise<number | null> {
  const [p] = await db.select({ amountCents: incomeSources.amountCents, cadence: incomeSources.cadence }).from(incomeSources).where(and(eq(incomeSources.isPrimary, 1), eq(incomeSources.active, 1))).limit(1);
  return p && p.cadence !== 'once' ? incomeMonthlyCents(p.cadence, p.amountCents) : null;
}

/** My own income for splitting by income (null: not shared). Own member only; the roster record carries it. */
export async function setMyIncome(db: Db, cents: number | null, now: Date): Promise<void> {
  if (!validIncome(cents)) throw new Error('split: income out of range');
  const h = await getHousehold(db);
  if (!h) return;
  await db.update(shareMembers).set({ splitIncomeCents: cents }).where(eq(shareMembers.id, h.myMemberId));
  await emitBatch(db, h, [{ type: 'member', shareId: h.myMemberId, writes: [['splitIncomeCents', cents]], coalesce: true }], now);
}

/**
 * A commitment changed (confirm, edit, deactivate): its live split follows. A deactivated or missing commitment stops the split (removeSplit: history
 * is kept). An edit of the amount, cadence, due day or month, when the window has an occurrence behind it, ends it today and starts a new row with the
 * new values (payer, mode and percents carried over); otherwise it is edited in place, and label or category always are. One select when there is no split.
 */
export async function syncCommitmentSplit(db: Db, commitmentId: number, now: Date): Promise<void> {
  const split = await liveOf(db, commitmentId);
  if (!split) return;
  const c = (await db.select({ label: commitments.label, amountCents: commitments.amountCents, cadence: commitments.cadence, dueDay: commitments.dueDay, dueMonth: commitments.dueMonth, active: commitments.active, categoryKey: categories.key })
    .from(commitments).leftJoin(categories, eq(commitments.categoryId, categories.id)).where(eq(commitments.id, commitmentId)))[0];
  if (!c || !c.active) { if (split.shareId) await removeSplit(db, split.shareId, now); return; }
  const next = { label: c.label.slice(0, 200), amountCents: c.amountCents, cadence: c.cadence, dueDay: c.dueDay, dueMonth: c.dueMonth, categoryKey: c.categoryKey };
  const today = amsterdamDay(now);
  if (moneyChanged(split, next) && hasPastOccurrence(split, today)) {
    await endWindow(db, split, today, now);
    const { id: _id, shareId: _s, attachedId: _a, ...keep } = split;
    await insertRow(db, { ...keep, ...next, since: today, until: null, updatedAt: now.toISOString() }, commitmentId, now);
    return;
  }
  const after: Row = { ...split, ...next };
  const change = changedFields(split, after);
  if (!Object.keys(change).length) return;
  await db.update(shareSplits).set({ ...next, updatedAt: now.toISOString() }).where(eq(shareSplits.id, split.id));
  await recordLocalChange(db, 'split', split.id, change, now);
}

// Not built yet (C8, D-1): the tests of the review come first.
export const refundSplit = async (_db: Db, _of: { transactionId: number } | { receiptId: number }, _r: { cents: number; day: string }, _now: Date): Promise<boolean> => false;
export async function loadPurchaseSplit(db: Db, purchaseId: number): Promise<{ base: Row; amountCents: number; shares: Record<string, number>; othersCents: number } | null> {
  const base = (await db.select().from(shareSplits).where(and(eq(shareSplits.kind, 'purchase'), eq(shareSplits.attachedId, purchaseId))))[0];
  return base ? { base, amountCents: base.amountCents, shares: JSON.parse(base.sharesJson ?? '{}') as Record<string, number>, othersCents: 0 } : null;
}
