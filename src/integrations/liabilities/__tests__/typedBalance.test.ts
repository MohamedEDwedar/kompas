import { categoryIdByKey } from '@/data/repos/categories';
import { listLiabilities, setBalance } from '@/data/repos/liabilities';
import { upsertRule } from '@/data/repos/rules';
import { liabilities, settings } from '@/data/schema';
import { CATEGORY_KEY } from '@/lib/categoryKeys';
import { resetArea } from '@/services/reset';
import { freezeClock, klarna, mailWorld, NOW, orderMail, refundMail } from '@/test-utils/mailFixture';
import { like } from 'drizzle-orm';
jest.mock('@/integrations/llm/secrets', () => ({ getApiKey: async (id: string) => (id === 'typesafe' ? null : 'sk') }));
freezeClock(); // 20 Nov 2026

// € 100 at Shop, paid later, and what the owner read at the provider: € 200 is owed in all.
const order = (o: Record<string, unknown> = {}) => orderMail({ ...klarna(), ...o }); // 1 Nov
async function typedAt(at: string, mails = [order()], rows: { day: string; cents: number; name: string }[] = []) {
  const t = await mailWorld();
  await upsertRule(t.db, { merchantKey: 'name:KLARNA', displayName: 'Klarna', categoryId: (await categoryIdByKey(t.db, CATEGORY_KEY.outstanding))!, confidence: 1, source: 'seed' });
  await t.sync(rows, mails);
  jest.setSystemTime(new Date(at));
  await setBalance(t.db, (await listLiabilities(t.db, NOW))[0].id, 20000, null, null);
  jest.setSystemTime(NOW);
  return t;
}
const TYPED = '2026-11-05T12:00:00Z'; // before the refund of 10 Nov

test.each([[10000, 10000], [3000, 17000]])('a refund of %s cents after the balance was typed leaves %s', async (cents, left) => {
  const t = await typedAt(TYPED);
  await t.sync([], [order(), refundMail({ cents })]);
  expect(await t.owed()).toBe(left);
  expect((await listLiabilities(t.db, NOW))[0].balanceSource).toBe('owner');
});

test('typed by an earlier version, which did not keep when', async () => {
  const t = await typedAt(TYPED);
  await t.db.delete(settings).where(like(settings.key, 'liability.%'));
  expect((await t.db.select().from(liabilities))[0].updatedAt).toBe('2026-11-05T12:00:00.000Z');
  await t.sync([], [order(), refundMail()]);
  expect(await t.owed()).toBe(10000);
});

test('the refund read again after "Reset mail" is not taken off twice', async () => {
  const t = await typedAt(TYPED);
  const mails = [order(), refundMail()];
  await t.sync([], mails);
  await resetArea(t.db, 'mail');
  await t.connectMail();
  await t.sync([], mails);
  expect(await t.owed()).toBe(10000);
});

// The mail of 7 Nov names no order day, so it dates the receipt; the order was placed on 1 Nov, and was in the balance typed on 5 Nov.
test('an order dated by a later mail was in the balance all the same', async () => {
  const other = order({ id: 'other', order_id: 'C-1003', merchant: 'Elders' });
  const t = await typedAt(TYPED, [other]);
  await t.sync([], [other, order(), orderMail({ id: 'later', at: '2026-11-07T09:00:00Z', purchased_at: null, payment_method: 'unknown' }), refundMail()]);
  expect(await t.owed()).toBe(10000);
});

describe('left as typed', () => {
  test('an order placed later: it never raised the balance', async () => {
    const t = await typedAt(TYPED);
    const later = order({ id: 'later', order_id: 'B-1002', day: '2026-11-07' });
    await t.sync([], [order(), later, refundMail({ number: 'B-1002' })]);
    expect(await t.owed()).toBe(20000);
  });
  test('an order that was paid already', async () => {
    const paid = order({ day: '2026-10-01' });
    const t = await typedAt(TYPED, [paid], [{ day: '2026-10-31', cents: -10000, name: 'Klarna' }]);
    await t.sync([], [paid, refundMail()]);
    expect(await t.owed()).toBe(20000);
  });
  test('a refund that was there when the balance was typed', async () => {
    const t = await typedAt('2026-11-12T12:00:00Z');
    await t.sync([], [order(), refundMail()]);
    expect(await t.owed()).toBe(20000);
  });
});
