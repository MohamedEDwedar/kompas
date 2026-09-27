import { dailySpendCents } from '../daily';

// kompas-ui-spec.md §4 DayBars: variable spend per cycle day, from the cycle start up to today.
test('sums variable debits per day from the cycle start to today; income, fixed and other categories are left out', () => {
  const rows = [
    { bookingDate: '2026-08-24', amountCents: -1000, categoryKey: 'boodschappen', incomeSourceId: null, commitmentId: null },
    { bookingDate: '2026-08-24', amountCents: -500, categoryKey: 'uiteten', incomeSourceId: null, commitmentId: null },
    { bookingDate: '2026-08-24', amountCents: 330000, categoryKey: 'inkomen', incomeSourceId: 1, commitmentId: null },
    { bookingDate: '2026-08-26', amountCents: -2000, categoryKey: 'kleding', incomeSourceId: null, commitmentId: null },
    { bookingDate: '2026-08-26', amountCents: -115000, categoryKey: 'wonen', incomeSourceId: null, commitmentId: 3 },
    { bookingDate: '2026-08-30', amountCents: -700, categoryKey: 'boodschappen', incomeSourceId: null, commitmentId: null },
  ];
  expect(dailySpendCents(rows, '2026-08-24', '2026-08-27', new Set(['boodschappen', 'uiteten', 'kleding']))).toEqual([1500, 0, 2000, 0]);
});
