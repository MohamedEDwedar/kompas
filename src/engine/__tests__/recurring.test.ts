import { detectRecurring, nextExpected } from '../recurring';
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
test('nextExpected after the last occurrence', () => {
  expect(nextExpected({ cadence: 'monthly', typicalDay: 24, typicalMonth: null, lastSeen: '2026-08-24' }, now)).toBe('2026-09-24');
  expect(nextExpected({ cadence: 'yearly', typicalDay: 12, typicalMonth: 3, lastSeen: '2026-03-12' }, now)).toBe('2027-03-12');
  expect(nextExpected({ cadence: 'quarterly', typicalDay: 1, typicalMonth: null, lastSeen: '2026-09-01' }, now)).toBe('2026-12-01');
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
