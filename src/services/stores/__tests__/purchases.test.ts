import { insertMailReceipt, linkReceipt } from '@/data/repos/receipts';
import { rematchReceipts } from '@/services/sync/steps/rematchReceipts';
import { NOW, storeDb } from '@/test-utils/storeFixture';
import { buildLedgers, storePurchases, unlinkedTotals } from '../purchases';
import { ensurePurchaseForTransaction } from '@/data/repos/purchases';

// Winkels Task 4 (stores spec §2.3): one purchase, counted once. The bank row is the anchor; a receipt, mail order
// or pay-later purchase linked to it adds its source and lines, never its amount.
const ALL = { from: '2026-01-01', to: '2026-12-31' };
const mailOrder = (merchant: string, date: string, cents: number, order: string, items = 0) => ({
  merchant, orderId: order, purchasedAt: date, totalCents: cents, paymentMethod: 'ideal', messageRef: `gmail_api:1:${order}`, rawJson: '{}',
  items: Array.from({ length: items }, (_, i) => ({ name: `line ${i}`, qty: 1, lineTotalCents: 100 })),
});

test('bank + app receipt + mail receipt at one store is one purchase with three sources and the bank amount', async () => {
  const { db, bank, receipt } = await storeDb();
  const tx = await bank('name:ALBERT HEIJN', '2026-09-12', -6742);
  const rid = await receipt('Albert Heijn', '2026-09-12', 6742, { source: 'ah', lines: 8, tx });
  const mid = (await insertMailReceipt(db, mailOrder('Albert Heijn', '2026-09-12', 6742, 'AH1', 3), NOW))!.id;
  await linkReceipt(db, mid, tx, 1);
  expect(await storePurchases(db, 'name:ALBERT HEIJN', ALL)).toEqual([
    { id: `tx:${tx}`, date: '2026-09-12', cents: 6742, sources: ['bank', 'app', 'mail'], lineCount: 8, status: 'charged', open: { kind: 'transaction', id: tx }, docs: { receipts: [rid, mid], purchases: [] }, receipts: [{ source: 'ah', merchant: 'Albert Heijn', manual: false }, { source: 'mail', merchant: 'Albert Heijn', manual: false }] },
  ]);
});

test('an unlinked photo receipt is pending; so is a mail order still waiting for its debit', async () => {
  const { db, receipt } = await storeDb();
  const rid = await receipt('Bakkerij Van Dijk', '2026-09-18', 420, { lines: 2 });
  expect(await storePurchases(db, 'name:BAKKERIJ VAN DIJK', ALL)).toEqual([
    { id: `receipt:${rid}`, date: '2026-09-18', cents: 420, sources: ['photo'], lineCount: 2, status: 'pending', open: { kind: 'receipt', id: rid }, docs: { receipts: [rid], purchases: [] }, receipts: [{ source: 'photo', merchant: expect.any(String), manual: true }] },
  ]);
  const mid = (await insertMailReceipt(db, mailOrder('bol.com', '2026-09-17', 2999, 'B7', 1), NOW))!.id;
  expect(await storePurchases(db, 'name:BOL.COM', ALL)).toEqual([
    { id: `receipt:${mid}`, date: '2026-09-17', cents: 2999, sources: ['mail'], lineCount: 1, status: 'pending', open: { kind: 'receipt', id: mid }, docs: { receipts: [mid], purchases: [] }, receipts: [{ source: 'mail', merchant: 'bol.com', manual: false }] },
  ]);
});

test('a positive bank amount at a store is refunded, with negative cents', async () => {
  const { db, bank } = await storeDb();
  await bank('name:ZALANDO', '2026-09-02', -8995);
  const back = await bank('name:ZALANDO', '2026-09-10', 8995);
  const list = await storePurchases(db, 'name:ZALANDO', ALL);
  expect(list.map((p) => [p.status, p.cents])).toEqual([['refunded', -8995], ['charged', 8995]]);
  expect(list[0].open).toEqual({ kind: 'transaction', id: back });
  expect(list.reduce((a, p) => a + p.cents, 0)).toBe(0);
});

test('a receipt whose bank row no longer resolves is shown as pending', async () => {
  const { db, receipt } = await storeDb();
  const { sql } = require('drizzle-orm');
  const id = await receipt('Kruidvat', '2026-09-15', 1299);
  await db.run(sql`PRAGMA foreign_keys = OFF`); // a row deleted around the foreign key (spec §4)
  await db.run(sql`UPDATE receipts SET transaction_id = 9999 WHERE id = ${id}`);
  expect((await storePurchases(db, 'name:KRUIDVAT', ALL)).map((p) => [p.status, p.cents, p.open.kind])).toEqual([['pending', 1299, 'receipt']]);
});

// Review Focus 1: an online payment through Mollie lands under the shop from the mail, not under "Mollie".
test('a Mollie bank row linked to a bol.com mail order appears under bol.com, not Mollie', async () => {
  const { db, bank } = await storeDb();
  const mollie = await bank('name:MOLLIE PAYMENTS B.V.', '2026-09-12', -10300, { counterpartyName: 'Mollie Payments B.V.', descriptionRaw: 'MOLLIE 1027443188 bol.com', displayName: 'Mollie Payments B.V.' });
  await insertMailReceipt(db, mailOrder('bol.com', '2026-09-11', 10300, '1027443188', 2), NOW);
  await rematchReceipts(db, NOW);
  expect((await storePurchases(db, 'name:BOL.COM', ALL)).map((p) => [p.id, p.cents, p.sources, p.status])).toEqual([[`tx:${mollie}`, 10300, ['bank', 'mail'], 'charged']]);
  expect(await storePurchases(db, 'name:MOLLIE PAYMENTS B.V.', ALL)).toEqual([]);
});

test('a Mollie row that kept its own key still counts under the shop its linked order names', async () => {
  const { db, bank } = await storeDb();
  const mollie = await bank('name:MOLLIE PAYMENTS B.V.', '2026-09-12', -10300, { counterpartyName: 'Mollie Payments B.V.', descriptionRaw: 'MOLLIE 1027443188 bol.com', displayName: 'Mollie Payments B.V.' });
  const mid = (await insertMailReceipt(db, mailOrder('bol.com', '2026-09-11', 10300, '1027443188'), NOW))!.id;
  await linkReceipt(db, mid, mollie, 1); // linked but not renamed: the ledger still counts it under the shop its receipt names
  expect((await storePurchases(db, 'name:BOL.COM', ALL)).map((p) => [p.id, p.cents, p.sources])).toEqual([[`tx:${mollie}`, 10300, ['bank', 'mail']]]);
  expect(await storePurchases(db, 'name:MOLLIE PAYMENTS B.V.', ALL)).toEqual([]);
});

test('a pay-later purchase counts once, when bought, with its bnpl and mail sources', async () => {
  const { db } = await storeDb();
  const { liabilitySources } = require('@/integrations/liabilities/registry');
  const e = { kind: 'purchase', merchant: 'Zalando', order_id: 'Z1', purchased_at: '2026-09-05', total_cents: 10300, currency: 'EUR', payment_method: 'klarna', items: [], bnpl: { plan: 'pay_in_3', instalments: [] }, subscription: null, refund_of_order_id: null, confidence: 0.9 };
  const rid = (await insertMailReceipt(db, mailOrder('Zalando', '2026-09-05', 10300, 'Z1'), NOW))!.id;
  await liabilitySources.forPaymentMethod('klarna').onMailPurchase(db, rid, e, NOW);
  const list = await storePurchases(db, 'name:ZALANDO', ALL);
  expect(list.map((p) => [p.cents, p.sources, p.status, p.open.kind])).toEqual([[10300, ['mail', 'bnpl'], 'charged', 'receipt']]);
});

test('aliases join keys: purchases of every key of the store, in the date range, newest first', async () => {
  const { db, bank } = await storeDb();
  const { setAlias } = require('@/data/repos/stores');
  await bank('name:AH TO GO', '2026-09-01', -500);
  await bank('name:ALBERT HEIJN', '2026-09-03', -1500);
  await bank('name:ALBERT HEIJN', '2025-01-03', -999);
  await setAlias(db, 'name:AH TO GO', 'name:ALBERT HEIJN', 'link', null, NOW);
  expect((await storePurchases(db, 'name:AH TO GO', { from: '2026-01-01', to: '2026-12-31' })).map((p) => [p.date, p.cents])).toEqual([['2026-09-03', 1500], ['2026-09-01', 500]]);
});

// Clarity C8: what a shared debit hangs on (ensurePurchaseForTransaction) is no document: a shop's page and the list are the same before and after it was shared.
test('a debit that is shared is listed as before, and its shop has the same totals', async () => {
  const { db, bank } = await storeDb();
  const tx = await bank('name:ALBERT HEIJN', '2026-09-12', -6742);
  await bank('name:ALBERT HEIJN', '2026-09-10', -1200);
  const cycle = { start: '2026-08-24', end: '2026-09-23' }, year = ALL;
  const read = async () => ({ page: await storePurchases(db, 'name:ALBERT HEIJN', ALL), totals: await unlinkedTotals(db, { cycle, year }), ledgers: [...(await buildLedgers(db)).keys()] });
  const before = await read();
  expect(before.totals.map((t) => [t.key, t.cycleCents])).toEqual([['name:ALBERT HEIJN', 7942]]);
  await ensurePurchaseForTransaction(db, tx, NOW);
  expect(await read()).toEqual(before);
});
