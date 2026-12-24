import { FIRST_READ_DAYS } from '../sync';
import { HORIZON_DAYS } from '@/services/sync/steps/rematchReceipts';
import { MATCH_WINDOW_DAYS } from '@/match/receipt';
import { freezeClock, mailWorld, orderMail, refundMail } from '@/test-utils/mailFixture';
jest.mock('@/integrations/llm/secrets', () => ({ getApiKey: async (id: string) => (id === 'typesafe' ? null : 'sk') }));
freezeClock();

const SEPTEMBER = ['2026-09-01', '2026-09-30'] as const;

// A first connect reads 90 days of mail; the orders in it are tried against their debits as far back.
test('an order of 71 days old is linked on a first connect, and its shop counts it once', async () => {
  const t = await mailWorld();
  await t.sync([{ day: '2026-09-11', cents: -10000, named: true }], [orderMail({ day: '2026-09-10' })]);
  expect((await t.orders())[0].tx).toBe(1);
  expect(await t.seen(...SEPTEMBER)).toEqual({ shops: [['Shop', 10000]], variable: 10000, budget: 10000, out: 10000 });
});

test('with a partial refund in the same read', async () => {
  const t = await mailWorld();
  await t.sync([{ day: '2026-09-11', cents: -10000, named: true }, { day: '2026-09-26', cents: 3000, named: true }], [orderMail({ day: '2026-09-10' }), refundMail({ day: '2026-09-25', cents: 3000 })]);
  expect((await t.orders())[0]).toMatchObject({ tx: 1, total: 10000 });
  expect((await t.seen(...SEPTEMBER)).shops).toEqual([['Shop', 7000]]);
});

test('the oldest order a first connect reads is inside the reach of the matcher', () => {
  expect(HORIZON_DAYS).toBeGreaterThanOrEqual(FIRST_READ_DAYS + MATCH_WINDOW_DAYS);
});

test('the mailbox first, the bank months later with its older rows: every order is tried', async () => {
  const t = await mailWorld({ bank: false });
  await t.sync([], [orderMail({ day: '2026-09-10' })]);
  // The order is 150 days old by the time a bank is connected.
  const { sql } = require('drizzle-orm') as typeof import('drizzle-orm');
  await t.db.run(sql`update receipts set purchased_at = '2026-06-23'`);
  await t.connectBank();
  await t.sync([{ day: '2026-06-24', cents: -10000 }, { day: '2026-11-18', cents: -500, name: 'Elders' }], []);
  expect((await t.orders())[0].tx).toBe(1);
  expect((await t.seen('2026-06-01', '2026-06-30')).shops).toEqual([['Shop', 10000]]);
});
