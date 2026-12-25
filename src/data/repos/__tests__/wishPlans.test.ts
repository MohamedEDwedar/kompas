import { eq } from 'drizzle-orm';
import { accounts, goals, shareLinks, shareOutbox, transactions, wishlist } from '@/data/schema';
import { cycleQuantities } from '@/engine/budget';
import { cycleForDay } from '@/engine/cycle';
import { plannedInCents, type PlannedSaving } from '@/engine/savings';
import { addDays } from '@/lib/dateMath';
import { goalAdapter } from '@/sharing/adapters/goal';
import { wishAdapter } from '@/sharing/adapters/wish';
import type { ChangeRecord } from '@/sharing/records';
import { setSharedType } from '@/sharing/repo';
import { anyView, affordHome, ask, at, viewOf, type AffordHome } from '@/test-utils/affordHome';
import { loadCycleInputsMany } from '../cycleBatch';
import { loadCycleInputs } from '../engineInputs';
import { listGoals } from '../goals';
import { loadDue } from '../payments';
import { todayCounts } from '../today';
import { buildGoals } from '@/hooks/useGoals';
import { decideWish, linkWishTransaction, savePlannedWish } from '../wishlist';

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
      expect((await ask(await november(333399), '2026-11-24', 1600)).short).toMatchObject({ day: '2026-12-23', cents: 1, beyondDueCents: 66800 });
      // A later period takes its own part too.
      expect((await ask(await november(333400), '2026-11-24', 1600, { on: '2027-01-24' })).answer).toBe('yes');
      expect((await ask(await november(333399), '2026-11-24', 1600, { on: '2027-01-24' })).short).toMatchObject({ day: '2027-02-23', cents: 1, beyondDueCents: 133600 });
    });
    test('the part of October was moved to savings: it is neither on the account nor taken off again', async () => {
      const moved = async (balance: number) => {
        const h = await november(balance);
        await h.db.insert(accounts).values({ provider: 'x', name: 'Spaar', role: 'savings', iban: 'NL00SPAR0000000009', inBudget: 0, createdAt: 't' });
        await h.booked('2026-10-25', -33400, { counterpartyIban: 'NL00SPAR0000000009' });
        return h;
      };
      expect((await ask(await moved(300000), '2026-11-24', 1600)).answer).toBe('yes');
      expect((await ask(await moved(299999), '2026-11-24', 1600)).short).toMatchObject({ cents: 1, beyondDueCents: 33400 });
    });
    test('bought or let go, it is free again', async () => {
      const h = await november(333400);
      await decideWish(h.db, 1, 'dropped', at('2026-11-24'));
      expect((await viewOf(h, '2026-11-24')).beyondDue).toEqual([]);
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
      expect(v.beyondDue.filter((x) => x.kind === 'plan' && x.day === '2026-11-24')).toEqual([
        { day: '2026-11-24', cents: 66800, returns: false, kind: 'plan', name: 'Rome', planId: 1 }, { day: '2026-11-24', cents: 36000, returns: false, kind: 'plan', name: 'Lamp', planId: 2 },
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

test('stopped in January: as let go, but the wish stays, and waits for a day that fits by itself', async () => {
  const h = await home();
  const id = await rome(h);
  expect(await decideWish(h.db, id, 'stop', at('2027-01-14'))).toBeNull();
  expect(await lefts(h)).toEqual([70000, 36600, 36600, 70000, 70000, 70000, 70000, 70000, 70000]);
  expect(await wish(h)).toMatchObject({ status: 'parked', goalId: null, fitsOn: '2027-03-24', savedCents: null });
  expect(await goal(h)).toMatchObject({ active: 0, deadline: '2026-12-23' });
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
  for (const payday of [1, 3, 15, 28, 30, 31]) {
    const cycles = [cycleForDay(payday, TODAY)];
    while (cycles.length < 16) cycles.push(cycleForDay(payday, addDays(cycles[cycles.length - 1].end, 1)));
    await h.db.delete(goals);
    const plans: PlannedSaving[] = [];
    for (let k = 0; k < 6; k++) {
      const first = int(1, 4), periods = int(1, 10), monthlyCents = int(1, 400) * 100, targetCents = monthlyCents * periods - int(0, monthlyCents - 1);
      const plan = { startsOn: cycles[first].start, deadline: cycles[first + periods - 1].start, monthlyCents, targetCents };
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
