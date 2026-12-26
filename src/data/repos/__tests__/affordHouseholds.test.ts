import { eq } from 'drizzle-orm';
import { affordAnswer, affordView } from '@/engine/afford';
import { accounts, alerts, commitments, goals, transactions, wishlist } from '@/data/schema';
import { addDays, daysBetween } from '@/lib/dateMath';
import { affordHome, anyView, ask, at, viewOf } from '@/test-utils/affordHome';
import { answerQuestion } from '@/services/alerts/answers';
import { matchWishes } from '@/services/sync/steps/matchWishes';
import { loadAffordFacts } from '../afford';

jest.mock('@/lib/clock', () => ({ ...jest.requireActual('@/lib/clock'), getClock: () => () => new Date('2026-11-20T12:00:00Z') }));

// Households worked out by hand, from the bank rows to the answer. Euros in the sums, cents in the code. Unless said otherwise: today is Wednesday
// 14 October 2026, payday 24, so the period runs from 24 September to 23 October: 30 days, 10 of them left, today included. Salary 3.000, rent 1.000 on
// the 1st. A yearly bill is set aside from 1 October on, the day of the update: this period is the first one, and its own period also takes what was not set aside
// yet (C6, F-1). `A_YEAR`: it was set aside for a whole year already. `ask` also holds every "Left after" of the Due page of that day against what the money check reads.
const TODAY = '2026-10-14';
const A_YEAR = { reserveSince: null };
async function home(o: { balance: number | null; spent: number; rent?: boolean; asOf?: string; spentOn?: string }) {
  const h = await affordHome({ balance: o.balance, asOf: o.asOf });
  await h.paid('2026-09-24');
  if (o.rent !== false) await h.cost('Huur', 100000, 1, {}, '2026-10-01');
  await h.groceries(o.spentOn ?? '2026-10-05', o.spent);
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
  const h = await home({ balance: null, spent: 100000, spentOn: '2026-10-13' }); // the bank's rows are there up to yesterday, without a balance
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
  // This period is the same: 1.000. The next one: 3.000 - 1.000 - 50 - (600 - 2 x 50) = 1.450 for 31 days. Usually it has 1.950, 62,90 a day (C-30): 974,95 must
  // stay, and 500 leaves 950.
  // The account: 900 - 1.000 + 3.000 - 500 - 1.600 = 800, and 30,65 a day (950 / 31): 3,10 after 26 days, -27,55 after 27, on 20 November. By the evening of the 23rd 800 - 950 = -150.
  // Every period after it puts 50 aside: -150 + 50 is -100 by 23 December, -50 by 23 January, and in the one after that 500 fits: 0.
  expect(await ask(h, TODAY, 50000, { on: '2026-10-24' })).toMatchObject({
    answer: 'notYet', reason: 'tight', fitsOn: '2027-01-24', sum: { leftCents: 145000, remainingCents: 95000, usualPerDayCents: 6290 },
    short: { day: '2026-11-20', cents: 2755, mostCents: 15000, mostDay: '2026-11-23', beyondDueCents: 0 },
  });
  // The Buffer of 4a is not named: there is a day on which it fits.
  await h.db.insert(goals).values({ label: 'Buffer', targetCents: 100000, monthlyContributionCents: 0, isBuffer: 1, manualBalanceCents: 110000 });
  expect(await ask(h, TODAY, 50000, { on: '2026-10-24' })).toMatchObject({ answer: 'notYet', reason: 'tight' });
  // 475 leaves 975. With 150 more on the account that is exactly enough: 1.050 - 1.000 + 3.000 - 475 - 1.600 - 975 = 0.
  await h.db.update(accounts).set({ balanceCents: 105000 }).where(eq(accounts.id, 1));
  expect((await ask(h, TODAY, 47500, { on: '2026-10-24' })).answer).toBe('yes');
  expect((await ask(h, TODAY, 47600, { on: '2026-10-24' })).reason).toBe('tight');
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
  // It is the next period's: 3.000 - 1.000 - 300 = 1.700 for 31 days. Usually it has 2.000, 64,52 a day (C-37); 1.000,06 must stay.
  // 699,94 on the 24th leaves that. The account: 1.500 - 1.000 + 3.000 - 699,94 - 300 - 1.000 - 1.000,06 = 500.
  expect(await ask(h, TODAY, 69994, { on: '2026-10-24' })).toMatchObject({ answer: 'yes', sum: { leftCents: 170000, remainingCents: 100006, usualPerDayCents: 6452 } });
  expect((await ask(h, TODAY, 69995, { on: '2026-10-24' })).reason).toBe('tight');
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
    const h = await affordHome({ balance, salary: 200000, read: 0 }); // the bank was read this morning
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
    expect(await ask(await two(120000, true), '2026-10-30', 2000)).toMatchObject({ reason: 'short', short: { day: '2026-11-09', cents: 1200, beyondDueCents: 0 } });
    expect((await ask(await two(150000, true), '2026-10-30', 2000)).answer).toBe('yes'); // 1.500 - 20 - 1.000 - 480 = 0
  });
});

test('8. no payday, or no income: no answer, whatever is on the account', async () => {
  const noPayday = await affordHome({ balance: 900000, payday: null });
  const noIncome = await affordHome({ balance: 900000, salary: null });
  for (const h of [noPayday, noIncome]) expect(affordView(await loadAffordFacts(h.db, at(TODAY)), null)).toEqual({ ready: false, missing: 'income' });
});

test('9. the day before payday: 40 left, 45 on the account, the rent of the 24th debited a day early', async () => {
  const h = await affordHome({ balance: 4500, read: 0 });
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
    const h = await affordHome({ balance }); // as a statement has it that ends yesterday: on payday there is no newer one
    await h.paid('2026-09-24', ...salary);
    await h.cost('Huur', 100000, 1, {}, '2026-10-01');
    return h;
  };
  test('the salary comes on Monday: 60 on the account, so not yet, and no date', async () => {
    // 60 - 150 = -90 today. With the 3.000: 3.060 - 150 - 1.000 - 1.850 = 60.
    expect(await ask(await payday(6000), '2026-10-24', 15000)).toMatchObject({ answer: 'notYet', reason: 'income_not_in', fitsOn: null, sum: { leftCents: 200000, days: 31 }, short: { day: '2026-10-24', cents: 9000 } });
    expect((await ask(await payday(306000), '2026-10-24', 15000)).answer).toBe('yes'); // savings on the account carry it
  });
  test('a bank that is read by itself: the same, also on Monday with the balance of Friday night (C-44)', async () => {
    const h = await payday(6000);
    await h.connect();
    expect(await ask(h, '2026-10-24', 15000)).toMatchObject({ answer: 'notYet', reason: 'income_not_in' });
    await h.db.update(accounts).set({ balanceAsOf: '2026-10-23T20:00:00.000Z' }).where(eq(accounts.id, 1));
    expect(affordView(await loadAffordFacts(h.db, at('2026-10-26')), null)).toMatchObject({ ready: true, incomePendingCents: 300000 });
  });
  test('it came late, on Monday the 26th: yes', async () => {
    expect((await ask(await payday(6000, '2026-10-26'), '2026-10-26', 15000)).answer).toBe('yes'); // 60 + 3.000 - 150 - 1.000 - 1.850 = 60
  });
  test('it came a day early, on Friday the 23rd: the period starts then, and the 24th does not bring it again', async () => {
    expect(await ask(await payday(0, '2026-10-23'), '2026-10-23', 15000)).toMatchObject({ answer: 'yes', period: { start: '2026-10-23', isLater: false }, sum: { days: 32 } }); // 0 + 3.000 - 150 - 1.000 - 1.850 = 0
    expect(await ask(await payday(-1, '2026-10-23'), '2026-10-23', 15000)).toMatchObject({ reason: 'short', short: { day: '2026-11-23', cents: 1 } });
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
  // The account: 3.200 - 500 - 900 - 1.000 (1 January) = 800. After 22 days of the period 19,44 is left, after 23, on 16 January, -16,04.
  expect(await ask(h, '2026-12-19', 90000, { on: '2026-12-28' })).toMatchObject({ reason: 'short', sum: { leftCents: 200000, remainingCents: 110000 }, short: { day: '2027-01-16', cents: 1604, mostCents: 30000, mostDay: '2027-01-23', beyondDueCents: 0 } });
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
    const h = await claim(null);
    await h.booked('2026-11-24', -1); // the bank's rows are there up to today
    expect(await ask(h, '2026-11-24', 15000)).toMatchObject({ answer: 'notYet', reason: 'income_not_in', fitsOn: null, balance: 'unknown' });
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
  expect(await old('2026-09-26')).toEqual({ ready: false, missing: 'balance', balanceAsOf: '2026-09-26', account: 'R', bank: 'none', old: 1, total: 1 });
  expect(await old('2026-10-06')).toMatchObject({ ready: false, missing: 'balance', balanceAsOf: '2026-10-06' }); // eight days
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
  // With F-1, set aside since 1 October: the third period, so 600 - 3 x 50 = 450 counts in it: 3.000 - 1.000 - 50 - 450 = 1.500. 700 leaves 800; of the usual
  // 1.950 (65 a day) 975 must stay (C-30), so it is tight as well.
  // The account: 50 + 3.000 - 1.000 - 600 - 700 - 800 = -50. Per day 26,67: 750 - 28 x 26,67 = 3,24 on the 22nd, -23,43 on the 23rd.
  // Bought on the 24th it fits: 50 + 3.000 - 1.600 - 1.500 = -50; + 3.000 - 700 - 1.000 - 1.250 = 0.
  await h.db.update(commitments).set({ reserveSince: '2026-10-01' }).where(eq(commitments.id, id));
  expect(await ask(h, TODAY, 70000, { on: '2026-12-11' })).toMatchObject({
    answer: 'notYet', reason: 'tight', fitsOn: '2026-12-24', sum: { leftCents: 150000, remainingCents: 80000, usualPerDayCents: 6500 }, short: { day: '2026-12-23', cents: 2343, mostCents: 5000, mostDay: '2026-12-23', beyondDueCents: 0 },
  });
});

test('18. a sofa of 800 marked bought on Monday 23 November; the salary of Tuesday does not make it free (C-18)', async () => {
  const h = await affordHome({ balance: 310000, read: 0 });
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
    expect(await off('2026-10-28')).toMatchObject([{ day: '2026-10-28', cents: 100000, returns: false }]);
    expect(await off('2026-10-29')).toEqual([]);
    expect((await viewOf((await typed(300000, '2026-10-23')).h, '2026-10-30')).beyondDue).toMatchObject([
      { day: '2026-10-30', cents: 100000, returns: false }, // the bank is known up to the day of the rent, and it is not there
      { day: '2026-10-30', cents: -300000, returns: false }, // the salary of that day is newer than the balance (C-40)
      { day: '2026-10-30', cents: 32258, returns: false }, // and five days of 2.000 / 31 are not in it (C-32)
    ]);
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
    expect(await off({ reserveCents: 0 })).toMatchObject([{ day: '2026-10-25', cents: 100000, returns: false }]);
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
      answer: 'notYet', reason: 'below_zero', fitsOn: '2026-10-24', short: null, sum: { leftCents: 45000, remainingCents: -5000, usualPerDayCents: 6500 }, takenOff: [{ label: 'Autoverzekering', amountCents: 55000 }],
    });
    // Usually 1.950 for 30 days (C-30): 325 must stay for 10 days.
    expect((await ask(h, TODAY, 12500)).answer).toBe('yes');
    expect(await ask(h, TODAY, 12501)).toMatchObject({ answer: 'notYet', reason: 'tight' });
  });
  test('and the days after payday have their own 1.950: what is short only now is not taken off every later day', async () => {
    // 1.950 / 31 and / 30
    expect((await viewOf(await insured(), TODAY)).money?.allowance.slice(0, 3)).toEqual([{ until: '2026-10-23', perDayCents: 4500 }, { until: '2026-11-23', perDayCents: 6290 }, { until: '2026-12-23', perDayCents: 6500 }]);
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

// ---- The second review: its households with their sums ----------------------------------------------------------------

test('23. Thursday 22 October: 100 left after a thing of 300 marked bought yesterday, 400 there: 900 on payday is yes', async () => {
  const claim = async (balance: number) => { const h = await home({ balance, spent: 160000 }); await h.bought(30000, '2026-10-21'); return h; };
  // 400 - 300 - 100 + 3.000 - 900 - 1.000 - 1.100 = 0
  expect(await ask(await claim(40000), '2026-10-22', 90000, { on: '2026-10-24' })).toMatchObject({ answer: 'yes', short: null });
  expect((await ask(await claim(39999), '2026-10-22', 90000, { on: '2026-10-24' })).short).toMatchObject({ day: '2026-11-23', cents: 1 });
});

describe('24. an owner who imports every week: 1.000 left, 1.000 there (C-32)', () => {
  const weekly = (asOf: string, balance = 100000) => home({ balance, spent: 100000, asOf });
  test('the statement ends on 8 October: the 9th to the 13th are not in it, 333,33 of the usual 2.000', async () => {
    // 666,67 left; 600 leaves 66,67, and 333,35 must stay. On payday: 1.000 - 333,33 - 666,67 + 3.000 - 600 - 1.000 - 1.400 = 0.
    expect(await ask(await weekly('2026-10-08'), TODAY, 60000)).toMatchObject({
      answer: 'notYet', reason: 'tight', fitsOn: '2026-10-24', since: { day: '2026-10-08', cents: 33333, account: 'R', connected: false }, sum: { leftCents: 66667, remainingCents: 6667, usualPerDayCents: 6667 },
    });
  });
  test('on 7 October: 400 is counted as spent since, on both sides', async () => {
    expect(await ask(await weekly('2026-10-07'), TODAY, 60000)).toMatchObject({ answer: 'notYet', reason: 'tight', since: { cents: 40000 }, sum: { leftCents: 60000, remainingCents: 0 } });
    // 600 - 266,65 = 333,35. The account: 1.000 - 400 - 266,65 - 333,35 = 0.
    expect(await ask(await weekly('2026-10-07'), TODAY, 26665)).toMatchObject({ answer: 'yes', short: null });
    expect((await ask(await weekly('2026-10-07'), TODAY, 26666)).reason).toBe('tight');
    expect(await ask(await weekly('2026-10-07', 99999), TODAY, 26665)).toMatchObject({ reason: 'short', short: { day: '2026-10-23', cents: 1, beyondDueCents: 40000 } });
  });
  test('on 6 October: no answer; on 12 October one day; from yesterday nothing', async () => {
    expect(await anyView(await weekly('2026-10-06'), TODAY)).toMatchObject({ ready: false, missing: 'balance' });
    const since = async (asOf: string) => (await viewOf(await weekly(asOf), TODAY)).since;
    expect([await since('2026-10-12'), await since('2026-10-13'), await since(TODAY)]).toEqual([{ day: '2026-10-12', cents: 6667, account: 'R', connected: false }, null, null]);
  });
  test('rows of the bank that are newer than the balance: only the days after them', async () => {
    const h = await weekly('2026-10-07');
    await h.booked('2026-10-12', -1);
    expect((await viewOf(h, TODAY)).since).toEqual({ day: '2026-10-12', cents: 6667, account: 'R', connected: false });
  });
});

describe('25. a cost typed by hand whose day has passed, and what the bank shows (C-12, C-34)', () => {
  const insurance = async (dueDay: number) => { const h = await home({ balance: 110000, spent: 80000 }); await h.cost('Verzekering', 20000, dueDay, { merchantKey: null }); return h; };
  test('200 due 10 October, nothing on the bank: 600 is short by 100; due the 9th: yes', async () => {
    // Left 3.000 - 1.000 - 200 - 800 = 1.000. 1.100 - 200 - 600 - 400 = -100
    expect(await ask(await insurance(10), TODAY, 60000)).toMatchObject({ reason: 'short', short: { mostCents: 10000, mostDay: '2026-10-23', beyondDueCents: 20000 } });
    expect(await ask(await insurance(9), TODAY, 60000)).toMatchObject({ answer: 'yes', short: null });
  });
  // Monday 5 October: a rent of 1.000 due the 1st, typed by hand; nothing ties the bank's debit of the 1st to it. Left 3.000 - 1.000 - 200 = 1.800.
  const MONDAY = '2026-10-05';
  const rent = async (balance: number, debit?: number, costs = 1) => {
    const h = await affordHome({ balance });
    await h.paid('2026-09-24');
    for (let k = 0; k < costs; k++) await h.cost(`Huur ${k}`, 100000, 1, { merchantKey: null });
    if (debit) await h.booked('2026-10-01', -debit);
    await h.groceries('2026-10-03', 20000);
    return h;
  };
  test('the bank shows a debit of that amount on that day: it is paid, and 300 is yes', async () => {
    // 1.800 - 300 - 1.500 = 0
    expect(await ask(await rent(180000, 100000), MONDAY, 30000)).toMatchObject({ answer: 'yes', short: null, sum: { leftCents: 180000 } });
    expect((await ask(await rent(179999, 100000), MONDAY, 30000)).short).toMatchObject({ cents: 1, beyondDueCents: 0 });
  });
  test('within 2 %, near its day, and one debit for one cost', async () => {
    const off = async (h: Awaited<ReturnType<typeof rent>>, day = MONDAY) => (await viewOf(h, day)).beyondDue;
    const open = [{ day: MONDAY, cents: 100000, returns: false }];
    expect([await off(await rent(180000, 98000)), await off(await rent(180000, 102000))]).toEqual([[], []]);
    expect([await off(await rent(180000, 97999)), await off(await rent(180000, 102001)), await off(await rent(180000))]).toMatchObject([open, open, open]);
    expect(await off(await rent(180000, 100000, 2))).toMatchObject(open); // two costs of 1.000, one debit
    const early = await rent(180000);
    await early.booked('2026-09-24', -100000); // seven days before it is due
    expect(await off(early)).toEqual([]);
  });
  test('a statement that ends within three days after its day cannot say that it is not paid', async () => {
    // Today the 14th. The statement ends on the 9th: the 6th is off, the 5th is paid somehow. Four days are in no statement: usually 1.800, 60 a day.
    const off = async (dueDay: number) => {
      const h = await home({ balance: 110000, spent: 80000, asOf: '2026-10-09' });
      await h.cost('Verzekering', 20000, dueDay, { merchantKey: null });
      return (await viewOf(h, TODAY)).beyondDue.map((x) => x.cents);
    };
    expect([await off(5), await off(6), await off(9)]).toEqual([[24000], [20000, 24000], [20000, 24000]]);
  });
  test('money moved to your own savings, or spent on daily life, has not paid it (C-49)', async () => {
    // Friday 2 October. The rent of 1.000 of Thursday is booked on Monday. Left 3.000 - 1.000 = 2.000; 2.000 there after 1.000 went to savings.
    const h = await affordHome({ balance: 200000 });
    await h.paid('2026-09-24');
    await h.cost('Huur', 100000, 1, { merchantKey: null });
    await h.db.insert(accounts).values({ provider: 'x', name: 'Spaar', role: 'savings', iban: 'NL00SPAR0000000009', inBudget: 0, createdAt: 't' });
    await h.booked('2026-09-25', -100000, { counterpartyIban: 'NL00SPAR0000000009' });
    // 2.000 - 1.000 - 900 - 1.100 = -1.000
    expect(await ask(h, '2026-10-02', 90000)).toMatchObject({ reason: 'short', sum: { leftCents: 200000 }, short: { mostCents: 100000, mostDay: '2026-10-23', beyondDueCents: 100000 } });
    await h.groceries('2026-09-28', 100000);
    expect((await viewOf(h, '2026-10-02')).beyondDue).toMatchObject([{ day: '2026-10-02', cents: 100000, returns: false }]);
    await h.booked('2026-09-29', -100000); // a debit nobody sorted
    expect((await viewOf(h, '2026-10-02')).beyondDue).toEqual([]);
  });
  test('a shared cost that you pay is compared at its whole amount', async () => {
    const h = await rent(180000, 100000);
    await h.share({ id: 1, label: 'Huur 0', cents: 100000, dueDay: 1, payer: 'me' });
    expect((await viewOf(h, MONDAY)).beyondDue.filter((x) => x.day === MONDAY)).toEqual([]);
  });
});

test('26. your partner pays 1.000 on the 1st, shared since 10 October; 700 left, 700 there: 1.200 on 30 November is yes, 1.300 is tight', async () => {
  const h = await home({ balance: 70000, spent: 230000, rent: false });
  await h.share({ id: null, label: 'Huur', cents: 100000, dueDay: 1, payer: 'sa', since: '2026-10-10' });
  // 0, + 3.000 - 500 - 2.500, + 3.000 - 500 - 1.200 - 1.300 = 0
  expect(await ask(h, TODAY, 120000, { on: '2026-11-30' })).toMatchObject({ answer: 'yes', short: null });
  expect((await ask(h, TODAY, 130000, { on: '2026-11-30' })).reason).toBe('tight');
});

test('27. the same cost shared since this period began: the 1st has passed and your 500 is not settled (C-35)', async () => {
  const h = await home({ balance: 120000, spent: 150000, rent: false });
  await h.share({ id: null, label: 'Huur', cents: 100000, dueDay: 1, payer: 'sa' });
  // Left 3.000 - 500 - 1.500 = 1.000. The account: 1.200 - 500 - 550 - 450 = -300.
  expect((await viewOf(h, TODAY)).beyondDue[0]).toMatchObject({ day: TODAY, cents: 50000, returns: false });
  expect(await ask(h, TODAY, 55000)).toMatchObject({ reason: 'short', sum: { leftCents: 100000 }, short: { mostCents: 30000, mostDay: '2026-10-23', beyondDueCents: 50000 } });
  await h.settled('2026-10-03', 50000); // and then it is off the balance
  expect((await viewOf(h, TODAY)).beyondDue).toEqual([]);
  expect((await ask(h, TODAY, 55000)).answer).toBe('yes'); // 1.200 - 550 - 450 = 200
});

describe('27b. what you still owe your partner is what the household\'s own balance says (C-45)', () => {
  const owing = async () => { const h = await home({ balance: 100000, spent: 150000, rent: false }); await h.share({ id: null, label: 'Huur', cents: 100000, dueDay: 1, payer: 'sa' }); return h; };
  const off = async (h: Awaited<ReturnType<typeof owing>>, day = TODAY) => (await viewOf(h, day)).beyondDue.filter((x) => x.day === day).map((x) => x.cents);
  test('their rent of 1.000, your energy of 200: you owe 400, and when that is paid nothing comes off', async () => {
    const h = await home({ balance: 100000, spent: 140000, rent: false });
    await h.share({ id: null, label: 'Huur', cents: 100000, dueDay: 1, payer: 'sa' });
    const id = await h.cost('Energie', 20000, 3, {}, '2026-10-03');
    await h.share({ id, label: 'Energie', cents: 20000, dueDay: 3, payer: 'me' });
    expect(await off(h)).toEqual([40000]);
    await h.settled('2026-10-06', 40000);
    // Left 3.000 - 500 - 100 - 1.400 = 1.000. The account: 1.000 - 550 - 450 = 0.
    expect(await ask(h, TODAY, 55000)).toMatchObject({ answer: 'yes', short: null, sum: { leftCents: 100000 } });
  });
  test('300 of the 500 paid: 200 comes off; it still does after payday', async () => {
    const h = await owing();
    await h.settled('2026-10-06', 30000);
    expect(await off(h)).toEqual([20000]);
    await h.paid('2026-10-24');
    expect(await off(h, '2026-10-26')).toEqual([20000]);
  });
  test('all of it paid and your partner did not record it: the bank shows it, from the day of the bill on', async () => {
    const h = await owing();
    await h.booked('2026-09-28', -50000); // from before the bill
    expect(await off(h)).toEqual([50000]);
    await h.booked('2026-10-02', -50000);
    expect(await off(h)).toEqual([]);
  });
  test('a debit that is recorded as settled does not pay the next thing too', async () => {
    const h = await owing();
    await h.partnerBought('2026-10-02', 100000);
    await h.booked('2026-10-03', -50000);
    await h.settled('2026-10-04', 50000);
    expect(await off(h)).toEqual([50000]);
  });
  test('and one debit does not pay your partner and a cost typed by hand', async () => {
    const h = await owing();
    await h.cost('Sport', 50000, 12, { merchantKey: null });
    await h.booked('2026-10-12', -50000);
    expect(await off(h)).toEqual([50000]);
  });
});

test('28. Wednesday 23 December: 85 from the employer on the 15th, the salary on the 22nd, two days early', async () => {
  const early = async (balance: number) => {
    const h = await affordHome({ balance });
    await h.paid('2026-10-24', '2026-11-24', '2026-12-22');
    await h.cost('Huur', 100000, 1, {}, '2026-12-01');
    await h.fromEmployer('2026-12-15', 8500);
    return h;
  };
  // 3.050 - 800 - 1.000 - 1.200 = 50; the 24th brings nothing.
  expect(await ask(await early(305000), '2026-12-23', 80000)).toMatchObject({ answer: 'yes', sum: { leftCents: 200000 }, period: { start: '2026-12-22' } });
  expect((await ask(await early(299999), '2026-12-23', 80000)).short).toMatchObject({ cents: 1 });
});

test('29. 25 a period typed for a bill of 600 on 5 September, set aside since 1 October; asked for 10 September 2027', async () => {
  const typed = async (balance: number) => { const h = await home({ balance, spent: 100000 }); await h.cost('Autoverzekering', 60000, 5, { cadence: 'yearly', dueMonth: 9, reserveCents: 2500 }); return h; };
  // That period: 3.000 - 1.000 - 25 - (600 - 12 x 25) = 1.675 for 31 days. Usually 1.975 (C-30), 63,71 a day: 987,51 must stay.
  // The account: 1.000 - 975 = 25, ten periods of 25 more, 275 + 3.000 - 1.600 - 1.675 = 0.
  expect(await ask(await typed(100000), TODAY, 68749, { on: '2027-09-10' })).toMatchObject({ answer: 'yes', short: null, sum: { leftCents: 167500 } });
  expect((await ask(await typed(100000), TODAY, 68750, { on: '2027-09-10' })).reason).toBe('tight');
  expect((await ask(await typed(99999), TODAY, 68749, { on: '2027-09-10' })).short).toMatchObject({ day: '2027-09-23', cents: 1 });
});

test('30. payday was Saturday the 24th, the statement ends on Friday the 23rd: nobody can say that the income is not in (M-a)', async () => {
  const h = await affordHome({ balance: 6000, asOf: '2026-10-23' });
  await h.paid('2026-09-24');
  await h.cost('Huur', 100000, 1, {}, '2026-10-01');
  expect(await anyView(h, '2026-10-28')).toMatchObject({ ready: false, missing: 'balance', balanceAsOf: '2026-10-23', bank: 'none' });
  expect(await anyView(h, '2026-10-25')).toMatchObject({ ready: false, missing: 'balance' });
  expect(await anyView(h, '2026-10-24')).toMatchObject({ ready: true, incomePendingCents: 300000 }); // on payday itself nobody has a newer one (C-44)
  expect(await anyView(h, '2026-10-23')).toMatchObject({ ready: true, incomePendingCents: 0 }); // before payday there is nothing to miss
  const read = await affordHome({ balance: 6000, read: 0 });
  await read.paid('2026-09-24');
  expect(await anyView(read, '2026-10-28')).toMatchObject({ ready: true, incomePendingCents: 300000 }); // the bank was read today, and it is not there
});

describe('31. a bank without a balance: the day of its newest row stands in for it (C-31)', () => {
  const csv = async () => {
    const h = await affordHome({ balance: null });
    await h.paid('2026-09-24');
    await h.cost('Huur', 100000, 1);
    await h.groceries('2026-09-26', 4000);
    return h;
  };
  test('up to 26 September, today 14 October: no answer, also with an account of yesterday beside it', async () => {
    const h = await csv();
    expect(await anyView(h, TODAY)).toEqual({ ready: false, missing: 'balance', balanceAsOf: '2026-09-26', account: 'R', bank: 'none', old: 1, total: 1 });
    await h.db.insert(accounts).values({ provider: 'x', name: 'Bank', balanceCents: 90000, balanceAsOf: '2026-10-13', createdAt: 't' });
    expect(await anyView(h, TODAY)).toMatchObject({ ready: false, missing: 'balance', account: 'R', old: 1, total: 2 });
  });
  test('five days old: the budget answers, with what is counted as spent since', async () => {
    const h = await csv();
    await h.booked('2026-10-08', -1);
    // 3.000 - 1.000 - 40 = 1.960, less 5 x 66,67 = 1.626,67
    expect(await ask(h, TODAY, 1000)).toMatchObject({ answer: 'yes', balance: 'unknown', since: { day: '2026-10-08', cents: 33333 }, sum: { leftCents: 162667 } });
  });
  test('no row of a bank at all: the budget answers and says that the balance is not known (P-4)', async () => {
    const h = await affordHome({ balance: null });
    await h.booked('2026-09-26', -4000, { source: 'manual', categoryId: h.cat.boodschappen });
    expect(await ask(h, TODAY, 1000)).toMatchObject({ answer: 'yes', balance: 'unknown', balanceAsOf: null, since: null });
  });
});

test('32. a tax of 1.500 with nothing set aside: 500 is left for 28 days, and what is usual there is 71,43, not 17,86 (C-30)', async () => {
  const h = await home({ balance: 500000, spent: 100 });
  await h.cost('Belasting', 150000, 5, { cadence: 'yearly', dueMonth: 3, reserveCents: 0 });
  // 249 would leave 8,96 a day where 35,71 must stay. Today's amount still fits: 17,85.
  expect(await ask(h, TODAY, 24900, { on: '2027-03-01' })).toMatchObject({ answer: 'notYet', reason: 'tight', fitsOn: '2027-03-24', sum: { leftCents: 50000, days: 28, usualPerDayCents: 7143 } });
  expect((await ask(h, TODAY, 1785, { on: '2027-03-01' })).answer).toBe('yes');
  expect((await ask(h, TODAY, 1786, { on: '2027-03-01' })).reason).toBe('tight');
});

test('33. a shared thing of 240 now, half of it yours: after this period your partner has paid, so the line is what it is without the thing (M-b)', async () => {
  // Set aside for a year: 20 a period of a bill of 240, so the next period needs 220 more than it has. Left 3.000 - 1.000 - 20 - 1.480 = 500.
  const both = async (bill: number, spent: number) => { const h = await home({ balance: 74000, spent }); await h.cost('Water', bill, 5, { cadence: 'yearly', dueMonth: 11, ...A_YEAR }); return h; };
  // Now 740 - 240 - 380 = 120. Without the thing: 740 - 500 - 220 = 20 over.
  expect(await ask(await both(24000, 148000), TODAY, 12000, { fullCents: 24000 })).toMatchObject({ answer: 'yes', short: null, laterShort: null });
  // A bill of 300, 25 a period: 740 - 500 - 275 = -35, with the thing or without it.
  expect(await ask(await both(30000, 147500), TODAY, 12000, { fullCents: 24000 })).toMatchObject({ answer: 'yes', laterShort: { mostCents: 3500, mostDay: '2026-11-23' } });
  expect(await ask(await both(30000, 147500), TODAY, 100)).toMatchObject({ answer: 'yes', laterShort: { mostCents: 3500, mostDay: '2026-11-23' } });
});

test('34. an order of 1.500 paid later, due on 28 October: 500 is left for 31 days, and what is usual there is 64,52, not 16,13 (C-37)', async () => {
  const h = await home({ balance: 500000, spent: 100 });
  await h.order(150000, '2026-10-28');
  // 249 would leave 8,10 a day where 32,26 must stay. Today's amount still fits: 16,12. The period after it has 2.000.
  expect(await ask(h, TODAY, 24900, { on: '2026-10-28' })).toMatchObject({ answer: 'notYet', reason: 'tight', fitsOn: '2026-11-24', sum: { leftCents: 50000, days: 31, usualPerDayCents: 6452 } });
  expect((await ask(h, TODAY, 1612, { on: '2026-10-28' })).answer).toBe('yes');
  expect((await ask(h, TODAY, 1613, { on: '2026-10-28' })).reason).toBe('tight');
});

describe('35. rows of the bank that are newer than its balance come off it, or on (C-40)', () => {
  const statement = async (balance: number) => { const h = await home({ balance, spent: 80000, asOf: '2026-10-10' }); await h.groceries('2026-10-12', 20000); return h; };
  test('1.200 on 10 October, 200 of groceries on the 12th: 1.000 is there', async () => {
    // Left 3.000 - 1.000 - 1.000 = 1.000. The 13th is in no statement: 66,67. The account: 1.200 - 200 - 66,67 - 400 - 533,33 = 0.
    expect(await ask(await statement(120000), TODAY, 40000)).toMatchObject({ answer: 'yes', short: null, sum: { leftCents: 93333 }, since: { day: '2026-10-12', cents: 6667 } });
    expect(await ask(await statement(119999), TODAY, 40000)).toMatchObject({ reason: 'short', short: { day: '2026-10-23', cents: 1, beyondDueCents: 26667 } });
  });
  test('money that came in counts as well, and a row of the day of the balance is in it', async () => {
    const h = await statement(114999);
    await h.booked('2026-10-13', 5001); // and now no day is missing: 66,67 back on both sides
    await h.booked('2026-10-10', -30000);
    expect(await ask(h, TODAY, 40000)).toMatchObject({ answer: 'yes', short: null, sum: { leftCents: 100000 }, since: null });
  });
  test('the week goes by the newest row: a balance of 1 October with the rows up to the 12th is known up to the 12th (C-47)', async () => {
    const old = async (balance: number) => { const h = await home({ balance, spent: 80000, asOf: '2026-10-01' }); await h.groceries('2026-10-12', 20000); return h; };
    // 2.000 - 800 - 200 = 1.000, and the 13th at 66,67: as above.
    expect(await ask(await old(200000), TODAY, 40000)).toMatchObject({ answer: 'yes', short: null, sum: { leftCents: 93333 }, balanceAsOf: '2026-10-12' });
    expect((await ask(await old(199999), TODAY, 40000)).short).toMatchObject({ cents: 1 });
  });
  test('the salary of Monday is newer than the balance of Friday: it is in, and it is there', async () => {
    const h = await affordHome({ balance: 6000, asOf: '2026-10-23' });
    await h.paid('2026-09-24', '2026-10-26');
    await h.cost('Huur', 100000, 1, {}, '2026-10-01');
    // Left 2.000 - 64,52 for the 27th = 1.935,48. The account: 60 + 3.000 - 64,52 - 1.000 - 1.935,48 = 60.
    expect(await ask(h, '2026-10-28', 15000)).toMatchObject({ answer: 'yes', short: null, sum: { leftCents: 193548 } });
  });
  test('two banks: each from its own balance', async () => {
    const h = await statement(100000);
    const [{ id }] = await h.db.insert(accounts).values({ provider: 'x', name: 'Bank', balanceCents: 20000, balanceAsOf: '2026-10-13', createdAt: 't' }).returning({ id: accounts.id });
    await h.booked('2026-10-12', -7000, { accountId: id });
    await h.booked('2026-10-12', -9900, { source: 'manual' }); // cash the owner typed is in no bank
    expect((await viewOf(h, TODAY)).beyondDue.filter((x) => x.day === TODAY).reduce((sum, x) => sum + x.cents, 0)).toBe(26667);
  });
});

describe('36. an income that only this period has is not usual: half of a little is asked to stay, not half of a lot (C-70)', () => {
  // Rent 1.000 on the 1st, so an ordinary month has 2.000, 64,52 a day in one of 31 days; 27 days are left: 871,02 must stay.
  const once = async (label: string, cents: number, payday: string, asOf?: string) => {
    const h = await affordHome({ balance: 300000 + cents, asOf });
    const id = await h.income({ label, amountCents: cents, cadence: 'yearly', month: Number(payday.slice(5, 7)), dayOfMonth: 24, isPrimary: 0 });
    await h.paid(payday);
    await h.booked(payday, cents, { incomeSourceId: id });
    await h.cost('Huur', 100000, 1, {}, `${payday.slice(0, 8)}01`);
    return h;
  };
  test('28 December, a 13th month of 3.000 came with the salary: 3.000 of the 5.000 is yes', async () => {
    const h = await once('13e maand', 300000, '2026-12-24');
    // 6.000 - 3.000 - 1.000 - 2.000 = 0
    expect(await ask(h, '2026-12-28', 300000)).toMatchObject({ answer: 'yes', short: null, sum: { leftCents: 500000, remainingCents: 200000, days: 27, usualPerDayCents: 6452 } });
    expect((await ask(h, '2026-12-28', 412898)).answer).toBe('yes');
    expect((await ask(h, '2026-12-28', 412899)).reason).toBe('tight');
  });
  test('28 May, holiday pay of 2.880: 2.800 of the 4.880', async () => {
    expect(await ask(await once('Vakantiegeld', 288000, '2027-05-24'), '2027-05-28', 280000)).toMatchObject({ answer: 'yes', sum: { leftCents: 488000, remainingCents: 208000, usualPerDayCents: 6452 } });
  });
  test('the days that no statement shows go at the ordinary pace as well', async () => {
    // The 26th and the 27th: 2 x 2.000 / 31.
    expect(await ask(await once('13e maand', 300000, '2026-12-24', '2026-12-25'), '2026-12-28', 100000)).toMatchObject({ answer: 'yes', since: { day: '2026-12-25', cents: 12903 } });
  });
  test('a salary every four weeks: the period that holds two of them has one that is extra', async () => {
    // 24 October and 21 November: 4.600 - 1.000 = 3.600 left on the 26th, for 29 days. Usually 1.300 / 31 = 41,94: 608,13 must stay.
    const h = await affordHome({ balance: 500000, salary: null });
    const id = await h.income({ amountCents: 230000, cadence: 'fourweekly', anchorDate: '2026-10-24', dayOfMonth: null });
    await h.booked('2026-10-24', 230000, { incomeSourceId: id });
    await h.cost('Huur', 100000, 1, {}, '2026-10-01');
    expect(await ask(h, '2026-10-26', 220000)).toMatchObject({ answer: 'yes', sum: { leftCents: 360000, remainingCents: 140000, days: 29, usualPerDayCents: 4194 } });
    expect((await ask(h, '2026-10-26', 299187)).answer).toBe('yes');
    expect((await ask(h, '2026-10-26', 299188)).reason).toBe('tight');
  });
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
    const [from, before] = pick([[null, 12], ['2026-10-01', 1], ['2026-08-01', 3]] as const), reserve = pick([null, int(1, 7000)]);
    // A cost your partner pays and shares in half, never settled; one typed by hand, that the bank shows as paid or not; a thing bought whose debit is not in;
    // and a balance of one to seven days ago.
    const half = int(1, 20000), halfDay = pick([2, 12, 20, 28]), typed = int(1, 30000), typedDay = pick([9, 10, 12, 13, 16]), shown = int(0, 1) === 1, bought = pick([0, int(1, 30000)]), asOf = addDays(TODAY, -int(1, 7));
    // What the goals ask a period, a saving plan since 24 August, and what was moved: in the period before the goals' or all, in this one nothing, the goals' or all.
    const goal = pick([0, int(1, 20000)]), plan = pick([0, int(1, 15000)]), allBefore = int(0, 1) === 1, now = int(0, 2);
    // A loan without a table that ends after one to four parts, the last one smaller; an income of once a year; and whether the bank shows what was bought, under
    // a name that says nothing of the thing, so that the owner is asked and says yes.
    const loan = { part: int(1, 20000), day: pick([3, 9, 17, 22, 27]), left: 0 }, yearly = { cents: pick([0, int(1, 300000)]), day: pick(['2026-10-19', '2026-11-12', '2026-12-10']) }, debited = bought > 0 && int(0, 1) === 1;
    loan.left = loan.part + int(0, 3 * loan.part);
    const h = await home({ balance, spent, asOf });
    await h.loan(loan.left, loan.part, loan.day);
    if (yearly.cents) await h.income({ label: 'Vakantiegeld', amountCents: yearly.cents, cadence: 'yearly', month: Number(yearly.day.slice(5, 7)), dayOfMonth: Number(yearly.day.slice(8)), isPrimary: 0 });
    await h.share({ id: null, label: 'Internet', cents: 2 * half, dueDay: halfDay, payer: 'sa' });
    await h.cost('Getypt', typed, typedDay, { merchantKey: null });
    const typedOn = `2026-10-${String(typedDay).padStart(2, '0')}`, paid = shown && typedOn < TODAY, newer = paid && typedOn > asOf; // newer than the balance: a statement without one brought it in (C-40)
    if (paid) await h.booked(typedOn, -typed);
    if (bought) await h.bought(bought, '2026-10-12');
    if (debited) {
      await h.booked('2026-10-07', -bought, { displayName: 'C&A', categoryId: h.cat.overig });
      await h.db.update(wishlist).set({ decidedAt: '2026-10-08T10:00:00.000Z' }); // the bank had it a day earlier
      expect(await matchWishes(h.db, [(await h.db.select().from(transactions)).at(-1)!.id], at(TODAY))).toBe(0);
      for (const q of await h.db.select().from(alerts)) await answerQuestion(h.db, q.id, true, at(TODAY));
    }
    await h.income({ label: 'Bijbaan', amountCents: second, dayOfMonth: dom, isPrimary: 0 });
    await h.cost('Jaarlijks', bill.cents, Number(bill.day.slice(8)), { cadence: 'yearly', dueMonth: Number(bill.day.slice(5, 7)), reserveSince: from, reserveCents: reserve });
    await h.order(order.cents, order.day);
    if (goal) await h.db.insert(goals).values({ label: 'Buffer', targetCents: 900000, monthlyContributionCents: goal, isBuffer: 1, active: 1 });
    if (plan) await h.db.insert(goals).values({ label: 'Reis', targetCents: 12 * plan, monthlyContributionCents: plan, startsOn: '2026-08-24', deadline: '2027-07-24', isBuffer: 0, active: 1 });
    for (const [day, cents] of [['2026-08-26', goal + (allBefore ? plan : 0)], ['2026-09-26', now === 0 ? 0 : goal + (now === 2 ? plan : 0)]] as const) if (cents) await h.booked(day, -cents, { categoryId: h.cat.sparen });
    // Of it, still on the accounts today: the goals' of this period, and the plan's of both.
    const onAccount = (now === 0 ? goal : 0) + (allBefore ? 0 : plan) + (now === 2 ? 0 : plan);
    const facts = await loadAffordFacts(h.db, at(TODAY));

    // What the bill still needs in its own period: all of it but what was put aside by then. A twelfth put aside for a year is all of it, whatever its rounding.
    const twelfth = Math.round(bill.cents / 12), aside = reserve ?? twelfth;
    const missing = (from: string, to: string, k: number) => {
      const times = Math.min(12, before + k);
      return bill.day < from || bill.day > to || (times === 12 && aside >= twelfth) ? 0 : Math.max(0, bill.cents - times * aside);
    };
    // The parts of the loan from today on. This period has one, whether its day has passed or not.
    const parts = new Map<string, number>();
    for (let m = 0, owed = loan.left; m < 3 && owed > 0; m++) {
      const day = addDays(`2026-${10 + m}-01`, loan.day - 1);
      if (day >= TODAY) { parts.set(day, Math.min(owed, loan.part)); owed -= loan.part; }
    }
    const loanIn = (from: string, to: string, k: number) => (k === 0 ? loan.part : [...parts].reduce((sum, [day, cents]) => (day >= from && day <= to ? sum + cents : sum), 0));
    const extra = (from: string, to: string) => (yearly.day >= from && yearly.day <= to ? yearly.cents : 0);
    const left = PERIODS.map(([from, to], k) => 300000 + second + extra(from, to) - loanIn(from, to, k) - 100000 - aside - goal - plan - half - typed - missing(from, to, k) - (order.day >= from && order.day <= to ? order.cents : 0) - (k === 0 ? spent + bought : 0));
    // Usual is what a period has without the bill that was not set aside for (C-30), what it pays off (C-37), what a plan puts aside (C-50) and an income of once a year (C-70). The days that no statement shows go at that pace (C-32).
    const usually = PERIODS.map(([from, to], k) => Math.max(0, left[k] - extra(from, to) + loanIn(from, to, k) + plan + missing(from, to, k) + (order.day >= from && order.day <= to ? order.cents : 0) + (k === 0 ? spent + bought : 0)));
    const known = newer ? typedOn : asOf; // up to which day
    const since = Math.round((usually[0] * (daysBetween(known, TODAY) - 1)) / 30);
    left[0] -= since;
    // Gone, or not yours, and still in the balance; Due knows of the thing only.
    const open = typedOn < TODAY && !paid && typedOn >= addDays(known, -3) ? typed : 0;
    const unseen = since + open + (newer ? typed : 0) + (halfDay === 20 ? 0 : half);
    // What the bank does on a day from tomorrow on, and what is put aside on payday; today is in the balance.
    const bank = (day: string) => (day === TODAY ? 0
      : (day.endsWith('-24') ? 300000 - goal - plan : 0) + (day === yearly.day ? yearly.cents : 0) - (parts.get(day) ?? 0) + (Number(day.slice(8)) === dom ? second : 0) - (day.endsWith('-01') ? 100000 : 0) - (day === bill.day ? bill.cents : 0) - (day === order.day ? order.cents : 0) - (Number(day.slice(8)) === halfDay ? half : 0) - (Number(day.slice(8)) === typedDay ? typed : 0));
    for (const k of [0, 1, 2]) {
      const [start, end, length] = PERIODS[k];
      const first = k === 0 ? TODAY : start, days = k === 0 ? 10 : length;
      const on = addDays(first, int(0, days - 1)), cents = int(1, 90000);
      let there = balance - (debited ? 0 : bought) - unseen - onAccount;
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
      const short = at0 ? { day: at0.day, cents: -at0.cents, mostCents: -most.cents, mostDay: most.day, beyondDueCents: unseen } : null;
      const usual = Math.round(usually[k] / length);
      const budget = cents <= left[k] && (cents * days <= left[k] || 2 * (left[k] - cents) >= usual * days);

      const v = affordView(facts, on);
      const r = v.ready ? affordAnswer(v, { yourCents: cents, fullCents: cents }) : null;
      if (!r || r.sum.leftCents !== left[k] || JSON.stringify(r.short) !== JSON.stringify(short) || (r.answer === 'yes') !== (budget && !short)) wrong.push({ balance, spent, second, dom, bill, from, reserve, order, half, halfDay, typed, typedOn, paid, bought, debited, loan, yearly, goal, plan, allBefore, now, asOf, on, cents, left: left[k], short, budget, got: r });
      seen[budget && !short ? 'yes' : budget ? 'short' : 'budget']++;
    }
  }
  expect(wrong).toEqual([]);
  for (const [kind, times] of Object.entries(seen)) expect([kind, times > 5]).toEqual([kind, true]);
}, 120_000);
