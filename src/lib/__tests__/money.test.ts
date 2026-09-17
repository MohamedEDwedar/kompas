import { formatCents, splitCents } from '../money';
const NBSP = '\u00A0';
test('Dutch format with euro sign and thin space', () => {
  expect(formatCents(123456)).toBe(`€${NBSP}1.234,56`);
  expect(formatCents(41230)).toBe(`€${NBSP}412,30`);
  expect(formatCents(-420, { sign: 'auto' })).toBe(`\u2212${NBSP}€${NBSP}4,20`);
  expect(formatCents(245000, { sign: 'plus' })).toBe(`+${NBSP}€${NBSP}2.450,00`);
  expect(formatCents(41230, { whole: true })).toBe(`€${NBSP}412`);
  expect(formatCents(2300, { whole: true })).toBe(`€${NBSP}23`);
});
test('hero split', () => { expect(splitCents(41230)).toEqual({ euros: `€${NBSP}412,`, cents: '30' }); });
