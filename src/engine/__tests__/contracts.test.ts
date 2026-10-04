import { noticeDeadline, contractAlertDates, switchWindow, contractStatus, healthInsuranceEnd } from '../contracts';
test('Eneco: end 1 Mar 2027, 30 days notice → deadline 30 Jan, alerts 16 Jan and 30 Jan', () => {
  expect(noticeDeadline('2027-03-01', 30)).toBe('2027-01-30');
  expect(contractAlertDates('2027-03-01', 30)).toEqual(['2027-01-16', '2027-01-30']);
});
test('a contract 40 days before its notice deadline is "expiring"', () => {
  expect(contractStatus({ endDate: '2026-11-22', noticeDays: 30 }, new Date('2026-09-13T12:00:00+02:00'))).toBe('expiring'); // deadline 23 Oct, 40 days away
  expect(contractStatus({ endDate: null, noticeDays: 30 }, new Date())).toBe('monthly');
});
test('health insurance ends 31 Dec with a switch window 12 Nov–31 Dec', () => {
  expect(healthInsuranceEnd(new Date('2026-09-13'))).toBe('2026-12-31');
  expect(switchWindow('zorg', new Date('2026-09-13'))).toEqual({ from: '2026-11-12', to: '2026-12-31' });
  expect(switchWindow('energie', new Date('2026-09-13'))).toBeNull();
});
test('past the notice deadline and far from it', () => {
  expect(contractStatus({ endDate: '2026-10-01', noticeDays: 30 }, new Date('2026-09-13T12:00:00+02:00'))).toBe('deadline_passed');
  expect(contractStatus({ endDate: '2027-06-01', noticeDays: 30 }, new Date('2026-09-13T12:00:00+02:00'))).toBe('ok');
});
test('Q9: an end date already behind us is "ended", not a passed deadline', () => {
  const now = new Date('2026-09-13T12:00:00+02:00');
  expect(contractStatus({ endDate: '2026-09-12', noticeDays: 30 }, now)).toBe('ended');
  expect(contractStatus({ endDate: '2026-09-13', noticeDays: 30 }, now)).toBe('deadline_passed'); // ends today: still running
});
