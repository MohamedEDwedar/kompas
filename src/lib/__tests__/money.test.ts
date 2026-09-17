import { formatCents, splitCents } from '../money';
test('Dutch format with euro sign and thin space', () => {
  expect(formatCents(123456)).toBe('€ 1.234,56');
  expect(formatCents(41230)).toBe('€ 412,30');
  expect(formatCents(-420, { sign: 'auto' })).toBe('− € 4,20');
  expect(formatCents(245000, { sign: 'plus' })).toBe('+ € 2.450,00');
  expect(formatCents(41230, { whole: true })).toBe('€ 412');
  expect(formatCents(2300, { whole: true })).toBe('€ 23');
});
test('hero split', () => { expect(splitCents(41230)).toEqual({ euros: '€ 412,', cents: '30' }); });
