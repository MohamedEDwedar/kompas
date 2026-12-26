import { eq } from 'drizzle-orm';
import { accounts, goals, shareLinks, shareOutbox, transactions, wishlist } from '@/data/schema';
import { cycleQuantities } from '@/engine/budget';
import { cycleForDay } from '@/engine/cycle';
import type { AffordReady } from '@/engine/afford';
import { plannedInCents, type PlannedSaving } from '@/engine/savings';
import { addDays } from '@/lib/dateMath';
import { goalAdapter } from '@/sharing/adapters/goal';
import { wishAdapter } from '@/sharing/adapters/wish';
import { compareHlc } from '@/sharing/hlc';
import type { ChangeRecord } from '@/sharing/records';
import { setSharedType } from '@/sharing/repo';
import { anyView, affordHome, ask, at, viewOf, type AffordHome } from '@/test-utils/affordHome';
import { loadCycleInputsMany } from '../cycleBatch';
import { loadCycleInputs } from '../engineInputs';
import { listGoals } from '../goals';
import { loadDue, loadPayments } from '../payments';
import { todayCounts } from '../today';
import { buildGoals } from '@/hooks/useGoals';
import { addWish, buyNow, buyWish, decideWish, linkWishTransaction, savePlannedWish, undoBought } from '../wishlist';

// The saving plan that works (Clarity C7, P-5). Payday 24, salary 3.000, rent 2.300 on the 1st: 700 for every period. A weekend in Rome of 2.000 takes at most
// half of that: five times 334 and once 330, from 24 October to 24 March.
const TODAY = '2026-10-14';
const STARTS = ['2026-09-24', '2026-10-24', '2026-11-24', '2026-12-24', '2027-01-24', '2027-02-24', '2027-03-24', '2027-04-24', '2027-05-24'];
async function home(balance = 70000, read: 0 | 1 = 1) {
  const h = await affordHome({ balance, read });
  await h.paid('2026-09-24');
  await h.cost('Huur', 230000, 1, {}, '2026-10-01');
  return h;
}
async function rome(h: AffordHome, o: { fullCents?: number; yourCents?: number; label?: string } = {}) {
  const yourCents = o.yourCents ?? 200000;
  const plan = (await ask(h, TODAY, yourCents)).plan!;
  return savePlannedWish(h.db, { label: o.label ?? 'Rome', fullCents: o.fullCents ?? yourCents, yourCents, plan }, at(TODAY));
}
/** Left to spend of the nine periods, as Today has it; the reader of many periods must say the same, and so must Today's own sum of the savings. */
async function lefts(h: AffordHome) {
  const cycles = STARTS.map((d) => cycleForDay(24, d));
  const one = [];
  for (const c of cycles) one.push(await loadCycleInputs(h.db, c));
  expect(await loadCycleInputsMany(h.db, cycles)).toEqual(one);
  for (const [k, c] of cycles.entries()) expect((await todayCounts(h.db, c)).savingsCents).toBe(one[k].savingsTargetCents);
  return one.map((i) => cycleQuantities(i).safeCents);
}
const goal = async (h: AffordHome) => (await h.db.select().from(goals))[0];
const wish = async (h: AffordHome) => (await h.db.select().from(wishlist))[0];
/** What the plans hold back from `day` on, in Due and in the money check alike. */
const aside = (v: AffordReady, day?: string) => v.money!.savings.filter((x) => x.planId !== undefined && (!day || x.day === day));

test('saved: this period is as it was, the next five have 334 less, the sixth 330, and then it stops', async () => {
  const h = await home();
  expect(await lefts(h)).toEqual([70000, 70000, 70000, 70000, 70000, 70000, 70000, 70000, 70000]);
  await rome(h);
  expect(await lefts(h)).toEqual([70000, 36600, 36600, 36600, 36600, 36600, 37000, 70000, 70000]);
  expect(await goal(h)).toMatchObject({ label: 'Rome', targetCents: 200000, monthlyContributionCents: 33400, startsOn: '2026-10-24', deadline: '2027-03-24', active: 1, private: 1, isBuffer: 0 });
  expect(await wish(h)).toMatchObject({ label: 'Rome', amountCents: 200000, yourCents: null, goalId: 1, fitsOn: '2027-03-24', decideAfter: '2027-03-24', status: 'parked' });
});

test('a goal of before goes on as it did, beside the plan', async () => {
  const h = await home();
  await h.db.insert(goals).values({ label: 'Buffer', targetCents: 300000, monthlyContributionCents: 10000, isBuffer: 1, active: 1 });
  // 600 for every period, so the plan is seven times 286 (the last time 284).
  await rome(h);
  expect(await lefts(h)).toEqual([60000, 31400, 31400, 31400, 31400, 31400, 31400, 31600, 60000]);
});

describe('the answer about the thing itself', () => {
  const planned = async (h: AffordHome) => { const g = await goal(h); return { saving: { id: g.id, startsOn: g.startsOn!, deadline: g.deadline!, monthlyCents: g.monthlyContributionCents, targetCents: g.targetCents } }; };
  const march = async (balance: number) => {
    const h = await home();
    await rome(h);
    await h.db.update(accounts).set({ balanceCents: balance });
    await h.paid(...STARTS.slice(1, 7));
    for (const d of ['2026-11-01', '2026-12-01', '2027-01-01', '2027-02-01', '2027-03-01']) await h.booked(d, -230000, { commitmentId: 1 });
    return h;
  };
  test('on the last day: yes. Nothing comes off Left to spend any more, and the account pays all of it', async () => {
    // 1.670 is put aside and there, + the salary of today. 1.670 + 3.000 - 2.000 - 2.300 - 370 = 0.
    const h = await march(167000);
    expect(await ask(h, '2027-03-24', 200000, await planned(h))).toMatchObject({ answer: 'yes', short: null, savedCents: 200000, sum: { leftCents: 37000, thisCents: 0, remainingCents: 37000 } });
    const less = await march(166999);
    expect((await ask(less, '2027-03-24', 200000, await planned(less))).short).toMatchObject({ day: '2027-04-23', cents: 1 });
  });
  test('halfway: not yet, on the day the plan is ready; without the plan it would be no', async () => {
    // On 24 December 1.002 is put aside, this period's part included. 998 is missing, 366 is left; in January 664, in February 330 of 366; in March nothing.
    const h = await march(66800);
    expect(await ask(h, '2026-12-24', 200000, await planned(h))).toMatchObject({ answer: 'notYet', reason: 'below_zero', fitsOn: '2027-03-24', savedCents: 100200, sum: { leftCents: 36600, thisCents: 99800 } });
    expect((await ask(h, '2026-12-24', 200000)).answer).toBe('no');
  });
  test('another thing beside it: what the plan takes is no reason to call less usual (C-37)', async () => {
    // From 24 October 366 is left for 31 days where 700 is usual, 22,58 a day: 349,99 must stay, so 16,01 is the most; today's amount is 11,80.
    const h = await home();
    await rome(h);
    expect(await ask(h, TODAY, 1601, { on: '2026-10-24' })).toMatchObject({ answer: 'yes', sum: { leftCents: 36600, usualPerDayCents: 2258 } });
    expect((await ask(h, TODAY, 1602, { on: '2026-10-24' })).reason).toBe('tight');
  });
  describe('another thing does not get what the plan put aside', () => {
    // 24 November, the second period, the bank read this morning. 334 of October is there and 3.000 came in: 668 is Rome's by now, 366 is left.
    // 16 fits: 3.334 - 668 - 2.300 - 366 = 0.
    const november = async (balance: number) => {
      const h = await home(70000, 0);
      await rome(h);
      await h.paid('2026-10-24', '2026-11-24');
      await h.booked('2026-11-01', -230000, { commitmentId: 1 });
      await h.db.update(accounts).set({ balanceCents: balance });
      return h;
    };
    test('all of it is still on the account', async () => {
      expect(await ask(await november(333400), '2026-11-24', 1600)).toMatchObject({ answer: 'yes', short: null, sum: { leftCents: 36600 } });
      expect((await ask(await november(333399), '2026-11-24', 1600)).short).toMatchObject({ day: '2026-12-23', cents: 1, beyondDueCents: 0 });
      // A later period takes its own part too.
      expect((await ask(await november(333400), '2026-11-24', 1600, { on: '2027-01-24' })).answer).toBe('yes');
      expect((await ask(await november(333399), '2026-11-24', 1600, { on: '2027-01-24' })).short).toMatchObject({ day: '2027-02-23', cents: 1, beyondDueCents: 0 });
      // The sheet names it, all four parts by then.
      expect((await ask(await november(333399), '2026-11-24', 1600, { on: '2027-01-24' })).heldBack).toEqual([{ day: '2026-11-24', cents: 133600, returns: false, kind: 'plan', name: 'Rome', planId: 1 }]);
    });
    test('the part of October was moved to savings: it is neither on the account nor taken off again', async () => {
      const moved = async (balance: number) => {
        const h = await november(balance);
        await h.db.insert(accounts).values({ provider: 'x', name: 'Spaar', role: 'savings', iban: 'NL00SPAR0000000009', inBudget: 0, createdAt: 't' });
        await h.booked('2026-10-25', -33400, { counterpartyIban: 'NL00SPAR0000000009' });
        return h;
      };
      expect((await ask(await moved(300000), '2026-11-24', 1600)).answer).toBe('yes');
      expect((await ask(await moved(299999), '2026-11-24', 1600)).short).toMatchObject({ cents: 1 });
      expect(aside(await viewOf(await moved(300000), '2026-11-24'), '2026-11-24').map((x) => x.cents)).toEqual([33400]);
    });
    test('bought or let go, it is free again', async () => {
      const h = await november(333400);
      await decideWish(h.db, 1, 'dropped', at('2026-11-24'));
      const v = await viewOf(h, '2026-11-24');
      expect([v.beyondDue, v.money!.savings]).toEqual([[], []]);
    });
  });
  describe('the plan is the reason (C-50)', () => {
    test('a thing that fits without it: the answer names it, with its part of that period', async () => {
      const h = await home();
      await rome(h);
      // 300 on 24 October: 66 of 366 would stay where 349,99 must. Without the plan 400 of 700 would.
      expect(await ask(h, TODAY, 30000, { on: '2026-10-24' })).toMatchObject({ reason: 'tight', blockedBy: { name: 'Rome', cents: 33400 } });
      expect(await ask(h, TODAY, 36000, { on: '2026-10-24' })).toMatchObject({ reason: 'tight', blockedBy: null }); // 340 of 700 is too little too
      expect(await ask(h, TODAY, 36601, { on: '2026-10-24' })).toMatchObject({ reason: 'below_zero', blockedBy: null });
      expect(await ask(h, TODAY, 1600, { on: '2026-10-24' })).toMatchObject({ answer: 'yes', blockedBy: null });
      expect(await ask(h, TODAY, 60000)).toMatchObject({ reason: 'tight', blockedBy: null }); // this period has no part of it
    });
    test('of two plans the one that takes the most', async () => {
      const h = await home();
      await rome(h);
      await rome(h, { yourCents: 90000, label: 'Lamp' }); // five times 180, of 366
      expect(await ask(h, TODAY, 20000, { on: '2026-10-24' })).toMatchObject({ blockedBy: { name: 'Rome', cents: 33400 }, sum: { leftCents: 18600 } });
      const v = await viewOf(h, '2026-11-24');
      expect(aside(v, '2026-11-24')).toEqual([
        { day: '2026-11-24', cents: 66800, name: 'Rome', planId: 1 }, { day: '2026-11-24', cents: 36000, name: 'Lamp', planId: 2 },
      ]);
    });
    test('its own wish: not yet, on the day it is ready, however far; and it is no reason against itself', async () => {
      const h = await home();
      await rome(h);
      expect(await ask(h, TODAY, 200000, await planned(h))).toMatchObject({ answer: 'notYet', reason: 'below_zero', fitsOn: '2027-03-24', blockedBy: null, plan: null });
    });
  });
  test('a second plan sees the first: half of 366 is 183, so 1.000 takes six times 167 (the last time 165)', async () => {
    const h = await home();
    await rome(h);
    expect((await ask(h, TODAY, 100000)).plan).toMatchObject({ perPeriodCents: 16700, periods: 6, lastCents: 16500, startsOn: '2026-10-24', readyOn: '2027-03-24' });
  });
  test('the later periods are the ones Today will show', async () => {
    const h = await home();
    await rome(h);
    expect((await viewOf(h, TODAY)).periods.slice(0, 9).map((p) => p.leftCents)).toEqual(await lefts(h));
  });
});

describe('bought', () => {
  const REST = [70000, 36600, 36600, 36600, 36600, 36600]; // up to 23 March, whatever comes after
  test('by hand on 25 March: that period pays the last 330 and no more', async () => {
    const h = await home();
    const id = await rome(h);
    await decideWish(h.db, id, 'bought', at('2027-03-25'));
    expect(await lefts(h)).toEqual([...REST, 37000, 70000, 70000]);
    expect(await wish(h)).toMatchObject({ status: 'bought', savedCents: 167000 });
    expect(await goal(h)).toMatchObject({ active: 0, deadline: '2027-03-23' });
    // The account pays all of it: until the debit is in, 2.000 is in the balance and not there to spend.
    await h.fresh('2027-03-25');
    expect((await loadDue(h.db, at('2027-03-25'))).openCents).toBe(200000);
    await decideWish(h.db, id, 'bought', at('2027-03-25')); // tapped twice
    expect((await wish(h)).savedCents).toBe(167000);
  });
  const debit = async (h: AffordHome, day: string, categoryId?: number) => { await h.booked(day, -200000, { categoryId: categoryId ?? h.cat.uiteten }); return (await h.db.select().from(transactions)).at(-1)!.id; };
  test('and then the debit comes, in the same period or in the next: 2.000 is paid once', async () => {
    for (const [day, march, april] of [['2027-03-27', 37000, 70000], ['2027-04-25', 70000, 37000]] as const) {
      const h = await home();
      const id = await rome(h);
      await decideWish(h.db, id, 'bought', at('2027-03-25'));
      await linkWishTransaction(h.db, id, await debit(h, day), at('2027-04-26'));
      expect([day, await lefts(h)]).toEqual([day, [...REST, march, april, 70000]]);
    }
  });
  test('the bank shows it before the owner says so', async () => {
    const h = await home();
    const id = await rome(h);
    await linkWishTransaction(h.db, id, await debit(h, '2027-03-26'), at('2027-03-28'));
    expect(await lefts(h)).toEqual([...REST, 37000, 70000, 70000]);
  });
  test('paid on the evening before the last payday, seen after it: it counts where it was paid', async () => {
    // Four parts of 334 are from before 24 February. That period pays 664 instead of 334: 700 - 664 = 36.
    const h = await home();
    const id = await rome(h);
    await linkWishTransaction(h.db, id, await debit(h, '2027-03-23'), at('2027-03-25'));
    expect(await lefts(h)).toEqual([...REST.slice(0, 5), 3600, 70000, 70000, 70000]);
  });
  test('a debit that is not daily spending counts all the same: it is the purchase (C-76)', async () => {
    const h = await home();
    const id = await rome(h);
    await linkWishTransaction(h.db, id, await debit(h, '2027-03-26', h.cat.wonen), at('2027-03-28'));
    expect(await lefts(h)).toEqual([...REST, 37000, 70000, 70000]);
  });
  test('before the plan began: this period pays all of it', async () => {
    const h = await home();
    const id = await rome(h);
    await decideWish(h.db, id, 'bought', at('2026-10-20'));
    expect(await lefts(h)).toEqual([-130000, 70000, 70000, 70000, 70000, 70000, 70000, 70000, 70000]);
  });
  test('with a salary that came early: on 22 December the third part is that period\'s', async () => {
    const h = await home();
    const id = await rome(h);
    await h.paid('2026-10-24', '2026-11-24', '2026-12-22');
    await decideWish(h.db, id, 'bought', at('2026-12-22'));
    expect((await wish(h)).savedCents).toBe(66800);
    const c = cycleForDay(24, '2026-12-22', ['2026-12-22']);
    expect(cycleQuantities(await loadCycleInputs(h.db, c)).safeCents).toBe(70000 - (200000 - 66800));
  });
});

describe('Undo of bought (C-59)', () => {
  test('the wish waits again and its saving plan is whole: every period and the ready day as they were', async () => {
    const h = await home();
    const id = await rome(h);
    const before = [await wish(h), await goal(h), await lefts(h)];
    const bought = await buyWish(h.db, id, at('2027-01-14'));
    expect(bought).toEqual({ id, wasWish: true, plan: { goalId: 1, deadline: '2027-03-24' } });
    expect(await wish(h)).toMatchObject({ status: 'bought', savedCents: 66800 }); // October's and November's; the period of 14 January pays the rest
    expect(await lefts(h)).not.toEqual(before[2]);
    await undoBought(h.db, bought, at('2027-01-14'));
    expect([{ ...(await wish(h)), updatedAt: null }, { ...(await goal(h)), updatedAt: null }, await lefts(h)]).toEqual([{ ...(before[0] as object), updatedAt: null }, { ...(before[1] as object), updatedAt: null }, before[2]]);
  });
  test('without a plan, and in a household: the others hear both', async () => {
    const h = await home();
    await h.share({ id: null, label: 'Internet', cents: 5000, dueDay: 2, payer: 'sa' });
    await setSharedType(h.db, 'wish', true);
    const id = await addWish(h.db, { label: 'Lamp', amountCents: 4000 }, at(TODAY));
    const bought = await buyWish(h.db, id, at(TODAY));
    expect(bought).toEqual({ id, wasWish: true, plan: null });
    await undoBought(h.db, bought, at(TODAY));
    expect(await wish(h)).toMatchObject({ status: 'parked', decidedAt: null, savedCents: null });
    const sent = (await h.db.select().from(shareOutbox)).map((o) => JSON.parse(o.record) as ChangeRecord).sort((x, y) => compareHlc(x.hlc, y.hlc));
    expect(['status', 'decidedAt'].map((field) => sent.filter((x) => x.field === field).at(-1)?.value)).toEqual(['parked', null]);
  });
  test('once its debit came in, there is nothing to undo', async () => {
    const h = await home();
    const id = await rome(h);
    const bought = await buyWish(h.db, id, at('2027-01-14'));
    await h.booked('2027-01-14', -200000, { categoryId: h.cat.overig });
    const [debit] = await h.db.select().from(transactions).where(eq(transactions.bookingDate, '2027-01-14'));
    await linkWishTransaction(h.db, id, debit.id, at('2027-01-14'));
    await undoBought(h.db, bought, at('2027-01-14'));
    expect(await wish(h)).toMatchObject({ status: 'bought', transactionId: debit.id });
    expect(await goal(h)).toMatchObject({ active: 0, deadline: '2026-12-23' });
  });
});

describe('"I bought it" on a yes (C-39)', () => {
  test('it comes off Left to spend at once and nobody else hears of it; Undo removes it', async () => {
    const h = await home();
    await h.share({ id: null, label: 'Internet', cents: 5000, dueDay: 2, payer: 'sa' });
    await setSharedType(h.db, 'wish', true);
    const [left] = await lefts(h);
    const bought = await buyNow(h.db, { label: 'Schoenen', amountCents: 12000, yourCents: null }, at(TODAY));
    expect(bought).toEqual({ id: 1, wasWish: false, plan: null });
    expect(await wish(h)).toMatchObject({ label: 'Schoenen', amountCents: 12000, status: 'bought', private: 1, fitsOn: null, goalId: null });
    expect((await lefts(h))[0]).toBe(left - 12000);
    expect(await h.db.select().from(shareOutbox)).toEqual([]);
    await undoBought(h.db, bought, at(TODAY));
    expect([await wish(h), (await lefts(h))[0]]).toEqual([undefined, left]);
  });
});

test('stopped in January: as let go, but the wish stays, and waits for a day that fits by itself', async () => {
  const h = await home();
  const id = await rome(h);
  expect(await decideWish(h.db, id, 'stop', at('2027-01-14'))).toBeNull();
  expect(await lefts(h)).toEqual([70000, 36600, 36600, 70000, 70000, 70000, 70000, 70000, 70000]);
  expect(await wish(h)).toMatchObject({ status: 'parked', goalId: null, fitsOn: '2027-03-24', savedCents: null });
  expect(await goal(h)).toMatchObject({ active: 0, deadline: '2026-12-23' });
});

test('payday 1, and the salary of November on 30 October: a thing of 28 October has 668 put aside, not 334 (C-55)', async () => {
  const h = await affordHome({ payday: 1, balance: 300000 });
  await h.paid('2026-08-01', '2026-09-01', '2026-10-01', '2026-10-30');
  const [{ id: goalId }] = await h.db.insert(goals).values({ label: 'Fiets', targetCents: 100000, monthlyContributionCents: 33400, startsOn: '2026-08-01', deadline: '2026-10-01', active: 1 }).returning({ id: goals.id });
  const [{ id }] = await h.db.insert(wishlist).values({ label: 'Fiets', amountCents: 100000, goalId, createdAt: 't', decideAfter: '2026-10-01', status: 'parked' }).returning({ id: wishlist.id });
  await h.booked('2026-10-28', -100000, { categoryId: h.cat.overig });
  const [debit] = await h.db.select().from(transactions).where(eq(transactions.bookingDate, '2026-10-28'));
  await linkWishTransaction(h.db, id, debit.id, at('2026-10-31'));
  expect((await wish(h)).savedCents).toBe(66800);
  const paid = ['2026-08-01', '2026-09-01', '2026-10-01', '2026-10-30'];
  const terms = [];
  for (const d of ['2026-08-15', '2026-09-15', '2026-10-15', '2026-10-30']) { const i = await loadCycleInputs(h.db, cycleForDay(1, d, paid)); terms.push(i.savingsTargetCents + i.variableSpentCents); }
  expect(terms).toEqual([33400, 33400, 33200, 0]); // together 1.000
});

describe('two plans, and their money went to savings (C-57)', () => {
  // Rome 2.000 (5 x 334 and 330) and a bike of 1.000 (5 x 167 and 165), both from 24 October to 24 March; 501 a month went to savings, 2.505 by 24 February.
  const march = async (back: number) => {
    const h = await home(0, 0);
    const days = { startsOn: '2026-10-24', deadline: '2027-03-24', active: 1 };
    await h.db.insert(goals).values([{ label: 'Rome', targetCents: 200000, monthlyContributionCents: 33400, ...days }, { label: 'Fiets', targetCents: 100000, monthlyContributionCents: 16700, ...days }]);
    await h.db.insert(accounts).values({ provider: 'x', name: 'Spaar', role: 'savings', iban: 'NL00SPAR0000000009', inBudget: 0, createdAt: 't' });
    for (const d of ['2026-10-25', '2026-11-25', '2026-12-25', '2027-01-25', '2027-02-25']) await h.booked(d, -50100, { counterpartyIban: 'NL00SPAR0000000009' });
    await h.booked('2027-03-24', back, { counterpartyIban: 'NL00SPAR0000000009' });
    await h.paid('2027-02-24', '2027-03-24');
    await h.db.update(accounts).set({ balanceCents: 300000 + back }).where(eq(accounts.id, 1));
    return h;
  };
  const plan = (id: number, monthlyCents: number, targetCents: number) => ({ saving: { id, startsOn: '2026-10-24', deadline: '2027-03-24', monthlyCents, targetCents } });
  // 3.000 + 1.670 = 4.670. Rome 2.000, the rent 2.300, the bike's last part 165 and the 205 that are left to spend: 0.
  test('the money of Rome came back on the day it is ready: yes', async () => {
    expect(await ask(await march(167000), '2027-03-24', 200000, plan(1, 33400, 200000))).toMatchObject({ answer: 'yes' });
    // 1.000 may stay in savings: that is the bike's. One euro more of it would be Rome's.
    expect(await ask(await march(150500), '2027-03-24', 200000, plan(1, 33400, 200000))).toMatchObject({ answer: 'yes' });
    expect(await ask(await march(150400), '2027-03-24', 200000, plan(1, 33400, 200000))).toMatchObject({ reason: 'short', short: { mostCents: 100 } });
  });
  test('or that of the bike', async () => {
    expect(await ask(await march(83500), '2027-03-24', 100000, plan(2, 16700, 100000))).toMatchObject({ answer: 'yes' });
  });
  test('for another thing all of it is held back: the plans have it, here or in savings', async () => {
    const v = await viewOf(await march(167000), '2027-03-24'); // 835 is in savings: the bike's
    expect(aside(v)).toEqual([
      { day: '2027-03-24', cents: 200000, name: 'Rome', planId: 1 }, { day: '2027-03-24', cents: 16500, name: 'Fiets', planId: 2 },
    ]);
  });
});

describe('a plan that ended beside one that runs, and their money went to savings (C-73)', () => {
  // Each plan: its first payday, its last day, whether it runs, and when its thing was bought. The one that runs began on 24 December.
  const RUNS = ['2026-12-24', '2027-05-24', 1] as const;
  test.each<[string, (readonly [string, string, number, string?])[], string | null]>([
    ['no plan runs', [['2026-10-24', '2027-02-23', 0]], null],
    ['only the one that runs', [RUNS], '2026-12-24'],
    ['one that ended beside it', [['2026-10-24', '2027-02-23', 0], RUNS], '2026-10-24'],
    ['one that ended beside that one', [['2026-08-24', '2026-11-23', 0], ['2026-10-24', '2027-02-23', 0], RUNS], '2026-08-24'],
    ['one that ended long before', [['2026-08-24', '2026-10-23', 0], RUNS], '2026-12-24'],
    ['one whose thing was bought in the first days of the one that runs: its period had begun with the salary of 21 December', [['2026-08-24', '2026-12-20', 0], RUNS], '2026-08-24'],
    ['one that was ready in October and bought in January', [['2026-08-24', '2026-10-24', 0, '2027-01-05'], RUNS], '2026-08-24'],
    ['one that began later', [RUNS, ['2027-01-24', '2027-02-23', 0]], '2026-12-24'],
  ])('what was moved is counted from the first of them: %s', async (_name, plans, since) => {
    const h = await home();
    for (const [startsOn, deadline, active, bought] of plans) {
      const [{ id: goalId }] = await h.db.insert(goals).values({ label: 'x', targetCents: 100000, monthlyContributionCents: 20000, startsOn, deadline, active }).returning({ id: goals.id });
      if (bought) await h.db.insert(wishlist).values({ label: 'x', amountCents: 100000, goalId, createdAt: '2026-08-01T10:00:00.000Z', decideAfter: deadline, status: 'bought', decidedAt: `${bought}T10:00:00.000Z` });
    }
    expect((await loadPayments(h.db, at('2027-03-26'), 0)).movedSince).toBe(since);
  });
  const SAVINGS = { counterpartyIban: 'NL00SPAR0000000009' };
  // Rome 2.000 from 24 October (5 x 334 and 330), a bike of 1.000 from 24 December (5 x 167 and 165). Every part was moved. Rome's 1.670 came back on 25 March and
  // the trip was paid. Friday 26 March, 29 days left: 3.000 - 2.300 - 167 = 533 to spend (the last 330 of the trip was put aside before as well).
  const march = async (balance: number) => {
    const h = await home(balance);
    await h.db.insert(goals).values([{ label: 'Rome', targetCents: 200000, monthlyContributionCents: 33400, startsOn: '2026-10-24', deadline: '2027-03-24', active: 1 }, { label: 'Fiets', targetCents: 100000, monthlyContributionCents: 16700, startsOn: '2026-12-24', deadline: '2027-05-24', active: 1 }]);
    const [{ id }] = await h.db.insert(wishlist).values({ label: 'Rome', amountCents: 200000, goalId: 1, createdAt: '2026-10-14T10:00:00.000Z', decideAfter: '2027-03-24', status: 'parked' }).returning({ id: wishlist.id });
    await h.db.insert(accounts).values({ provider: 'x', name: 'Spaar', role: 'savings', iban: 'NL00SPAR0000000009', inBudget: 0, createdAt: 't' });
    for (const [day, cents] of [['2026-10-25', 33400], ['2026-11-25', 33400], ['2026-12-25', 50100], ['2027-01-25', 50100], ['2027-02-25', 50100], ['2027-03-25', -167000]] as const) await h.booked(day, -cents, SAVINGS);
    await h.paid('2027-02-24', '2027-03-24');
    await h.booked('2027-03-25', -200000, { categoryId: h.cat.uiteten });
    await linkWishTransaction(h.db, id, (await h.db.select().from(transactions)).at(-1)!.id, at('2027-03-25'));
    await h.db.update(wishlist).set({ savedCents: 200000 }).where(eq(wishlist.id, id));
    return h;
  };
  test('501 of the bike is in savings and 167 is here: 100 for another thing is yes', async () => {
    const h = await march(300000);
    expect(aside(await viewOf(h, '2027-03-26'), '2027-03-26').map((x) => [x.name, x.cents])).toEqual([['Fiets', 16700]]);
    // 3.000 - 167 - 2.300 - 6 x 18,38 (533 / 29) on 1 April; 3.000 - 167 - 2.300 - 100 - 433 = 0 on the last evening.
    expect((await loadDue(h.db, at('2027-03-26'))).items[0]).toMatchObject({ day: '2027-04-01', leftAfterCents: 42272 });
    expect(await ask(h, '2027-03-26', 10000)).toMatchObject({ answer: 'yes', short: null, sum: { leftCents: 53300 } });
    expect((await ask(await march(299999), '2027-03-26', 10000)).short).toMatchObject({ day: '2027-04-23', cents: 1 });
  });
});

test('let go in January: that period and all after it are whole again, and what is over stays as it was', async () => {
  const h = await home();
  const id = await rome(h);
  await decideWish(h.db, id, 'dropped', at('2027-01-14'));
  expect(await lefts(h)).toEqual([70000, 36600, 36600, 70000, 70000, 70000, 70000, 70000, 70000]);
  expect(await goal(h)).toMatchObject({ active: 0, deadline: '2026-12-23' });
});

test('seven more days: the plan goes on', async () => {
  const h = await home();
  const id = await rome(h);
  await decideWish(h.db, id, 'wait', at('2027-03-24'));
  expect(await lefts(h)).toEqual([70000, 36600, 36600, 36600, 36600, 36600, 37000, 70000, 70000]);
  expect(await wish(h)).toMatchObject({ decideAfter: '2027-03-31', fitsOn: null, goalId: 1 });
});

test('the goal of a plan is not money for a bad month: only its plan says what is put aside', async () => {
  const h = await home();
  await rome(h);
  const [g] = await listGoals(h.db);
  expect(g).toMatchObject({ label: 'Rome', savedCents: 0, plan: { startsOn: '2026-10-24', deadline: '2027-03-24', monthlyCents: 33400, targetCents: 200000 } });
  const row = (periodEnd: string) => buildGoals({ now: at(TODAY), lang: 'en', goals: [g], periodEnd, marks: new Map([[1, { shared: false, private: true, kind: 'added', author: '', hue: '', at: '', first: null, last: null }]]) }).afterBuffer[0];
  // Before it starts, in its second period, and when all of it is there: then the price. It ends with its wish, so there is nothing to edit or to share here.
  expect(row('2026-10-23')).toEqual({ id: 1, label: 'Rome', sub: 'Saving €334 a period, ready on 24 Mar', valueCents: 0, plan: true });
  expect(row('2026-12-23')).toMatchObject({ sub: 'Saving €334 a period, ready on 24 Mar', valueCents: 66800 });
  expect(row('2027-04-23')).toMatchObject({ sub: '€2,000', valueCents: 200000 });
});

describe('with a household', () => {
  const shared = async () => {
    const h = await home();
    await h.share({ id: null, label: 'Internet', cents: 2, dueDay: 28, payer: 'sa' }); // a cent of every period
    for (const type of ['wish', 'goal'] as const) await setSharedType(h.db, type, true);
    return h;
  };
  const linkOf = async (h: AffordHome) => (await h.db.select().from(shareLinks).where(eq(shareLinks.entityType, 'wish')))[0].shareId;
  test('a shared thing of 4.000: your 2.000 is saved, your partner hears of the wish and not of the goal', async () => {
    const h = await shared();
    const id = await rome(h, { fullCents: 400000 });
    expect(await wish(h)).toMatchObject({ amountCents: 400000, yourCents: 200000 });
    expect([...new Set((await h.db.select().from(shareOutbox)).map((x) => (JSON.parse(x.record) as ChangeRecord).entity.type))]).toEqual(['wish']);
    const ids = [];
    for await (const x of goalAdapter.snapshot!(h.db)) ids.push(x);
    expect(ids).toEqual([]);
    // Bought: the till took 4.000, and until a purchase can be split Today falls by all of it but what was put aside (P-6).
    await decideWish(h.db, id, 'bought', at('2027-03-25'));
    expect((await lefts(h))[6]).toBe(70000 - 1 - (400000 - 167000));
  });
  test('your partner buys it, or takes it away: the plan ends', async () => {
    for (const act of ['bought', 'gone'] as const) {
      const h = await shared();
      const id = await rome(h);
      const ctx = { author: 'sa', now: at('2027-01-14') };
      if (act === 'bought') await wishAdapter.apply(h.db, await linkOf(h), { status: 'bought', decidedAt: '2027-01-14T10:00:00.000Z' }, ctx);
      else await wishAdapter.remove(h.db, id, ctx);
      expect([act, (await goal(h)).active, (await goal(h)).deadline]).toEqual([act, 0, '2026-12-23']);
      if (act === 'bought') expect((await wish(h)).savedCents).toBe(66800);
    }
  });
  test('your partner lowers the price: the plan stops at your part of it', async () => {
    const h = await shared();
    await rome(h);
    await wishAdapter.apply(h.db, await linkOf(h), { amountCents: 100000 }, { author: 'sa', now: at(TODAY) });
    // 334, 334, 332
    expect(await lefts(h)).toEqual([70000, 36600, 36600, 36800, 70000, 70000, 70000, 70000, 70000].map((x) => x - 1));
  });
});

test('no payday: a plan of before is still taken off by the calendar month', async () => {
  const h = await affordHome({ payday: null });
  await h.db.insert(goals).values({ label: 'Rome', targetCents: 200000, monthlyContributionCents: 33400, startsOn: '2026-10-24', deadline: '2027-03-24' });
  const c = cycleForDay(null, '2026-11-14');
  expect((await loadCycleInputs(h.db, c)).savingsTargetCents).toBe(33400);
  expect(await anyView(h, TODAY)).toEqual({ ready: false, missing: 'income' });
  await h.db.delete(goals).where(eq(goals.id, 1));
  expect((await loadCycleInputs(h.db, c)).savingsTargetCents).toBe(0);
});

const random = (seed: number) => {
  let a = seed;
  const next = () => { a = (a + 0x6d2b79f5) | 0; let t = Math.imul(a ^ (a >>> 15), 1 | a); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
  return (from: number, to: number) => from + Math.floor(next() * (to - from + 1));
};

test('the readers in SQL take what the pure rule says, for any payday, with plans beside each other', async () => {
  const int = random(7);
  const h = await affordHome({});
  for (const [payday, early] of [[1, 0], [3, 0], [15, 0], [28, 0], [30, 0], [31, 0], [1, 2], [2, 3], [3, 3], [24, 1]]) {
    const nominal = [cycleForDay(payday, TODAY)];
    while (nominal.length < 17) nominal.push(cycleForDay(payday, addDays(nominal[nominal.length - 1].end, 1)));
    const paid = nominal.map((c) => addDays(c.start, -early)); // every salary some days early; the plans were made with the paydays themselves
    const cycles = nominal.slice(0, 16).map((_, k) => cycleForDay(payday, paid[k], paid));
    await h.db.delete(goals);
    const plans: PlannedSaving[] = [];
    for (let k = 0; k < 6; k++) {
      const first = int(1, 4), periods = int(1, 10), monthlyCents = int(1, 400) * 100, targetCents = monthlyCents * periods - int(0, monthlyCents - 1);
      const plan = { startsOn: nominal[first].start, deadline: nominal[first + periods - 1].start, monthlyCents, targetCents };
      plans.push(plan);
      await h.db.insert(goals).values({ label: 'x', targetCents, monthlyContributionCents: monthlyCents, startsOn: plan.startsOn, deadline: plan.deadline, active: int(0, 1) }); // one that is closed keeps what its days say
    }
    await h.db.insert(goals).values([{ label: 'Buffer', targetCents: 1, monthlyContributionCents: 1234, active: 1 }, { label: 'Oud', targetCents: 1, monthlyContributionCents: 99999, active: 0 }]);
    const want = cycles.map((c) => 1234 + plans.reduce((sum, p) => sum + plannedInCents(p, c), 0));
    expect([payday, (await loadCycleInputsMany(h.db, cycles)).map((i) => i.savingsTargetCents)]).toEqual([payday, want]);
    for (const [k, c] of cycles.entries()) expect((await loadCycleInputs(h.db, c)).savingsTargetCents).toBe(want[k]);
  }
});

test('forty generated plans, bought, let go or neither on any day: all periods together pay the price once', async () => {
  const int = random(24);
  const cycles = [cycleForDay(24, TODAY)];
  while (cycles.length < 17) cycles.push(cycleForDay(24, addDays(cycles[cycles.length - 1].end, 1)));
  const seen = new Map<string, number>();
  for (let n = 0; n < 40; n++) {
    const h = await home();
    const price = int(80000, 300000), id = await rome(h, { yourCents: price });
    const g = await goal(h), plan = { startsOn: g.startsOn!, deadline: g.deadline!, monthlyCents: g.monthlyContributionCents, targetCents: g.targetCents };
    const day = addDays(TODAY, int(0, 400)), booked = addDays(day, int(-6, 20)), what = (['nothing', 'dropped', 'by hand', 'by hand, then the bank', 'the bank'] as const)[int(0, 4)];
    seen.set(what, (seen.get(what) ?? 0) + 1);
    if (what === 'dropped') await decideWish(h.db, id, 'dropped', at(day));
    if (what.startsWith('by hand')) await decideWish(h.db, id, 'bought', at(day));
    if (what.endsWith('the bank')) {
      await h.booked(booked, -price, { categoryId: h.cat.uiteten });
      await linkWishTransaction(h.db, id, (await h.db.select().from(transactions)).at(-1)!.id, at(addDays(booked > day ? booked : day, 1)));
    }
    const inputs = await loadCycleInputsMany(h.db, cycles);
    const taken = inputs.reduce((sum, i) => sum + 70000 - cycleQuantities(i).safeCents, 0);
    // Let go, only the periods before that day have put something aside.
    const over = cycles.filter((c) => c.end < cycleForDay(24, day).start).reduce((sum, c) => sum + plannedInCents(plan, c), 0);
    expect([n, what, day, booked, taken]).toEqual([n, what, day, booked, what === 'dropped' ? over : price]);
  }
  expect([...seen.values()].every((x) => x > 2) && seen.size).toBe(5);
}, 120_000);
