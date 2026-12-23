import { eq } from 'drizzle-orm';
import { makeTestDb } from '@/data/__tests__/testDb';
import { seedMoney } from '@/data/__tests__/moneyFixture';
import { receipts, receiptItems, transactions } from '@/data/schema';
import { cycleForDay } from '@/engine/cycle';
import { resolvePeriod } from '@/engine/period';
import { setSetting } from '../settings';
import { subcategoryByName, upsertProduct } from '../products';
import { analyticsInputForPeriod, getGroceries, getMovers, getSubcategoryExtras, loadAnalyticsInput, loadAnalyticsInputFor } from '../analytics';

const cycle = cycleForDay(24, '2026-09-13');

async function ledger() {
  const { db } = makeTestDb();
  const { tx } = await seedMoney(db);
  await setSetting(db, 'payday', 24);
  const sub = async (name: string) => (await subcategoryByName(db, 'boodschappen', name))!;
  /** A debit (the lines' total unless given) with its linked receipt. */
  const receipt = async (date: string, category: string, lines: [string, number, number | null][], debitCents = lines.reduce((a, l) => a + l[1], 0)) => {
    const txId = await tx(date, -debitCents, `name:${category}-${date}`, { category });
    const [r] = await db.insert(receipts).values({ source: 'mail', merchant: 'shop', purchasedAt: `${date}T10:00:00.000Z`, totalCents: debitCents, transactionId: txId, status: 'confirmed', createdAt: 't' }).returning({ id: receipts.id });
    await db.update(transactions).set({ receiptId: r.id }).where(eq(transactions.id, txId));
    await db.insert(receiptItems).values(lines.map(([name, lineTotalCents, subcategoryId]) => ({ receiptId: r.id, name, lineTotalCents, subcategoryId })));
    return r.id;
  };
  return { db, sub, receipt, tx };
}

async function clothingReceipt() {
  const l = await ledger();
  const nonFood = await l.sub('Non-food');
  const id = await l.receipt('2026-09-10', 'kleding', [['T-shirt', 3000, nonFood], ['Socks', 2000, null]]); // Socks never classified
  const product = await upsertProduct(l.db, 'T-shirt', nonFood, 'pc');
  await l.db.update(receiptItems).set({ productId: product }).where(eq(receiptItems.name, 'T-shirt'));
  return { ...l, id };
}

test('a receipt linked to a clothing debit puts all its lines in clothing, classified or not', async () => {
  const { db } = await clothingReceipt();
  const i = await loadAnalyticsInputFor(db, [cycle]);
  expect(i.items.map((l) => [l.categoryKey, l.subcategoryName, l.lineTotalCents])).toEqual([['kleding', 'Non-food', 3000], ['kleding', 'Other', 2000]]);
});

test('a line of an unlinked receipt that was never classified is left out, a classified one keeps its subcategory category', async () => {
  const { db, id } = await clothingReceipt();
  await db.update(receipts).set({ transactionId: null }).where(eq(receipts.id, id));
  const i = await loadAnalyticsInputFor(db, [cycle]);
  expect(i.items.map((l) => [l.categoryKey, l.lineTotalCents])).toEqual([['boodschappen', 3000]]);
});

test('a custom range is read as [previous range, range] with the range current', async () => {
  const { db } = await clothingReceipt();
  const p = resolvePeriod({ kind: 'range', from: '2026-09-01', to: '2026-09-12' }, { payday: 24, today: '2026-09-13', firstBooking: '2026-07-24' });
  const i = await analyticsInputForPeriod(db, p, { payday: 24 });
  expect(i.cycles.map((c) => [c.start, c.end])).toEqual([['2026-08-20', '2026-08-31'], ['2026-09-01', '2026-09-12']]);
  expect(i.current).toBe(1);
  expect(i.transactions.filter((t) => t.cycleIdx === 1).length).toBeGreaterThan(0);
});

test('a payday period reads its history, as loadAnalyticsInput does', async () => {
  const { db } = await clothingReceipt();
  const p = resolvePeriod({ kind: 'cycle', offset: 0 }, { payday: 24, today: '2026-09-13', firstBooking: '2026-07-24' });
  expect(await analyticsInputForPeriod(db, p, { payday: 24 })).toEqual(await loadAnalyticsInput(db, p.cycle, 24));
});

// Shopping > Products: unclassified lines of a groceries receipt leave "Without receipt" for "Other", cent for cent.
test('groceries: € 55 without a receipt becomes € 40 plus Other € 15', async () => {
  const { db, sub, receipt } = await ledger();
  await receipt('2026-09-10', 'boodschappen', [['Banaan', 600, await sub('Fruit')], ['not yet classified', 1500, null]]);
  const { subcats, withoutReceipt } = await getGroceries(db, cycle, false);
  expect(subcats.map((s) => [s.name, s.cents, s.pct])).toEqual([['Other', 1500, 25], ['Fruit', 600, 10]]);
  expect(withoutReceipt).toEqual({ cents: 4000, pct: 66 });
  expect(subcats.reduce((a, s) => a + s.cents, withoutReceipt.cents)).toBe(6100); // the groceries debits less the refund
});

test('groceries: a discount that is the only unclassified line shows no Other and stays out of "Without receipt"', async () => {
  const { db, sub, receipt } = await ledger();
  await receipt('2026-09-10', 'boodschappen', [['Banaan', 600, await sub('Fruit')], ['bonus', -100, null]], 500);
  const { subcats, withoutReceipt } = await getGroceries(db, cycle, false);
  expect(subcats.map((s) => [s.name, s.cents])).toEqual([['Fruit', 600]]);
  expect(withoutReceipt.cents).toBe(4000); // the debits no receipt covers, not 4000 less the discount
});

test('groceries: a discount smaller than the other unclassified lines nets into Other', async () => {
  const { db, receipt } = await ledger();
  await receipt('2026-09-10', 'boodschappen', [['thing', 1500, null], ['bonus', -300, null]]);
  const { subcats, withoutReceipt } = await getGroceries(db, cycle, false);
  expect(subcats.map((s) => [s.name, s.cents, s.pct])).toEqual([['Other', 1200, 23]]);
  expect(withoutReceipt.cents).toBe(4000);
});

test('rising: Other of groceries and of clothing are two rows, each with its category', async () => {
  const { db, receipt } = await ledger();
  await receipt('2026-09-10', 'boodschappen', [['a', 1500, null]]);
  await receipt('2026-09-11', 'kleding', [['b', 2000, null]]);
  const { up } = await getMovers(db, cycle, false);
  expect(up.map((m) => [m.name, m.category, m.deltaCents])).toEqual([['Other', 'Kleding', 2000], ['Other', 'Boodschappen', 1500]]);
});

test('visits of the groceries "Other" page count groceries receipts only', async () => {
  const { db, receipt } = await ledger();
  await receipt('2026-09-10', 'boodschappen', [['a', 1500, null]]);
  await receipt('2026-09-11', 'kleding', [['b', 2000, null]]);
  expect((await getSubcategoryExtras(db, cycle, 'other', false))!.visits).toBe(1);
});
