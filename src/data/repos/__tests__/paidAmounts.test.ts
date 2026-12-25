import { eq, sql } from 'drizzle-orm';
import { makeTestDb } from '@/data/__tests__/testDb';
import { seedMoney } from '@/data/__tests__/moneyFixture';
import { receipts, receiptItems, transactions } from '@/data/schema';
import { cycleForDay } from '@/engine/cycle';
import { patterns, productPrices, ranked, spendTree } from '@/engine/itemAnalytics';
import { paidCents, checkKindOf } from '@/match/receiptValidate';
import { getGroceries, getProduct, loadAnalyticsInputFor } from '../analytics';
import { receiptKindTotals } from '../leaks';
import { paidSql } from '../paid';
import { setSetting } from '../settings';
import { subcategoryByName, upsertProduct } from '../products';
import { itemKindTotals, listReceiptItems } from '../receipts';

// What a line COST: every reader of receipt lines shows the amount after its discount.
const cycle = cycleForDay(24, '2027-03-10'); // a period with nothing but these receipts

type Line = { name: string; total: number; discount?: number; qty?: number };
async function ledger(source: string, debit: number, lines: Line[]) {
  const { db } = makeTestDb();
  const { tx } = await seedMoney(db);
  await setSetting(db, 'payday', 24);
  const sub = (await subcategoryByName(db, 'boodschappen', 'Zuivel & eieren'))!;
  const txId = await tx('2027-03-10', -debit, 'name:shop', { category: 'boodschappen' });
  const [r] = await db.insert(receipts).values({ source, merchant: 'shop', purchasedAt: '2027-03-10T10:00:00.000Z', totalCents: debit, transactionId: txId, status: 'confirmed', createdAt: 't' }).returning({ id: receipts.id });
  await db.update(transactions).set({ receiptId: r.id }).where(eq(transactions.id, txId));
  for (const l of lines) {
    const productId = l.total > 0 ? await upsertProduct(db, l.name, sub, 'l') : null;
    await db.insert(receiptItems).values({ receiptId: r.id, name: l.name, lineTotalCents: l.total, discountCents: l.discount ?? 0, subcategoryId: sub, productId, itemKind: 'snack', quantityNorm: l.qty ?? null, unitNorm: l.qty ? 'l' : null });
  }
  return { db, input: () => loadAnalyticsInputFor(db, [cycle]) };
}

test('an AH line of 3,00 with 0,50 off is 2,50 on every reader', async () => {
  const { db, input } = await ledger('ah', 250, [{ name: 'Melk', total: 300, discount: 50, qty: 2 }]);
  const i = await input();
  expect(i.items.map((l) => l.lineTotalCents)).toEqual([250]);
  expect(ranked(i, 'product', null, 0).map((r) => [r.totalCents, r.avgUnitPriceCents])).toEqual([[250, 125]]);
  // The one figure that is not what was paid: the shop's price of now, compared before the discount (C11, ruling S-4). Its history is.
  expect(productPrices(i, 'Melk').shops.map((s) => [s.latestUnitCents, s.series.map((x) => x.unitCents)])).toEqual([[150, [125]]]);
  expect((await getGroceries(db, cycle, false)).withoutReceipt).toEqual({ cents: 0, pct: 0 });
  expect((await receiptKindTotals(db, cycle)).map((k) => k.totalCents)).toEqual([250]);
  expect((await itemKindTotals(db, cycle.start, cycle.end)).map((k) => k.totalCents)).toEqual([250]);
  expect((await listReceiptItems(db, { from: cycle.start, to: cycle.end, limit: 10 })).map((x) => x.priceCents)).toEqual([250]);
  // The edit sheet saves what it is given back as the line total, so it gets the line as printed.
  const p = await getProduct(db, 'zuivel-eieren', 'melk', false, cycle);
  expect([p.cents, p.latestItem!.priceCents]).toEqual([250, 300]);
});

test('a photo receipt\'s own discount line is not taken off twice', async () => {
  const { db, input } = await ledger('photo', 250, [{ name: 'Melk', total: 300, qty: 1 }, { name: 'Bonus korting', total: -50, discount: 50 }]);
  const i = await input();
  expect(i.items.reduce((a, l) => a + l.lineTotalCents, 0)).toBe(250);
  expect((await receiptKindTotals(db, cycle)).map((k) => k.totalCents)).toEqual([250]);
  expect((await listReceiptItems(db, { from: cycle.start, to: cycle.end, limit: 10 })).map((x) => x.priceCents)).toEqual([300, -50]);
});

test('a fully discounted line gives no price and no product row of 0', async () => {
  const { db, input } = await ledger('ah', 100, [{ name: 'Gratis', total: 200, discount: 200, qty: 1 }, { name: 'Kaas', total: 100 }]);
  const i = await input();
  expect(ranked(i, 'product', null, 0).map((r) => r.label)).toEqual(['Kaas']);
  expect(productPrices(i, 'Gratis')).toMatchObject({ shops: [], cheapest: null });
  expect(spendTree(i, 0)[0].children!.flatMap((c) => c.children ?? []).map((p) => p.label)).toEqual(['Kaas']);
  expect(patterns(i, 'product', 'Gratis', 0).unitPriceNowCents).toBeNull();
  const p = await getProduct(db, 'zuivel-eieren', 'gratis', false, cycle);
  expect(p.cents).toBe(0);
});

test('the SQL rule is paidCents', async () => {
  const lines = [[-100, 40], [-50, 50], [300, 50], [300, 0], [-25, 0], [200, 200], [0, 0]];
  for (const source of ['ah', 'lidl', 'jumbo', 'photo', 'mail']) {
    const { db } = await ledger(source, 100, lines.map(([total, discount], n) => ({ name: `l${n}`, total, discount })));
    const rows = (await db.values<[number]>(sql`select ${paidSql(sql`r.source`, sql`ri.line_total_cents`, sql`ri.discount_cents`)} from receipt_items ri join receipts r on r.id = ri.receipt_id order by ri.id`)) as unknown as [number][];
    expect(rows.map(([c]) => c)).toEqual(lines.map(([total, discount]) => paidCents(checkKindOf(source), total, discount)));
  }
});
