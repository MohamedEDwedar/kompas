import { eq } from 'drizzle-orm';
import { affordView } from '@/engine/afford';
import { accounts, wishlist } from '@/data/schema';
import { affordHome, ask, at, viewOf } from '@/test-utils/affordHome';
import { loadAffordFacts } from '../afford';

jest.mock('@/lib/clock', () => ({ ...jest.requireActual('@/lib/clock'), getClock: () => () => new Date('2026-11-20T12:00:00Z') }));

// Households worked out by hand, from the bank rows to the answer. Euros in the sums, cents in the code. Unless said otherwise: today is Wednesday
// 14 October 2026, payday 24, so the period runs from 24 September to 23 October: 30 days, 10 of them left, today included. Salary 3.000, rent 1.000 on
// the 1st. `ask` also holds every "Left after" of the Due page of that day against what the money check reads.
const TODAY = '2026-10-14';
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

test('4. a yearly bill of 600 in the next period, of which only 50 a period is set aside', async () => {
  const h = await home({ balance: 90000, spent: 95000 });
  await h.cost('Autoverzekering', 60000, 5, { cadence: 'yearly', dueMonth: 11 });
  // This period: 3.000 - 1.000 - 50 - 950 = 1.000, so 100 a day. Asked for payday: 3.000 - 1.000 - 50 = 1.950 for 31 days; 500 leaves 1.450 (974,95 must stay).
  // The account on the 24th: 900 - 10 x 100 + 3.000 - 500 = 2.400. Then 46,77 a day (1.450 / 31), 1.000 on 1 November and 600 on the 5th:
  // 10 November, after 17 days: 2.400 - 1.600 - 795,09 = 4,91. The 11th: 2.400 - 1.600 - 841,86 = -41,86.
  expect(await ask(h, TODAY, 50000, { on: '2026-10-24' })).toMatchObject({
    answer: 'no', reason: 'short', period: { start: '2026-10-24', end: '2026-11-23', isLater: true }, sum: { leftCents: 195000, remainingCents: 145000, days: 31 }, short: { day: '2026-11-11', cents: 4186, beyondDueCents: 0 }, plan: null,
  });
  await h.db.update(accounts).set({ balanceCents: 290000 }).where(eq(accounts.id, 1)); // 2.000 more
  expect((await ask(h, TODAY, 50000, { on: '2026-10-24' })).answer).toBe('yes');
});

test('4b. the same bill, bought today: the money is looked at to the evening before payday and no further (amendments 0.1)', async () => {
  const h = await home({ balance: 120000, spent: 95000 });
  await h.cost('Autoverzekering', 60000, 5, { cadence: 'yearly', dueMonth: 11 });
  // 500 leaves 500. The account: 1.200 - 500 - 500 = 200 on the 23rd, so yes.
  expect(await ask(h, TODAY, 50000)).toMatchObject({ answer: 'yes', short: null, sum: { leftCents: 100000, remainingCents: 50000 } });
  // The next period is short all the same, with or without the thing: 200 + 3.000 - 1.000 - 600 - 1.950 = -350. Asked for payday, even 1 euro says so:
  // 1.200 - 1.000 + 3.000 - 1 - 1.600 = 1.599, and 1.949 for 31 days is 62,87 a day: 1.571,75 after 25 days, 1.634,62 after 26, on 19 November.
  expect(await ask(h, TODAY, 100, { on: '2026-10-24' })).toMatchObject({ reason: 'short', short: { day: '2026-11-19', cents: 3562 } });
});

test('5. an order paid later: 300 to Klarna on 28 October', async () => {
  const h = await home({ balance: 150000, spent: 100000 });
  await h.order(30000, '2026-10-28');
  // It is the next period's: 3.000 - 1.000 - 300 = 1.700 for 31 days, usually 54,84; 850,02 must stay.
  // 800 on the 24th: 900 stays. The account: 1.500 - 1.000 + 3.000 - 800 - 300 - 1.000 - 900 = 500.
  expect(await ask(h, TODAY, 80000, { on: '2026-10-24' })).toMatchObject({ answer: 'yes', sum: { leftCents: 170000, remainingCents: 90000 } });
  // 900: 800 stays, too little. The period after it has 2.000 for 30 days: 1.100 stays, 1.000,05 must.
  // The account on 24 November: 1.500 - 1.000 + 6.000 - 300 - 1.000 - 31 x 66,67 = 3.133,23; less 900, 1.000 and 1.100 is 133,23.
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
  expect(await ask(h, '2026-12-19', 90000, { on: '2026-12-28' })).toMatchObject({ reason: 'short', sum: { leftCents: 200000, remainingCents: 110000 }, short: { day: '2027-01-16', cents: 1604, beyondDueCents: 300000 } });
  expect((await viewOf(h, '2026-12-24')).incomePendingCents).toBe(0); // on payday it is not "not in yet" either
  await h.db.update(accounts).set({ balanceCents: 350000 }).where(eq(accounts.id, 1));
  expect((await ask(h, '2026-12-19', 90000, { on: '2026-12-28' })).answer).toBe('yes'); // 3.500 - 500 - 900 - 1.000 - 1.100 = 0
});
