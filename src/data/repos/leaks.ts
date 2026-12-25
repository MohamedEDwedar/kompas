import { CATEGORY_KEY } from '@/lib/categoryKeys';
import { and, eq, gte, inArray, isNull, lt, lte, notInArray, sql } from 'drizzle-orm';
import type { Db } from '../db';
import { categories, receiptItems, receipts, transactions } from '../schema';
import { cycleContaining, type Cycle } from '@/engine/cycle';
import { leaks, leakSeries, RECEIPT_KINDS_ID, type KindTotal, type Leak, type LeakInput, type MerchantStat } from '@/engine/leaks';
import { addDays } from '@/lib/dateMath';
import { paidItemCents } from './paid';
import { personKeysSql } from './stores';
import { median } from '@/lib/stats';


// What counts towards a merchant's leak: a variable debit that is not a fixed cost, between two days.
// M2 (Jev everywhere): a payee the classifier is sure is a private person is not a leak (the stored payee type).
const leakDebits = (db: Db, from: string, to: string) =>
  and(gte(transactions.bookingDate, from), lte(transactions.bookingDate, to), lt(transactions.amountCents, 0), isNull(transactions.commitmentId), eq(categories.kind, 'variable'), notInArray(transactions.merchantKey, personKeysSql(db)));
const LEAK_KINDS = ['snack', 'drink', 'alcohol', 'ready_meal'] as const;

// One grouped query over the cycle's variable debits that are not a fixed cost; the per-merchant amounts
// come back as one list (group_concat) so the median needs no second query.
// Read with db.values, as the store reads (services/stores/purchases.ts): the select builder's mapping of every cell cost a third of what the leaks cost.
export async function merchantStats(db: Db, cycle: Cycle): Promise<MerchantStat[]> {
  type Row = [merchantKey: string, label: string, categoryKey: string, amounts: string];
  const rows = (await db.values<Row>(sql`select ${transactions.merchantKey}, max(coalesce(${transactions.displayName}, ${transactions.merchantKey})), ${categories.key}, group_concat(-${transactions.amountCents})
    from ${transactions} inner join ${categories} on ${transactions.categoryId} = ${categories.id} where ${leakDebits(db, cycle.start, cycle.end)} group by ${transactions.merchantKey}, ${categories.key}`)) as unknown as Row[];
  return rows.map(([merchantKey, label, categoryKey, list]) => {
    const amounts = String(list).split(',').map(Number);
    return { merchantKey, label, categoryKey, count: amounts.length, totalCents: amounts.reduce((a, x) => a + x, 0), medianCents: median(amounts) };
  });
}

// Snacks, drinks, alcohol and ready meals on the cycle's receipts (item kinds arrive with Phase 4).
export async function receiptKindTotals(db: Db, cycle: Cycle): Promise<KindTotal[]> {
  const rows = await db
    .select({ kind: receiptItems.itemKind, totalCents: sql<number>`sum(${paidItemCents})`.mapWith(Number), receipts: sql<number>`count(distinct ${receiptItems.receiptId})`.mapWith(Number) })
    .from(receiptItems)
    .innerJoin(receipts, eq(receiptItems.receiptId, receipts.id))
    .where(and(gte(receipts.purchasedAt, cycle.start), lt(receipts.purchasedAt, cycle.nextPayday), inArray(receiptItems.itemKind, [...LEAK_KINDS])))
    .groupBy(receiptItems.itemKind)
    .orderBy(receiptItems.itemKind);
  return rows.map((r) => ({ kind: r.kind as KindTotal['kind'], totalCents: r.totalCents, receipts: r.receipts }));
}

/** One cycle's leaks (§11.10): the engine over its merchant stats and receipt kinds, top 5 by total. */
export async function cycleLeaks(db: Db, cycle: Cycle): Promise<Leak[]> {
  const stats = await merchantStats(db, cycle);
  const groceriesCents = stats.filter((s) => s.categoryKey === CATEGORY_KEY.groceries).reduce((a, s) => a + s.totalCents, 0);
  return leaks(stats, await receiptKindTotals(db, cycle), groceriesCents);
}

interface SpentThen { id: string; categoryKey?: string; totalCents: number }
// What every merchant and the receipt kinds spent in each of these consecutive cycles (newest first), whether or not it
// qualified as a leak then (Q6). Two statements however many cycles: What changed has a statement budget.
async function historyTotals(db: Db, cycles: Cycle[]): Promise<SpentThen[][]> {
  const from = cycles[cycles.length - 1].start;
  const out = cycles.map((): SpentThen[] => []);
  // Which cycle a day is in: the first (newest) one that has started by then.
  const cycleOf = (day: typeof transactions.bookingDate | typeof receipts.purchasedAt) => sql<number>`case ${sql.join(cycles.map((c, n) => sql`when ${day} >= ${c.start} then ${sql.raw(String(n))}`), sql` `)} end`.mapWith(Number);
  type Row = [n: number, id: string, categoryKey: string, totalCents: number];
  const [merchants, kinds] = await Promise.all([
    db.values<Row>(sql`select ${cycleOf(transactions.bookingDate)}, ${transactions.merchantKey}, ${categories.key}, sum(-${transactions.amountCents})
      from ${transactions} inner join ${categories} on ${transactions.categoryId} = ${categories.id} where ${leakDebits(db, from, cycles[0].end)} group by 1, ${transactions.merchantKey}, ${categories.key}`) as unknown as Promise<Row[]>,
    db.select({ n: cycleOf(receipts.purchasedAt), totalCents: sql<number>`sum(${paidItemCents})`.mapWith(Number) })
      .from(receiptItems)
      .innerJoin(receipts, eq(receiptItems.receiptId, receipts.id))
      .where(and(gte(receipts.purchasedAt, from), lt(receipts.purchasedAt, cycles[0].nextPayday), inArray(receiptItems.itemKind, [...LEAK_KINDS])))
      .groupBy(sql`1`),
  ]);
  for (const [n, id, categoryKey, totalCents] of merchants) out[Number(n)].push({ id, categoryKey, totalCents: Number(totalCents) });
  for (const k of kinds) out[k.n].push({ id: RECEIPT_KINDS_ID, totalCents: k.totalCents });
  return out;
}

// The receipt-kinds leak's name (the prototype's own "Snacks & drink on receipts" row).
export const RECEIPT_KINDS_LEAK = 'Snacks & drink on receipts';

/**
 * What changed → Leaks outside demo: this cycle's leaks, each with its total over the last six cycles. Without `history`
 * (Money's custom range, which is no payday period) the series is empty and the earlier cycles are not read.
 */
export async function leakInputs(db: Db, payday: number | null, cycle: Cycle, salaryDates: string[] = [], history = true): Promise<LeakInput[]> {
  const current = await cycleLeaks(db, cycle);
  if (current.length === 0) return [];
  const byCycle: Parameters<typeof leakSeries>[0] = [{ cycleStart: cycle.start, leaks: current }];
  if (history) {
    const earlier: Cycle[] = [];
    for (let n = 0, c = cycle; n < 5; n++) earlier.push((c = cycleContaining(payday, addDays(c.start, -1), salaryDates)));
    (await historyTotals(db, earlier)).forEach((totals, n) => byCycle.push({ cycleStart: earlier[n].start, leaks: totals }));
  }
  return current.map((l) => {
    const visits = 'count' in l.meta ? l.meta.count : l.meta.receipts;
    return {
      key: l.id,
      ...(l.categoryKey && { categoryKey: l.categoryKey }),
      kind: l.kind,
      name: l.kind === 'receipt-kinds' ? RECEIPT_KINDS_LEAK : l.label,
      visits,
      medianCents: 'medianCents' in l.meta ? l.meta.medianCents : Math.round(l.totalCents / Math.max(1, visits)),
      totalCents: l.totalCents,
      series: history ? leakSeries(byCycle, l.id, l.categoryKey) : [],
    };
  });
}
