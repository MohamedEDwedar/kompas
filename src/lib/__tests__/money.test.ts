import { formatCents, splitCents } from '../money';
test('Dutch format with euro sign and thin space', () => {
  expect(formatCents(123456, { lang: 'nl' })).toBe('€ 1.234,56');
  expect(formatCents(41230, { lang: 'nl' })).toBe('€ 412,30');
  expect(formatCents(-420, { lang: 'nl', sign: 'auto' })).toBe('− € 4,20');
  expect(formatCents(245000, { lang: 'nl', sign: 'plus' })).toBe('+ € 2.450,00');
  expect(formatCents(41230, { lang: 'nl', whole: true })).toBe('€ 412');
  expect(formatCents(2300, { lang: 'nl', whole: true })).toBe('€ 23');
});
test('hero split', () => { expect(splitCents(41230, { lang: 'nl' })).toEqual({ euros: '€ 412,', cents: '30' }); });
