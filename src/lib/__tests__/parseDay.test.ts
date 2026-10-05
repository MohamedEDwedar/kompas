import { endDateText, latinDigits, parseDayOfMonth, parseEndDate, parseWholeNumber } from '../parseDay';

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

test('end dates: d-m-yyyy, "1 mrt 2027" and yyyy-mm-dd; impossible dates are refused; Arabic-Indic digits are read', () => {
  expect(parseEndDate('1-3-2027')).toBe('2027-03-01');
  expect(parseEndDate('1 mrt 2027')).toBe('2027-03-01');
  expect(parseEndDate('15 March 2027')).toBe('2027-03-15');
  expect(parseEndDate('2027-03-01')).toBe('2027-03-01');
  expect(parseEndDate('31-2-2027')).toBeNull();
  expect(parseEndDate('morgen')).toBeNull();
  expect(parseEndDate('١-٣-٢٠٢٧')).toBe('2027-03-01');
  expect(parseEndDate('۱۵-۳-۲۰۲۷')).toBe('2027-03-15');
});

test('a stored date reads back as typed', () => {
  expect(endDateText('2027-03-01')).toBe('1-3-2027');
  expect(endDateText(null)).toBe('');
});
