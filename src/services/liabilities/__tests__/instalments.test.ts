import { nextInstalment } from '../instalments';

const at = (iso: string) => new Date(`${iso}T12:00:00+02:00`);

test('nextInstalment rolls to next month after the due day', () => {
  expect(nextInstalment({ instalmentCents: 10300, dueDay: 5 }, at('2026-09-13'))).toEqual({ amountCents: 10300, date: '2026-10-05' });
});
test('on or before the due day it is this month', () => {
  expect(nextInstalment({ instalmentCents: 10300, dueDay: 13 }, at('2026-09-13'))).toEqual({ amountCents: 10300, date: '2026-09-13' });
  expect(nextInstalment({ instalmentCents: 10300, dueDay: 20 }, at('2026-09-13'))).toEqual({ amountCents: 10300, date: '2026-09-20' });
});
test('a due day past the end of the month clamps; December rolls into January', () => {
  expect(nextInstalment({ instalmentCents: 500, dueDay: 31 }, at('2026-09-13'))).toEqual({ amountCents: 500, date: '2026-09-30' });
  expect(nextInstalment({ instalmentCents: 500, dueDay: 5 }, at('2026-12-20'))).toEqual({ amountCents: 500, date: '2027-01-05' });
});
test('nothing known yet → null', () => {
  expect(nextInstalment({ instalmentCents: null, dueDay: 5 }, at('2026-09-13'))).toBeNull();
  expect(nextInstalment({ instalmentCents: 10300, dueDay: null }, at('2026-09-13'))).toBeNull();
});
