import { eq } from 'drizzle-orm';
import { makeTestDb } from '@/data/__tests__/testDb';
import { listBudgetsWithSpend } from '@/data/repos/budgets';
import { categoryActualsMany, categorySpendMany, loadCycleInputsMany } from '@/data/repos/cycleBatch';
import { loadCycleInputs } from '@/data/repos/engineInputs';
import { addPurchase, listLiabilities, updateLiabilitiesFromInstalments } from '@/data/repos/liabilities';
import { categoryAndUnbanked, categoryOutMany, categoryTotals, explainFigures, moneyTotals } from '@/data/repos/money';
import { loadDue, loadPayments } from '@/data/repos/payments';
import { setSetting } from '@/data/repos/settings';
import { recordSettlement, removeSplit, setSplit } from '@/data/repos/split';
import { dailySpend } from '@/data/repos/today';
import { addWish, decideWish } from '@/data/repos/wishlist';
import { budgets, cashLog, categories, commitments, incomeSources, liabilityPurchases, receipts, shareSettlements, transactions, wishlist } from '@/data/schema';
import { cycleQuantities } from '@/engine/budget';
import { cycleFor, type Cycle } from '@/engine/cycle';
import type { ResolvedPeriod } from '@/engine/period';
import { CATEGORY_KEY } from '@/lib/categoryKeys';
import { leaveHousehold } from '../household';
import { loadBalance } from '../settle';
import { keepInPlan, settlesUp } from '../settleUp';
import { bankRow, EARLY, moneyBack, on, pair2, receiptToShare, seedPhone, sharePurchase, syncAll, syncBoth, threePhones, twoPhones, type Phone } from '../testHelpers';

jest.mock('@/integrations/secrets/registry', () => { const m = (() => ({
  getSecret: async (k: string) => require('../testHelpers').phoneStore().get(k) ?? null,
  setSecret: async (k: string, v: string) => { require('../testHelpers').phoneStore().set(k, v); },
  deleteSecret: async (k: string) => { require('../testHelpers').phoneStore().delete(k); },
}))(); return { secretStore: () => ({ get: m.getSecret, set: m.setSecret, delete: m.deleteSecret }) }; });

// Clarity C8, Tasks 2 and 2b: the cases of the stage's amendments (part 0.3) as what each page shows, on both phones, per period. "Me" is a (Sam), b is Sara.
// Payday is the 24th. Every page is read as the app reads it; the figures are the difference with the same phone without the case.
const { groceries, clothing, cash, coffee, household, housing, income, other, outstanding, refund, taxes, insurance } = CATEGORY_KEY;
const day = (d: string) => new Date(`${d}T10:00:00Z`);
const OCT = cycleFor(24, day('2026-10-04')), NOV = cycleFor(24, day('2026-11-04')), DEC = cycleFor(24, day('2026-12-04'));
const OVER = day('2026-12-31'); // by then every credit has come, every bill of these periods is behind us
beforeEach(() => { jest.useFakeTimers({ now: OVER, doNotFake: ['hrtime', 'nextTick', 'performance', 'queueMicrotask', 'requestAnimationFrame', 'cancelAnimationFrame', 'requestIdleCallback', 'cancelIdleCallback', 'setImmediate', 'clearImmediate', 'setInterval', 'clearInterval', 'setTimeout', 'clearTimeout'] }); });
afterEach(() => { jest.useRealTimers(); });

type Two = Awaited<ReturnType<typeof twoPhones>>;
const BASE = 40000; // of each phone's own groceries in each period, so that no figure stops at zero
async function own(p: Phone): Promise<void> {
  for (const d of ['2026-10-01', '2026-11-01', '2026-12-01']) await bankRow(p, { day: d, cents: -BASE, category: groceries });
  const id = async (key: string) => (await p.db.select({ id: categories.id }).from(categories).where(eq(categories.key, key)))[0].id;
  for (const key of [groceries, clothing, taxes]) await p.db.insert(budgets).values({ categoryId: await id(key), limitCents: 50000, createdAt: 't' });
}
async function two(): Promise<Two> {
  const t = await twoPhones();
  for (const p of [t.a, t.b]) await own(p);
  return t;
}
const sync = (t: Two, at = '2026-10-04') => syncBoth(t.a, t.b, t.carrier, day(at));
const paydays = (t: Two) => Promise.all([t.a, t.b].map((p) => setSetting(p.db, 'payday', 24))); // for what looks at the period of today
const period = (c: Pick<Cycle, 'start' | 'end'>) => { const w = { start: c.start, end: c.end, days: 30 }; return { window: w, compare: w } as ResolvedPeriod; };

interface Pages { /** What the case takes off Left to spend. */ spent: number; budgets: Partial<Record<string, number>>; bars: number; /** Money's Out. */ out: number }
/** Every page of one phone in one period, and that those that show one thing in two places agree. */
async function pages(p: Phone, c: Cycle): Promise<Pages> {
  return on(p, async () => {
    const inputs = await loadCycleInputs(p.db, c);
    expect((await loadCycleInputsMany(p.db, [NOV, c, OCT]))[1]).toEqual(inputs);
    const q = cycleQuantities(inputs);
    const list = await listBudgetsWithSpend(p.db, c.start, c.end);
    expect((await categoryActualsMany(p.db, [DEC, c]))[1].map((b) => [b.categoryKey, b.spentCents])).toEqual(list.map((b) => [b.key, b.spentCents]));
    const bars = (await dailySpend(p.db, c.start, c.end)).reduce((a, x) => a + x, 0);
    const { now } = await moneyTotals(p.db, period(c));
    const rows = await categoryTotals(p.db, period(c));
    expect(rows.reduce((a, r) => a + r.cents, 0)).toBe(now.outCents);
    for (const r of rows) {
      expect(await categoryOutMany(p.db, [NOV, c], r.key)).toEqual([expect.any(Number), r.cents]);
      expect((await categoryAndUnbanked(p.db, c, r.key)).moneyCents).toBe(r.cents);
    }
    const scoped = await Promise.all((['mine', 'shared'] as const).map((s) => moneyTotals(p.db, period(c), s)));
    expect(scoped[0].now.outCents + scoped[1].now.outCents).toBe(now.outCents);
    for (const scope of ['all', 'mine', 'shared'] as const) {
      const { figures, parts } = await explainFigures(p.db, period(c), scope);
      expect(figures).toEqual((await moneyTotals(p.db, period(c), scope)).now);
      expect(parts.reduce((a, x) => a + x.cents, 0)).toBe(figures.outCents);
    }
    const spentOn = Object.fromEntries(list.map((b) => [b.key, b.spentCents - (b.key === groceries ? BASE : 0)]).filter(([, x]) => x !== 0));
    return { spent: 0 - (q.safeCents + BASE), budgets: spentOn, bars: bars - BASE, out: now.outCents - BASE };
  });
}
/** What Sara (or whoever comes first) owes this phone; below zero: what this phone owes. */
const owed = async (p: Phone, at = '2026-12-30'): Promise<number> => (await on(p, () => loadBalance(p.db, day(at))))!.rows.reduce((a, r) => a + r.cents, 0);
const categoryId = async (p: Phone, key: string) => (await p.db.select({ id: categories.id }).from(categories).where(eq(categories.key, key)))[0].id;

/** I pay, and Sara has `hers` of it. */
async function bought(t: Two, o: { day?: string; cents?: number; hers?: number; category?: string; by?: 'a' | 'b' } = {}): Promise<{ tx: number; share: string }> {
  const { day: d = '2026-10-10', cents = 10000, category = groceries, by = 'a' } = o;
  const p = t[by], tx = await bankRow(p, { day: d, cents: -cents, category });
  const share = await sharePurchase(p, { transactionId: tx }, { cents, others: { [by === 'a' ? t.B : t.A]: o.hers ?? cents / 2 }, day: d, category }, day(d));
  await sync(t, d);
  return { tx, share };
}
/** Sara pays me, and both phones know which row it was. Filed as a rule or the AI would file it: as spending. */
async function settled(t: Two, cents: number, o: { day?: string; credit?: string; debit?: string } = {}): Promise<{ credit: number; debit: number }> {
  const d = o.day ?? '2026-10-12';
  const credit = await bankRow(t.a, { day: d, cents, category: o.credit ?? other }), debit = await bankRow(t.b, { day: d, cents: -cents, category: o.debit ?? other });
  await on(t.a, () => recordSettlement(t.a.db, { fromId: t.B, toId: t.A, amountCents: cents, day: d }, day(d)));
  await sync(t, d);
  await t.a.db.update(shareSettlements).set({ transactionId: credit });
  await t.b.db.update(shareSettlements).set({ transactionId: debit });
  return { credit, debit };
}

const both = async (t: Two, c: Cycle) => [await pages(t.a, c), await pages(t.b, c)];
/** One figure on every page: Left to spend, the budget, the day bars and Out. */
const all = (cents: number, category: string = groceries): Pages => ({ spent: cents, budgets: cents ? { [category]: cents } : {}, bars: cents, out: cents });

describe('the cases, as each page shows them', () => {
  test('1 and 2: € 100 of groceries: 50 for each of us on every page; Sara pays her 50, and nothing moves', async () => {
    const t = await two();
    await bought(t);
    expect(await both(t, OCT)).toEqual([all(5000), all(5000)]);
    expect([await owed(t.a), await owed(t.b)]).toEqual([5000, -5000]);
    await settled(t, 5000);
    expect(await both(t, OCT)).toEqual([all(5000), all(5000)]);
    expect([await owed(t.a), await owed(t.b)]).toEqual([0, 0]);
    expect(await both(t, NOV)).toEqual([all(0), all(0)]);
  });

  test('3: settled and then refunded in full: nothing in all, and I owe her 50; the bars keep the day it was bought', async () => {
    const t = await two();
    const { tx } = await bought(t);
    await settled(t, 5000);
    await moneyBack(t.a, { transactionId: tx }, { day: '2026-10-14', cents: 10000 }, day('2026-10-14'));
    await sync(t, '2026-10-14');
    expect(await both(t, OCT)).toEqual([{ spent: 0, budgets: { [groceries]: 5000 }, bars: 5000, out: 0 }, { spent: 0, budgets: {}, bars: 5000, out: 0 }]); // my credit is filed as a refund, not as groceries
    expect([await owed(t.a), await owed(t.b)]).toEqual([-5000, 5000]);
  });

  test('3b and 4b: the refund in the next period: the first one stays, and what came back is in the second', async () => {
    const t = await two();
    const { tx } = await bought(t);
    const seventy = await bought(t, { hers: 3000 });
    await moneyBack(t.a, { transactionId: tx }, { day: '2026-11-03', cents: 10000 }, day('2026-11-03'));
    await moneyBack(t.a, { transactionId: seventy.tx }, { day: '2026-11-04', cents: 4000 }, day('2026-11-04'));
    await sync(t, '2026-11-04');
    expect((await both(t, OCT)).map((x) => [x.spent, x.budgets[groceries], x.out])).toEqual([[12000, 12000, 12000], [8000, 8000, 8000]]);
    expect((await both(t, NOV)).map((x) => [x.spent, x.out])).toEqual([[-7800, -7800], [-6200, -6200]]);
    expect([await owed(t.a), await owed(t.b)]).toEqual([1800, -1800]);
  });

  test('4: € 40 of it refunded: 30 and 30', async () => {
    const t = await two();
    const { tx } = await bought(t);
    await moneyBack(t.a, { transactionId: tx }, { day: '2026-10-14', cents: 4000, category: groceries }, day('2026-10-14'));
    await sync(t, '2026-10-14');
    expect((await both(t, OCT)).map((x) => [x.spent, x.budgets[groceries], x.out])).toEqual([[3000, 3000, 3000], [3000, 3000, 3000]]);
    expect(await owed(t.a)).toBe(3000);
  });

  describe('an order paid later, € 309 in three parts', () => {
    /** Ordered on 5 October, the parts due on 5 October, 4 November and 4 December; `paid`: the bank's debits so far. */
    async function klarna(paid = ['2026-10-05', '2026-11-04'], sharedOn = '2026-10-05') {
      const t = await two();
      await paydays(t);
      await on(t.a, () => addPurchase(t.a.db, { provider: 'klarna', merchant: 'Shop', amountCents: 30900, plan: 'in_3', categoryId: null, firstDue: '2026-10-05', date: '2026-10-05' }));
      const [{ tx }] = await t.a.db.select({ tx: liabilityPurchases.transactionId }).from(liabilityPurchases);
      await t.a.db.update(transactions).set({ categoryId: await categoryId(t.a, clothing) }).where(eq(transactions.id, tx!));
      for (const d of paid) { const id = await bankRow(t.a, { day: d, cents: -10300, category: outstanding, displayName: 'Klarna', merchantKey: 'name:KLARNA' }); await on(t.a, () => updateLiabilitiesFromInstalments(t.a.db, [id], day(d))); }
      const share = await sharePurchase(t.a, { transactionId: tx! }, { cents: 30900, others: { [t.B]: 15450 }, day: '2026-10-05', category: clothing }, day(sharedOn));
      await sync(t, sharedOn);
      return { ...t, tx: tx!, share };
    }

    test('5: € 51,50 a part for me, € 154,50 on the day of the order for her; Due, "left after" and what is owed keep the whole € 309', async () => {
      const t = await klarna();
      expect(await pages(t.a, OCT)).toEqual({ spent: 5150, budgets: { [clothing]: 15450 }, bars: 15450, out: 5150 });
      expect((await pages(t.a, NOV)).spent).toBe(5150);
      expect(await pages(t.b, OCT)).toEqual(all(15450, clothing));
      expect((await both(t, DEC)).map((x) => [x.spent, x.out])).toEqual([[5150, 0], [0, 0]]); // the third part is not paid, so it has not left the account
      expect(await owed(t.a)).toBe(15450);
      const on1 = day('2026-12-01'), on6 = day('2026-12-06');
      expect((await on(t.a, () => loadPayments(t.a.db, on1, 60))).payments.filter((x) => x.source === 'outstanding').map((x) => [x.day, x.amountCents])).toEqual([['2026-12-04', 10300]]);
      expect((await on(t.a, () => loadDue(t.a.db, on6))).openCents).toBe(10300);
      expect((await on(t.a, () => listLiabilities(t.a.db, on1))).map((l) => l.currentBalanceCents)).toEqual([10300]);
    });

    test('divided 70 / 30 after the first part: that part stays 51,50, the two to come hold the rest', async () => {
      const t = await klarna();
      await sharePurchase(t.a, { transactionId: t.tx }, { cents: 30900, others: { [t.B]: 9270 }, day: '2026-10-05', category: clothing }, day('2026-10-28'));
      await sync(t, '2026-10-28');
      expect([(await pages(t.a, OCT)).spent, (await pages(t.a, NOV)).spent, (await pages(t.a, DEC)).spent]).toEqual([5150, 8240, 8240]); // 216,30 in all
      expect((await both(t, NOV)).map((x) => x.out)).toEqual([8240, -6180]);
      expect(await owed(t.a)).toBe(9270);
    });

    test('no longer shared after the first part: her part of it comes back to me on that day, and the parts to come are mine', async () => {
      const t = await klarna();
      await on(t.a, () => removeSplit(t.a.db, t.share, day('2026-10-28')));
      await sync(t, '2026-10-28');
      expect([(await pages(t.a, OCT)).spent, (await pages(t.a, NOV)).spent, (await pages(t.a, DEC)).spent]).toEqual([5150, 15450, 10300]); // 309 in all
      expect((await pages(t.b, NOV)).spent).toBe(-15450);
      expect(await owed(t.a)).toBe(0);
    });

    test('shared in November, after the period of its first part has closed (D-2): October stays 103, and what she owes comes off from that day on', async () => {
      const t = await klarna(undefined, '2026-11-10');
      expect((await both(t, OCT)).map((x) => [x.spent, x.out])).toEqual([[10300, 10300], [0, 0]]);
      expect((await both(t, NOV)).map((x) => [x.spent, x.out])).toEqual([[5150, 5150], [15450, 15450]]);
      expect((await both(t, DEC)).map((x) => x.spent)).toEqual([0, 0]); // 154,50 in all for each of us
      expect(await owed(t.a)).toBe(15450);
    });
  });

  test('6: the rent of € 990, paid by me: 495 for each, in Left to spend and in Out, in the period of its day', async () => {
    const t = await two();
    const [{ id }] = await t.a.db.insert(commitments).values({ label: 'Rent', amountCents: 99000, cadence: 'monthly', dueDay: 1, categoryId: await categoryId(t.a, housing), confirmed: 1, active: 1 }).returning({ id: commitments.id });
    await on(t.a, () => setSplit(t.a.db, { kind: 'commitment', attachedId: id, label: 'Rent', amountCents: 99000, payerId: t.A, mode: 'equal', since: '2026-09-24', cadence: 'monthly', dueDay: 1, categoryKey: housing }, day('2026-09-25')));
    await sync(t);
    for (const d of ['2026-10-01', '2026-10-31']) await bankRow(t.a, { day: d, cents: -99000, category: housing, commitmentId: id }); // the second one is a day early
    for (const c of [OCT, NOV]) expect((await both(t, c)).map((x) => [x.spent, x.budgets, x.bars, x.out])).toEqual([[49500, {}, 0, 49500], [49500, {}, 0, 49500]]);
    expect((await on(t.a, () => explainFigures(t.a.db, period(OCT)))).parts.find((x) => x.key === housing)).toMatchObject({ fixed: true, cents: 49500 });
    expect((await on(t.b, () => categoryTotals(t.b.db, period(OCT)))).find((x) => x.key === housing)).toEqual({ key: housing, label: 'Wonen', kind: 'fixed', cents: 49500, beforeCents: 49500, deltaCents: 0 });
    expect((await on(t.a, () => moneyTotals(t.a.db, period(OCT), 'mine'))).now.outCents).toBe(BASE);
    // nothing left the account for December's bill, so nothing comes off it; her part of it counts on its day all the same
    expect([(await pages(t.a, DEC)).out, (await pages(t.b, DEC)).out]).toEqual([0, 49500]);
    // Debited a day early: my part from that day on, as in Left to spend, and hers from the day after it fell due, as in the balance.
    for (const [today, hers] of [['2026-10-31', 0], ['2026-11-01', 0], ['2026-11-02', 49500]] as const) {
      jest.setSystemTime(day(today));
      expect([today, (await pages(t.a, NOV)).out, (await pages(t.b, NOV)).out]).toEqual([today, 49500, hers]);
    }
  });

  test('7: a yearly bill of € 240: € 10 a period is set aside on both phones, and nothing leaves an account before its day', async () => {
    const t = await two();
    const [{ id }] = await t.a.db.insert(commitments).values({ label: 'Policy', amountCents: 24000, cadence: 'yearly', dueDay: 1, dueMonth: 5, categoryId: await categoryId(t.a, insurance), confirmed: 1, active: 1 }).returning({ id: commitments.id });
    await on(t.a, () => setSplit(t.a.db, { kind: 'commitment', attachedId: id, label: 'Policy', amountCents: 24000, payerId: t.A, mode: 'equal', since: '2026-09-24', cadence: 'yearly', dueDay: 1, dueMonth: 5, categoryKey: insurance }, day('2026-09-25')));
    await sync(t);
    for (const c of [OCT, NOV]) expect((await both(t, c)).map((x) => [x.spent, x.out])).toEqual([[1000, 0], [1000, 0]]);
  });

  test('8: € 100 of which € 30 is mine alone: 65 and 35', async () => {
    const t = await two();
    await bought(t, { hers: 3500 });
    expect(await both(t, OCT)).toEqual([all(6500), all(3500)]);
  });

  test('9: a receipt of € 90 shared at the till, its debit two days later: nothing here before it, then 45', async () => {
    const t = await two();
    const { receiptId, purchaseId } = await receiptToShare(t.a, { day: '2026-10-10', cents: 9000 });
    await sharePurchase(t.a, { purchaseId }, { cents: 9000, others: { [t.B]: 4500 }, day: '2026-10-10' }, day('2026-10-10'));
    await sync(t, '2026-10-10');
    expect(await both(t, OCT)).toEqual([all(0), all(4500)]);
    const tx = await bankRow(t.a, { day: '2026-10-12', cents: -9000, category: groceries });
    await t.a.db.update(receipts).set({ transactionId: tx }).where(eq(receipts.id, receiptId));
    expect(await both(t, OCT)).toEqual([all(4500), all(4500)]);
  });

  test('10: Sara pays on the 22nd, one day before the period ends: 50 for each of us in that period', async () => {
    const t = await two();
    await bought(t, { by: 'b', day: '2026-10-22' });
    expect(await both(t, OCT)).toEqual([all(5000), all(5000)]);
    expect(await both(t, NOV)).toEqual([all(0), all(0)]);
    expect(await owed(t.a)).toBe(-5000);
  });

  describe('what comes in when its period has closed counts on the day it comes in (D-2, P-10)', () => {
    test('10: Sara pays on 22 October and I open her file on the 27th: 50 for me in my new period, and in hers when she bought it', async () => {
      const t = await two();
      await paydays(t);
      const tx = await bankRow(t.b, { day: '2026-10-22', cents: -10000, category: groceries });
      await sharePurchase(t.b, { transactionId: tx }, { cents: 10000, others: { [t.A]: 5000 }, day: '2026-10-22' }, day('2026-10-22'));
      await sync(t, '2026-10-27');
      expect(await both(t, OCT)).toEqual([all(0), all(5000)]);
      expect(await both(t, NOV)).toEqual([all(5000), all(0)]);
      expect(await owed(t.a)).toBe(-5000);
      await sync(t, '2026-11-25'); // the same record again, and an edit of it, move nothing
      expect((await both(t, NOV)).map((x) => x.spent)).toEqual([5000, 0]);
    });

    test('10b: I pay 100 on 10 October and share it on 2 November: October stays 100, and in November 50 comes off mine and 50 counts for her', async () => {
      const t = await two();
      await paydays(t);
      const tx = await bankRow(t.a, { day: '2026-10-10', cents: -10000, category: groceries });
      await sharePurchase(t.a, { transactionId: tx }, { cents: 10000, others: { [t.B]: 5000 }, day: '2026-10-10' }, day('2026-11-02'));
      await sync(t, '2026-11-02');
      expect(await both(t, OCT)).toEqual([all(10000), all(0)]);
      expect(await both(t, NOV)).toEqual([{ ...all(-5000), bars: 0 }, all(5000)]);
      expect(await owed(t.a)).toBe(5000);
    });

    test('a refund of 40 that came on 20 October and whose mail is read on 10 November: the 40 is October\'s, her 20 of it November\'s', async () => {
      const t = await two();
      await paydays(t);
      const { tx } = await bought(t);
      await moneyBack(t.a, { transactionId: tx }, { day: '2026-10-20', cents: 4000 }, day('2026-11-10'));
      await sync(t, '2026-11-10');
      expect(await both(t, OCT)).toEqual([{ spent: 1000, budgets: { [groceries]: 5000 }, bars: 5000, out: 1000 }, all(5000)]);
      expect(await both(t, NOV)).toEqual([{ spent: 2000, budgets: {}, bars: 0, out: 2000 }, { ...all(-2000), bars: 0 }]);
      expect(await owed(t.a)).toBe(3000);
    });
  });

  test('11: € 500 from Sara that was found as income: it is in no figure of either phone, not in In and not as received', async () => {
    const t = await two();
    const { credit } = await settled(t, 50000, { credit: income, debit: housing });
    expect(await both(t, OCT)).toEqual([all(0), all(0)]);
    expect((await on(t.a, () => moneyTotals(t.a.db, period(OCT)))).now).toMatchObject({ inCents: 0, keptCents: 0 - BASE });
    const [{ id }] = await t.a.db.insert(incomeSources).values({ label: 'Sara', amountCents: 50000, cadence: 'monthly', isPrimary: 0, confirmed: 0, active: 1 }).returning({ id: incomeSources.id });
    await t.a.db.update(transactions).set({ incomeSourceId: id }).where(eq(transactions.id, credit));
    expect((await on(t.a, () => loadCycleInputs(t.a.db, OCT))).receivedIncomeCents).toBe(0);
    expect((await on(t.a, () => moneyTotals(t.a.db, period(OCT)))).now).toMatchObject({ inCents: 0 });
    expect(await both(t, OCT)).toEqual([all(0), all(0)]);
  });

  test('11, with that source in the plan: the 500 is not counted on before I have said what it is (G-4); after "Keep" it is, after "It settles up" never', async () => {
    for (const keep of [true, false]) {
      const t = await two();
      const hers = { counterpartyIban: 'NL00TEST0000000011', counterpartyName: 'S. Example', displayName: 'S. Example', merchantKey: 'iban:NL00TEST0000000011' };
      const [{ id }] = await t.a.db.insert(incomeSources).values({ label: 'S. Example', amountCents: 50000, cadence: 'monthly', dayOfMonth: 12, isPrimary: 0, confirmed: 1, active: 1, merchantKey: hers.merchantKey }).returning({ id: incomeSources.id });
      const credit = await bankRow(t.a, { day: '2026-10-12', cents: 50000, category: income, incomeSourceId: id, ...hers });
      expect((await pages(t.a, OCT)).spent).toBe(-50000); // as far as the app can tell it is an income like any other
      await on(t.a, () => recordSettlement(t.a.db, { fromId: t.B, toId: t.A, amountCents: 50000, day: '2026-10-12', transactionId: credit }, day('2026-10-12')));
      expect([(await pages(t.a, OCT)).spent, (await pages(t.a, NOV)).spent]).toEqual([0, 0]);
      await on(t.a, async () => { await (keep ? keepInPlan(t.a.db, { kind: 'income', id }) : settlesUp(t.a.db, { kind: 'income', id }, day('2026-10-12'))); });
      expect([(await pages(t.a, OCT)).spent, (await pages(t.a, NOV)).spent]).toEqual(keep ? [-50000, -50000] : [0, 0]);
    }
  });

  test('12: a shared wish of € 80 that Sara marked as bought is hers: nothing here, 80 there; one I bought is mine, also when sharing was off by then', async () => {
    const t = await pair2(['wish'], EARLY);
    for (const p of [t.a, t.b]) { await seedPhone(p); await own(p); }
    const at = day('2026-10-10');
    const wish = await on(t.a, () => addWish(t.a.db, { label: 'Lamp', amountCents: 8000 }, day('2026-10-04')));
    await syncBoth(t.a, t.b, t.carrier, day('2026-10-04'));
    await on(t.b, () => decideWish(t.b.db, 1, 'bought', at));
    await syncBoth(t.a, t.b, t.carrier, at);
    expect([(await pages(t.a, OCT)).spent, (await pages(t.b, OCT)).spent]).toEqual([0, 8000]);
    const mine = await on(t.a, () => addWish(t.a.db, { label: 'Chair', amountCents: 3000 }, day('2026-10-04')));
    await on(t.a, () => decideWish(t.a.db, mine, 'bought', at));
    await syncBoth(t.a, t.b, t.carrier, at);
    expect([(await pages(t.a, OCT)).spent, (await pages(t.b, OCT)).spent]).toEqual([3000, 8000]);
    await t.a.db.update(wishlist).set({ decidedAt: '2026-10-12T10:00:00.000Z' }).where(eq(wishlist.id, wish)); // decided here, after the last word that was sent: her clock is an older one
    expect((await pages(t.a, OCT)).spent).toBe(11000);
  });

  test('14: Sara leaves: here all stays as it was; there her purchases are whole again, mine are gone and what she paid me counts', async () => {
    const t = await two();
    await bought(t);
    await bought(t, { by: 'b', cents: 6000 });
    await settled(t, 1000);
    expect(await both(t, OCT)).toEqual([all(8000), all(8000)]);
    await on(t.b, () => leaveHousehold(t.b.db, day('2026-10-13'), t.carrier));
    await sync(t, '2026-10-13');
    expect(await pages(t.a, OCT)).toEqual(all(8000));
    expect((await pages(t.b, OCT)).spent).toBe(7000);
  });

  test('16: a municipal tax of € 300 that is no fixed cost: no part of my Left to spend, as any such row; 150 of hers; half in both budgets and in Out', async () => {
    const t = await two();
    await bought(t, { cents: 30000, category: taxes });
    expect(await both(t, OCT)).toEqual([{ spent: 0, budgets: { [taxes]: 15000 }, bars: 0, out: 15000 }, all(15000, taxes)]);
  });

  test('17: cleaning of € 60, shared as a payment and then found as a monthly cost: hers comes off that cost, in the period of the payment only', async () => {
    const t = await two();
    const { tx, share } = await bought(t, { cents: 6000, category: household });
    const [{ id }] = await t.a.db.insert(commitments).values({ label: 'Cleaning', amountCents: 6000, cadence: 'monthly', dueDay: 10, categoryId: await categoryId(t.a, household), confirmed: 1, active: 1 }).returning({ id: commitments.id });
    await t.a.db.update(transactions).set({ commitmentId: id }).where(eq(transactions.id, tx));
    expect(await both(t, OCT)).toEqual([{ spent: 3000, budgets: {}, bars: 0, out: 3000 }, { spent: 3000, budgets: {}, bars: 3000, out: 3000 }]);
    const q = cycleQuantities(await on(t.a, () => loadCycleInputs(t.a.db, OCT)));
    expect([q.fixedForLeft, q.fixedDueCents, q.fixedPaidCents, q.fixedRemainingCents]).toEqual([[{ id, label: 'Cleaning', amountCents: 3000 }], 3000, 3000, 0]);
    expect((await pages(t.a, NOV)).spent).toBe(6000); // the next bill is not shared yet
    // No longer shared in December: her part of the October payment is mine again, in December.
    await on(t.a, () => removeSplit(t.a.db, share, day('2026-12-01')));
    await sync(t, '2026-12-01');
    expect((await both(t, OCT)).map((x) => x.spent)).toEqual([3000, 3000]);
    expect((await both(t, DEC)).map((x) => x.spent)).toEqual([9000, -3000]);
  });

  test('17b: the same for a yearly cost that is set aside for: the reserve goes on, and her part of the bill is back in the period it was paid', async () => {
    const t = await two();
    const { tx } = await bought(t, { cents: 24000, category: household });
    const [{ id }] = await t.a.db.insert(commitments).values({ label: 'Boiler', amountCents: 24000, cadence: 'yearly', dueDay: 10, dueMonth: 10, categoryId: await categoryId(t.a, household), confirmed: 1, active: 1 }).returning({ id: commitments.id });
    await t.a.db.update(transactions).set({ commitmentId: id }).where(eq(transactions.id, tx));
    const q = cycleQuantities(await on(t.a, () => loadCycleInputs(t.a.db, OCT)));
    expect([q.reserveCents, q.fixedForLeft, q.unreservedCents]).toEqual([2000, [{ id, label: 'Boiler', amountCents: -12000 }], -12000]);
    expect((await pages(t.a, NOV)).spent).toBe(2000);
  });

  test('18: € 100,01 over three phones: every cent is in one place on every page', async () => {
    const t = await threePhones();
    for (const p of t.phones) await own(p);
    const tx = await bankRow(t.a, { day: '2026-10-10', cents: -10001, category: groceries });
    await sharePurchase(t.a, { transactionId: tx }, { cents: 10001, others: { [t.B]: 3334, [t.C!]: 3333 }, day: '2026-10-10' }, day('2026-10-10'));
    await syncAll(t.phones, t.carrier, day('2026-10-10'));
    expect(await Promise.all(t.phones.map((p) => pages(p, OCT)))).toEqual([all(3334), all(3334), all(3333)]);
  });

  test('19: divided 70 / 30 a month later: October stays, and the 20 moves in November', async () => {
    const t = await two();
    const { tx } = await bought(t);
    await sharePurchase(t.a, { transactionId: tx }, { cents: 10000, others: { [t.B]: 3000 }, day: '2026-10-10' }, day('2026-11-10'));
    await sync(t, '2026-11-10');
    expect(await both(t, OCT)).toEqual([all(5000), all(5000)]);
    expect(await both(t, NOV)).toEqual([all(2000), { ...all(-2000), bars: 0 }]); // a day has no bar below zero
    expect(await owed(t.a)).toBe(3000);
  });

  test('19b: 20 less, and her part goes up all the same: the 10 more is spending of hers on that day, with a bar', async () => {
    const t = await two();
    const { tx } = await bought(t);
    await sharePurchase(t.a, { transactionId: tx }, { cents: 8000, others: { [t.B]: 6000 }, day: '2026-10-10' }, day('2026-11-10'));
    await sync(t, '2026-11-10');
    expect(await pages(t.b, NOV)).toEqual(all(1000));
  });

  test('20: she takes € 50 from a machine and hands it to me: 50 and 100 there until she notes it, and we are even', async () => {
    const t = await two();
    await bought(t);
    await bankRow(t.b, { day: '2026-10-11', cents: -5000, category: cash });
    await on(t.a, () => recordSettlement(t.a.db, { fromId: t.B, toId: t.A, amountCents: 5000, day: '2026-10-11' }, day('2026-10-11')));
    await sync(t, '2026-10-11');
    expect((await both(t, OCT)).map((x) => x.spent)).toEqual([5000, 10000]);
    expect(await owed(t.a)).toBe(0);
  });
});

describe('the edges of the readers', () => {
  test('a payment that was shared and then filed as cash comes off the spending and off the withdrawals once, when cash was noted in the period', async () => {
    const t = await two();
    const { tx } = await bought(t);
    await t.a.db.update(transactions).set({ categoryId: await categoryId(t.a, cash) }).where(eq(transactions.id, tx));
    expect((await pages(t.a, OCT)).spent).toBe(5000);
    await t.a.db.insert(cashLog).values({ amountCents: 1200, categoryId: await categoryId(t.a, coffee), spentAt: '2026-10-11T10:00:00.000Z', source: 'manual' });
    expect((await pages(t.a, OCT)).spent).toBe(1200);
  });

  test('a category that only she spent in has its own name in Money', async () => {
    const t = await two();
    await bought(t, { by: 'b', category: clothing });
    expect((await on(t.a, () => categoryTotals(t.a.db, period(OCT)))).find((r) => r.key === clothing)).toEqual({ key: clothing, label: 'Kleding', kind: 'variable', cents: 5000, beforeCents: 5000, deltaCents: 0 });
    expect(await on(t.a, () => categorySpendMany(t.a.db, [OCT, NOV], clothing))).toEqual([5000, 0]);
    expect(await on(t.a, () => categoryOutMany(t.a.db, [OCT, NOV], clothing))).toEqual([5000, 0]);
  });

  test('a phone that shares nothing: the figures and the number of statements it had, with a household and without one', async () => {
    const solo = makeTestDb();
    const alone: Phone = { ...solo, store: new Map() };
    await seedPhone(alone); await own(alone);
    const t = await two();
    const reads: Record<string, [number, (p: Phone) => Promise<unknown>]> = {
      budgets: [1, (p) => listBudgetsWithSpend(p.db, OCT.start, OCT.end, null)],
      bars: [1, (p) => dailySpend(p.db, OCT.start, OCT.end)],
      actuals: [3, (p) => categoryActualsMany(p.db, [OCT, NOV])],
      series: [2, (p) => categorySpendMany(p.db, [OCT, NOV], groceries)],
      money: [1, (p) => moneyTotals(p.db, period(OCT))],
      categories: [1, (p) => categoryTotals(p.db, period(OCT))],
      explain: [1, (p) => explainFigures(p.db, period(OCT))],
      out: [1, (p) => categoryOutMany(p.db, [OCT, NOV], groceries)],
      unbanked: [1, (p) => categoryAndUnbanked(p.db, OCT, groceries)],
    };
    const count = async (p: Phone, read: (p: Phone) => Promise<unknown>) => {
      const raw = (p as unknown as { raw: { prepare: (q: string) => unknown } }).raw, prepare = raw.prepare.bind(raw);
      let n = 0;
      raw.prepare = (q: string) => { n++; return prepare(q); };
      const value = await on(p, () => read(p));
      raw.prepare = prepare;
      return { n, value };
    };
    const before = new Map<string, unknown>();
    for (const [name, [n, read]] of Object.entries(reads)) {
      const none = await count(alone, read), with2 = await count(t.a, read);
      expect([name, none.n, with2.n]).toEqual([name, n, n]);
      expect(with2.value).toEqual(none.value);
      before.set(name, with2.value);
    }
    await bought(t); // and one split costs no statement either
    for (const [name, [n, read]] of Object.entries(reads)) {
      const { n: now, value } = await count(t.a, read);
      expect([name, now]).toEqual([name, n]);
      expect(value).not.toEqual(before.get(name));
    }
  });

  test('a debit that is linked to a cost and to nothing else is not touched by a split of another payment', async () => {
    const t = await two();
    const [{ id }] = await t.a.db.insert(commitments).values({ label: 'Cleaning', amountCents: 6000, cadence: 'monthly', dueDay: 10, categoryId: await categoryId(t.a, household), confirmed: 1, active: 1 }).returning({ id: commitments.id });
    await bankRow(t.a, { day: '2026-10-10', cents: -6000, category: household, commitmentId: id });
    await bought(t);
    expect((await pages(t.a, OCT)).spent).toBe(11000);
  });
});
