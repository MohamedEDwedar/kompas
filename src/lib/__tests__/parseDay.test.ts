import { latinDigits, parseDayOfMonth, parseWholeNumber } from '../parseDay';

// English first (Task 5 follow-up): day and count fields read every digit set.
test('Arabic-Indic and Persian digits read as Latin', () => {
  expect(latinDigits('١٥ · ۱۵ · 15')).toBe('15 · 15 · 15');
});

test('a day of the month in any digits and wording', () => {
  for (const s of ['15', '١٥', '۱۵', 'the 15th', 'de 15e', 'اليوم ١٥']) expect(parseDayOfMonth(s)).toBe(15);
  expect(parseDayOfMonth('٣٢')).toBeNull();
  expect(parseDayOfMonth('')).toBeNull();
});

test('a whole number in any digits', () => {
  expect(parseWholeNumber('١٥')).toBe(15);
  expect(parseWholeNumber('۹۰')).toBe(90);
  expect(parseWholeNumber('30 days')).toBe(30);
  expect(parseWholeNumber('none')).toBeNull();
});
