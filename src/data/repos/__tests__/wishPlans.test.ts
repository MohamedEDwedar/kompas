import { eq } from 'drizzle-orm';
import { goals, shareLinks, shareOutbox, transactions, wishlist } from '@/data/schema';
import { cycleQuantities } from '@/engine/budget';
import { cycleForDay } from '@/engine/cycle';
import { goalAdapter } from '@/sharing/adapters/goal';
import { wishAdapter } from '@/sharing/adapters/wish';
import { setSharedType } from '@/sharing/repo';
import { anyView, affordHome, ask, at, viewOf, type AffordHome } from '@/test-utils/affordHome';
import { loadCycleInputsMany } from '../cycleBatch';
import { loadCycleInputs } from '../engineInputs';
import { listGoals } from '../goals';
import { loadDue } from '../payments';
import { todayCounts } from '../today';
import { buildGoals } from '@/hooks/useGoals';
import { decideWish, linkWishTransaction } from '../wishlist';
import { savePlannedWish } from '../wishPlans';

// The saving plan that works (Clarity C7, P-5). Payday 24, salary 3.000, rent 2.300 on the 1st: 700 for every period. A weekend in Rome of 2.000 takes at most
// half of that: five times 334 and once 330, from 24 October to 24 March.
const TODAY = '2026-10-14';
const STARTS = ['2026-09-24', '2026-10-24', '2026-11-24', '2026-12-24', '2027-01-24', '2027-02-24', '2027-03-24', '2027-04-24', '2027-05-24'];
async function home(balance = 70000) {
  const h = await affordHome({ balance });
  await h.paid('2026-09-24');
  await h.cost('Huur', 230000, 1, {}, '2026-10-01');
  return h;
}
async function rome(h: AffordHome, o: { fullCents?: number; yourCents?: number } = {}) {
  const yourCents = o.yourCents ?? 200000;
  const plan = (await ask(h, TODAY, yourCents)).plan!;
  return savePlannedWish(h.db, { label: 'Rome', fullCents: o.fullCents ?? yourCents, yourCents, plan }, at(TODAY));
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
  const planned = async (h: AffordHome) => { const g = await goal(h); return { saving: { startsOn: g.startsOn!, deadline: g.deadline!, monthlyCents: g.monthlyContributionCents, targetCents: g.targetCents } }; };
  const march = async (balance: number) => {
    const h = await home(balance);
    await rome(h);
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
  test('a debit that is not daily spending changes nothing there', async () => {
    const h = await home();
    const id = await rome(h);
    await linkWishTransaction(h.db, id, await debit(h, '2027-03-26', h.cat.wonen), at('2027-03-28'));
    expect(await lefts(h)).toEqual([...REST, 70000, 70000, 70000]);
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
  expect(row('2026-10-23')).toEqual({ id: 1, label: 'Rome', sub: 'Saving €334 a period, ready on 24 Mar', valueCents: 0 });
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
    expect([...new Set((await h.db.select().from(shareOutbox)).map((x) => (JSON.parse(x.record) as { type: string }).type))]).toEqual(['wish']);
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
