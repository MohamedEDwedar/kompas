import { and, asc, eq } from 'drizzle-orm';
import type { Db } from '../db';
import { categories, commitments, shareMembers, shareSettlements, shareSplits } from '../schema';
import { knownMemberIds, validatedSplit, viewOf } from '@/sharing/adapters/split';
import { validatedSettle } from '@/sharing/adapters/settle';
import { validIncome } from '@/sharing/members';
import { emitBatch, recordLocalChange } from '@/sharing/record';
import { getHousehold, linkFor } from '@/sharing/repo';
import { amsterdamDay } from '@/lib/dateMath';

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

/** Marks a commitment or purchase shared (or edits its split): one row per attached cost, and the shareable change recorded. Returns the local id. */
export async function setSplit(db: Db, input: SplitInput, now: Date): Promise<number> {
  const v = validatedSplit({ ...input }, await knownMemberIds(db));
  const set = valuesOf(v, now);
  const have = (await db.select().from(shareSplits).where(and(eq(shareSplits.kind, input.kind), eq(shareSplits.attachedId, input.attachedId))).limit(1))[0];
  if (have) {
    await db.update(shareSplits).set(set).where(eq(shareSplits.id, have.id));
    const after = (await db.select().from(shareSplits).where(eq(shareSplits.id, have.id)))[0];
    await recordLocalChange(db, 'split', have.id, changedFields(have, after), now);
    return have.id;
  }
  const id = (await db.insert(shareSplits).values({ ...set, attachedId: input.attachedId }).returning({ id: shareSplits.id }))[0].id;
  await db.update(shareSplits).set({ shareId: await linkFor(db, 'split', id, now) }).where(eq(shareSplits.id, id));
  await recordLocalChange(db, 'split', id, 'created', now);
  return id;
}

/**
 * Stops sharing a cost: records the day as `until` (a shareable field, so the others get it). Occurrences due before it stay shared, so every
 * recompute of an older period keeps its figures; from that day the cost is whole. The row stays; lists skip it once `until` has passed.
 */
export async function removeSplit(db: Db, shareId: string, now: Date): Promise<void> {
  const row = (await db.select().from(shareSplits).where(eq(shareSplits.shareId, shareId)).limit(1))[0];
  if (!row || row.until) return;
  const today = amsterdamDay(now);
  const until = row.since && row.since > today ? row.since : today; // never before it began
  await db.update(shareSplits).set({ until, updatedAt: now.toISOString() }).where(eq(shareSplits.id, row.id));
  await recordLocalChange(db, 'split', row.id, { until }, now);
}

/** A real delete, for a commitment that is itself gone: a tombstone for the others, then the row goes. */
export async function deleteSplit(db: Db, shareId: string, now: Date): Promise<void> {
  const row = (await db.select({ id: shareSplits.id }).from(shareSplits).where(eq(shareSplits.shareId, shareId)).limit(1))[0];
  if (!row) return;
  await recordLocalChange(db, 'split', row.id, 'deleted', now); // before the delete: the link is found by the local id
  await db.delete(shareSplits).where(eq(shareSplits.id, row.id));
}

export const listSplits = (db: Db): Promise<Row[]> => db.select().from(shareSplits).orderBy(asc(shareSplits.id));
export const listSettlements = (db: Db) => db.select().from(shareSettlements).orderBy(asc(shareSettlements.id));

/** Ruling 8: only the member who RECEIVED the money records the settle-up; the debtor's phone never does. Returns the local id. */
export async function recordSettlement(db: Db, s: { fromId: string; toId: string; amountCents: number; day: string }, now: Date): Promise<number> {
  const h = await getHousehold(db);
  if (!h) throw new Error('settle: no household');
  if (s.toId !== h.myMemberId) throw new Error('settle: only the member who received the money records it');
  const v = validatedSettle({ ...s }, await knownMemberIds(db));
  const id = (await db.insert(shareSettlements).values({ ...v, transactionId: null, createdAt: now.toISOString() }).returning({ id: shareSettlements.id }))[0].id;
  await db.update(shareSettlements).set({ shareId: await linkFor(db, 'settle', id, now) }).where(eq(shareSettlements.id, id));
  await recordLocalChange(db, 'settle', id, 'created', now);
  return id;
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
 * A commitment changed (confirm, edit, deactivate): its split follows. An active commitment's changed label, amount, cadence, due day or month
 * or category re-records the split; an inactive or missing one tombstones it. One select when the commitment has no split.
 */
export async function syncCommitmentSplit(db: Db, commitmentId: number, now: Date): Promise<void> {
  const split = (await db.select().from(shareSplits).where(and(eq(shareSplits.kind, 'commitment'), eq(shareSplits.attachedId, commitmentId))).limit(1))[0];
  if (!split) return;
  const c = (await db.select({ label: commitments.label, amountCents: commitments.amountCents, cadence: commitments.cadence, dueDay: commitments.dueDay, dueMonth: commitments.dueMonth, active: commitments.active, categoryKey: categories.key })
    .from(commitments).leftJoin(categories, eq(commitments.categoryId, categories.id)).where(eq(commitments.id, commitmentId)))[0];
  if (!c || !c.active) { if (split.shareId) await deleteSplit(db, split.shareId, now); return; }
  const next = { label: c.label.slice(0, 200), amountCents: c.amountCents, cadence: c.cadence, dueDay: c.dueDay, dueMonth: c.dueMonth, categoryKey: c.categoryKey };
  const after: Row = { ...split, ...next };
  const change = changedFields(split, after);
  if (!Object.keys(change).length) return;
  await db.update(shareSplits).set({ ...next, updatedAt: now.toISOString() }).where(eq(shareSplits.id, split.id));
  await recordLocalChange(db, 'split', split.id, change, now);
}
