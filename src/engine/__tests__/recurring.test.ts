import { detectRecurring } from '../recurring';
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
