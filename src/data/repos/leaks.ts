import { and, eq, gte, inArray, isNull, lt, lte, sql } from 'drizzle-orm';
import type { Db } from '../db';
import { categories, receiptItems, receipts, transactions } from '../schema';
import type { Cycle } from '@/engine/cycle';
import type { KindTotal, MerchantStat } from '@/engine/leaks';

const median = (xs: number[]) => {
  const s = [...xs].sort((a, b) => a - b);
  const m = s.length >> 1;
  return s.length % 2 ? s[m] : Math.round((s[m - 1] + s[m]) / 2);
};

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
    .where(and(gte(transactions.bookingDate, cycle.start), lte(transactions.bookingDate, cycle.end), lt(transactions.amountCents, 0), isNull(transactions.commitmentId), eq(categories.kind, 'variable')))
    .groupBy(transactions.merchantKey, categories.key);
  return rows.map((r) => {
    const amounts = String(r.amounts).split(',').map(Number);
    return { merchantKey: r.merchantKey, label: r.label, categoryKey: r.categoryKey, count: amounts.length, totalCents: amounts.reduce((a, x) => a + x, 0), medianCents: median(amounts) };
  });
}

// Snacks, drinks, alcohol and ready meals on the cycle's receipts (item kinds arrive with Phase 4).
export async function receiptKindTotals(db: Db, cycle: Cycle): Promise<KindTotal[]> {
  const rows = await db
    .select({ kind: receiptItems.itemKind, totalCents: sql<number>`sum(${receiptItems.lineTotalCents})`.mapWith(Number), receipts: sql<number>`count(distinct ${receiptItems.receiptId})`.mapWith(Number) })
    .from(receiptItems)
    .innerJoin(receipts, eq(receiptItems.receiptId, receipts.id))
    .where(and(gte(receipts.purchasedAt, cycle.start), lt(receipts.purchasedAt, cycle.nextPayday), inArray(receiptItems.itemKind, ['snack', 'drink', 'alcohol', 'ready_meal'])))
    .groupBy(receiptItems.itemKind)
    .orderBy(receiptItems.itemKind);
  return rows.map((r) => ({ kind: r.kind as KindTotal['kind'], totalCents: r.totalCents, receipts: r.receipts }));
}
