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


// One grouped query over the cycle's variable debits that are not a fixed cost; the per-merchant amounts
// come back as one list (group_concat) so the median needs no second query.
export async function merchantStats(db: Db, cycle: Cycle): Promise<MerchantStat[]> {
  const rows = await db
    .select({
      merchantKey: transactions.merchantKey,
      label: sql<string>`max(coalesce(${transactions.displayName}, ${transactions.merchantKey}))`,
      categoryKey: categories.key,
      amounts: sql<string>`group_concat(-${transactions.amountCents})`,
    })
    .from(transactions)
    .innerJoin(categories, eq(transactions.categoryId, categories.id))
    // M2 (Jev everywhere): a payee the classifier is sure is a private person is not a leak (the stored payee type).
    .where(and(gte(transactions.bookingDate, cycle.start), lte(transactions.bookingDate, cycle.end), lt(transactions.amountCents, 0), isNull(transactions.commitmentId), eq(categories.kind, 'variable'), notInArray(transactions.merchantKey, personKeysSql(db))))
    .groupBy(transactions.merchantKey, categories.key);
  return rows.map((r) => {
    const amounts = String(r.amounts).split(',').map(Number);
    return { merchantKey: r.merchantKey, label: r.label, categoryKey: r.categoryKey, count: amounts.length, totalCents: amounts.reduce((a, x) => a + x, 0), medianCents: median(amounts) };
  });
}

// Snacks, drinks, alcohol and ready meals on the cycle's receipts (item kinds arrive with Phase 4).
export async function receiptKindTotals(db: Db, cycle: Cycle): Promise<KindTotal[]> {
  const rows = await db
    .select({ kind: receiptItems.itemKind, totalCents: sql<number>`sum(${paidItemCents})`.mapWith(Number), receipts: sql<number>`count(distinct ${receiptItems.receiptId})`.mapWith(Number) })
    .from(receiptItems)
    .innerJoin(receipts, eq(receiptItems.receiptId, receipts.id))
    .where(and(gte(receipts.purchasedAt, cycle.start), lt(receipts.purchasedAt, cycle.nextPayday), inArray(receiptItems.itemKind, ['snack', 'drink', 'alcohol', 'ready_meal'])))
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

// What every merchant and the receipt kinds spent in a cycle, whether or not it qualified as a leak that cycle (Q6).
async function cycleTotals(db: Db, cycle: Cycle): Promise<{ id: string; totalCents: number }[]> {
  const [stats, kinds] = await Promise.all([merchantStats(db, cycle), receiptKindTotals(db, cycle)]);
  return [...stats.map((s) => ({ id: s.merchantKey, totalCents: s.totalCents })), { id: RECEIPT_KINDS_ID, totalCents: kinds.reduce((a, k) => a + k.totalCents, 0) }];
}

// The receipt-kinds leak's name (the prototype's own "Snacks & drink on receipts" row).
export const RECEIPT_KINDS_LEAK = 'Snacks & drink on receipts';

/** Insights → Lekken outside demo: this cycle's leaks, each with its total over the last six cycles. */
export async function leakInputs(db: Db, payday: number | null, cycle: Cycle, salaryDates: string[] = []): Promise<LeakInput[]> {
  const current = await cycleLeaks(db, cycle);
  if (current.length === 0) return [];
  const byCycle: Parameters<typeof leakSeries>[0] = [{ cycleStart: cycle.start, leaks: current }];
  let c = cycle;
  for (let n = 0; n < 5; n++) {
    c = cycleContaining(payday, addDays(c.start, -1), salaryDates);
    byCycle.push({ cycleStart: c.start, leaks: await cycleTotals(db, c) });
  }
  return current.map((l) => {
    const visits = 'count' in l.meta ? l.meta.count : l.meta.receipts;
    return {
      key: l.id,
      kind: l.kind,
      name: l.kind === 'receipt-kinds' ? RECEIPT_KINDS_LEAK : l.label,
      visits,
      medianCents: 'medianCents' in l.meta ? l.meta.medianCents : Math.round(l.totalCents / Math.max(1, visits)),
      totalCents: l.totalCents,
      series: leakSeries(byCycle, l.id),
    };
  });
}
