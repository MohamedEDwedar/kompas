import { stampOwnerEdit } from '@/data/repos/receipts';
import { mailMessages } from '@/data/schema';
import { freezeClock, klarna, mailWorld, NOW, orderMail, type MailWorld } from '@/test-utils/mailFixture';
import { runRepairs } from '../repairs';
jest.mock('@/integrations/llm/secrets', () => ({ getApiKey: async (id: string) => (id === 'typesafe' ? null : 'sk') }));
freezeClock();

// Before 25 Dec 2026 a cancellation was read as the order once more: its subject and the order it was read as are still there.
const stored = async (t: MailWorld, subject = 'Je bestelling is geannuleerd', receivedAt = '2026-11-02T09:00:00Z') => {
  const [{ id }] = await t.orders();
  await t.db.insert(mailMessages).values({ mailAccountId: (await t.account()).id, messageId: `old-${receivedAt}-${subject}`, sender: 'noreply@shop.nl', subject, receivedAt, classification: 'purchase', processedAt: receivedAt, purchaseId: id });
  return id;
};
const refunded = async (t: MailWorld) => (await t.orders())[0].refunded;

test.each([['paid at once', {}], ['paid later', klarna()]])('%s: the order counts nothing any more, once', async (_name, how) => {
  const t = await mailWorld();
  await t.sync([], [orderMail(how)]);
  await stored(t);
  expect(await runRepairs(t.db, NOW)).toMatchObject({ rekeyed: 1 });
  expect([await refunded(t), await t.owed(), (await t.seen()).shops, await t.instalments()]).toEqual(['2026-11-02', 0, [], []]);
  expect(await runRepairs(t.db, NOW)).toEqual({ receipts: 0, rekeyed: 0 });
});

describe('left as it is', () => {
  test('a part of the order', async () => {
    const t = await mailWorld();
    await t.sync([], [orderMail()]);
    await stored(t, 'Een artikel uit je bestelling is geannuleerd');
    await runRepairs(t.db, NOW);
    expect(await refunded(t)).toBeNull();
  });
  test('an order the bank shows as paid', async () => {
    const t = await mailWorld();
    await t.sync([{ day: '2026-11-01', cents: -10000, named: true }], [orderMail()]);
    await stored(t);
    await runRepairs(t.db, NOW);
    expect(await refunded(t)).toBeNull();
  });
  test('an order the owner edited', async () => {
    const t = await mailWorld();
    await t.sync([], [orderMail()]);
    await stampOwnerEdit(t.db, await stored(t));
    await runRepairs(t.db, NOW);
    expect(await refunded(t)).toBeNull();
  });
  test('an order with a later mail: it went on', async () => {
    const t = await mailWorld();
    await t.sync([], [orderMail()]);
    await stored(t);
    await stored(t, 'Je bestelling is bijgewerkt', '2026-11-03T09:00:00Z');
    await runRepairs(t.db, NOW);
    expect(await refunded(t)).toBeNull();
  });
  test('paid later, without a number that names the order', async () => {
    const t = await mailWorld();
    await t.sync([], [orderMail({ ...klarna(), order_id: null })]);
    await stored(t);
    await runRepairs(t.db, NOW);
    expect([await refunded(t), await t.owed()]).toEqual([null, 10000]);
  });
});
