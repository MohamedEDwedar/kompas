import { eq } from 'drizzle-orm';
import { affordAnswer, affordView } from '@/engine/afford';
import { accounts, commitments, goals, wishlist } from '@/data/schema';
import { addDays } from '@/lib/dateMath';
import { affordHome, ask, at, viewOf } from '@/test-utils/affordHome';
import { loadAffordFacts } from '../afford';

jest.mock('@/lib/clock', () => ({ ...jest.requireActual('@/lib/clock'), getClock: () => () => new Date('2026-11-20T12:00:00Z') }));

// Households worked out by hand, from the bank rows to the answer. Euros in the sums, cents in the code. Unless said otherwise: today is Wednesday
// 14 October 2026, payday 24, so the period runs from 24 September to 23 October: 30 days, 10 of them left, today included. Salary 3.000, rent 1.000 on
// the 1st. A yearly bill is set aside from 1 October on, the day of the update: this period is the first one, and its own period also takes what was not set aside
// yet (C6, F-1). `A_YEAR`: it was set aside for a whole year already. `ask` also holds every "Left after" of the Due page of that day against what the money check reads.
const TODAY = '2026-10-14';
const A_YEAR = { reserveSince: null };
async function home(o: { balance: number | null; spent: number; rent?: boolean }) {
  const h = await affordHome({ balance: o.balance });
  await h.paid('2026-09-24');
  if (o.rent !== false) await h.cost('Huur', 100000, 1, {}, '2026-10-01');
  await h.groceries('2026-10-05', o.spent);
  return h;
}

test('1. an ordinary month: 1.000 left, 1.200 on the account', async () => {
  const h = await home({ balance: 120000, spent: 100000 });
  // Left 3.000 - 1.000 - 1.000 = 1.000. Usual (1.000 + 1.000) / 30 = 66,67 a day; half of it for 10 days is 333,35.
  // 600: 400 stays. The account: 1.200 - 600 - 400 = 200 on the evening of the 23rd.
  expect(await ask(h, TODAY, 60000)).toMatchObject({ answer: 'yes', sum: { leftCents: 100000, remainingCents: 40000, days: 10, perDayAfterCents: 4000, usualPerDayCents: 6667 }, short: null, balance: 'known', balanceAsOf: '2026-10-13' });
  expect((await ask(h, TODAY, 66665)).answer).toBe('yes'); // 333,35 stays
  // The next period has 3.000 - 1.000 = 2.000 for 31 days: 1.333,34 stays, 1.000,06 must. The account then: 1.200 - 1.000 + 3.000 - 666,66 - 1.000 - 1.333,34 = 200.
  expect(await ask(h, TODAY, 66666)).toMatchObject({ answer: 'notYet', reason: 'tight', fitsOn: '2026-10-24' });
});

test('2. overspent: 300 below zero', async () => {
  const h = await home({ balance: 5000, spent: 230000 });
  // Left 3.000 - 1.000 - 2.300 = -300. On payday: 50 + 3.000 - 10 - 1.000 (1 November) - 1.990 = 50.
  expect(await ask(h, TODAY, 1000)).toMatchObject({ answer: 'notYet', reason: 'below_zero', fitsOn: '2026-10-24', sum: { leftCents: -30000, remainingCents: -31000, perDayAfterCents: 0 } });
  expect((await ask(h, TODAY, 1)).answer).toBe('notYet');
});

test('3. no balance known: the budget answers, and says so', async () => {
  const h = await home({ balance: null, spent: 100000 });
  expect(await ask(h, TODAY, 60000)).toMatchObject({ answer: 'yes', balance: 'unknown', balanceAsOf: null, short: null });
  expect(await ask(h, TODAY, 66666)).toMatchObject({ answer: 'notYet', reason: 'tight', fitsOn: '2026-10-24', balance: 'unknown' });
});

test('4. a yearly bill of 600 in the next period, set aside for a year: 50 a period, and the money is not there', async () => {
  const h = await home({ balance: 90000, spent: 95000 });
  await h.cost('Autoverzekering', 60000, 5, { cadence: 'yearly', dueMonth: 11, ...A_YEAR });
  // This period: 3.000 - 1.000 - 50 - 950 = 1.000, so 100 a day. Asked for payday: 3.000 - 1.000 - 50 = 1.950 for 31 days; 500 leaves 1.450 (974,95 must stay).
  // The account on the 24th: 900 - 10 x 100 + 3.000 - 500 = 2.400. Then 46,77 a day (1.450 / 31), 1.000 on 1 November and 600 on the 5th:
  // 10 November, after 17 days: 2.400 - 1.600 - 795,09 = 4,91. The 11th: 2.400 - 1.600 - 841,86 = -41,86.
  expect(await ask(h, TODAY, 50000, { on: '2026-10-24' })).toMatchObject({
    answer: 'no', reason: 'short', period: { start: '2026-10-24', end: '2026-11-23', isLater: true }, sum: { leftCents: 195000, remainingCents: 145000, days: 31 }, plan: null,
    // by the last evening it is 900 - 1.000 + 3.000 - 500 - 1.600 - 1.450 = -650
    short: { day: '2026-11-11', cents: 4186, mostCents: 65000, mostDay: '2026-11-23', beyondDueCents: 0 },
  });
  await h.db.update(accounts).set({ balanceCents: 290000 }).where(eq(accounts.id, 1)); // 2.000 more
  expect((await ask(h, TODAY, 50000, { on: '2026-10-24' })).answer).toBe('yes');
});

test('4 with F-1: the same bill, set aside since 1 October: 500 of it counts in its own period', async () => {
  const h = await home({ balance: 90000, spent: 95000 });
  await h.cost('Autoverzekering', 60000, 5, { cadence: 'yearly', dueMonth: 11 });
  // This period is the same: 1.000. The next one: 3.000 - 1.000 - 50 - (600 - 2 x 50) = 1.450 for 31 days, usually 46,77. 500 leaves 950; 724,94 must stay.
  // The account: 900 - 1.000 + 3.000 - 500 - 1.600 = 800, and 30,65 a day (950 / 31): 3,10 after 26 days, -27,55 after 27, on 20 November. By the evening of the 23rd 800 - 950 = -150.
  // Every period after it puts 50 aside: -150 + 50 is -100 by 23 December, -50 by 23 January, and in the one after that 500 fits: 0.
  expect(await ask(h, TODAY, 50000, { on: '2026-10-24' })).toMatchObject({
    answer: 'notYet', reason: 'short', fitsOn: '2027-01-24', sum: { leftCents: 145000, remainingCents: 95000, usualPerDayCents: 4677 },
    short: { day: '2026-11-20', cents: 2755, mostCents: 15000, mostDay: '2026-11-23', beyondDueCents: 0 },
  });
  // The Buffer of 4a is not named: there is a day on which it fits.
  await h.db.insert(goals).values({ label: 'Buffer', targetCents: 100000, monthlyContributionCents: 0, isBuffer: 1, manualBalanceCents: 110000 });
  expect(await ask(h, TODAY, 50000, { on: '2026-10-24' })).toMatchObject({ answer: 'notYet', reason: 'short' });
  await h.db.update(accounts).set({ balanceCents: 105000 }).where(eq(accounts.id, 1)); // 150 more is exactly enough
  expect((await ask(h, TODAY, 50000, { on: '2026-10-24' })).answer).toBe('yes');
});

test('4a. the Buffer is named by the most that is missing, not by the first evening', async () => {
  const h = await home({ balance: 90000, spent: 95000 });
  await h.cost('Autoverzekering', 60000, 5, { cadence: 'yearly', dueMonth: 11, ...A_YEAR });
  // A month of fixed costs is 1.000 + 50. 1.500 - 650 = 850 is less than that; 1.500 - 41,86 would not be.
  await h.db.insert(goals).values({ label: 'Buffer', targetCents: 100000, monthlyContributionCents: 0, isBuffer: 1, manualBalanceCents: 150000 });
  expect(await ask(h, TODAY, 50000, { on: '2026-10-24' })).toMatchObject({ answer: 'no', reason: 'buffer_low' });
});

test('4b. the same bill, bought today: yes, and one line for the period that ends short with or without the thing (C-11)', async () => {
  const h = await home({ balance: 120000, spent: 95000 });
  const id = await h.cost('Autoverzekering', 60000, 5, { cadence: 'yearly', dueMonth: 11, ...A_YEAR });
  // 500 leaves 500. The account: 1.200 - 500 - 500 = 200 on the 23rd, so yes.
  expect(await ask(h, TODAY, 50000)).toMatchObject({ answer: 'yes', short: null, sum: { leftCents: 100000, remainingCents: 50000 } });
  // The next period is short all the same, with or without the thing: 200 + 3.000 - 1.000 - 600 - 1.950 = -350. From the 24th 62,90 a day (1.950 / 31):
  // 3.200 - 1.600 - 25 x 62,90 = 27,50, and one day later, on 19 November, -35,40.
  expect((await ask(h, TODAY, 50000)).laterShort).toEqual({ day: '2026-11-19', cents: 3540, mostCents: 35000, mostDay: '2026-11-23', beyondDueCents: 0 });
  // Asked for payday, even 1 euro says so:
  // 1.200 - 1.000 + 3.000 - 1 - 1.600 = 1.599, and 1.949 for 31 days is 62,87 a day: 1.571,75 after 25 days, 1.634,62 after 26, on 19 November.
  expect(await ask(h, TODAY, 100, { on: '2026-10-24' })).toMatchObject({ reason: 'short', short: { day: '2026-11-19', cents: 3562, mostCents: 35000 } });
  // With F-1, set aside since 1 October: that period has 1.450 instead of 1.950, so the 350 is off the budget before it can be spent.
  // 200 + 3.000 - 1.000 - 600 - 1.450 = 150: no line. For payday 1 euro is yes: 1.200 - 1.000 + 3.000 - 1 - 1.600 - 1.449 = 150.
  await h.db.update(commitments).set({ reserveSince: '2026-10-01' }).where(eq(commitments.id, id));
  expect(await ask(h, TODAY, 50000)).toMatchObject({ answer: 'yes', sum: { leftCents: 100000 }, laterShort: null });
  expect(await ask(h, TODAY, 100, { on: '2026-10-24' })).toMatchObject({ answer: 'yes', sum: { leftCents: 145000 }, short: null });
});

test('4c. 1.000 left, 1.000 there, the bill on 5 November: 400 is yes, the next period is 550 short; a bill beyond the 60 days gets no line', async () => {
  const h = await home({ balance: 100000, spent: 95000 });
  const id = await h.cost('Autoverzekering', 60000, 5, { cadence: 'yearly', dueMonth: 11, ...A_YEAR });
  // 1.000 - 400 - 600 = 0 on the 23rd. Then 3.000 - 1.000 - 600 - 1.950 = -550. 62,90 a day: 1.400 - 22 x 62,90 = 16,20; after 23 days, on the 16th, -46,70.
  expect(await ask(h, TODAY, 40000)).toMatchObject({ answer: 'yes', short: null, laterShort: { day: '2026-11-16', cents: 4670, mostCents: 55000, mostDay: '2026-11-23' } });
  // With F-1 (household 6 of the review): 3.000 - 1.000 - 600 - 1.450 = -50. 46,77 a day: 1.400 - 29 x 46,77 = 43,67 on the 22nd, -3,10 on the 23rd.
  await h.db.update(commitments).set({ reserveSince: '2026-10-01' }).where(eq(commitments.id, id));
  expect(await ask(h, TODAY, 40000)).toMatchObject({ answer: 'yes', short: null, laterShort: { day: '2026-11-23', cents: 310, mostCents: 5000, mostDay: '2026-11-23' } });
  await h.db.update(commitments).set({ dueMonth: 1 }).where(eq(commitments.id, id)); // 5 January; the 60 days end on 13 December
  expect(await ask(h, TODAY, 40000)).toMatchObject({ answer: 'yes', laterShort: null });
});

test('5. an order paid later: 300 to Klarna on 28 October', async () => {
  const h = await home({ balance: 150000, spent: 100000 });
  await h.order(30000, '2026-10-28');
  // It is the next period's: 3.000 - 1.000 - 300 = 1.700 for 31 days, usually 54,84; 850,02 must stay.
  // 800 on the 24th: 900 stays. The account: 1.500 - 1.000 + 3.000 - 800 - 300 - 1.000 - 900 = 500.
  expect(await ask(h, TODAY, 80000, { on: '2026-10-24' })).toMatchObject({ answer: 'yes', sum: { leftCents: 170000, remainingCents: 90000 } });
  // 900: 800 stays, too little. The period after it has 2.000 for 30 days: 1.100 stays, 1.000,05 must.
  // The account: 1.500 - 1.000 = 500; + 3.000 - 300 - 1.000 - 1.700 = 500; + 3.000 - 900 - 1.000 - 1.100 = 500.
  expect(await ask(h, TODAY, 90000, { on: '2026-10-24' })).toMatchObject({ answer: 'notYet', reason: 'tight', fitsOn: '2026-11-24' });
  expect((await ask(h, TODAY, 60000)).sum.leftCents).toBe(100000); // this period does not feel it
});

test('5b. the same order due on 20 October comes off now, and is named', async () => {
  const h = await home({ balance: 120000, spent: 100000 });
  await h.order(30000, '2026-10-20');
  // 1.000 - 300 = 700; 300 leaves 400. The account: 1.200 - 300 - 300 - 400 = 200.
  expect(await ask(h, TODAY, 30000)).toMatchObject({ answer: 'yes', sum: { leftCents: 70000, remainingCents: 40000 }, takenOff: [{ label: 'Klarna', amountCents: 30000 }] });
});

test('6. a shared cost that you pay: 500 of the rent is yours, 1.000 leaves your account on the 20th', async () => {
  const h = await home({ balance: 170000, spent: 150000, rent: false });
  const id = await h.cost('Huur', 100000, 20);
  await h.share({ id, label: 'Huur', cents: 100000, dueDay: 20, payer: 'me' });
  // Left 3.000 - 500 - 1.500 = 1.000. 100 leaves 900, 90 a day. By your part alone: 1.700 - 100 - 500 - 900 = 200, so Due sees no problem.
  // The bank takes all of it. The 20th, after 6 days: 1.700 - 100 - 1.000 - 540 = 60. The 21st: -30.
  expect(await ask(h, TODAY, 10000)).toMatchObject({ reason: 'short', sum: { leftCents: 100000 }, short: { day: '2026-10-21', cents: 3000, beyondDueCents: 50000 } });
  await h.db.update(accounts).set({ balanceCents: 200000 }).where(eq(accounts.id, 1));
  expect((await ask(h, TODAY, 10000)).answer).toBe('yes'); // 2.000 - 100 - 1.000 - 900 = 0
});

test('6b. a shared cost that your partner pays: your 25 comes off both, and nothing else', async () => {
  const h = await home({ balance: 100000, spent: 97500 });
  await h.share({ id: null, label: 'Internet', cents: 5000, dueDay: 20, payer: 'sa' });
  // Left 3.000 - 1.000 - 25 - 975 = 1.000. 600: 1.000 - 600 - 25 - 400 = -25 on the last evening.
  const v = await viewOf(h, TODAY);
  expect([v.target.leftCents, v.beyondDue]).toEqual([100000, []]);
  expect((await ask(h, TODAY, 60000)).reason).toBe('short');
  await h.db.update(accounts).set({ balanceCents: 102500 }).where(eq(accounts.id, 1));
  expect((await ask(h, TODAY, 60000)).answer).toBe('yes');
});

describe('7. two incomes: 2.000 on the 24th and 1.000 on the 1st, which is a Sunday in November', () => {
  // Friday 30 October. The period runs from 24 October to 23 November: 31 days, 25 left. Left 3.000 - 1.000 - 1.500 = 500: 20 a day.
  const two = async (balance: number, early: boolean) => {
    const h = await affordHome({ balance, salary: 200000 });
    await h.paid('2026-09-24', '2026-10-24');
    const second = await h.income({ label: 'Bijbaan', amountCents: 100000, dayOfMonth: 1, isPrimary: 0 });
    if (early) await h.booked('2026-10-30', 100000, { incomeSourceId: second });
    await h.cost('Huur', 100000, 1, {}, '2026-10-01');
    await h.groceries('2026-10-26', 150000);
    return h;
  };
  // 20 now leaves 480, 19,20 a day. Without the second income the account has 200: 200 - 20 + 1.000 - 1.000 on the 1st, and 19,20 a day is
  // 172,80 after 9 days (8 November: 7,20 left) and 192 after 10: -12 on the 9th.
  test('the second one still has to come', async () => {
    expect(await ask(await two(20000, false), '2026-10-30', 2000)).toMatchObject({ reason: 'short', sum: { leftCents: 50000, days: 25 }, short: { day: '2026-11-09', cents: 1200, beyondDueCents: 0 } });
  });
  test('it came on the Friday: it is in the 1.200 on the account, and is not counted a second time on the 1st', async () => {
    expect(await ask(await two(120000, true), '2026-10-30', 2000)).toMatchObject({ reason: 'short', short: { day: '2026-11-09', cents: 1200, beyondDueCents: 100000 } });
    expect((await ask(await two(150000, true), '2026-10-30', 2000)).answer).toBe('yes'); // 1.500 - 20 - 1.000 - 480 = 0
  });
});

test('8. no payday, or no income: no answer, whatever is on the account', async () => {
  const noPayday = await affordHome({ balance: 900000, payday: null });
  const noIncome = await affordHome({ balance: 900000, salary: null });
  for (const h of [noPayday, noIncome]) expect(affordView(await loadAffordFacts(h.db, at(TODAY)), null)).toEqual({ ready: false, missing: 'income' });
});

test('9. the day before payday: 40 left, 45 on the account, the rent of the 24th debited a day early', async () => {
  const h = await affordHome({ balance: 4500 });
  await h.paid('2026-09-24');
  await h.cost('Huur', 100000, 24, {}, '2026-09-24', '2026-10-23');
  await h.groceries('2026-10-05', 196000);
  // Left 3.000 - 1.000 - 1.960 = 40, for one day. 40: nothing stays, and 45 - 40 = 5 is on the account.
  expect(await ask(h, '2026-10-23', 4000)).toMatchObject({ answer: 'yes', sum: { leftCents: 4000, days: 1, remainingCents: 0 } });
  // 41 waits for tomorrow: 45 - 40 + 3.000 - 41 - 1.959 = 1.005, for the rent of the 24th is paid already.
  expect(await ask(h, '2026-10-23', 4100)).toMatchObject({ answer: 'notYet', reason: 'below_zero', fitsOn: '2026-10-24' });
  expect(await ask(h, '2026-10-23', 90000, { on: '2026-10-24' })).toMatchObject({ answer: 'yes', period: { start: '2026-10-24', isLater: true } });
});

describe('10. payday, Saturday 24 October', () => {
  // The new period: 3.000 - 1.000 = 2.000 for 31 days. 150 leaves 1.850.
  const payday = async (balance: number, ...salary: string[]) => {
    const h = await affordHome({ balance });
    await h.paid('2026-09-24', ...salary);
    await h.cost('Huur', 100000, 1, {}, '2026-10-01');
    return h;
  };
  test('the salary comes on Monday: 60 on the account, so not yet, and no date', async () => {
    // 60 - 150 = -90 today. With the 3.000: 3.060 - 150 - 1.000 - 1.850 = 60.
    expect(await ask(await payday(6000), '2026-10-24', 15000)).toMatchObject({ answer: 'notYet', reason: 'income_not_in', fitsOn: null, sum: { leftCents: 200000, days: 31 }, short: { day: '2026-10-24', cents: 9000 } });
    expect((await ask(await payday(306000), '2026-10-24', 15000)).answer).toBe('yes'); // savings on the account carry it
  });
  test('it came late, on Monday the 26th: yes', async () => {
    expect((await ask(await payday(306000, '2026-10-26'), '2026-10-26', 15000)).answer).toBe('yes'); // 3.060 - 150 - 1.000 - 1.850 = 60
  });
  test('it came a day early, on Friday the 23rd: the period starts then, and the 24th does not bring it again', async () => {
    expect(await ask(await payday(300000, '2026-10-23'), '2026-10-23', 15000)).toMatchObject({ answer: 'yes', period: { start: '2026-10-23', isLater: false }, sum: { days: 32 } }); // 3.000 - 150 - 1.000 - 1.850 = 0
    expect(await ask(await payday(299999, '2026-10-23'), '2026-10-23', 15000)).toMatchObject({ reason: 'short', short: { day: '2026-11-23', cents: 1 } });
  });
});

test('11. the rent of Saturday the 24th is not booked on Sunday: it is still on the account, and not yours', async () => {
  const h = await affordHome({ balance: 300000 });
  await h.paid('2026-09-24', '2026-10-24');
  await h.cost('Huur', 100000, 24, {}, '2026-09-24');
  // Left 2.000 for 30 days. 3.000 - 1.000 (open) - 150 - 1.850 = 0.
  expect(await ask(h, '2026-10-25', 15000)).toMatchObject({ answer: 'yes', sum: { leftCents: 200000, days: 30 } });
  await h.db.update(accounts).set({ balanceCents: 299999 }).where(eq(accounts.id, 1));
  expect((await ask(h, '2026-10-25', 15000)).reason).toBe('short');
});

test('12. a thing of 400 marked bought yesterday and not debited: it is off Left to spend, and off the account (P-11)', async () => {
  const h = await home({ balance: 90000, spent: 100000 });
  await h.db.insert(wishlist).values({ label: 'Jas', amountCents: 40000, createdAt: '2026-10-01T10:00:00.000Z', decideAfter: '2026-10-08', status: 'bought', decidedAt: '2026-10-13T10:00:00.000Z' });
  // Left 1.000 - 400 = 600; 200 leaves 400, 40 a day. 900 - 400 - 200 = 300: after 7 days 20, on the 22nd -20.
  expect(await ask(h, TODAY, 20000)).toMatchObject({ reason: 'short', sum: { leftCents: 60000, remainingCents: 40000 }, short: { day: '2026-10-22', cents: 2000 } });
  await h.db.update(accounts).set({ balanceCents: 100000 }).where(eq(accounts.id, 1));
  expect((await ask(h, TODAY, 20000)).answer).toBe('yes'); // 1.000 - 400 - 200 - 400 = 0
});

test('13. December\'s salary comes on Friday the 18th, six days early: it is in the balance, and payday does not bring it again', async () => {
  const h = await affordHome({ balance: 320000 });
  await h.paid('2026-11-24', '2026-12-18');
  await h.cost('Huur', 100000, 1, {}, '2026-12-01');
  await h.groceries('2026-12-05', 150000);
  // Saturday 19 December: 3.000 - 1.000 - 1.500 = 500 left for 5 days. Asked for the 28th: the next period has 2.000 for 31 days; 900 leaves 1.100, 35,48 a day.
  // The account: 3.200 - 500 - 900 - 1.000 (1 January) = 800. After 22 days of the period 19,44 is left, after 23, on 16 January, -16,04. Due adds the 3.000 again.
  expect(await ask(h, '2026-12-19', 90000, { on: '2026-12-28' })).toMatchObject({ reason: 'short', sum: { leftCents: 200000, remainingCents: 110000 }, short: { day: '2027-01-16', cents: 1604, mostCents: 30000, mostDay: '2027-01-23', beyondDueCents: 300000 } });
  expect((await viewOf(h, '2026-12-24')).incomePendingCents).toBe(0); // on payday it is not "not in yet" either
  await h.db.update(accounts).set({ balanceCents: 350000 }).where(eq(accounts.id, 1));
  expect((await ask(h, '2026-12-19', 90000, { on: '2026-12-28' })).answer).toBe('yes'); // 3.500 - 500 - 900 - 1.000 - 1.100 = 0
});

// ---- The review of steps 4 to 6: households that got a wrong answer, with the right one -----------------------------

describe('14. the employer pays back 85 on Friday 20 November, four days before payday (C-22)', () => {
  const claim = async (balance: number | null) => {
    const h = await affordHome({ balance });
    await h.paid('2026-09-24', '2026-10-24');
    await h.cost('Huur', 100000, 1, {}, '2026-10-01', '2026-11-01');
    await h.groceries('2026-11-05', 170000);
    await h.fromEmployer('2026-11-20', 8500);
    return h;
  };
  test('it is not the salary: 800 on payday is yes', async () => {
    // Saturday the 21st: 300 left for 3 days, 320 there. 320 - 300 + 3.000 - 800 - 1.000 - 1.200 = 20.
    expect(await ask(await claim(32000), '2026-11-21', 80000, { on: '2026-11-24' })).toMatchObject({ answer: 'yes', sum: { leftCents: 200000, remainingCents: 120000 } });
    expect(await ask(await claim(29999), '2026-11-21', 80000, { on: '2026-11-24' })).toMatchObject({ reason: 'short', short: { day: '2026-12-23', cents: 1 } });
  });
  test('and on payday the salary is not in, also without a known balance: not yet, no date', async () => {
    expect(await ask(await claim(null), '2026-11-24', 15000)).toMatchObject({ answer: 'notYet', reason: 'income_not_in', fitsOn: null, balance: 'unknown' });
  });
});

test('15. a statement up to 26 September: no answer before a newer one is in (C-19)', async () => {
  // Left to spend says 1.960 and the account 3.050, but the rent of 1 October and 17 days of groceries are in neither.
  const old = async (asOf: string) => {
    const h = await affordHome({ balance: 305000, asOf });
    await h.paid('2026-09-24');
    await h.cost('Huur', 100000, 1);
    await h.groceries('2026-09-25', 4000);
    return affordView(await loadAffordFacts(h.db, at(TODAY)), null);
  };
  expect(await old('2026-09-26')).toEqual({ ready: false, missing: 'balance', balanceAsOf: '2026-09-26' });
  expect(await old('2026-10-06')).toEqual({ ready: false, missing: 'balance', balanceAsOf: '2026-10-06' }); // eight days
  expect(await old('2026-10-07')).toMatchObject({ ready: true, balanceAsOf: '2026-10-07' }); // a week
});

describe('16. a month without a margin: 400 left, 400 there (C-17)', () => {
  test('800 is yes on payday, in the period after it and in spring: every period spends its own 2.000 and ends at 0', async () => {
    const h = await home({ balance: 40000, spent: 160000 });
    // 400 - 400 = 0; + 3.000 - 1.000 - 2.000 = 0 for every period in between; + 3.000 - 1.000 - 800 - 1.200 = 0 in the one that is asked.
    for (const on of ['2026-10-24', '2026-12-11', '2026-12-15', '2027-03-25']) expect([on, (await ask(h, TODAY, 80000, { on })).answer]).toEqual([on, 'yes']);
  });
  test('one cent less is one cent short on the last evening, however far away', async () => {
    const h = await home({ balance: 39999, spent: 160000 });
    for (const [on, end] of [['2026-10-24', '2026-11-23'], ['2026-12-11', '2026-12-23'], ['2027-03-25', '2027-04-23']]) {
      expect((await ask(h, TODAY, 80000, { on })).short).toEqual({ day: end, cents: 1, mostCents: 1, mostDay: end, beyondDueCents: 0 });
    }
  });
  test('400,05 for 10 days is not 400,10', async () => {
    expect((await ask(await home({ balance: 40005, spent: 159995 }), TODAY, 80000, { on: '2026-10-24' })).answer).toBe('yes');
  });
});

test('17. 900 to Klarna now, an insurance of 600 in December: 700 on 11 December is 500 short (C-17)', async () => {
  const h = await home({ balance: 130000, spent: 65000 });
  await h.order(90000, '2026-10-20');
  const id = await h.cost('Verzekering', 60000, 5, { cadence: 'yearly', dueMonth: 12, ...A_YEAR });
  // Left 3.000 - 1.000 - 50 - 650 - 900 = 400: 40 a day, where the next period has 1.950. The account: 1.300 - 900 - 400 = 0; + 3.000 - 1.000 - 1.950 = 50;
  // + 3.000 - 1.000 - 600 - 700 - 1.250 = -500. Per day 41,67: 750 - 17 x 41,67 = 41,61 on the 11th, -0,06 on the 12th.
  expect(await ask(h, TODAY, 70000, { on: '2026-12-11' })).toMatchObject({
    answer: 'no', reason: 'short', sum: { leftCents: 195000, remainingCents: 125000 }, short: { day: '2026-12-12', cents: 6, mostCents: 50000, mostDay: '2026-12-23', beyondDueCents: 0 },
  });
  // With F-1, set aside since 1 October: the third period, so 600 - 3 x 50 = 450 counts in it: 3.000 - 1.000 - 50 - 450 = 1.500. 700 leaves 800; 750 must stay.
  // The account: 50 + 3.000 - 1.000 - 600 - 700 - 800 = -50. Per day 26,67: 750 - 28 x 26,67 = 3,24 on the 22nd, -23,43 on the 23rd.
  // Bought on the 24th it fits: 50 + 3.000 - 1.600 - 1.500 = -50; + 3.000 - 700 - 1.000 - 1.250 = 0.
  await h.db.update(commitments).set({ reserveSince: '2026-10-01' }).where(eq(commitments.id, id));
  expect(await ask(h, TODAY, 70000, { on: '2026-12-11' })).toMatchObject({
    answer: 'notYet', reason: 'short', fitsOn: '2026-12-24', sum: { leftCents: 150000, remainingCents: 80000 }, short: { day: '2026-12-23', cents: 2343, mostCents: 5000, mostDay: '2026-12-23', beyondDueCents: 0 },
  });
});

test('18. a sofa of 800 marked bought on Monday 23 November; the salary of Tuesday does not make it free (C-18)', async () => {
  const h = await affordHome({ balance: 310000 });
  await h.paid('2026-09-24', '2026-10-24', '2026-11-24');
  await h.cost('Huur', 100000, 1, {}, '2026-10-01', '2026-11-01');
  await h.bought(80000, '2026-11-23');
  // 900 leaves 1.100. The account: 3.100 - 800 - 900 - 1.000 - 1.100 = -700. Per day 36,67: 400 - 10 x 36,67 = 33,30, and -3,37 a day later, on 5 December.
  expect(await ask(h, '2026-11-24', 90000)).toMatchObject({ reason: 'short', sum: { leftCents: 200000 }, short: { day: '2026-12-05', cents: 337, mostCents: 70000, mostDay: '2026-12-23' } });
});

describe('19. your partner pays the rent of 1.000 on the 1st, shared in half since 10 October (C-23)', () => {
  const shared = async (balance: number) => {
    const h = await home({ balance, spent: 230000, rent: false });
    await h.share({ id: null, label: 'Huur', cents: 100000, dueDay: 1, payer: 'sa', since: '2026-10-10' });
    return h;
  };
  test('the first of October was before it: 700 left now, and 500 of every later period is the rent\'s', async () => {
    // 1.400 on payday: 3.000 - 500 = 2.500, of which 1.100 stays and 1.250,08 must. In two times 700 it fits: 0 + 3.000 - 500 - 1.800 = 700; + 3.000 - 1.400 - 500 - 1.800 = 0.
    expect(await ask(await shared(70000), TODAY, 140000, { on: '2026-10-24' })).toMatchObject({
      answer: 'no', reason: 'tight', sum: { leftCents: 250000, remainingCents: 110000 }, short: null, plan: { perPeriodCents: 70000, periods: 2, lastCents: 70000, readyOn: '2026-11-24' },
    });
    expect((await viewOf(await shared(70000), TODAY)).target.leftCents).toBe(70000);
  });
  test('and it comes off the account on the 1st, which Due does not show', async () => {
    // 700 - 700 + 3.000 - 1.200 - 500 - 1.300 = 0
    expect((await ask(await shared(70000), TODAY, 120000, { on: '2026-10-24' })).answer).toBe('yes');
    expect((await ask(await shared(69999), TODAY, 120000, { on: '2026-10-24' })).short).toMatchObject({ day: '2026-11-23', cents: 1, beyondDueCents: 50000 });
  });
});

describe('20. a rent of 1.000 typed by hand, due Saturday 24 October (C-12)', () => {
  const typed = async (balance: number, asOf?: string) => {
    const h = await affordHome({ balance, asOf });
    await h.paid('2026-09-24', '2026-10-24');
    const id = await h.cost('Huur', 100000, 24, { merchantKey: null });
    return { h, id };
  };
  test('on Sunday nobody can say that it is paid, so it is not free: 150 needs 3.000 on the account', async () => {
    // 3.000 - 1.000 - 150 - 1.850 = 0
    expect((await ask((await typed(300000)).h, '2026-10-25', 15000)).answer).toBe('yes');
    expect((await ask((await typed(299999)).h, '2026-10-25', 15000)).short).toMatchObject({ day: '2026-11-23', cents: 1, beyondDueCents: 100000 });
  });
  test('for four days, unless a debit was matched; longer when the balance is older than its day', async () => {
    const { h, id } = await typed(300000);
    const off = async (day: string) => (await viewOf(h, day)).beyondDue;
    expect(await off('2026-10-28')).toEqual([{ day: '2026-10-28', cents: 100000, returns: false }]);
    expect(await off('2026-10-29')).toEqual([]);
    expect((await viewOf((await typed(300000, '2026-10-23')).h, '2026-10-30')).beyondDue).toEqual([{ day: '2026-10-30', cents: 100000, returns: false }]); // the balance is from before the rent
    await h.booked('2026-10-26', -100000, { commitmentId: id });
    expect(await off('2026-10-28')).toEqual([]);
  });
  test('an estimate is no bill', async () => {
    const h = await affordHome({ balance: 300000 });
    await h.paid('2026-09-24', '2026-10-24');
    const id = await h.cost('Potje', 100000, 24, { cadence: 'yearly', dueMonth: 10, merchantKey: 'provision:1', detectedJson: '{"origin":"provision"}' });
    const off = async (c: Partial<typeof commitments.$inferInsert>) => { await h.db.update(commitments).set(c).where(eq(commitments.id, id)); return (await viewOf(h, '2026-10-25')).beyondDue; };
    expect(await off({ detectedJson: '{"origin":"provision"}' })).toEqual([]);
    // C6, F-2: corrected by the owner it is still an estimate; with nothing set aside for it, it is a cost like another.
    expect(await off({ detectedJson: '{"origin":"provision","edited":true}' })).toEqual([]);
    expect(await off({ reserveCents: 0 })).toEqual([{ day: '2026-10-25', cents: 100000, returns: false }]);
  });
});

describe('21. an insurance of 600 on 20 October, 950 spent, 1.300 there (household 5 of the review)', () => {
  const insured = async (c: { reserveSince?: null } = {}) => {
    const h = await home({ balance: 130000, spent: 95000 });
    await h.cost('Autoverzekering', 60000, 20, { cadence: 'yearly', dueMonth: 10, ...c });
    return h;
  };
  test('set aside for a year: 1.000 left, and 500 is 100 short on the day of the bill', async () => {
    // 1.300 - 500 - 600 - 6 x 50 = -100 on the 20th; 1.300 - 500 - 600 - 500 = -300 on the last evening, and 250 short in the next period too.
    const h = await insured(A_YEAR);
    expect(await ask(h, TODAY, 50000)).toMatchObject({ answer: 'no', reason: 'short', sum: { leftCents: 100000 }, takenOff: [], short: { day: '2026-10-20', cents: 10000, mostCents: 30000, mostDay: '2026-10-23' } });
  });
  test('set aside since 1 October (F-1): 450 left, for 550 of the bill is taken off, and the budget says it first', async () => {
    const h = await insured();
    // 3.000 - 1.000 - 50 - 550 - 950 = 450. On payday: 1.300 - 600 - 450 = 250; + 3.000 - 500 - 1.000 - 1.450 = 300.
    expect(await ask(h, TODAY, 50000)).toMatchObject({
      answer: 'notYet', reason: 'below_zero', fitsOn: '2026-10-24', short: null, sum: { leftCents: 45000, remainingCents: -5000, usualPerDayCents: 4667 }, takenOff: [{ label: 'Autoverzekering', amountCents: 55000 }],
    });
    // 233,35 must stay (10 x 23,335)
    expect((await ask(h, TODAY, 21665)).answer).toBe('yes');
    expect(await ask(h, TODAY, 21666)).toMatchObject({ answer: 'notYet', reason: 'tight' });
  });
  test('and the days after payday go at 65, not at 46,67: what is short only now is not taken off every later day', async () => {
    // (450 + 550 + 950) / 30
    expect((await viewOf(await insured(), TODAY)).money?.allowance).toEqual([{ until: '2026-10-23', perDayCents: 4500 }, { until: '2026-10-23', perDayCents: 6500 }]);
  });
});

test('22. 25 a period typed for a bill of 600 on 5 October: the 300 that is missing counts in its own period, every year (W-3)', async () => {
  const h = await home({ balance: 200000, spent: 10000 });
  const id = await h.cost('Autoverzekering', 60000, 5, { cadence: 'yearly', dueMonth: 10, reserveCents: 2500, ...A_YEAR }, '2026-10-05');
  // 3.000 - 1.000 - 25 = 1.975, and 300 less in the period of the bill: now, with the 100 that is spent, and in a year.
  const left = async () => { const out: number[] = []; for (const on of [undefined, '2026-10-24', '2027-09-01', '2027-10-05']) out.push((await ask(h, TODAY, 100, { on })).sum.leftCents); return out; };
  expect(await left()).toEqual([157500, 197500, 197500, 167500]);
  // Set aside since 1 October: 575 is missing now, 300 in a year.
  await h.db.update(commitments).set({ reserveSince: '2026-10-01' }).where(eq(commitments.id, id));
  expect(await left()).toEqual([130000, 197500, 197500, 167500]);
});

// The money worked out here, day by day, from the household as it was typed in: without Due, without the money check and without the engine's budget. What
// those share they can get wrong together; this cannot.
test('forty generated households, asked in this period and the next two', async () => {
  let a = 20261014;
  const next = () => { a = (a + 0x6d2b79f5) | 0; let t = Math.imul(a ^ (a >>> 15), 1 | a); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
  const int = (from: number, to: number) => from + Math.floor(next() * (to - from + 1));
  const pick = <T,>(of: readonly T[]) => of[int(0, of.length - 1)];
  const PERIODS = [['2026-09-24', '2026-10-23', 30], ['2026-10-24', '2026-11-23', 31], ['2026-11-24', '2026-12-23', 30]] as const;
  const wrong: unknown[] = [];
  const seen = { yes: 0, budget: 0, short: 0 };
  for (let n = 0; n < 40; n++) {
    const balance = int(0, 250000), spent = int(0, 220000), second = int(1, 60000), dom = int(2, 28);
    const bill = { cents: int(1, 80000), day: pick(['2026-10-20', '2026-11-05', '2026-11-20', '2026-12-03', '2026-12-18']) }, order = { cents: int(1, 60000), day: pick(['2026-10-20', '2026-11-10', '2026-12-08']) };
    // How many periods it was set aside for with this one, and what was typed for it: also less than a twelfth.
    const [since, before] = pick([[null, 12], ['2026-10-01', 1], ['2026-08-01', 3]] as const), reserve = pick([null, int(1, 7000)]);
    const h = await home({ balance, spent });
    await h.income({ label: 'Bijbaan', amountCents: second, dayOfMonth: dom, isPrimary: 0 });
    await h.cost('Jaarlijks', bill.cents, Number(bill.day.slice(8)), { cadence: 'yearly', dueMonth: Number(bill.day.slice(5, 7)), reserveSince: since, reserveCents: reserve });
    await h.order(order.cents, order.day);
    const facts = await loadAffordFacts(h.db, at(TODAY));

    // What the bill still needs in its own period: all of it but what was put aside by then. A twelfth put aside for a year is all of it, whatever its rounding.
    const twelfth = Math.round(bill.cents / 12), aside = reserve ?? twelfth;
    const missing = (from: string, to: string, k: number) => {
      const times = Math.min(12, before + k);
      return bill.day < from || bill.day > to || (times === 12 && aside >= twelfth) ? 0 : Math.max(0, bill.cents - times * aside);
    };
    const left = PERIODS.map(([from, to], k) => 300000 + second - 100000 - aside - missing(from, to, k) - (order.day >= from && order.day <= to ? order.cents : 0) - (k === 0 ? spent : 0));
    // What the bank does on a day from tomorrow on; today is in the balance.
    const bank = (day: string) => (day === TODAY ? 0
      : (day.endsWith('-24') ? 300000 : 0) + (Number(day.slice(8)) === dom ? second : 0) - (day.endsWith('-01') ? 100000 : 0) - (day === bill.day ? bill.cents : 0) - (day === order.day ? order.cents : 0));
    for (const k of [0, 1, 2]) {
      const [start, end, length] = PERIODS[k];
      const first = k === 0 ? TODAY : start, days = k === 0 ? 10 : length;
      const on = addDays(first, int(0, days - 1)), cents = int(1, 90000);
      let there = balance;
      for (let j = 0; j < k; j++) { // the periods before it: everything the bank does, and all they had to spend
        for (let d: string = j === 0 ? TODAY : PERIODS[j][0]; d <= PERIODS[j][1]; d = addDays(d, 1)) there += bank(d);
        there -= Math.max(0, left[j]);
      }
      const rest = Math.max(0, left[k] - cents), perDay = Math.round(rest / days);
      const low: { day: string; cents: number }[] = [];
      for (let i = 0; i < days; i++) {
        const day = addDays(first, i);
        there += bank(day) - (day === on ? cents : 0);
        if (day >= on) low.push({ day, cents: there - perDay * i });
      }
      low.push({ day: end, cents: there - rest });
      const at0 = low.find((x) => x.cents < 0), most = low.reduce((m, x) => (x.cents < m.cents ? x : m));
      const short = at0 ? { day: at0.day, cents: -at0.cents, mostCents: -most.cents, mostDay: most.day, beyondDueCents: 0 } : null;
      const usual = Math.round(Math.max(0, left[k] + (k === 0 ? spent : 0)) / length);
      const budget = cents <= left[k] && (cents * days <= left[k] || 2 * (left[k] - cents) >= usual * days);

      const v = affordView(facts, on);
      const r = v.ready ? affordAnswer(v, { yourCents: cents, fullCents: cents }) : null;
      if (!r || r.sum.leftCents !== left[k] || JSON.stringify(r.short) !== JSON.stringify(short) || (r.answer === 'yes') !== (budget && !short)) wrong.push({ balance, spent, second, dom, bill, since, reserve, order, on, cents, left: left[k], short, budget, got: r });
      seen[budget && !short ? 'yes' : budget ? 'short' : 'budget']++;
    }
  }
  expect(wrong).toEqual([]);
  for (const [kind, times] of Object.entries(seen)) expect([kind, times > 5]).toEqual([kind, true]);
}, 120_000);
