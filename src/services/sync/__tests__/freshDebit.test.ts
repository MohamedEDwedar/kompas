import { matchReceipt } from '@/match/receipt';
import { freezeClock, mailWorld, orderMail, refundMail } from '@/test-utils/mailFixture';
jest.mock('@/integrations/llm/secrets', () => ({ getApiKey: async (id: string) => (id === 'typesafe' ? null : 'sk') }));
freezeClock();

// A bank row comes in without a key or a name; post-processing names it. An order may not take it before that by its amount alone:
// such a row was taken for one the mail step had renamed (Mollie, Adyen), and never got a shop or a category.
test('an order whose debit comes in with a later sync: the row gets its shop and category, and counts', async () => {
  const t = await mailWorld();
  await t.sync([], [orderMail()]);
  await t.sync([{ day: '2026-11-02', cents: -10000 }], []);
  const [row] = await t.rows();
  expect(row).toMatchObject({ merchantKey: 'name:SHOP', displayName: 'Shop' });
  expect(row.categoryId).not.toBeNull();
  expect((await t.orders())[0].tx).toBe(row.id);
  expect(await t.seen()).toEqual({ shops: [['Shop', 10000]], variable: 10000, budget: 10000, out: 10000 });
});

test('a row left without a name by an earlier version is named at the next sync, and keeps its link', async () => {
  const t = await mailWorld();
  await t.sync([], [orderMail()]);
  const [tx] = await t.bankRows([{ day: '2026-11-02', cents: -10000 }]);
  const { linkReceipt } = require('@/data/repos/receipts') as typeof import('@/data/repos/receipts');
  await linkReceipt(t.db, (await t.orders())[0].id, tx, 0.6);
  await t.sync([], []);
  expect((await t.rows())[0]).toMatchObject({ merchantKey: 'name:SHOP', displayName: 'Shop' });
  expect((await t.orders())[0].tx).toBe(tx);
  expect((await t.seen()).variable).toBe(10000);
});

test('with a store receipt in the same sync, the debit waits for the order the mailbox still has to bring', async () => {
  const t = await mailWorld();
  await t.sync([], [orderMail({ id: 'a', order_id: 'A-1001' })]); // never charged
  const { rematchReceipts } = require('@/services/sync/steps/rematchReceipts') as typeof import('@/services/sync/steps/rematchReceipts');
  const { NOW, mailbox } = require('@/test-utils/mailFixture') as typeof import('@/test-utils/mailFixture');
  const { runMailStep } = require('@/integrations/mail/sync') as typeof import('@/integrations/mail/sync');
  const { postProcessNew } = require('@/services/sync/postProcess') as typeof import('@/services/sync/postProcess');
  const ids = await t.bankRows([{ day: '2026-11-02', cents: -10000 }]);
  await rematchReceipts(t.db, NOW); // the store receipts' step, before the mail step
  await runMailStep(t.db, NOW, { ...mailbox([orderMail({ id: 'b', order_id: 'B-1002', day: '2026-11-02' })]), force: true });
  await postProcessNew(t.db, ids);
  expect((await t.orders()).map((r) => [r.number, r.tx])).toEqual([['A-1001', null], ['B-1002', ids[0]]]);
});

test.each(['', 'atm', 'transfer:own'])('a lone amount never takes a row with the key "%s"', (merchantKey) => {
  const row = { id: 1, bookingDate: '2026-11-02', amountCents: -10000, merchantKey, displayName: null, receiptId: null, counterpartyName: 'Elders', descriptionRaw: 'Elders' };
  expect(matchReceipt({ merchant: 'Shop', purchasedAt: '2026-11-01', totalCents: 10000 }, [row], new Date('2026-11-20T10:00:00Z')).transactionId).toBeNull();
});

test('a payment service\'s new row that does not name the shop takes its name and category from the order', async () => {
  const t = await mailWorld();
  await t.sync([], [orderMail()]);
  await t.sync([{ day: '2026-11-02', cents: -10000, name: 'Adyen N.V.' }], []);
  expect((await t.rows())[0]).toMatchObject({ merchantKey: 'name:SHOP', displayName: 'Shop' });
  expect(await t.seen()).toEqual({ shops: [['Shop', 10000]], variable: 10000, budget: 10000, out: 10000 });
});

test('a payment service\'s row that names the shop links before it has a key', () => {
  const row = { id: 1, bookingDate: '2026-11-02', amountCents: -10000, merchantKey: '', displayName: null, receiptId: null, counterpartyName: 'Mollie Payments B.V.', descriptionRaw: 'MOLLIE 70012345 Shop' };
  expect(matchReceipt({ merchant: 'Shop', purchasedAt: '2026-11-01', totalCents: 10000 }, [row], new Date('2026-11-20T10:00:00Z'))).toMatchObject({ transactionId: 1, confidence: 1 });
});

// The debit, its order and the full refund in one sync, beside € 50 spent elsewhere: the row gets its shop and category as any other, and
// the figures are those of a debit an earlier sync named. Today takes a credit filed under Refund off the variable spend, as Money does
// (P-11). A budget is one category's, like its Money row: the credit stands in Refund, so the purchase stays in Clothing in both.
describe('a full refund in the same sync as its debit', () => {
  test.each([
    ['new, credited under the shop\'s name', false, 'Shop', { shops: [['Elders', 5000]], variable: 5000, budget: 5000, out: 5000 }],
    ['new, credited under Refund', false, 'Shop Retour', { shops: [['Shop', 10000], ['Elders', 5000]], variable: 5000, budget: 15000, out: 5000 }],
    ['named by an earlier sync, credited under the shop\'s name', true, 'Shop', { shops: [['Elders', 5000]], variable: 5000, budget: 5000, out: 5000 }],
    ['named by an earlier sync, credited under Refund', true, 'Shop Retour', { shops: [['Shop', 10000], ['Elders', 5000]], variable: 5000, budget: 15000, out: 5000 }],
  ] as const)('the debit %s', async (_name, named, credit, totals) => {
    const t = await mailWorld();
    await t.sync([{ day: '2026-11-01', cents: -10000, named }, { day: '2026-11-12', cents: 10000, name: credit }, { day: '2026-11-05', cents: -5000, name: 'Elders' }], [orderMail(), refundMail()]);
    expect((await t.orders())[0]).toMatchObject({ refunded: '2026-11-10', tx: 1 });
    expect((await t.rows())[0]).toMatchObject({ refundedAt: '2026-11-10', merchantKey: 'name:SHOP', displayName: 'Shop' });
    expect(await t.seen()).toEqual(totals);
  });
});

test('a part refund in the same sync as its new debit: the row is linked, named and counts', async () => {
  const t = await mailWorld();
  await t.sync([{ day: '2026-11-01', cents: -10000 }, { day: '2026-11-12', cents: 3000 }], [orderMail(), refundMail({ cents: 3000 })]);
  expect((await t.orders())[0]).toMatchObject({ total: 10000, tx: 1 });
  expect(await t.seen()).toEqual({ shops: [['Shop', 7000]], variable: 7000, budget: 7000, out: 7000 });
});

// An earlier version left such a row without a name; the next sync files it.
test('a struck row without a name from an earlier version is named at the next sync', async () => {
  const t = await mailWorld();
  const { transactions } = require('@/data/schema') as typeof import('@/data/schema');
  await t.sync([{ day: '2026-11-01', cents: -10000 }, { day: '2026-11-12', cents: 10000, name: 'Shop Retour' }], [orderMail(), refundMail()]);
  const { eq } = require('drizzle-orm') as typeof import('drizzle-orm');
  await t.db.update(transactions).set({ merchantKey: '', displayName: null, categoryId: null, categorySource: null }).where(eq(transactions.id, 1));
  await t.sync([], [orderMail(), refundMail()]);
  expect((await t.rows())[0]).toMatchObject({ refundedAt: '2026-11-10', merchantKey: 'name:SHOP', displayName: 'Shop' });
  expect((await t.seen()).variable).toBe(0);
});
