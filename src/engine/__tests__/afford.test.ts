import { addDays, monthlyOn } from '@/lib/dateMath';
import { KEEP_FRACTION, LATER_PERIODS, PLAN_MAX_PERIODS, budgetHalf, savingPlan, yourShare, type AffordAnswer, type AffordPeriod, type BudgetHalf, type SavingPlan } from '../afford';
import { ordinaryPerDayCents } from '../due';

// Every figure here is worked out by hand (amendments, Task 2 and 0.1); cents throughout.
const P = (o: Partial<AffordPeriod> = {}): AffordPeriod => ({ start: '2026-08-24', end: '2026-09-23', days: 11, leftCents: 30930, ordinaryPerDayCents: 3071, takenOff: [], ...o });
const fits = (p: AffordPeriod, cents: number) => budgetHalf(p, cents).budgetFits;
const why = (p: AffordPeriod, cents: number) => { const b = budgetHalf(p, cents); return b.budgetFits ? 'fits' : b.because; };
/** The figure is the last one that fits, and one cent more does not. */
const lastThatFits = (p: AffordPeriod, cents: number) => expect([fits(p, cents), fits(p, cents + 1)]).toEqual([true, false]);

describe('the budget half: the demo, 13 Sep (left 309,30 for 11 days, usually 30,71 a day)', () => {
  test('the sum it stands on', () => {
    expect(budgetHalf(P(), 12000)).toEqual({ half: 'budget', budgetFits: true, remainingCents: 18930, perDayAfterCents: 1720 }); // 18930 / 11 = 1720,9
    expect(budgetHalf(P(), 24900)).toEqual({ half: 'budget', budgetFits: false, because: 'tight', remainingCents: 6030, perDayAfterCents: 548 });
    expect(budgetHalf(P(), 35000)).toEqual({ half: 'budget', budgetFits: false, because: 'below_zero', remainingCents: -4070, perDayAfterCents: 0 });
  });
  test('half of the usual pace is 1535,5 a day: 14039 leaves 1535,55 and 14040 leaves 1535,45', () => {
    lastThatFits(P(), 14039);
    expect(why(P(), 14040)).toBe('tight');
  });
  test('the period after it (746,00 for 30 days, usually 24,87): 350,00 fits, and half of it does but for the rounding of the usual amount', () => {
    const next = P({ start: '2026-09-24', end: '2026-10-23', days: 30, leftCents: 74600, ordinaryPerDayCents: ordinaryPerDayCents({ safeCents: 74600, variableSpentCents: 0 }, 30) });
    expect(fits(next, 35000)).toBe(true);
    lastThatFits(next, 37295); // 30 x 12,435 = 373,05 must stay
  });
  test('exactly what is left is tight, one cent more is below zero', () => {
    expect([why(P(), 30930), why(P(), 30931), why(P(), 200000)]).toEqual(['tight', 'below_zero', 'below_zero']);
  });
});

describe('the budget half through a period of 30 days with 900,00 in it, so 30,00 a day', () => {
  const at = (days: number, leftCents: number) => P({ days, leftCents, ordinaryPerDayCents: 3000 });
  test('the first day: half of it, which leaves exactly half of the usual pace', () => {
    lastThatFits(at(30, 90000), 45000); // 45000 / 30 = 1500
  });
  test('halfway and on the pace: half of what is left', () => {
    lastThatFits(at(15, 45000), 22500);
  });
  test('halfway and behind (300,00 left): less than half of what is left, because 15 x 15,00 must stay', () => {
    lastThatFits(at(15, 30000), 7500);
  });
  test('halfway and far behind (200,00 left, under half of the pace already): only the amount of today, 13,33', () => {
    lastThatFits(at(15, 20000), 1333);
  });
  test('halfway and ahead (600,00 left): more than half of what is left', () => {
    lastThatFits(at(15, 60000), 37500);
  });
  test('the last day: all that is left, and not a cent more', () => {
    lastThatFits(at(1, 3000), 3000);
    expect(why(at(1, 3000), 3001)).toBe('below_zero');
    expect(fits(P({ days: 1, leftCents: 48000, ordinaryPerDayCents: 3100 }), 35000)).toBe(true);
  });
});

describe('the budget half with little or nothing left', () => {
  test('40,00 for 20 days: 20,00 would leave 1,00 a day; today has 2,00, and that fits', () => {
    const p = P({ days: 20, leftCents: 4000, ordinaryPerDayCents: 3100 });
    lastThatFits(p, 200);
    expect(budgetHalf(p, 2000)).toEqual({ half: 'budget', budgetFits: false, because: 'tight', remainingCents: 2000, perDayAfterCents: 100 });
  });
  test('zero or below: not one cent', () => {
    for (const leftCents of [0, -1, -5000]) expect([leftCents, why(P({ leftCents }), 1), why(P({ leftCents }), 100000)]).toEqual([leftCents, 'below_zero', 'below_zero']);
    expect(budgetHalf(P({ leftCents: -5000 }), 1000)).toMatchObject({ remainingCents: -6000, perDayAfterCents: 0 });
  });
  test('a period of one day, and one that says no days: all that is left, and nothing divides by zero', () => {
    for (const days of [1, 0]) {
      lastThatFits(P({ days, leftCents: 2500 }), 2500);
      expect(budgetHalf(P({ days, leftCents: 2500 }), 500).perDayAfterCents).toBe(2000);
    }
    expect(why(P({ days: 0, leftCents: -5000 }), 1000)).toBe('below_zero');
  });
});

describe('the budget half and odd amounts', () => {
  test('what costs nothing fits, also below zero, and a negative amount adds no money', () => {
    for (const cents of [0, -12000]) expect(budgetHalf(P(), cents)).toEqual({ half: 'budget', budgetFits: true, remainingCents: 30930, perDayAfterCents: 2811 }); // 30930 / 11 = 2811,8
    expect(fits(P({ leftCents: -5000 }), 0)).toBe(true);
  });
  test('huge, and no number at all: never', () => {
    for (const cents of [Number.MAX_SAFE_INTEGER, Infinity, NaN]) expect([cents, fits(P(), cents)]).toEqual([cents, false]);
    for (const p of [P({ leftCents: NaN }), P({ days: NaN })]) expect(fits(p, 100)).toBe(false);
  });
  test('with cents: today has 28,11, and 100,49 of 200,99 is no more than half of it', () => {
    expect(fits(P({ ordinaryPerDayCents: 99999 }), 2811)).toBe(true);
    expect(fits(P({ ordinaryPerDayCents: 99999 }), 2812)).toBe(false);
    lastThatFits(P({ days: 2, leftCents: 20099, ordinaryPerDayCents: 10050 }), 10049); // 10050 stays: 5025 a day, half of 100,50
  });
});

// The budget's yes is not the answer: the money in the account is not looked at here. The type checker proves it (npm run typecheck fails on an unused directive).
test('what the budget says cannot be used as the answer, nor as a plain yes or no', () => {
  const b: BudgetHalf = budgetHalf(P(), 12000);
  // @ts-expect-error a budget half is not an answer
  const answer: AffordAnswer = b;
  // @ts-expect-error nor a yes or no
  const yes: boolean = b;
  // @ts-expect-error its yes gives no reason to show
  const reason = b.because;
  expect([answer, yes, reason]).toEqual([b, b, undefined]);
});

// mulberry32: the same periods on every run.
function numbers(seed: number) {
  let a = seed;
  const next = () => { a = (a + 0x6d2b79f5) | 0; let t = Math.imul(a ^ (a >>> 15), 1 | a); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
  return (from: number, to: number) => from + Math.floor(next() * (to - from + 1));
}

describe('generated periods', () => {
  test('whenever the budget says yes, what remains per day is what P-1 demands; and it says yes up to that very cent', () => {
    const int = numbers(20261225);
    const wrong: unknown[] = [];
    const seen = { fits: 0, tight: 0, below_zero: 0, todayOnly: 0 };
    for (let n = 0; n < 5000; n++) {
      const length = int(28, 31), days = int(1, length), variable = int(0, 300000), spent = int(0, Math.round(variable * 1.2));
      const p = P({ days, leftCents: variable - spent, ordinaryPerDayCents: ordinaryPerDayCents({ safeCents: variable - spent, variableSpentCents: spent }, length) });
      const cents = int(1, Math.max(1, Math.round((p.leftCents * 1.2) / (int(0, 1) ? days : 1)))); // about the amount of today, or about all of it
      const b = budgetHalf(p, cents);
      const remains = p.leftCents - cents;
      seen[b.budgetFits ? 'fits' : b.because]++;
      if (b.budgetFits) {
        const half = 2 * remains >= p.ordinaryPerDayCents * days; // half of the usual pace, for every day that is left
        const noLess = remains * days >= p.leftCents * (days - 1); // or the days after today keep what they had
        if (!half) seen.todayOnly++;
        if (remains < 0 || !(half || noLess)) wrong.push({ p, cents });
      }
      // The largest amount, from the rule turned round.
      const most = p.leftCents <= 0 ? 0 : Math.max(Math.floor(p.leftCents / days), Math.floor(p.leftCents - (p.ordinaryPerDayCents * days) / 2));
      if (!fits(p, most) || fits(p, most + 1)) wrong.push({ p, most });
    }
    expect(wrong).toEqual([]);
    for (const [kind, times] of Object.entries(seen)) expect([kind, times > 100]).toEqual([kind, true]);
  });

  test('a plan never takes more than half of a period it knows, adds up to the price, and is ready on its last payday', () => {
    const int = numbers(7);
    const wrong: unknown[] = [];
    let plans = 0;
    for (let n = 0; n < 3000; n++) {
      const payday = int(1, 31);
      const starts = Array.from({ length: int(1, LATER_PERIODS) }, (_, k) => monthlyOn(2026, 9 + k, payday));
      const later = starts.map((start) => P({ start, days: 30, leftCents: int(-20000, 200000) }));
      const price = int(1, 1000000);
      const plan = savingPlan(price, later, payday);
      const room = Math.floor(Math.min(...later.map((p) => p.leftCents)) / 200) * 100; // half, in whole euros
      if (!plan) { if (room > 0 && price <= PLAN_MAX_PERIODS * room) wrong.push({ price, later, plan }); continue; }
      plans++;
      const last = price - (plan.periods - 1) * plan.perPeriodCents; // the last amount is what is still missing
      const ok = plan.perPeriodCents % 100 === 0 && plan.periods <= PLAN_MAX_PERIODS
        && later.every((p) => p.leftCents - plan.perPeriodCents >= p.leftCents / 2)
        && last > 0 && last <= plan.perPeriodCents
        && plan.startsOn === later[0].start && paydays(plan, payday, plan.readyOn) === plan.periods && paydays(plan, payday, addDays(plan.readyOn, -1)) === plan.periods - 1;
      if (!ok) wrong.push({ price, later, plan });
    }
    expect(wrong).toEqual([]);
    expect(plans).toBeGreaterThan(500);
  });
});

/** The paydays from the plan's first day to `day`, both inclusive: how often it has put its amount aside by then. */
function paydays(plan: SavingPlan, payday: number, day: string): number {
  const [y, m] = plan.startsOn.split('-').map(Number);
  let n = 0;
  while (n < 100 && monthlyOn(y, m + n, payday) <= day) n++;
  return n;
}

describe('the saving plan', () => {
  // The demo's next three periods: Klarna falls in the first of them.
  const later = [P({ start: '2026-09-24', end: '2026-10-23', days: 30, leftCents: 74600, ordinaryPerDayCents: 2487 }), P({ start: '2026-10-24', end: '2026-11-23', days: 31, leftCents: 105500, ordinaryPerDayCents: 3403 }), P({ start: '2026-11-24', end: '2026-12-23', days: 30, leftCents: 105500, ordinaryPerDayCents: 3517 })];
  const saved = (plan: SavingPlan, price: number, payday: number, day: string) => Math.min(price, paydays(plan, payday, day) * plan.perPeriodCents);

  test('Rome, 2.000,00: half of 746 is 373, so six periods of 334, from 24 Sep, ready on 24 Feb', () => {
    expect(savingPlan(200000, later, 24)).toEqual({ perPeriodCents: 33400, periods: 6, startsOn: '2026-09-24', readyOn: '2027-02-24' });
  });

  test('on its last day the budget says yes to what is still to pay, and the day before it does not', () => {
    const plan = savingPlan(200000, later, 24)!;
    const that = P({ start: '2027-02-24', end: '2027-03-23', days: 28, leftCents: 105500 - plan.perPeriodCents, ordinaryPerDayCents: 2575 }); // 72100 / 28
    expect(saved(plan, 200000, 24, plan.readyOn)).toBe(200000);
    expect(fits(that, 200000 - saved(plan, 200000, 24, plan.readyOn))).toBe(true);
    // 23 Feb: 5 x 334 = 1.670 is there and 330 is missing, on the last day of a period with 40,00 left.
    expect(saved(plan, 200000, 24, '2027-02-23')).toBe(167000);
    expect(fits(P({ days: 1, leftCents: 4000 }), 200000 - saved(plan, 200000, 24, '2027-02-23'))).toBe(false);
  });

  test('the poorest of the coming periods sets the amount, not the first', () => {
    const poorSecond = [later[1], P({ start: '2026-11-24', leftCents: 20000 }), later[1]];
    expect(savingPlan(60000, poorSecond, 24)).toEqual({ perPeriodCents: 10000, periods: 6, startsOn: '2026-10-24', readyOn: '2027-03-24' });
  });

  test('whole euros: room and amount are rounded so that the price is reached and the room is kept', () => {
    // half of 201,99 is 100,99, so 100; 250,01 takes 3 periods of 83,34, so 84
    expect(savingPlan(25001, [P({ start: '2026-10-24', leftCents: 20199 })], 24)).toEqual({ perPeriodCents: 8400, periods: 3, startsOn: '2026-10-24', readyOn: '2026-12-24' });
    // exactly the room, and one cent more
    expect(savingPlan(10000, [P({ start: '2026-10-24', leftCents: 20000 })], 24)).toMatchObject({ perPeriodCents: 10000, periods: 1, readyOn: '2026-10-24' });
    expect(savingPlan(10001, [P({ start: '2026-10-24', leftCents: 20000 })], 24)).toMatchObject({ perPeriodCents: 5100, periods: 2, readyOn: '2026-11-24' });
  });

  test('a payday at the end of the month: from 30 Sep with payday 31 the second amount is in on 31 Oct, not on the 30th', () => {
    const from = (start: string, payday: number) => savingPlan(20000, [P({ start, leftCents: 20000 })], payday);
    expect(from('2026-09-30', 31)).toEqual({ perPeriodCents: 10000, periods: 2, startsOn: '2026-09-30', readyOn: '2026-10-31' });
    expect(from('2027-01-31', 31)?.readyOn).toBe('2027-02-28');
    expect(from('2027-02-28', 30)?.readyOn).toBe('2027-03-30');
    expect(from('2026-12-24', 24)?.readyOn).toBe('2027-01-24'); // the year changes
  });

  test('twelve periods is the most: one cent over twelve times the room gives no plan', () => {
    const room100 = [P({ start: '2026-10-24', leftCents: 20000 })];
    expect(savingPlan(120000, room100, 24)).toEqual({ perPeriodCents: 10000, periods: 12, startsOn: '2026-10-24', readyOn: '2027-09-24' });
    expect(savingPlan(120001, room100, 24)).toBeNull();
  });

  test('no plan is possible: nothing left in one of the periods, less than two euros left, no period known, nothing to save for, no number', () => {
    expect(savingPlan(20000, [later[0], P({ leftCents: 0 }), later[2]], 24)).toBeNull();
    expect(savingPlan(20000, [later[0], P({ leftCents: -100 })], 24)).toBeNull();
    expect(savingPlan(100, [P({ leftCents: 199 })], 24)).toBeNull();
    expect(savingPlan(20000, [], 24)).toBeNull();
    for (const cents of [0, -500, NaN, Infinity]) expect([cents, savingPlan(cents, later, 24)]).toEqual([cents, null]);
    expect(savingPlan(20000, [P({ leftCents: NaN })], 24)).toBeNull();
  });
});

describe('yourShare', () => {
  const split = { me: 'me', members: [{ id: 'me', splitIncomeCents: 300000 }, { id: 'sara', splitIncomeCents: 100000 }] };
  test('half: you pay at the till, so you take the odd cent', () => {
    expect([yourShare(12000, { mode: 'equal' }, split), yourShare(12001, { mode: 'equal' }, split), yourShare(1, { mode: 'equal' }, split)]).toEqual([6000, 6001, 1]);
  });
  test('by income, 3 to 1; a missing income falls back to half', () => {
    expect(yourShare(12000, { mode: 'income' }, split)).toBe(9000);
    expect(yourShare(12000, { mode: 'income' }, { me: 'me', members: [{ id: 'me', splitIncomeCents: 300000 }, { id: 'sara', splitIncomeCents: null }] })).toBe(6000);
  });
  test('your own amount, never more than the whole and never below nothing', () => {
    expect([2500, 99999, -1, 0].map((yourCents) => yourShare(12000, { mode: 'custom', yourCents }, split))).toEqual([2500, 12000, 0, 0]);
  });
  test('the whole amount when it is not shared, when nobody is there to share with, and when you are not in the household', () => {
    expect(yourShare(12000, null, split)).toBe(12000);
    expect(yourShare(12000, { mode: 'equal' }, null)).toBe(12000);
    expect(yourShare(12000, { mode: 'equal' }, { me: 'me', members: [split.members[0]] })).toBe(12000);
    expect(yourShare(12000, { mode: 'equal' }, { ...split, me: 'gone' })).toBe(12000);
  });
  test('the share is what the budget looks at: a sofa of 280,78 fits by half of it and not whole', () => {
    expect([fits(P(), yourShare(28078, { mode: 'equal' }, split)), fits(P(), yourShare(28078, null, split))]).toEqual([true, false]); // 14039 is the last that fits
    expect(fits(P(), yourShare(28079, { mode: 'equal' }, split))).toBe(false);
  });
});

test('the constants', () => {
  expect([KEEP_FRACTION, LATER_PERIODS, PLAN_MAX_PERIODS]).toEqual([0.5, 3, 12]);
});
