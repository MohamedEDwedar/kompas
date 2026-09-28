import { parseAmount } from '../parseAmount';
import type { Lang } from '@/state/session';

// English first (Task 5): an amount field reads what the owner types in any convention — a decimal point or comma,
// thousands grouped either way, Arabic-Indic (or Persian) digits with ٫ and ٬ — into cents. Only a lone '.' or ','
// followed by exactly three digits is ambiguous; the app language's convention decides it (src/lib/parseAmount.ts).
const LANGS: Lang[] = ['en', 'nl', 'ar'];

describe.each(LANGS)('in %s', (lang) => {
  const p = (s: string) => parseAmount(s, lang);

  test('a decimal point or a decimal comma', () => {
    expect(p('12.50')).toBe(1250);
    expect(p('12,50')).toBe(1250);
    expect(p('12.5')).toBe(1250);
    expect(p('12,5')).toBe(1250);
    expect(p('0,99')).toBe(99);
    expect(p('.5')).toBe(50);
    expect(p('12')).toBe(1200);
    expect(p('12,')).toBe(1200); // mid-typing
    expect(p(' 8 ')).toBe(800);
  });

  test('thousands grouped in either convention', () => {
    expect(p('1,284.50')).toBe(128450);
    expect(p('1.284,50')).toBe(128450);
    expect(p('1,234,567.89')).toBe(123456789);
    expect(p('1.234.567,89')).toBe(123456789);
    expect(p('1,234,567')).toBe(123456700);
    expect(p('1.234.567')).toBe(123456700);
    expect(p('1 284,50')).toBe(128450);
    expect(p('1\u00a0284.50')).toBe(128450);
  });

  test('Arabic-Indic digits with ٫ and ٬, and Persian digits', () => {
    expect(p('١٢٫٥٠')).toBe(1250);
    expect(p('١٬٢٨٤٫٥٠')).toBe(128450);
    expect(p('١٬٢٨٤')).toBe(128400);
    expect(p('١٢')).toBe(1200);
    expect(p('١٢,٥٠')).toBe(1250);
    expect(p('١٢.٥')).toBe(1250);
    expect(p('۱۲٫۵۰')).toBe(1250);
    expect(p('۱٬۲۸۴٫۵۰')).toBe(128450);
  });

  test('a sign, the currency and bidi marks around the number', () => {
    expect(p('-12,50')).toBe(-1250);
    expect(p('−12.50')).toBe(-1250);
    expect(p('\u061c−١٢٫٥٠')).toBe(-1250);
    expect(p('€ 12,50')).toBe(1250);
    expect(p('€12.50')).toBe(1250);
    expect(p('١٢٫٥٠\u00a0يورو')).toBe(1250);
    expect(p('\u2066١٢٫٥٠ يورو\u2069')).toBe(1250);
  });

  test('not an amount: empty, a lone sign, letters, more than two decimals, broken groups', () => {
    expect(p('')).toBeNull();
    expect(p('-')).toBeNull();
    expect(p(',')).toBeNull();
    expect(p('abc')).toBeNull();
    expect(p('12a')).toBeNull();
    expect(p('12.5.0')).toBeNull();
    expect(p('1,2,3')).toBeNull();
    expect(p('1.284,5.0')).toBeNull();
    expect(p('12,3456')).toBeNull();
    expect(p('١٫٢٨٤')).toBeNull(); // ٫ is always the decimal mark: three decimals
  });
});

// The rule for the one ambiguous shape: the mark the app language groups with is a thousands mark; the mark it writes
// decimals with is a decimal mark, and three decimals are not an amount, so the field stays empty rather than guess.
// Arabic's own marks are ٫ and ٬; with Latin marks it reads '.' as the decimal, as its Latin-digit notation does.
test.each([
  ['en', '1,284', 128400], ['en', '1.284', null], ['en', '12,345', 1234500], ['en', '12.345', null],
  ['nl', '1.284', 128400], ['nl', '1,284', null], ['nl', '12.345', 1234500], ['nl', '12,345', null],
  ['ar', '1,284', 128400], ['ar', '1.284', null], ['ar', '١,٢٨٤', 128400], ['ar', '١.٢٨٤', null],
] as const)('ambiguous %s "%s" → %p', (lang, text, cents) => {
  expect(parseAmount(text, lang)).toBe(cents);
});
