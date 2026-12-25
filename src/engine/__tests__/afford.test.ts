import { monthlyOn } from '@/lib/dateMath';
import { KEEP_FRACTION, LATER_PERIODS, PLAN_MAX_PERIODS, budgetHalf, savingPlan, yourShare, type AffordAnswer, type AffordPeriod, type BudgetHalf } from '../afford';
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

  test('a plan is the first that reaches the price within the periods given: none of them goes below zero, and on the last day the budget says yes to what is missing', () => {
    const int = numbers(7);
    const wrong: unknown[] = [];
    const seen = { none: 0, short: 0, long: 0 };
    for (let n = 0; n < 3000; n++) {
      const payday = int(1, 31), month = int(1, 12), low = int(-100, 3000), high = low + int(0, 2000);
      // A whole amount per day, so that half of the usual pace is exactly half of the period.
      const later = Array.from({ length: int(1, 14) }, (_, k) => {
        const perDay = int(low, high);
        return P({ start: monthlyOn(2026, month + k, payday), days: 30, leftCents: 30 * perDay, ordinaryPerDayCents: Math.max(0, perDay) });
      });
      const price = int(1, 500000);
      // By trying: the equal amount in whole euros, and whether every one of the first periods keeps half after it.
      const amount = (periods: number) => 100 * Math.ceil(price / (100 * periods));
      const first = later.findIndex((_, k) => k < PLAN_MAX_PERIODS && later.slice(0, k + 1).every((p) => 2 * amount(k + 1) <= p.leftCents)) + 1; // 0: no plan
      const plan = savingPlan(price, later, payday);
      seen[!first ? 'none' : first < 4 ? 'short' : 'long']++;
      if (!first || !plan) { if (first || plan) wrong.push({ price, later, plan, first }); continue; }
      const paid = later.slice(0, plan.periods).map((_, k) => (k === plan.periods - 1 ? plan.lastCents : plan.perPeriodCents));
      const ok = plan.periods === first && plan.perPeriodCents === amount(first) && plan.lastCents > 0 && plan.lastCents <= plan.perPeriodCents
        && paid.reduce((a, c) => a + c, 0) === price
        && paid.every((c, k) => later[k].leftCents - c >= 0)
        && plan.startsOn === later[0].start && plan.readyOn === later[first - 1].start
        && fits(later[first - 1], plan.lastCents);
      if (!ok) wrong.push({ price, later, plan, first });
    }
    expect(wrong).toEqual([]);
    for (const [kind, times] of Object.entries(seen)) expect([kind, times > 50]).toEqual([kind, true]);
  });
});

describe('the saving plan', () => {
  /** Coming periods of 30 days, one after the other, each with what it has left. */
  const periods = (start: string, payday: number, lefts: number[]) => {
    const [y, m] = start.split('-').map(Number);
    return lefts.map((leftCents, k) => P({ start: monthlyOn(y, m + k, payday), days: 30, leftCents, ordinaryPerDayCents: Math.round(Math.max(0, leftCents) / 30) }));
  };
  const times = (n: number, leftCents: number) => Array.from({ length: n }, () => leftCents);
  // The demo: Klarna falls in the first of the coming periods.
  const demo = periods('2026-09-24', 24, [74600, ...times(11, 105500)]);

  test('Rome, 2.000,00: half of 746 is 373, so six periods: five of 334 and the last 330, from 24 Sep, ready on 24 Feb', () => {
    expect(savingPlan(200000, demo, 24)).toEqual({ perPeriodCents: 33400, periods: 6, lastCents: 33000, startsOn: '2026-09-24', readyOn: '2027-02-24' });
  });

  test('on its last day what is missing fits in that period\'s own budget; a payday earlier it does not, and the whole price never does', () => {
    const plan = savingPlan(200000, demo, 24)!;
    expect(demo[5].start).toBe(plan.readyOn);
    expect(fits(demo[5], plan.lastCents)).toBe(true); // 1.055 - 330 = 725 stays, 527,55 must
    expect(why(demo[4], 200000 - 4 * plan.perPeriodCents)).toBe('tight'); // 664 is missing: 391 would stay
    expect(why(demo[5], 200000)).toBe('below_zero');
  });

  test('only within the periods given: no plan runs on into one it does not know, or into one with nothing to spare', () => {
    const three = periods('2026-09-24', 24, times(3, 105500));
    expect(savingPlan(200000, three, 24)).toBeNull();
    expect(savingPlan(200000, periods('2026-09-24', 24, [105500, 105500, 105500, -14500]), 24)).toBeNull(); // the fourth has a yearly bill
    expect([savingPlan(200000, demo.slice(0, 5), 24), savingPlan(200000, demo.slice(0, 6), 24)?.periods]).toEqual([null, 6]);
  });

  test('a poor period after the plan has ended decides nothing', () => {
    const tenth = (leftCents: number) => periods('2026-09-24', 24, [...times(9, 105500), leftCents, 105500, 105500]);
    expect(savingPlan(120000, tenth(20000), 24)).toEqual({ perPeriodCents: 40000, periods: 3, lastCents: 40000, startsOn: '2026-09-24', readyOn: '2026-11-24' });
    expect(savingPlan(120001, tenth(20000), 24)).toEqual({ perPeriodCents: 40100, periods: 3, lastCents: 39801, startsOn: '2026-09-24', readyOn: '2026-11-24' });
    expect(savingPlan(60000, tenth(-5000), 24)).toEqual({ perPeriodCents: 30000, periods: 2, lastCents: 30000, startsOn: '2026-09-24', readyOn: '2026-10-24' });
  });

  test('a poor period inside the plan sets the amount', () => {
    expect(savingPlan(60000, periods('2026-10-24', 24, [105500, 20000, ...times(4, 105500)]), 24)).toEqual({ perPeriodCents: 10000, periods: 6, lastCents: 10000, startsOn: '2026-10-24', readyOn: '2027-03-24' });
  });

  test('whole euros: room and amount are rounded so that the price is reached and the room is kept; the last amount is to the cent', () => {
    // half of 201,99 is 100,99, so 100; 250,01 takes 3 periods of 83,34, so 84, 84 and 82,01
    expect(savingPlan(25001, periods('2026-10-24', 24, times(3, 20199)), 24)).toEqual({ perPeriodCents: 8400, periods: 3, lastCents: 8201, startsOn: '2026-10-24', readyOn: '2026-12-24' });
    // exactly the room, one cent more, and less than the room
    const two = periods('2026-10-24', 24, times(2, 20000));
    expect(savingPlan(10000, two, 24)).toMatchObject({ perPeriodCents: 10000, periods: 1, lastCents: 10000, readyOn: '2026-10-24' });
    expect(savingPlan(10001, two, 24)).toMatchObject({ perPeriodCents: 5100, periods: 2, lastCents: 4901, readyOn: '2026-11-24' });
    expect(savingPlan(9950, two, 24)).toMatchObject({ perPeriodCents: 10000, periods: 1, lastCents: 9950, readyOn: '2026-10-24' });
  });

  test('a payday at the end of the month: from 30 Sep with payday 31 the second amount is in on 31 Oct, not on the 30th', () => {
    const from = (start: string, payday: number) => savingPlan(20000, periods(start, payday, times(2, 20000)), payday);
    expect(from('2026-09-30', 31)).toEqual({ perPeriodCents: 10000, periods: 2, lastCents: 10000, startsOn: '2026-09-30', readyOn: '2026-10-31' });
    expect(from('2027-01-31', 31)?.readyOn).toBe('2027-02-28');
    expect(from('2027-02-28', 30)?.readyOn).toBe('2027-03-30');
    expect(from('2026-12-24', 24)?.readyOn).toBe('2027-01-24'); // the year changes
  });

  test('twelve periods is the most, also when more are known', () => {
    const known = (n: number) => periods('2026-10-24', 24, times(n, 20000));
    expect(savingPlan(120000, known(13), 24)).toEqual({ perPeriodCents: 10000, periods: 12, lastCents: 10000, startsOn: '2026-10-24', readyOn: '2027-09-24' });
    expect([savingPlan(120001, known(13), 24), savingPlan(120000, known(11), 24)]).toEqual([null, null]);
  });

  test('no plan is possible: nothing to spare in the first period, no period known, nothing to save for, no number', () => {
    for (const leftCents of [0, -100, 199, NaN]) expect([leftCents, savingPlan(100, periods('2026-09-24', 24, [leftCents, 105500]), 24)]).toEqual([leftCents, null]);
    expect(savingPlan(20000, [], 24)).toBeNull();
    for (const cents of [0, -500, NaN, Infinity]) expect([cents, savingPlan(cents, demo, 24)]).toEqual([cents, null]);
  });
});

describe('yourShare', () => {
  const split = { me: 'me', members: [{ id: 'me', splitIncomeCents: 300000 }, { id: 'sara', splitIncomeCents: 100000 }] };
  const sara = (splitIncomeCents: number | null) => ({ me: 'me', members: [split.members[0], { id: 'sara', splitIncomeCents }] });
  const agreed = (cents: number) => ({ cents, fellBack: false });
  test('half: you pay at the till, so you take the odd cent', () => {
    expect([12000, 12001, 1].map((full) => yourShare(full, { mode: 'equal' }, split))).toEqual([agreed(6000), agreed(6001), agreed(1)]);
  });
  test('by income, 3 to 1; with an income missing or zero it is half, and says so', () => {
    expect(yourShare(12000, { mode: 'income' }, split)).toEqual(agreed(9000));
    for (const income of [null, 0]) expect([income, yourShare(12000, { mode: 'income' }, sara(income))]).toEqual([income, { cents: 6000, fellBack: true }]);
    expect(yourShare(12000, { mode: 'equal' }, sara(null))).toEqual(agreed(6000)); // half was asked for
  });
  test('your own amount, never more than the whole and never below nothing; no number fits nothing', () => {
    expect([2500, 99999, -1, 0].map((yourCents) => yourShare(12000, { mode: 'custom', yourCents }, split))).toEqual([2500, 12000, 0, 0].map(agreed));
    expect(fits(P(), yourShare(12000, { mode: 'custom', yourCents: NaN }, split).cents)).toBe(false);
  });
  test('the whole amount when it is not shared, when nobody is there to share with, and when you are not in the household', () => {
    expect(yourShare(12000, null, split)).toEqual(agreed(12000));
    expect(yourShare(12000, { mode: 'equal' }, null)).toEqual(agreed(12000));
    expect(yourShare(12000, { mode: 'custom', yourCents: 4000 }, null)).toEqual(agreed(4000)); // a wish keeps the part it was saved with
    expect(yourShare(12000, { mode: 'income' }, { me: 'me', members: [split.members[0]] })).toEqual(agreed(12000));
    expect(yourShare(12000, { mode: 'equal' }, { ...split, me: 'gone' })).toEqual(agreed(12000));
  });
  test('the share is what the budget looks at: a sofa of 280,78 fits by half of it and not whole', () => {
    const half = (full: number) => fits(P(), yourShare(full, { mode: 'equal' }, split).cents);
    expect([half(28078), half(28079), fits(P(), yourShare(28078, null, split).cents)]).toEqual([true, false, false]); // 14039 is the last that fits
  });
});

test('the constants', () => {
  expect([KEEP_FRACTION, LATER_PERIODS, PLAN_MAX_PERIODS]).toEqual([0.5, 3, 12]);
});
