import { categoryIdByKey } from '@/data/repos/categories';
import { deleteLiability, listLiabilities, setBalance } from '@/data/repos/liabilities';
import { loadDue } from '@/data/repos/payments';
import { upsertRule } from '@/data/repos/rules';
import { accounts } from '@/data/schema';
import { CATEGORY_KEY } from '@/lib/categoryKeys';
import { freezeClock, klarna, mailWorld, NOW, orderMail, refundMail, type TestMail } from '@/test-utils/mailFixture';
jest.mock('@/integrations/llm/secrets', () => ({ getApiKey: async (id: string) => (id === 'typesafe' ? null : 'sk') }));
freezeClock(); // 20 Nov 2026

// Clarity C6 on the known problems of 25 Dec 2026: which order a payment paid is worked out once (liabilityLedger.ts), and every figure of what
// is still owed follows it: Outstanding, the parts Due lists, the late ones that come off "Left after", and the instalments in Left to spend.
const BALANCE = 100000;
async function world() {
  const t = await mailWorld();
  await upsertRule(t.db, { merchantKey: 'name:KLARNA', displayName: 'Klarna', categoryId: (await categoryIdByKey(t.db, CATEGORY_KEY.outstanding))!, confidence: 1, source: 'seed' });
  await t.db.update(accounts).set({ balanceCents: BALANCE });
  /** `owed`: Outstanding. `late`: parts past their day and still open. `due`: the parts Due lists. `spend`: those in Left to spend, from November on. `left`: the last row's "Left after". */
  const seen = async () => {
    const { items, openCents } = await loadDue(t.db, NOW);
    return { owed: await t.owed(), late: openCents, due: items.map((d) => [d.day, d.amountCents]), spend: await t.instalments(), left: items.at(-1)?.leftAfterCents ?? null };
  };
  return { ...t, seen };
}
const paid = (day: string, cents: number) => ({ day, cents: -cents, name: 'Klarna' });
/** € 100 at Shop on 1 Oct, due 31 Oct: late now. € 50 at Elders on 1 Nov, due 1 Dec. */
const late = (o: Record<string, unknown> = {}) => orderMail({ ...klarna(), id: 'a', order_id: 'A-1001', day: '2026-10-01', ...o });
const coming = (o: Record<string, unknown> = {}) => orderMail({ ...klarna(), id: 'b', order_id: 'B-1002', merchant: 'Elders', total_cents: 5000, ...o });
const refund = (o: Record<string, unknown> = {}) => refundMail({ number: 'A-1001', ...o });
const ELDERS = [['2026-12-01', 5000]];

test('nothing paid: the late part comes off what is left, the other one is listed', async () => {
  const t = await world();
  await t.sync([], [late(), coming()]);
  expect(await t.seen()).toEqual({ owed: 15000, late: 10000, due: ELDERS, spend: ELDERS, left: BALANCE - 15000 });
});

test('a payment before the first order Kompas knows pays none of them', async () => {
  const t = await world();
  await t.sync([paid('2026-09-15', 10000)], [late(), coming()]);
  expect(await t.seen()).toEqual({ owed: 15000, late: 10000, due: ELDERS, spend: ELDERS, left: BALANCE - 15000 });
});

test('an order paid and then refunded: its money pays no other order', async () => {
  const t = await world();
  await t.sync([paid('2026-10-31', 10000)], [late(), coming(), refund()]);
  expect(await t.seen()).toEqual({ owed: 5000, late: 0, due: ELDERS, spend: ELDERS, left: BALANCE - 5000 });
});

test('an order paid later that is cancelled stays owed until its refund comes', async () => {
  const t = await world();
  const cancel: TestMail = { ...coming({ id: 'cancel', at: '2026-11-02T09:00:00Z' }), subject: 'Je bestelling is geannuleerd' };
  const mails = [coming(), cancel];
  await t.sync([], mails);
  expect(await t.seen()).toEqual({ owed: 5000, late: 0, due: ELDERS, spend: ELDERS, left: BALANCE - 5000 });
  await t.sync([], [...mails, refund({ number: 'B-1002', merchant: 'Elders', cents: 5000 })]);
  expect(await t.seen()).toEqual({ owed: 0, late: 0, due: [], spend: [], left: null });
});

describe('a balance the owner typed on 5 Nov: € 150, the two orders', () => {
  async function typed(...after: TestMail[]) {
    const t = await world();
    const mails = [late(), coming()];
    await t.sync([], mails);
    jest.setSystemTime(new Date('2026-11-05T12:00:00Z'));
    await setBalance(t.db, (await listLiabilities(t.db, NOW))[0].id, 15000, null, null);
    jest.setSystemTime(NOW);
    if (after.length) await t.sync([], [...mails, ...after]);
    return t;
  }
  test('as typed', async () => {
    expect(await (await typed()).seen()).toEqual({ owed: 15000, late: 10000, due: ELDERS, spend: ELDERS, left: BALANCE - 15000 });
  });
  test('the late order refunded in full on 10 Nov', async () => {
    expect(await (await typed(refund())).seen()).toEqual({ owed: 5000, late: 0, due: ELDERS, spend: ELDERS, left: BALANCE - 5000 });
  });
  test('part of it refunded', async () => {
    expect(await (await typed(refund({ cents: 3000 }))).seen()).toEqual({ owed: 12000, late: 7000, due: ELDERS, spend: ELDERS, left: BALANCE - 12000 });
  });
});

test('two of three parts paid, the second one early: the last is open, everywhere', async () => {
  const t = await world();
  await t.sync([paid('2026-10-20', 3334), paid('2026-11-16', 3333)], [late({ ...klarna('pay_in_3'), day: '2026-10-20' })]); // 20 Oct, 19 Nov, 19 Dec
  expect(await t.seen()).toMatchObject({ owed: 3333, late: 0, due: [['2026-12-19', 3333]], left: BALANCE - 3333 });
});

// Clarity C6, Task 12b point 5: without the provider its instalments are counted nowhere, so the order counts on the day it was bought. Once.
test('a provider the owner deleted: its order is spent on the day it was bought, and no instalment is due', async () => {
  const t = await mailWorld();
  await t.sync([], [coming()]);
  expect([(await t.seen()).variable, await t.instalments()]).toEqual([0, ELDERS]);
  await deleteLiability(t.db, (await listLiabilities(t.db, NOW))[0].id);
  expect([(await t.seen()).variable, await t.instalments(), await t.owed()]).toEqual([5000, [], 0]);
});
