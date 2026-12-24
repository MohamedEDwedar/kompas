import { sql } from 'drizzle-orm';
import { makeTestDb } from '@/data/__tests__/testDb';
import { seedMoney } from '@/data/__tests__/moneyFixture';
import { addPurchase } from '@/data/repos/liabilities';
import { receipts } from '@/data/schema';
import { resolvePeriod, THIS_PERIOD, type PeriodSel, type ResolvedPeriod } from '@/engine/period';
import { storeCatalog } from '../queries';
import { shopTotals } from '../shopTotals';

const env = { payday: 24, today: '2026-09-13', firstBooking: '2025-07-01' };

async function setup() {
  const { db } = makeTestDb();
  const money = await seedMoney(db);
  const rows = (sel: PeriodSel = THIS_PERIOD) => shopTotals(db, resolvePeriod(sel, env), env.today);
  return { db, ...money, rows };
}
const names = (rs: { name: string }[]) => rs.map((r) => r.name);
const ah = { category: 'boodschappen', name: 'Albert Heijn' };
type Db = Awaited<ReturnType<typeof setup>>['db'];
const receipt = async (db: Db, o: { merchant: string; date: string; cents: number; txId?: number }) =>
  db.insert(receipts).values({ source: 'photo', merchant: o.merchant, purchasedAt: `${o.date}T12:00:00`, totalCents: o.cents, transactionId: o.txId ?? null, status: 'confirmed', createdAt: 't' });
const order = (db: Db, o: { merchant: string; date: string; cents: number; status: string }) =>
  db.run(sql`insert into purchases (origin, source, merchant, merchant_key, total_cents, purchased_at, status, created_at) values ('own', 'mail', ${o.merchant}, ${`name:${o.merchant.toUpperCase()}`}, ${o.cents}, ${o.date}, ${o.status}, 't')`);

test('a shop with its spend this period and in the same days of the previous one, and no other payee', async () => {
  const { rows } = await setup();
  // Rent, salary, the savings transfer (iban:NL00SAVE…) and the own-account transfer (name:eigen) are not shops.
  expect(await rows()).toEqual([
    { key: 'name:ah', name: 'Albert Heijn', categoryKey: 'boodschappen', cents: 4000, beforeCents: 3000, deltaCents: 1000 },
    { key: 'name:cafe', name: 'Cafe Zon', categoryKey: 'uiteten', cents: 3000, beforeCents: 0, deltaCents: 3000 },
  ]);
});

test('closed period compares with the whole previous period', async () => {
  const { rows } = await setup();
  expect((await rows({ kind: 'cycle', offset: -1 })).find((r) => r.name === 'Albert Heijn')).toMatchObject({ cents: 12000, beforeCents: 0 });
});

test('a period 14 months back does not depend on the 12-month window', async () => {
  const { rows, tx } = await setup();
  await tx('2025-07-10', -700, 'name:ah', ah); // 24 Jun – 23 Jul 2025
  await tx('2025-06-10', -200, 'name:ah', ah); // 24 May – 23 Jun 2025
  await tx('2025-07-11', -900, 'name:cafe', { category: 'uiteten', name: 'Cafe Zon' });
  const r = await rows({ kind: 'cycle', offset: -14 });
  expect(r.map((x) => [x.name, x.cents, x.beforeCents])).toEqual([['Cafe Zon', 900, 0], ['Albert Heijn', 700, 200]]);
});

test('a custom range across the 12-month limit, with documents on both sides of it', async () => {
  const { db, rows, tx } = await setup();
  // The 12-month window starts on 2025-10-01.
  await receipt(db, { merchant: 'Albert Heijn', date: '2025-09-20', cents: 700, txId: await tx('2025-09-20', -700, 'name:ah', ah) });
  await tx('2025-10-05', -300, 'name:ah', ah);
  await tx('2025-09-05', -200, 'name:ah', ah);
  const r = await rows({ kind: 'range', from: '2025-09-15', to: '2025-10-14' }); // compare: 16 Aug – 14 Sep 2025
  expect(r).toMatchObject([{ name: 'Albert Heijn', cents: 1000, beforeCents: 200 }]);
});

test('a purchase counts once in each window it falls in: windows that touch, and windows that overlap', async () => {
  const { db, tx } = await setup();
  await receipt(db, { merchant: 'Albert Heijn', date: '2026-10-05', cents: 500, txId: await tx('2026-10-05', -500, 'name:ah', ah) }); // with a document
  await tx('2026-10-06', -100, 'name:ah', ah); // bank only
  const p = resolvePeriod(THIS_PERIOD, env);
  const w = (start: string, end: string) => ({ start, end, days: 0 });
  const at = async (window: ResolvedPeriod['window'], compare: ResolvedPeriod['compare']) => (await shopTotals(db, { ...p, window, compare }, '2026-10-31'))[0];
  expect(await at(w('2026-10-06', '2026-10-10'), w('2026-10-01', '2026-10-05'))).toMatchObject({ cents: 100, beforeCents: 500 });
  expect(await at(w('2026-10-05', '2026-10-10'), w('2026-10-01', '2026-10-06'))).toMatchObject({ cents: 600, beforeCents: 600 });
});

test('refunds lower a shop, below zero too, and the list stays biggest first', async () => {
  const { rows, tx } = await setup();
  await tx('2026-08-25', 9000, 'name:ah', ah); // more back than the 4000 net spent
  expect((await rows()).map((r) => [r.name, r.cents, r.beforeCents, r.deltaCents])).toEqual([
    ['Cafe Zon', 3000, 0, 3000],
    ['Albert Heijn', -5000, 3000, -8000],
  ]);
});

test('a shop bought from only in the compare window is listed with 0; one outside both windows is not', async () => {
  const { rows, tx } = await setup();
  await tx('2026-08-01', -800, 'name:lidl', { category: 'boodschappen', name: 'Lidl' });
  await tx('2026-08-20', -800, 'name:jumbo', { category: 'boodschappen', name: 'Jumbo' }); // after the compare window
  const r = await rows();
  expect(names(r)).toEqual(['Albert Heijn', 'Cafe Zon', 'Lidl']);
  expect(r[2]).toMatchObject({ cents: 0, beforeCents: 800, deltaCents: -800 });
});

test('cancelled and refunded orders count as on the Shops screen: not at all without a bank row', async () => {
  const { db, rows } = await setup();
  await order(db, { merchant: 'Coolblue', date: '2026-09-01', cents: 2500, status: 'pending' });
  await order(db, { merchant: 'Zalando', date: '2026-09-01', cents: 2500, status: 'refunded' });
  await order(db, { merchant: 'Wehkamp', date: '2026-09-01', cents: 2500, status: 'dismissed' });
  expect(names(await rows())).toEqual(['Albert Heijn', 'Cafe Zon', 'Coolblue']);
});

test('a linked receipt counts on the bank row’s booking date, an unlinked one on its own date', async () => {
  const { db, rows, tx } = await setup();
  await receipt(db, { merchant: 'Lidl', date: '2026-08-23', cents: 600, txId: await tx('2026-08-24', -600, 'name:lidl', { category: 'boodschappen', name: 'Lidl' }) });
  await receipt(db, { merchant: 'Jumbo', date: '2026-08-23', cents: 650 });
  const r = await rows({ kind: 'range', from: '2026-08-24', to: '2026-09-13' });
  expect(r.find((x) => x.name === 'Lidl')).toMatchObject({ cents: 600, beforeCents: 0 });
  expect(r.find((x) => x.name === 'Jumbo')).toMatchObject({ cents: 0, beforeCents: 650 }); // no bank row: its own date, in the compare window
});

test('a payee the Shops screen leaves out is left out here', async () => {
  const { db, rows, tx } = await setup();
  await tx('2026-09-01', -4000, 'iban:NL00PERS0000000003', { category: 'overig', name: 'J. Jansen' }); // a transfer to a person
  await tx('2026-09-01', -1500, 'name:TIKKIE JANSEN', { category: 'overig' }); // a payment request
  expect(names(await rows())).toEqual(['Albert Heijn', 'Cafe Zon']);
  const catalog = await storeCatalog(db, { cycle: { start: '2026-08-24', end: '2026-09-23' }, today: env.today });
  expect(catalog.every((c) => c.compareCents === 0)).toBe(true); // no compare window asked
});

test('a pay-later order counts once: in full at its shop, and its provider is no shop', async () => {
  const { db, rows, tx, cat } = await setup();
  await addPurchase(db, { provider: 'klarna', merchant: 'bol.com', amountCents: 10300, plan: 'in_3', categoryId: cat.kleding, firstDue: '2026-09-11', date: '2026-09-11' });
  await tx('2026-09-11', -3433, 'name:KLARNA', { category: 'openstaand', name: 'Klarna' });
  expect((await rows()).map((r) => [r.name, r.cents])).toEqual([['bol.com', 10300], ['Albert Heijn', 4000], ['Cafe Zon', 3000]]);
});

test('a refunded order the bank never charged cost nothing; one it did charge keeps its bank rows', async () => {
  const { db, rows, tx } = await setup();
  const mail = async (o: { merchant: string; cents: number; txId?: number; refundedAt?: string }) =>
    db.insert(receipts).values({ source: 'mail', merchant: o.merchant, purchasedAt: '2026-09-09', totalCents: o.cents, transactionId: o.txId ?? null, refundedAt: o.refundedAt ?? null, status: 'confirmed', createdAt: 't' });
  await mail({ merchant: 'Zalando', cents: 6000, refundedAt: '2026-09-11' });
  await mail({ merchant: 'Coolblue', cents: 5000 }); // waits for its debit
  await mail({ merchant: 'Wehkamp', cents: 4500, refundedAt: '2026-09-11', txId: await tx('2026-09-09', -4500, 'name:WEHKAMP', { category: 'kleding', name: 'Wehkamp' }) });
  expect((await rows()).map((r) => [r.name, r.cents])).toEqual([['Coolblue', 5000], ['Wehkamp', 4500], ['Albert Heijn', 4000], ['Cafe Zon', 3000]]);
});
