import { and, eq, gte, isNull, lte, sql } from 'drizzle-orm';
import { makeTestDb } from '@/data/__tests__/testDb';
import { commitments, categories, incomeSources, liabilities, liabilityPurchases, merchantAliases, purchases, receipts, shareMembers, shareSettlements, shareSplits, transactions } from '@/data/schema';
import { CATEGORY_KEY } from '@/lib/categoryKeys';
import { addDays, amsterdamDay } from '@/lib/dateMath';
import { leaveHousehold } from '@/sharing/household';
import { randomHex } from '@/sharing/repo';
import { loadBalance } from '@/sharing/settle';
import { bankRow, moneyBack, NOW, on, receiptToShare, seedPhone, sharePurchase, syncAll, syncBoth, threePhones, twoPhones, type Phone } from '@/sharing/testHelpers';
import type { ResolvedPeriod } from '@/engine/period';
import { cycleFor } from '@/engine/cycle';
import { loadCycleInputs, VARIABLE_SPEND } from '../engineInputs';
import { moneyTotals } from '../money';
import { parseShareDeltas, shareDeltas, shareDeltasJson, type ShareDelta } from '../myShare';
import { ensurePurchaseForTransaction, getPurchaseByTransaction } from '../purchases';
import { setSetting } from '../settings';
import { listSplits, recordSettlement, refundSplit, removeSplit, setSplit } from '../split';

jest.mock('@/integrations/secrets/registry', () => { const m = (() => ({
  getSecret: async (k: string) => require('@/sharing/testHelpers').phoneStore().get(k) ?? null,
  setSecret: async (k: string, v: string) => { require('@/sharing/testHelpers').phoneStore().set(k, v); },
  deleteSecret: async (k: string) => { require('@/sharing/testHelpers').phoneStore().delete(k); },
}))(); return { secretStore: () => ({ get: m.getSecret, set: m.setSecret, delete: m.deleteSecret }) }; });

// The reader asks the clock whether a refund's credit is still waited for: the cases are over by then, unless a test says otherwise.
const OVER = new Date('2026-12-31T10:00:00Z');
beforeEach(() => { jest.useFakeTimers({ now: OVER, doNotFake: ['hrtime', 'nextTick', 'performance', 'queueMicrotask', 'requestAnimationFrame', 'cancelAnimationFrame', 'requestIdleCallback', 'cancelIdleCallback', 'setImmediate', 'clearImmediate', 'setInterval', 'clearInterval', 'setTimeout', 'clearTimeout'] }); });
afterEach(() => { jest.useRealTimers(); });

// Clarity C8, Task 1. "Me" is a (Sam), b is Sara. The numbers of the cases are those of the stage's amendments, part 0.3.
const FROM = '2026-10-01', TO = '2026-12-31';
const { groceries, clothing, other, transfer, refund, income, outstanding, housing, household, taxes } = CATEGORY_KEY;
type Two = Awaited<ReturnType<typeof twoPhones>>;

const deltas = (p: Phone, from = FROM, to = TO): Promise<ShareDelta[]> => on(p, () => shareDeltas(p.db, from, to));
/**
 * What counts for the owner of this phone: every row of a category that is spending (a fixed one too; a payment to a pay-later provider is none, the
 * order counted) and of Refund, with the corrections of those rows. An order paid later counts on its own day, as in a budget.
 */
async function counts(p: Phone, from = FROM, to = TO): Promise<number> {
  const spending = new Set((await p.db.select().from(categories)).filter((k) => ((k.kind === 'variable' || k.kind === 'fixed') && k.key !== outstanding) || k.key === refund).map((k) => k.key));
  const rows = await p.db.select({ cents: transactions.amountCents, key: categories.key }).from(transactions).innerJoin(categories, eq(categories.id, transactions.categoryId))
    .where(and(isNull(transactions.incomeSourceId), gte(transactions.bookingDate, from), lte(transactions.bookingDate, to)));
  const more = (await deltas(p, from, to)).filter((d) => (d.categoryKey ? spending.has(d.categoryKey) : d.transactionId == null) && !d.income);
  return rows.reduce((a, r) => (spending.has(r.key) ? a - r.cents : a), 0) + more.reduce((a, d) => a + d.cents, 0);
}
/** The part of it that is Left to spend's variable spend, by the reader's own condition. */
async function variableSpend(p: Phone, from = FROM, to = TO): Promise<number> {
  const [[bank]] = (await p.db.values<[number]>(sql`select coalesce(-sum(t.amount_cents), 0) from transactions t join categories k on k.id = t.category_id
    where t.booking_date >= ${from} and t.booking_date <= ${to} and ${VARIABLE_SPEND}`)) as unknown as [number][];
  return Number(bank) + (await deltas(p, from, to)).filter((d) => (d.variable || (d.categoryKey === refund && !d.income)) && d.commitmentId == null && !d.payLater).reduce((a, d) => a + d.cents, 0);
}
/** What this phone says the other one owes (below zero: what I owe). */
const owed = async (p: Phone, now = NOW): Promise<number> => (await on(p, () => loadBalance(p.db, now)))!.rows[0]?.cents ?? 0;
const sync = (t: Two, now = NOW) => syncBoth(t.a, t.b, t.carrier, now);

/** `from` paid `to`: a credit there, which that phone records and links, and a debit here, linked too. The rows are filed as told (a rule or the AI did it). */
async function settleUp(t: Two, from: Phone, to: Phone, cents: number, o: { day?: string; credit?: string | null; debit?: string | null; now?: Date } = {}): Promise<{ credit: number; debit: number }> {
  const { day = '2026-10-04', credit: creditIn = groceries, debit: debitIn = other, now = NOW } = o;
  const credit = await bankRow(to, { day, cents, category: creditIn });
  const debit = await bankRow(from, { day, cents: -cents, category: debitIn });
  const id = await on(to, () => recordSettlement(to.db, { fromId: from.memberId!, toId: to.memberId!, amountCents: cents, day }, now));
  await to.db.update(shareSettlements).set({ transactionId: credit }).where(eq(shareSettlements.id, id));
  await sync(t, now);
  const { shareId } = (await to.db.select().from(shareSettlements).where(eq(shareSettlements.id, id)))[0];
  await from.db.update(shareSettlements).set({ transactionId: debit }).where(eq(shareSettlements.shareId, shareId!));
  return { credit, debit };
}
/** Case 1: I paid € 100 of groceries and Sara owes me half. */
async function case1() {
  const t = await twoPhones();
  const tx = await bankRow(t.a, { day: '2026-10-02', cents: -10000, category: groceries });
  const share = await sharePurchase(t.a, { transactionId: tx }, { cents: 10000, others: { [t.B]: 5000 }, day: '2026-10-02' });
  await sync(t);
  return { ...t, tx, share };
}

describe('the cases', () => {
  test('1: I pay € 100 of groceries: € 50 counts here and € 50 there, and she owes me 50', async () => {
    const t = await case1();
    expect(await deltas(t.a)).toEqual([{ day: '2026-10-02', categoryKey: groceries, variable: true, commitmentId: null, payLater: false, income: false, debit: true, cents: -5000, transactionId: t.tx, money: 'variable', scope: 'shared' }]);
    expect(await deltas(t.b)).toEqual([{ day: '2026-10-02', categoryKey: groceries, variable: true, commitmentId: null, payLater: false, income: false, debit: true, cents: 5000, transactionId: null, money: 'variable', scope: 'shared' }]);
    expect([await counts(t.a), await counts(t.b)]).toEqual([5000, 5000]);
    expect([await owed(t.a), await owed(t.b)]).toEqual([5000, -5000]);
  });

  test('2: Sara pays me the 50: it counts on neither phone, whatever the two rows were filed under', async () => {
    const t = await case1();
    const { credit, debit } = await settleUp(t, t.b, t.a, 5000);
    expect((await deltas(t.a)).find((d) => d.transactionId === credit)).toEqual({ day: '2026-10-04', categoryKey: groceries, variable: true, commitmentId: null, payLater: false, income: false, debit: false, cents: 5000, transactionId: credit, money: 'variable', scope: 'mine' });
    expect((await deltas(t.b)).find((d) => d.transactionId === debit)).toEqual({ day: '2026-10-04', categoryKey: other, variable: true, commitmentId: null, payLater: false, income: false, debit: true, cents: -5000, transactionId: debit, money: 'variable', scope: 'mine' });
    expect([await counts(t.a), await counts(t.b)]).toEqual([5000, 5000]);
    expect([await owed(t.a), await owed(t.b)]).toEqual([0, 0]);
    // a row nobody linked is spending until it is: too low, never too high
    await t.b.db.update(shareSettlements).set({ transactionId: null });
    expect(await counts(t.b)).toBe(10000);
  });

  test('3: settled, then refunded in full: nothing counts on either phone and I owe her the 50', async () => {
    const t = await case1();
    await settleUp(t, t.b, t.a, 5000);
    await moneyBack(t.a, { transactionId: t.tx }, { day: '2026-10-04', cents: 10000 });
    await sync(t);
    expect([await counts(t.a), await counts(t.b)]).toEqual([0, 0]);
    expect([await owed(t.a), await owed(t.b)]).toEqual([-5000, 5000]);
  });

  test('4: € 40 of it refunded: 30 and 30, and she owes 30; the split it was shared with stays, and the money back is an entry of its own', async () => {
    const t = await case1();
    const credit = await moneyBack(t.a, { transactionId: t.tx }, { day: '2026-10-04', cents: 4000 });
    await sync(t);
    expect([await counts(t.a), await counts(t.b)]).toEqual([3000, 3000]);
    expect([await variableSpend(t.a), await variableSpend(t.b)]).toEqual([3000, 3000]);
    expect([await owed(t.a), await owed(t.b)]).toEqual([3000, -3000]);
    expect((await deltas(t.a)).map((d) => [d.day, d.categoryKey, d.cents, d.debit])).toEqual([['2026-10-02', groceries, -5000, true], ['2026-10-04', refund, 2000, false]]);
    expect((await deltas(t.b)).map((d) => [d.day, d.categoryKey, d.cents, d.debit])).toEqual([['2026-10-02', groceries, 5000, true], ['2026-10-04', groceries, -2000, false]]);
    // filed under the shop's own category, the credit takes the others' part of it along
    const id = (await t.a.db.select().from(categories).where(eq(categories.key, groceries)))[0].id;
    await t.a.db.update(transactions).set({ categoryId: id }).where(eq(transactions.id, credit));
    expect((await deltas(t.a)).map((d) => d.categoryKey)).toEqual([groceries, groceries]);
    expect(await counts(t.a)).toBe(3000);
  });

  test('5: an order of € 309 paid later in three parts: her 154,50 counts on the order day, mine is marked as the order\'s own row', async () => {
    const t = await twoPhones();
    const tx = await order(t.a, { day: '2026-10-05', cents: 30900 });
    await sharePurchase(t.a, { transactionId: tx }, { cents: 30900, others: { [t.B]: 15450 }, day: '2026-10-05', category: clothing });
    await sync(t);
    expect(await deltas(t.a)).toEqual([{ day: '2026-10-05', categoryKey: clothing, variable: true, commitmentId: null, payLater: true, income: false, debit: true, cents: -15450, transactionId: tx, money: null, scope: 'shared' }]);
    expect(await deltas(t.b)).toMatchObject([{ day: '2026-10-05', categoryKey: clothing, payLater: false, cents: 15450 }]);
    expect(await owed(t.a)).toBe(15450);
  });

  test('6 and 7: a shared fixed cost, monthly or yearly, is not read here: its share is counted where the fixed costs are', async () => {
    const t = await twoPhones();
    const categoryId = (await t.a.db.select().from(categories).where(eq(categories.key, housing)))[0].id;
    for (const [label, amountCents, cadence, dueMonth] of [['Rent', 99000, 'monthly', null], ['Water levy', 24000, 'yearly', 10]] as const) {
      const [{ id }] = await t.a.db.insert(commitments).values({ label, amountCents, cadence, dueDay: 1, dueMonth, categoryId, confirmed: 1, active: 1 }).returning({ id: commitments.id });
      await bankRow(t.a, { day: '2026-10-01', cents: -amountCents, category: housing, commitmentId: id });
      await on(t.a, () => setSplit(t.a.db, { kind: 'commitment', attachedId: id, label, amountCents, payerId: t.A, mode: 'equal', since: '2026-10-01', cadence, dueDay: 1, dueMonth, categoryKey: housing }, NOW));
    }
    await sync(t);
    expect([await deltas(t.a), await deltas(t.b)]).toEqual([[], []]);
    expect(await owed(t.a)).toBe(49500 + 12000);
  });

  test('8: € 100 of which € 30 is only mine: 65 and 35', async () => {
    const t = await twoPhones();
    const tx = await bankRow(t.a, { day: '2026-10-02', cents: -10000, category: groceries });
    await sharePurchase(t.a, { transactionId: tx }, { cents: 10000, others: { [t.B]: 3500 }, day: '2026-10-02' });
    await sync(t);
    expect([await counts(t.a), await counts(t.b), await owed(t.a)]).toEqual([6500, 3500, 3500]);
  });

  test('9: a receipt of € 90 shared at the till, its debit two days later: first nothing here, then 45; on that debit it is the same purchase', async () => {
    const t = await twoPhones();
    const { receiptId, purchaseId } = await receiptToShare(t.a, { day: '2026-10-02', cents: 9000 });
    await sharePurchase(t.a, { purchaseId }, { cents: 9000, others: { [t.B]: 4500 }, day: '2026-10-02' });
    await sync(t);
    expect(await deltas(t.a)).toEqual([]);
    expect([await counts(t.a), await counts(t.b), await owed(t.a)]).toEqual([0, 4500, 4500]);
    const tx = await bankRow(t.a, { day: '2026-10-04', cents: -9000, category: groceries });
    await t.a.db.update(receipts).set({ transactionId: tx }).where(eq(receipts.id, receiptId));
    expect(await deltas(t.a)).toMatchObject([{ day: '2026-10-04', cents: -4500, transactionId: tx }]);
    expect([await counts(t.a), await counts(t.b), await owed(t.a)]).toEqual([4500, 4500, 4500]);
    expect(await getPurchaseByTransaction(t.a.db, tx)).toEqual({ id: purchaseId });
    expect(await ensurePurchaseForTransaction(t.a.db, tx, NOW)).toBe(purchaseId);
    expect(await t.a.db.select().from(purchases)).toHaveLength(1);
  });

  // For a period that was closed by the time it arrived: sharing/__tests__/pages.test.ts (D-2, P-10).
  test('10: what Sara paid counts here on the day she bought it, and in that period only', async () => {
    const t = await twoPhones();
    const tx = await bankRow(t.b, { day: '2026-10-22', cents: -10000, category: groceries });
    await sharePurchase(t.b, { transactionId: tx }, { cents: 10000, others: { [t.A]: 5000 }, day: '2026-10-22' });
    await sync(t);
    expect(await deltas(t.a, '2026-09-24', '2026-10-22')).toMatchObject([{ day: '2026-10-22', cents: 5000 }]);
    expect(await deltas(t.a, '2026-10-22', '2026-10-23')).toHaveLength(1);
    expect(await deltas(t.a, '2026-10-23', '2026-11-23')).toEqual([]);
    expect(await owed(t.a)).toBe(-5000);
  });

  test('11: € 500 a month from Sara, linked: taken out of the category it was filed under, on both phones', async () => {
    const t = await twoPhones();
    const { credit, debit } = await settleUp(t, t.b, t.a, 50000, { credit: income, debit: housing });
    expect(await deltas(t.a)).toEqual([{ day: '2026-10-04', categoryKey: income, variable: false, commitmentId: null, payLater: false, income: false, debit: false, cents: 50000, transactionId: credit, money: 'in', scope: 'mine' }]);
    expect(await deltas(t.b)).toEqual([{ day: '2026-10-04', categoryKey: housing, variable: false, commitmentId: null, payLater: false, income: false, debit: true, cents: -50000, transactionId: debit, money: 'fixed', scope: 'mine' }]);
    expect([await counts(t.a), await counts(t.b)]).toEqual([0, 0]);
  });
  // 12 (a wish the partner marked bought) holds no split and no settle-up: it is decided in the wishes, not here.

  test('13: one joint account in both phones: it cannot be told apart, so it counts € 100 and € 50 there', async () => {
    const t = await case1();
    await bankRow(t.b, { day: '2026-10-02', cents: -10000, category: groceries });
    expect([await counts(t.a), await counts(t.b), await owed(t.a)]).toEqual([5000, 15000, 5000]);
  });

  test('14: Sara leaves: here the past stays as it was; there her own purchases are whole again, mine are gone and her payment to me counts', async () => {
    const t = await case1();
    const hers = await bankRow(t.b, { day: '2026-10-03', cents: -6000, category: groceries });
    await sharePurchase(t.b, { transactionId: hers }, { cents: 6000, others: { [t.A]: 3000 }, day: '2026-10-03' });
    await sync(t);
    await settleUp(t, t.b, t.a, 1000);
    expect([await counts(t.a), await counts(t.b)]).toEqual([8000, 8000]);
    await on(t.b, () => leaveHousehold(t.b.db, NOW, t.carrier));
    await sync(t);
    expect((await t.a.db.select().from(shareMembers).where(eq(shareMembers.id, t.B)))[0].removedAt).not.toBeNull();
    expect(await counts(t.a)).toBe(8000);
    expect(await owed(t.a)).toBe(1000); // what she still owes stays
    expect(await deltas(t.b)).toEqual([]);
    expect(await counts(t.b)).toBe(6000 + 1000);
  });

  test('15: "Reset transactions" and an import: nothing here while the row is away, and as before once the purchase has it again', async () => {
    const t = await case1();
    await t.a.db.update(purchases).set({ transactionId: null });
    await t.a.db.delete(transactions);
    expect([await deltas(t.a), await counts(t.a), await owed(t.a)]).toEqual([[], 0, 5000]);
    const again = await bankRow(t.a, { day: '2026-10-02', cents: -10000, category: groceries });
    await t.a.db.update(purchases).set({ transactionId: again });
    expect([await counts(t.a), await owed(t.a)]).toEqual([5000, 5000]);
  });
});

// The rule of the review (D-0): a change that is made after a period closed counts in the period in which it is made, on both phones. Payday the 24th.
describe('a period that is closed stays as both saw it', () => {
  const OCT = ['2026-09-24', '2026-10-23'] as const, NOV = ['2026-10-24', '2026-11-23'] as const;
  const on10 = new Date('2026-10-10T10:00:00Z'), on3 = new Date('2026-11-03T10:00:00Z');
  /** € 100 of groceries on 10 October, shared that day and known on both phones. */
  async function october(hers = 5000) {
    const t = await twoPhones();
    const tx = await bankRow(t.a, { day: '2026-10-10', cents: -10000, category: groceries });
    const share = await sharePurchase(t.a, { transactionId: tx }, { cents: 10000, others: { [t.B]: hers }, day: '2026-10-10' }, on10);
    await sync(t, on10);
    return { ...t, tx, share };
  }
  const seen = async (t: Two) => ({ oct: [await counts(t.a, ...OCT), await counts(t.b, ...OCT)], nov: [await counts(t.a, ...NOV), await counts(t.b, ...NOV)], balance: [await owed(t.a, on3), await owed(t.b, on3)] });

  test('€ 40 back in November: € 20 for each of us, in November', async () => {
    const t = await october();
    await moneyBack(t.a, { transactionId: t.tx }, { day: '2026-11-03', cents: 4000 }, on3);
    await sync(t, on3);
    expect(await seen(t)).toEqual({ oct: [5000, 5000], nov: [-2000, -2000], balance: [3000, -3000] });
  });

  test('settled, then all of it back in November: 50 for each, and I owe her 50', async () => {
    const t = await october();
    await settleUp(t, t.b, t.a, 5000, { day: '2026-10-12', now: new Date('2026-10-12T10:00:00Z') });
    await moneyBack(t.a, { transactionId: t.tx }, { day: '2026-11-03', cents: 10000 }, on3);
    await sync(t, on3);
    expect(await seen(t)).toEqual({ oct: [5000, 5000], nov: [-5000, -5000], balance: [-5000, 5000] });
  });

  test('shared 70 / 30, € 40 back in November: 28 and 12', async () => {
    const t = await october(3000);
    await moneyBack(t.a, { transactionId: t.tx }, { day: '2026-11-03', cents: 4000 }, on3);
    await sync(t, on3);
    expect(await seen(t)).toEqual({ oct: [7000, 3000], nov: [-2800, -1200], balance: [1800, -1800] });
  });

  test('divided otherwise in November (she has 30 of it, not 50): the 20 moves in November', async () => {
    const t = await october();
    await sharePurchase(t.a, { transactionId: t.tx }, { cents: 10000, others: { [t.B]: 3000 }, day: '2026-10-10' }, on3);
    await sync(t, on3);
    expect(await seen(t)).toEqual({ oct: [5000, 5000], nov: [2000, -2000], balance: [3000, -3000] });
  });

  test('no longer shared in November, after she paid: I count the whole of it by then, she nothing, and I owe her the 50; shared again it is as it was', async () => {
    const t = await october();
    await settleUp(t, t.b, t.a, 5000, { day: '2026-10-12', now: new Date('2026-10-12T10:00:00Z') });
    await on(t.a, () => removeSplit(t.a.db, t.share, on3));
    await sync(t, on3);
    expect(await seen(t)).toEqual({ oct: [5000, 5000], nov: [5000, -5000], balance: [-5000, 5000] });
    await sharePurchase(t.a, { transactionId: t.tx }, { cents: 10000, others: { [t.B]: 5000 }, day: '2026-10-10' }, on3);
    await sync(t, on3);
    expect(await seen(t)).toEqual({ oct: [5000, 5000], nov: [0, 0], balance: [0, 0] });
  });

  // E-3: a mail tells of the refund, the credit comes later. Her side is dated by the entry that both phones have; mine counts with the money.
  const mailOf = (t: Two, of: { transactionId: number } | { receiptId: number }, day: string, cents: number) => on(t.a, () => refundSplit(t.a.db, of, { cents, day }, new Date(`${day}T10:00:00Z`)));

  test('told on 22 October, credited on the 27th: my October stays as it was, and my part of the refund is in November with the money', async () => {
    jest.setSystemTime(on3);
    const t = await october();
    await mailOf(t, { transactionId: t.tx }, '2026-10-22', 4000);
    await sync(t, new Date('2026-10-22T10:00:00Z')); // read later on her phone it would be November's there (D-2: pages.test.ts)
    expect(await seen(t)).toEqual({ oct: [5000, 3000], nov: [0, 0], balance: [3000, -3000] });
    await bankRow(t.a, { day: '2026-10-27', cents: 4000, category: refund });
    expect(await seen(t)).toEqual({ oct: [5000, 3000], nov: [-2000, 0], balance: [3000, -3000] });
    expect((await deltas(t.a, ...NOV)).map((d) => [d.day, d.categoryKey, d.cents])).toEqual([['2026-10-27', refund, 2000]]);
  });

  test('told and credited in one period: until the money is there a refund does not cost me anything', async () => {
    const t = await october();
    await mailOf(t, { transactionId: t.tx }, '2026-10-13', 4000);
    expect(await counts(t.a, ...OCT)).toBe(5000);
    await bankRow(t.a, { day: '2026-10-18', cents: 4000, category: groceries });
    expect([await counts(t.a, ...OCT), await variableSpend(t.a, ...OCT)]).toEqual([3000, 3000]);
  });

  test('a receipt of € 90 shared on 20 October, 30 back by mail on the 22nd, the debit on the 25th, the credit on the 28th: nothing of mine in October', async () => {
    jest.setSystemTime(on3);
    const t = await twoPhones();
    const { receiptId, purchaseId } = await receiptToShare(t.a, { day: '2026-10-20', cents: 9000 });
    await sharePurchase(t.a, { purchaseId }, { cents: 9000, others: { [t.B]: 4500 }, day: '2026-10-20' }, new Date('2026-10-20T10:00:00Z'));
    await sync(t, new Date('2026-10-20T10:00:00Z'));
    await mailOf(t, { receiptId }, '2026-10-22', 3000);
    await sync(t, new Date('2026-10-22T10:00:00Z'));
    const tx = await bankRow(t.a, { day: '2026-10-25', cents: -9000, category: groceries });
    await t.a.db.update(receipts).set({ transactionId: tx }).where(eq(receipts.id, receiptId));
    await sync(t, on3);
    expect(await seen(t)).toEqual({ oct: [0, 3000], nov: [4500, 0], balance: [3000, -3000] });
    await bankRow(t.a, { day: '2026-10-28', cents: 3000, category: refund });
    expect(await seen(t)).toEqual({ oct: [0, 3000], nov: [3000, 0], balance: [3000, -3000] });
  });

  test('whose credit it is: the shop\'s own, also under another name of it, or one filed as a refund; not that of another shop', async () => {
    const t = await october();
    await mailOf(t, { transactionId: t.tx }, '2026-11-01', 4000);
    const days = async () => (await deltas(t.a, ...NOV)).filter((d) => d.transactionId === t.tx).map((d) => d.day);
    const other = await bankRow(t.a, { day: '2026-11-02', cents: 4000, category: groceries, merchantKey: 'name:ELDERS' });
    expect(await days()).toEqual([]);
    await t.a.db.insert(merchantAliases).values({ aliasKey: 'name:ELDERS', merchantKey: 'name:SHOP', source: 'manual', createdAt: 't' });
    expect(await days()).toEqual(['2026-11-02']);
    await t.a.db.delete(merchantAliases);
    await t.a.db.update(transactions).set({ categoryId: (await t.a.db.select().from(categories).where(eq(categories.key, refund)))[0].id }).where(eq(transactions.id, other));
    expect(await days()).toEqual(['2026-11-02']);
    await bankRow(t.a, { day: '2026-11-05', cents: 4000, category: groceries }); // the shop's own comes first
    expect(await days()).toEqual(['2026-11-05']);
  });

  test('no credit ever comes (a gift card, another account): a month after the mail what she no longer owes is mine', async () => {
    const t = await october();
    await mailOf(t, { transactionId: t.tx }, '2026-10-15', 4000);
    await sync(t, new Date('2026-10-15T10:00:00Z'));
    expect(await seen(t)).toEqual({ oct: [5000, 3000], nov: [2000, 0], balance: [3000, -3000] });
    expect((await deltas(t.a, ...NOV)).map((d) => [d.day, d.categoryKey, d.variable])).toEqual([['2026-11-15', groceries, true]]);
  });

  test('no longer shared, 40 back, then the 60 that is left shared again: her half is off my groceries, not off the refunds', async () => {
    const t = await october();
    await on(t.a, () => removeSplit(t.a.db, t.share, on3));
    await moneyBack(t.a, { transactionId: t.tx }, { day: '2026-11-03', cents: 4000 }, on3);
    await sharePurchase(t.a, { transactionId: t.tx }, { cents: 6000, others: { [t.B]: 3000 }, day: '2026-10-10' }, on3);
    await sync(t, on3);
    expect(await seen(t)).toEqual({ oct: [5000, 5000], nov: [-2000, -2000], balance: [3000, -3000] });
    expect((await deltas(t.a, ...NOV)).map((d) => [d.categoryKey, d.cents])).toEqual([[groceries, 5000], [groceries, -3000]]);
  });

  // D-2: the column comes later. Until then the value has no such day; with one, the reader takes it, for what I shared late and for what arrived late.
  test('a purchase shared after its period closed, or one that arrived after it: it counts on the day it was counted from', async () => {
    const t = await october();
    const value = async (p: Phone, counted: string | null) => {
      const [[json]] = (await p.db.values<[string]>(sql`select ${shareDeltasJson(OCT[0], NOV[1])}`)) as unknown as [string][];
      const d = JSON.parse(json) as Record<string, unknown>;
      const list = (k: string) => { const v = d[k]; return (typeof v === 'string' ? JSON.parse(v) : v) as object[]; };
      for (const k of ['mine', 'theirs']) d[k] = list(k).map((r) => ({ ...r, counted }));
      return (days: readonly [string, string]) => parseShareDeltas(JSON.stringify({ ...d, from: days[0], to: days[1] })).map((x) => [x.day, x.cents]);
    };
    for (const [p, cents] of [[t.a, -5000], [t.b, 5000]] as const) {
      const before = await value(p, null), late = await value(p, '2026-11-02');
      expect([before(OCT), before(NOV)]).toEqual([[['2026-10-10', cents]], []]);
      expect([late(OCT), late(NOV)]).toEqual([[], [['2026-11-02', cents]]]);
    }
  });
});

describe('the cases of the review', () => {
  test('B-3: my part of her payment is spending, also in a category that only holds fixed costs', async () => {
    const t = await twoPhones();
    const tx = await bankRow(t.a, { day: '2026-10-02', cents: -30000, category: taxes });
    await sharePurchase(t.a, { transactionId: tx }, { cents: 30000, others: { [t.B]: 15000 }, day: '2026-10-02', category: taxes });
    await sync(t);
    expect(await variableSpend(t.b)).toBe(15000);
    expect((await deltas(t.b))[0]).toMatchObject({ categoryKey: taxes, variable: true });
    expect(await variableSpend(t.a)).toBe(0); // my own 150 stays out, as every such row does that is no fixed cost
    expect([await counts(t.a), await counts(t.b), await owed(t.a)]).toEqual([15000, 15000, 15000]);
  });

  test('B-4: cleaning of € 60, shared as a payment and then found to be a monthly cost: hers comes off that cost, 30 and 30', async () => {
    const t = await twoPhones();
    const tx = await bankRow(t.a, { day: '2026-10-02', cents: -6000, category: household });
    await sharePurchase(t.a, { transactionId: tx }, { cents: 6000, others: { [t.B]: 3000 }, day: '2026-10-02', category: household });
    await sync(t);
    const categoryId = (await t.a.db.select().from(categories).where(eq(categories.key, household)))[0].id;
    const [{ id }] = await t.a.db.insert(commitments).values({ label: 'Cleaning', amountCents: 6000, cadence: 'monthly', dueDay: 2, categoryId, confirmed: 1, active: 1 }).returning({ id: commitments.id });
    await t.a.db.update(transactions).set({ commitmentId: id }).where(eq(transactions.id, tx));
    expect(await deltas(t.a)).toMatchObject([{ day: '2026-10-02', commitmentId: id, cents: -3000 }]);
    expect(await variableSpend(t.a)).toBe(0); // it is in the Fixed costs term, less those 30
    expect([await counts(t.a), await counts(t.b), await owed(t.a)]).toEqual([3000, 3000, 3000]);
  });

  test('a member who had left before the purchase shares nothing of it, on both sides of the balance; what was bought before stays', async () => {
    const t = await twoPhones();
    const day8 = new Date('2026-10-08T10:00:00Z');
    for (const [day, cents] of [['2026-10-02', 10000], ['2026-10-08', 6000]] as const) {
      const tx = await bankRow(t.a, { day, cents: -cents, category: groceries });
      await sharePurchase(t.a, { transactionId: tx }, { cents, others: { [t.B]: cents / 2 }, day }, day8);
    }
    expect([await counts(t.a), await owed(t.a, day8)]).toEqual([8000, 8000]);
    await t.a.db.update(shareMembers).set({ removedAt: '2026-10-05T12:00:00.000Z' }).where(eq(shareMembers.id, t.B)); // her file of the 5th is opened on the 9th
    expect([await counts(t.a), await owed(t.a, day8)]).toEqual([5000 + 6000, 5000]);
  });

  test('she corrects a purchase of before she left, dated after it: it counts as the balance counts it, with its purchase', async () => {
    const t = await twoPhones();
    const row = (kind: 'purchase' | 'correction', since: string, cents: number, mine: number) => t.a.db.insert(shareSplits).values({ shareId: randomHex(16), kind, label: 'Shop', amountCents: cents, payerId: t.B, mode: 'equal', sharesJson: JSON.stringify({ [t.A]: mine, [t.B]: cents - mine }), purchaseShareId: 'd'.repeat(32), since, categoryKey: groceries });
    await row('purchase', '2026-10-02', 10000, 5000);
    await row('correction', '2026-10-08', -4000, -2000);
    await t.a.db.update(shareMembers).set({ removedAt: '2026-10-05T12:00:00.000Z' }).where(eq(shareMembers.id, t.B));
    expect([await counts(t.a), await owed(t.a, new Date('2026-10-09T10:00:00Z'))]).toEqual([3000, -3000]);
  });

  test('an order paid later, € 100 of € 309 refunded before it was paid: here the order and its split are lower, there it comes off on the day of the refund', async () => {
    const t = await twoPhones();
    const tx = await order(t.a, { day: '2026-10-05', cents: 30900 });
    await sharePurchase(t.a, { transactionId: tx }, { cents: 30900, others: { [t.B]: 15450 }, day: '2026-10-05', category: clothing }, new Date('2026-10-05T10:00:00Z'));
    await sync(t, new Date('2026-10-05T10:00:00Z'));
    await t.a.db.update(transactions).set({ amountCents: -20900 }).where(eq(transactions.id, tx)); // lowerOrder: no bank credit will even it out
    const on3 = new Date('2026-11-03T10:00:00Z');
    await on(t.a, () => refundSplit(t.a.db, { transactionId: tx }, { cents: 10000, day: '2026-11-03' }, on3));
    await sync(t, on3);
    expect((await deltas(t.a)).map((d) => [d.day, d.cents, d.payLater])).toEqual([['2026-10-05', -15450, true], ['2026-10-05', 5000, true]]);
    expect((await deltas(t.b)).map((d) => [d.day, d.cents])).toEqual([['2026-10-05', 15450], ['2026-11-03', -5000]]);
    expect([await counts(t.a), await counts(t.b), await owed(t.a, on3)]).toEqual([10450, 10450, 10450]);
  });

  test('a row of a source of income says so: a refund that belongs to one is no spending', async () => {
    const t = await twoPhones();
    const [{ id }] = await t.a.db.insert(incomeSources).values({ label: 'Side', amountCents: 5000, cadence: 'monthly', isPrimary: 0, confirmed: 1, active: 1 }).returning({ id: incomeSources.id });
    const { credit } = await settleUp(t, t.b, t.a, 5000, { credit: refund });
    await t.a.db.update(transactions).set({ incomeSourceId: id }).where(eq(transactions.id, credit));
    expect(await deltas(t.a)).toMatchObject([{ categoryKey: refund, income: true }]);
    expect(await variableSpend(t.a)).toBe(0);
  });
});

/** An order paid later as the app books it: its own row, which never left the account, and the debt that points at it. */
async function order(p: Phone, o: { day: string; cents: number }): Promise<number> {
  const tx = await bankRow(p, { day: o.day, cents: -o.cents, category: clothing, source: 'manual' });
  const [{ id }] = await p.db.insert(liabilities).values({ label: 'Klarna', provider: 'klarna', openingBalanceCents: 0, currentBalanceCents: o.cents, updatedAt: 't' }).returning({ id: liabilities.id });
  await p.db.insert(liabilityPurchases).values({ liabilityId: id, merchant: 'Shop', amountCents: o.cents, plan: 'in_3', instalments: 3, remainingCents: 0, source: 'manual', transactionId: tx, createdAt: 't', firstDue: o.day, scheduleJson: JSON.stringify([{ due: o.day, amountCents: o.cents }]) });
  return tx;
}

describe('the reader', () => {
  const raw = async (p: Phone) => ((await p.db.values<[unknown]>(sql`select ${shareDeltasJson(FROM, TO)}`)) as unknown as [unknown][])[0][0];

  test('no household, a household without a split, and one with a fixed cost only: null, and no corrections', async () => {
    const alone: Phone = { ...makeTestDb(), store: new Map() };
    await seedPhone(alone);
    expect([await raw(alone), await deltas(alone)]).toEqual([null, []]);
    const t = await twoPhones();
    expect([await raw(t.a), await deltas(t.a)]).toEqual([null, []]);
    await on(t.a, () => setSplit(t.a.db, { kind: 'commitment', attachedId: 7, label: 'Rent', amountCents: 99000, payerId: t.A, mode: 'equal', since: '2026-10-01', cadence: 'monthly', dueDay: 1, categoryKey: housing }, NOW));
    await on(t.a, () => recordSettlement(t.a.db, { fromId: t.B, toId: t.A, amountCents: 500, day: '2026-10-04' }, NOW)); // cash: no bank row
    expect([await raw(t.a), await deltas(t.a)]).toEqual([null, []]);
  });

  test('it starts at the rows of the period and at the settle-ups: no bank row, receipt or purchase is scanned for it', async () => {
    const t = await case1();
    await settleUp(t, t.b, t.a, 5000);
    const plan = ((await t.a.db.values<[number, number, number, string]>(sql`explain query plan select ${shareDeltasJson(FROM, TO)}`)) as unknown as [number, number, number, string][]).map((r) => r[3]);
    expect(plan.filter((x) => /^SEARCH t USING INTEGER PRIMARY KEY/.test(x)).length).toBeGreaterThanOrEqual(2); // from the split and from the settle-up
    expect(plan.filter((x) => /^SCAN (t|p|r|b|transactions|purchases|receipts)\b/.test(x))).toEqual([]);
  });

  test('the bank row\'s own day and category count for the payer, whatever the split says; the first and the last day are in', async () => {
    const t = await case1();
    const clothes = (await t.a.db.select().from(categories).where(eq(categories.key, clothing)))[0].id;
    await t.a.db.update(transactions).set({ categoryId: clothes, bookingDate: '2026-10-06' }).where(eq(transactions.id, t.tx));
    expect(await deltas(t.a, '2026-10-06', '2026-10-06')).toMatchObject([{ day: '2026-10-06', categoryKey: clothing }]);
    expect(await deltas(t.a, '2026-10-01', '2026-10-05')).toEqual([]);
    expect(await deltas(t.a, '2026-10-07', '2026-10-31')).toEqual([]);
  });

  test('a debit of a fixed cost, and one nobody has filed, say so: no reader of the variable spend takes them', async () => {
    const t = await case1();
    await t.a.db.update(transactions).set({ categoryId: null }).where(eq(transactions.id, t.tx));
    expect(await deltas(t.a)).toMatchObject([{ categoryKey: '', variable: false, commitmentId: null, cents: -5000 }]);
    const groceriesId = (await t.a.db.select().from(categories).where(eq(categories.key, groceries)))[0].id;
    const [{ id }] = await t.a.db.insert(commitments).values({ label: 'Box', amountCents: 10000, cadence: 'monthly', dueDay: 2, categoryId: groceriesId, confirmed: 1, active: 1 }).returning({ id: commitments.id });
    await t.a.db.update(transactions).set({ categoryId: groceriesId, commitmentId: id }).where(eq(transactions.id, t.tx));
    expect(await deltas(t.a)).toMatchObject([{ categoryKey: groceries, variable: true, commitmentId: id }]);
  });

  test('what the others owe is at most what was paid, also when two splits stand for one row', async () => {
    const t = await twoPhones();
    const tx = await bankRow(t.a, { day: '2026-10-02', cents: -6000, category: groceries });
    await sharePurchase(t.a, { transactionId: tx }, { cents: 10000, others: { [t.B]: 8000 }, day: '2026-10-02' });
    expect((await deltas(t.a)).map((d) => d.cents)).toEqual([-6000]);
    await sharePurchase(t.a, { transactionId: tx }, { cents: 6000, others: { [t.B]: 4000 }, day: '2026-10-02' });
    const { purchaseId } = await receiptToShare(t.a, { day: '2026-10-02', cents: 6000, transactionId: tx });
    await sharePurchase(t.a, { purchaseId }, { cents: 6000, others: { [t.B]: 3000 }, day: '2026-10-02' });
    expect((await deltas(t.a)).map((d) => d.cents)).toEqual([-4000, -2000]);
  });

  test('a debit whose receipt was shared is found through it, and before a purchase that is not shared', async () => {
    const t = await twoPhones();
    const tx = await bankRow(t.a, { day: '2026-10-02', cents: -6000, category: groceries });
    const plain = await ensurePurchaseForTransaction(t.a.db, tx, NOW);
    expect(await getPurchaseByTransaction(t.a.db, tx)).toEqual({ id: plain });
    const { purchaseId } = await receiptToShare(t.a, { day: '2026-10-02', cents: 6000, transactionId: tx });
    expect(await getPurchaseByTransaction(t.a.db, tx)).toEqual({ id: plain }); // neither is shared: the debit's own
    await sharePurchase(t.a, { purchaseId }, { cents: 6000, others: { [t.B]: 3000 }, day: '2026-10-02' });
    expect(await getPurchaseByTransaction(t.a.db, tx)).toEqual({ id: purchaseId });
  });

  test('a purchase from the partner without a category, or with one this phone does not know, is spending in no category', async () => {
    const t = await twoPhones();
    for (const category of [null, 'zeilen']) {
      const tx = await bankRow(t.b, { day: '2026-10-02', cents: -2000, category: null });
      await sharePurchase(t.b, { transactionId: tx }, { cents: 2000, others: { [t.A]: 1000 }, day: '2026-10-02', category });
    }
    await sync(t);
    const none = { day: '2026-10-02', categoryKey: '', variable: true, commitmentId: null, payLater: false, income: false, debit: true, cents: 1000, transactionId: null, money: 'variable', scope: 'shared' };
    expect(await deltas(t.a)).toEqual([none, none]);
  });

  test('a purchase from the partner that names no day counts on the Amsterdam day it was written here, as the balance dates it', async () => {
    const t = await twoPhones();
    await t.a.db.insert(shareSplits).values({ shareId: randomHex(16), kind: 'purchase', label: 'Shop', amountCents: 2000, payerId: t.B, mode: 'equal', sharesJson: JSON.stringify({ [t.A]: 1000, [t.B]: 1000 }), since: null, categoryKey: groceries, updatedAt: '2026-10-05T22:30:00.000Z' });
    expect((await deltas(t.a, '2026-10-06', '2026-10-06')).map((d) => d.day)).toEqual(['2026-10-06']); // 00:30 on the 6th
    expect(await deltas(t.a, '2026-10-05', '2026-10-05')).toEqual([]);
  });

  test('a split that says nothing about me, or whose shares cannot be read, corrects nothing', async () => {
    const t = await twoPhones();
    const tx = await bankRow(t.a, { day: '2026-10-02', cents: -2000, category: groceries });
    await sharePurchase(t.a, { transactionId: tx }, { cents: 2000, others: { [t.B]: 0 }, day: '2026-10-02' });
    expect(await deltas(t.a)).toEqual([]);
    for (const sharesJson of ['not json', '[]', null]) {
      await t.a.db.update(shareSplits).set({ sharesJson });
      expect(await deltas(t.a)).toEqual([]);
    }
  });
});

// The two checks of the stage (amendments 0.2), for three people over two periods. Per period, as each of them sees it: what counts for the three together is
// what was paid less what came back in that period, and a period that is closed never changes any more. Over all of it: what left an account and does not
// count for its owner is what the balance says they are owed.
describe('three phones together, over random purchases, refunds, changes and settle-ups in two periods', () => {
  /** Mulberry32: the same run for the same seed. */
  function random(seed: number) {
    let a = seed;
    const next = () => { a = (a + 0x6d2b79f5) | 0; let x = Math.imul(a ^ (a >>> 15), 1 | a); x = (x + Math.imul(x ^ (x >>> 7), 61 | x)) ^ x; return ((x ^ (x >>> 14)) >>> 0) / 4294967296; };
    const int = (lo: number, hi: number) => lo + Math.floor(next() * (hi - lo + 1));
    return { int, chance: (p: number) => next() < p, pick: <T,>(xs: readonly T[]): T => xs[int(0, xs.length - 1)] };
  }
  /** What left the account: the bank's rows (an order paid later never did, its parts do). */
  const left = async (p: Phone) => Number(((await p.db.values<[number]>(sql`select coalesce(-sum(amount_cents), 0) from transactions where source <> 'manual'`)) as unknown as [number][])[0][0]);
  const PERIODS: readonly (readonly [string, string])[] = [['2026-09-24', '2026-10-23'], ['2026-10-24', '2026-11-23']];
  /** Money's Out, less what a settle-up that was filed as income would add to In. */
  const moneyOut = (p: Phone, start: string, end: string) => on(p, async () => { const w = { start, end, days: 30 }; const { now: f } = await moneyTotals(p.db, { window: w, compare: w } as ResolvedPeriod); return f.outCents - f.inCents; });

  const did = { refunds: 0, changes: 0, stops: 0, settled: 0, costs: 0, late: 0 }; // by the five runs together
  afterAll(() => { expect(Object.entries(did).filter(([, n]) => n < 3)).toEqual([]); });

  test.each([1, 2, 3, 4, 5])('seed %s', async (seed) => {
    const r = random(seed);
    const t = await threePhones();
    for (const p of t.phones) await setSetting(p.db, 'payday', 24); // what is first shared after its period closed counts in the running one (D-2)
    interface Buy { payer: Phone; left: number; on: { transactionId: number } | { purchaseId: number }; of: { transactionId: number } | { receiptId: number }; share: string | null; day: string; category: string; bank: boolean }
    const buys: Buy[] = [];
    let period = 0, step = 0, paid = 0, back = 0;
    let apart = 0; // what the others counted of a refund in this period less what its payer did
    let now = new Date('2026-10-04T10:00:00Z');
    const today = () => amsterdamDay(now);
    /** Someone's part of `cents` for each of the other two, together at most all of it. */
    const parts = (payer: Phone, cents: number): Record<string, number> => {
      const [x, y] = t.phones.filter((p) => p !== payer).map((p) => p.memberId!);
      const first = r.int(0, cents);
      return { [x]: first, [y]: r.int(0, cents - first) };
    };
    const share = async (b: Buy) => { b.share = await sharePurchase(b.payer, b.on, { cents: b.left, others: parts(b.payer, b.left), day: b.day, category: b.category }, now); };

    const buy = async () => {
      const payer = r.pick(t.phones), cents = r.int(1, 30000), day = today(), category = r.pick([groceries, clothing, other, taxes, housing]), how = r.pick(['debit', 'debit', 'receipt', 'order'] as const);
      const b: Buy = { payer, left: cents, on: { transactionId: 0 }, of: { transactionId: 0 }, share: null, day, category, bank: how !== 'order' };
      const shared = r.chance(0.8);
      paid += cents;
      if (how === 'receipt') {
        const { receiptId, purchaseId } = await receiptToShare(payer, { day, cents });
        b.on = { purchaseId }; b.of = { receiptId };
        if (shared) await share(b); // at the till: the debit comes after it
        const tx = await bankRow(payer, { day, cents: -cents, category });
        await payer.db.update(receipts).set({ transactionId: tx }).where(eq(receipts.id, receiptId));
      } else {
        const tx = how === 'order' ? await order(payer, { day, cents }) : await bankRow(payer, { day, cents: -cents, category });
        b.on = b.of = { transactionId: tx };
        if (shared) await share(b);
        const third = Math.floor(cents / 3);
        if (how === 'order') for (const part of [third, third, cents - 2 * third]) if (part) await bankRow(payer, { day, cents: -part, category: outstanding });
        if (how === 'debit' && r.chance(0.2)) { // found to be a monthly cost, after it was shared
          const categoryId = (await payer.db.select().from(categories).where(eq(categories.key, category)))[0].id;
          const [{ id }] = await payer.db.insert(commitments).values({ label: 'Cost', amountCents: cents, cadence: 'monthly', dueDay: 2, categoryId, confirmed: 1, active: 1 }).returning({ id: commitments.id });
          await payer.db.update(transactions).set({ commitmentId: id }).where(eq(transactions.id, tx));
          did.costs++;
        }
      }
      buys.push(b);
    };
        /** A mail tells of money back; the credit is there the same day or some days later, also in the next period. `others`: what the others got back by the mail. */
    interface Coming { payer: Phone; cents: number; category: string; others: number; told: string; at: number }
    let coming: Coming[] = [];
    const giveBack = async () => {
      const open = buys.filter((b) => b.left > 0 && b.bank);
      if (!open.length) return;
      const b = r.pick(open), cents = r.chance(0.4) ? b.left : r.int(1, b.left);
      const entry = await on(b.payer, () => refundSplit(b.payer.db, b.of, { cents, day: today() }, now));
      const shares = entry ? (JSON.parse((await listSplits(b.payer.db)).at(-1)!.sharesJson!) as Record<string, number>) : {};
      const others = -Object.entries(shares).reduce((a, [id, c]) => (id === b.payer.memberId ? a : a + c), 0);
      coming.push({ payer: b.payer, cents, category: r.pick([refund, b.category === taxes || b.category === housing ? refund : b.category]), others, told: today(), at: step + r.pick([0, 0, 3, 7]) });
      b.left -= cents; apart -= others; did.refunds++;
    };
    const credits = async () => {
      for (const c of coming.filter((x) => x.at <= step)) {
        await bankRow(c.payer, { day: today(), cents: c.cents, category: c.category });
        back += c.cents; apart += c.others;
      }
      coming = coming.filter((x) => x.at > step);
    };
    /** Between the mail and the credit my side is not counted yet; it would be 31 days after the mail, if the money never came. */
    const waiting = (from: string, to: string, p?: Phone) => coming.filter((c) => (!p || c.payer === p)).reduce((a, c) => { const last = addDays(c.told, 31); return last >= from && last <= to && last <= today() ? a + c.others : a; }, 0);
    const change = async () => {
      const open = buys.filter((b) => b.left > 0);
      if (!open.length) return;
      const old = open.filter((x) => !x.share && x.day < PERIODS[period][0]), late = old.length > 0 && r.chance(0.7); // first shared after its period closed (D-2)
      await share(r.pick(late ? old : open));
      if (late) did.late++;
      did.changes++;
    };
    const stop = async () => {
      const open = buys.filter((b) => b.share);
      if (!open.length) return;
      const b = r.pick(open);
      await on(b.payer, () => removeSplit(b.payer.db, b.share!, now));
      if (!(await b.payer.db.select().from(shareSplits).where(eq(shareSplits.shareId, b.share!))).length) b.share = null; // nobody had seen it: gone without a trace
      did.stops++;
    };
    const settle = async () => {
      await syncAll(t.phones, t.carrier, now);
      const to = r.pick(t.phones);
      const owing = (await on(to, () => loadBalance(to.db, now)))!.rows.filter((x) => x.cents > 0);
      if (!owing.length) return;
      const row = r.pick(owing), from = t.phones.find((p) => p.memberId === row.memberId)!;
      const file = () => r.pick([groceries, other, transfer, refund, income, null]);
      await settleUp({ ...t, a: from, b: to }, from, to, r.chance(0.5) ? row.cents : r.int(1, 2 * row.cents), { day: today(), credit: file(), debit: file(), now }); // also less than owed, and more
      await syncAll(t.phones, t.carrier, now);
      did.settled++;
    };

    const seen: number[][] = [];
    const three = (from: string, to: string) => Promise.all(t.phones.map((p) => counts(p, from, to)));
    for (step = 1; step <= 48; step++) {
      now = new Date(now.getTime() + 18 * 3_600_000); // 36 days in all: the first period ends half way
      jest.setSystemTime(now);
      if (period === 0 && today() > PERIODS[0][1]) {
        const eve = new Date('2026-10-23T21:00:00Z');
        await syncAll(t.phones, t.carrier, eve);
        seen.push(await three(...PERIODS[0]));
        period = 1; paid = 0; back = 0; apart = 0;
      }
      await credits();
      await r.pick([buy, buy, buy, giveBack, change, stop, settle])();
      await credits();
      if (step % 8) continue;
      await syncAll(t.phones, t.carrier, now);
      const each = await three(...PERIODS[period]);
      expect(each.reduce((a, c) => a + c, 0)).toBe(paid - back + apart + waiting(...PERIODS[period]));
      if (period) expect(await three(...PERIODS[0])).toEqual(seen[0]);
      for (const p of t.phones) {
        // What the pages show is that same sum: Money by its own statement, Left to spend's variable part by the engine's inputs.
        for (const days of PERIODS.slice(0, period + 1)) {
          expect(await moneyOut(p, ...days)).toBe(await counts(p, ...days));
          expect((await on(p, () => loadCycleInputs(p.db, cycleFor(24, new Date(`${days[1]}T10:00:00Z`))))).variableSpentCents).toBe(Math.max(0, await variableSpend(p, ...days)));
        }
        const v = (await on(p, () => loadBalance(p.db, now)))!;
        const onTheWay = coming.filter((c) => c.payer === p).reduce((a, c) => a + c.others, 0) - waiting(PERIODS[0][0], PERIODS[1][1], p);
        expect((await left(p)) - (await counts(p, PERIODS[0][0], PERIODS[1][1]))).toBe(v.balanceCents + onTheWay);
      }
    }
    expect([period, buys.length > 10]).toEqual([1, true]);
  }, 120_000);
});
