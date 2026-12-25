import { detectRecurring, dueMonthOf } from '../recurring';
import * as s from '@/test-utils/recurringSeries';

const now = new Date('2026-09-13T12:00:00+02:00');

test('stable monthly debit → monthly candidate, day 10, confidence 1', () => {
  const [c] = detectRecurring(s.monthly('ziggo', 5200, 10), now);
  expect(c).toMatchObject({ kind: 'commitment', cadence: 'monthly', medianAmountCents: 5200, typicalDay: 10, occurrences: 6, confidence: 1 });
});
test('stepped energy uses the recent amount', () => {
  const [c] = detectRecurring(s.steppedEnergy(), now);
  expect(c.medianAmountCents).toBe(14500);
  expect(c.cadence).toBe('monthly');
});
test('one skipped month is still monthly', () => {
  const [c] = detectRecurring(s.skippedMonth(), now);
  expect(c.cadence).toBe('monthly');
  expect(c.occurrences).toBe(5);
});
test('quarterly and yearly', () => {
  expect(detectRecurring(s.quarterly(), now)[0].cadence).toBe('quarterly');
  const y = detectRecurring(s.yearly(), now)[0];
  expect(y.cadence).toBe('yearly');
  expect(y.typicalMonth).toBe(3);
});
test('salary is the primary income; a single May credit is no candidate on its own', () => {
  const cs = detectRecurring([...s.salary(), s.vakantiegeld()], now);
  expect(cs.find((c) => c.role === 'primary-income')).toMatchObject({ kind: 'income', medianAmountCents: 245000, typicalDay: 24 });
});
test('yearly May credits are vakantiegeld', () => {
  expect(detectRecurring(s.mayCredits(), now)[0]).toMatchObject({ kind: 'income', cadence: 'yearly', typicalMonth: 5, role: 'vakantiegeld' });
});
test('noise yields nothing', () => {
  expect(detectRecurring(s.noise(), now)).toEqual([]);
});
test('three occurrences → confidence 0.7 (not high)', () => {
  expect(detectRecurring(s.monthly('disney+', 899, 11, 3), now)[0].confidence).toBeCloseTo(0.7);
});
test('seen dates are newest first', () => {
  expect(detectRecurring(s.monthly('disney+', 899, 11, 3), now)[0].seen).toEqual(['2026-09-11', '2026-08-11', '2026-07-11']);
});

// Clarity C6 (P-5, T3-f, T3-i): a quarterly or yearly cost without a month is due in no period, and one with the wrong month is asked about.
test.each<[number | null, string, number | null]>([
  [12, '2026-03-12', 3], [null, '2026-03-12', 3], [10, '2026-03-03', 3], [3, '2026-03-10', 3], // up to a week apart: the month of the booking
  [30, '2026-03-01', 2], [31, '2026-01-02', 12], [28, '2026-03-05', 2], // booked late, past the month's end
  [1, '2026-11-30', 12], [1, '2025-12-31', 1], [1, '2026-03-24', 4], // booked early, before the month began
  [10, '2026-03-02', null], [2, '2026-03-10', null], [23, '2026-03-01', null], [1, '2026-03-23', null], [16, '2026-11-30', null], // 8 to 22 days: not of one bill
])('due day %s, booked on %s: month %s', (day, booked, month) => {
  expect(dueMonthOf(day, booked)).toBe(month);
});
const debits = (cents: number, ...days: string[]) => days.map((bookingDate) => ({ merchantKey: 'name:X', displayName: 'X', bookingDate, amountCents: cents, categoryId: null }));
test('a quarterly cost gets the month of its last payment, also when that one was booked before the month began', () => {
  expect(detectRecurring(s.quarterly(), now)[0]).toMatchObject({ cadence: 'quarterly', typicalDay: 1, typicalMonth: 9 });
  expect(detectRecurring(debits(-9500, '2025-10-01', '2026-01-02', '2026-04-01', '2026-06-30'), now)[0]).toMatchObject({ cadence: 'quarterly', typicalDay: 1, typicalMonth: 7 });
});
test('a yearly cost whose last payment is off its usual day gets no month; a monthly one never has one', () => {
  expect(detectRecurring(debits(-21200, '2024-03-03', '2025-03-03', '2026-03-14'), now)[0]).toMatchObject({ cadence: 'yearly', typicalDay: 3, typicalMonth: null });
  expect(detectRecurring(s.monthly('ziggo', 5200, 10), now)[0].typicalMonth).toBeNull();
});
test('a yearly income keeps the month of its last payment: nothing asks about it, and without a month it would count in no period', () => {
  expect(detectRecurring(debits(196000, '2024-05-23', '2025-05-24', '2026-05-08'), now)[0]).toMatchObject({ kind: 'income', cadence: 'yearly', typicalMonth: 5, role: 'vakantiegeld' });
});

// Seen on the owner's own statements (Oct 2026): real fixed costs the strict rules missed.
const tx = (merchantKey: string, bookingDate: string, euros: number) => ({ merchantKey, displayName: merchantKey, bookingDate, amountCents: Math.round(euros * 100), categoryId: null });
test('two charges a month from one payee on one day (premium + excess plan) are one monthly fixed cost: their total', () => {
  const k = 'iban:NL47INGB0000003054';
  const rows = [tx(k, '2026-05-04', -297.5), tx(k, '2026-06-01', -297.5), tx(k, '2026-07-01', -297.5), tx(k, '2026-07-01', -77), tx(k, '2026-08-03', -297.5), tx(k, '2026-08-03', -77), tx(k, '2026-09-01', -297.5), tx(k, '2026-09-01', -77)];
  expect(detectRecurring(rows, now)).toEqual([expect.objectContaining({ kind: 'commitment', cadence: 'monthly', medianAmountCents: 37450 })]);
});
test('a regular monthly direct debit whose amount moves (a settlement, a new advance) is proposed, with less confidence', () => {
  const k = 'iban:NL60RABO0339601213';
  const [c] = detectRecurring([tx(k, '2026-05-04', -29), tx(k, '2026-06-01', -29), tx(k, '2026-07-01', -29), tx(k, '2026-08-03', -75.63), tx(k, '2026-09-01', -37)], now);
  expect(c).toMatchObject({ kind: 'commitment', cadence: 'monthly', medianAmountCents: 3700 });
  expect(c.confidence).toBeLessThan(0.8);
});
test('an extra mid-month invoice does not hide the monthly debit', () => {
  const k = 'iban:NL54INGB0000000503';
  const rows = [tx(k, '2026-05-04', -93), tx(k, '2026-06-01', -93), tx(k, '2026-07-01', -93), tx(k, '2026-08-03', -93), tx(k, '2026-08-10', -38.86), tx(k, '2026-09-01', -111)];
  expect(detectRecurring(rows, now)).toEqual([expect.objectContaining({ cadence: 'monthly', medianAmountCents: 9300 })]);
});
test('a first payment off the later day still reads as monthly', () => {
  const k = 'iban:NL41INGB0000467598';
  expect(detectRecurring([tx(k, '2026-05-26', -54.23), tx(k, '2026-06-15', -54.23), tx(k, '2026-07-15', -56.02)], now)[0]).toMatchObject({ cadence: 'monthly' });
});
test('a shop visited around the same day each month is never a fixed cost', () => {
  const k = 'name:LIDL';
  expect(detectRecurring([tx(k, '2026-05-02', -80.2), tx(k, '2026-06-01', -45.1), tx(k, '2026-07-03', -104.7), tx(k, '2026-08-02', -63.2), tx(k, '2026-09-01', -86.8)], now)).toEqual([]);
});

// Booked on both sides of a month's end: the days 30, 31, 1 and 2 are neighbours, not a day in the middle of the month.
describe('the usual day around the end of a month', () => {
  const booked = (dates: string[], cents = -100000) => detectRecurring(dates.map((bookingDate) => ({ merchantKey: cents < 0 ? 'name:RENT' : 'iban:NL01WERK', displayName: 'x', bookingDate, amountCents: cents, categoryId: null })), now)[0];
  test('a cost due on the last day, booked on the next working day', () => {
    expect(booked(['2026-02-02', '2026-03-02', '2026-03-31', '2026-04-30'])).toMatchObject({ cadence: 'monthly', typicalDay: 1 });
    expect(booked(['2026-03-02', '2026-06-01', '2026-08-31', '2026-11-30'])).toMatchObject({ cadence: 'quarterly', typicalDay: 1 });
  });
  test('a yearly cost keeps the day of its month', () => {
    expect(booked(['2023-03-01', '2024-02-29', '2025-02-28', '2026-03-02'])).toMatchObject({ cadence: 'yearly', typicalMonth: 3, typicalDay: 2 });
    expect(booked(['2022-03-02', '2023-03-01', '2024-02-29', '2025-02-28'])).toMatchObject({ cadence: 'yearly', typicalMonth: 2, typicalDay: 29 });
  });
  test('a salary paid on the 1st or on the working day before: the payday is the 1st', () => {
    expect(booked(['2026-10-01', '2026-10-30', '2026-12-01', '2026-12-31'], 300000)).toMatchObject({ role: 'primary-income', typicalDay: 1 });
  });
  // A salary due on the 30th: 30 May was a Saturday and 30 August a Sunday. With the payday on the 1st, 28 Aug would be the second salary of one period.
  test('one salary a little late does not move the payday past the early ones', () => {
    expect(booked(['2026-01-30', '2026-02-27', '2026-03-30', '2026-04-30', '2026-06-01', '2026-06-30', '2026-07-30', '2026-08-28'], 300000)).toMatchObject({ role: 'primary-income', typicalDay: 30 });
  });
  // Due on the 1st: Monday 4 Jan 2027 after the holiday. With the payday on the 4th, 30 April would be four days early.
  test('nor one after a holiday', () => {
    expect(booked(['2026-10-01', '2026-10-30', '2026-12-01', '2027-01-04', '2027-02-01', '2027-03-01', '2027-04-01', '2027-04-30'], 300000)).toMatchObject({ role: 'primary-income', typicalDay: 1 });
  });
  test('one salary paid far too late does not move the payday', () => {
    expect(booked(['2026-08-25', '2026-09-25', '2026-10-25', '2026-12-01'], 300000).typicalDay).toBe(25);
  });
  test('any other days: their median, as before', () => {
    expect(booked(['2026-01-14', '2026-02-16', '2026-03-16', '2026-04-14']).typicalDay).toBe(15);
    expect(booked(['2026-01-26', '2026-02-25', '2026-03-25', '2026-04-27']).typicalDay).toBe(26);
    expect(booked(['2026-01-02', '2026-02-02', '2026-03-03', '2026-04-01']).typicalDay).toBe(2);
    expect(booked(['2026-01-30', '2026-02-27', '2026-03-31', '2026-04-30']).typicalDay).toBe(30);
  });
});

// Clarity C6 with the usual day around a month's end: the day first, then the month it falls in.
describe('the month of a bill booked around a month\'s end', () => {
  const due = (...dates: string[]) => { const [c] = detectRecurring(debits(-9500, ...dates), now); return [c.cadence, c.typicalDay, c.typicalMonth]; };
  test('a quarterly bill of the 1st booked on 31 October is November\'s', () => {
    expect(due('2026-02-01', '2026-05-01', '2026-07-31', '2026-10-31')).toEqual(['quarterly', 1, 11]);
  });
  test('one of the 31st booked on 1 November is October\'s', () => {
    expect(due('2026-01-30', '2026-05-01', '2026-07-30', '2026-11-01')).toEqual(['quarterly', 31, 10]);
  });
  test('across the turn of the year, both ways', () => {
    expect(due('2026-04-01', '2026-07-01', '2026-09-30', '2026-12-31')).toEqual(['quarterly', 1, 1]);
    expect(due('2026-03-31', '2026-06-30', '2026-09-30', '2027-01-02')).toEqual(['quarterly', 31, 12]);
  });
  test('a yearly bill: a day and the month of one booking', () => {
    expect(due('2024-10-31', '2025-10-31', '2026-11-01')).toEqual(['yearly', 1, 11]);
    expect(due('2024-11-01', '2025-11-01', '2026-10-31')).toEqual(['yearly', 31, 10]);
  });
  test('a yearly income the same', () => {
    expect(detectRecurring(debits(196000, '2024-05-31', '2025-05-31', '2026-06-01'), now)[0]).toMatchObject({ kind: 'income', cadence: 'yearly', typicalDay: 1, typicalMonth: 6 });
  });
});
