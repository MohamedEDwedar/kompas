import { billsOf, debitPays, debitsOfBills, paidWindowDays, type Bill } from '../paidWindow';

// T5-f: a debit pays a monthly cost within 7 days of its due day, a quarterly or yearly one within 14, either side.
test.each([['monthly', 7], ['quarterly', 14], ['yearly', 14]] as const)('%s: %d days either way, the last day in and the first out', (cadence, days) => {
  expect(paidWindowDays(cadence)).toBe(days);
  const due = '2026-10-23';
  const at = (n: number) => new Date(Date.UTC(2026, 9, 23 + n)).toISOString().slice(0, 10);
  expect(debitPays(at(-days), due, cadence)).toBe(true);
  expect(debitPays(at(days), due, cadence)).toBe(true);
  expect(debitPays(at(-days - 1), due, cadence)).toBe(false);
  expect(debitPays(at(days + 1), due, cadence)).toBe(false);
});

// C8, I-3: the one rule of which debit paid which bill, once the days are known. Late and near ones too.
describe('which debit paid which bill', () => {
  const bill = (due: string, cents = 99000): Bill => ({ due, cents, cadence: 'monthly' });
  const debit = (day: string, cents = 99000) => ({ day, cents });
  const paid = (debits: { day: string; cents: number }[], bills: Bill[]) => [...debitsOfBills(debits, bills)].map(([b, d]) => [b.due, d.day, d.cents]).sort();
  const three = [bill('2026-10-01'), bill('2026-11-01'), bill('2026-12-01')];

  test('a day early, on the day and a week late', () => {
    expect(paid([debit('2026-09-30'), debit('2026-11-01'), debit('2026-12-08')], three)).toEqual([['2026-10-01', '2026-09-30', 99000], ['2026-11-01', '2026-11-01', 99000], ['2026-12-01', '2026-12-08', 99000]]);
  });
  test('late, until the days of the next bill begin', () => {
    expect(paid([debit('2026-10-24')], three)).toEqual([['2026-10-01', '2026-10-24', 99000]]);
    expect(paid([debit('2026-10-25')], three)).toEqual([['2026-11-01', '2026-10-25', 99000]]);
  });
  test('of two for one bill the one of exactly its amount, also when the other is nearer', () => {
    const cleaning = [bill('2026-10-04', 6000)];
    expect(paid([debit('2026-10-03', 6000), debit('2026-10-04', 1500)], cleaning)).toEqual([['2026-10-04', '2026-10-03', 6000]]);
    expect(paid([debit('2026-10-09', 6100), debit('2026-10-05', 5900)], cleaning)).toEqual([['2026-10-04', '2026-10-05', 5900]]); // neither: the nearest day
  });
  test('two bills paid in one week: the second debit pays the one before, when it is exactly that', () => {
    expect(paid([debit('2026-10-01'), debit('2026-12-01'), debit('2026-12-02')], three)).toEqual([['2026-10-01', '2026-10-01', 99000], ['2026-11-01', '2026-12-02', 99000], ['2026-12-01', '2026-12-01', 99000]]);
    expect(paid([debit('2026-10-01'), debit('2026-12-01'), debit('2026-12-02', 1500)], three)).toHaveLength(2);
  });
  test('before the days of the first bill a debit pays none', () => {
    expect(paid([debit('2026-09-20')], three)).toEqual([]);
  });

  test('the bills of a cost: those of its windows, and the ones that nobody shares between and around them', () => {
    const w = (since: string, until: string | null, amountCents: number, dueDay: number) => ({ since, until, amountCents, cadence: 'monthly' as const, dueDay, dueMonth: null });
    const [a, b] = [w('2026-10-04', '2026-11-20', 6000, 4), w('2026-12-10', null, 6500, 15)];
    expect(billsOf([b, a], '2026-09-01', '2027-01-20').map((x) => [x.due, x.cents, x.window && x.window.since]))
      .toEqual([['2026-09-04', 6000, null], ['2026-10-04', 6000, a.since], ['2026-11-04', 6000, a.since], ['2026-12-04', 6000, null], ['2026-12-15', 6500, b.since], ['2027-01-15', 6500, b.since]]);
  });
});
