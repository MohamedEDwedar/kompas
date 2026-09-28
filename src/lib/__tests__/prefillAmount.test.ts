import { prefillAmount } from '../money';
import { parseAmount } from '../parseAmount';
import type { DigitsChoice, Lang } from '@/state/session';

// English first (Task 5 follow-up): a pre-filled amount field shows the owner's notation without the currency and without
// grouping (Dutch "3300,00" exactly as before), so what the field shows is what parseAmount reads back.
test.each([
  ['en', 'auto', 330000, false, '3300.00'],
  ['nl', 'auto', 330000, false, '3300,00'],
  ['ar', 'auto', 330000, false, '٣٣٠٠٫٠٠'],
  ['ar', 'arab', 330000, false, '٣٣٠٠٫٠٠'],
  ['ar', 'latn', 330000, false, '3300٫00'],
  ['en', 'auto', 899, false, '8.99'],
  ['nl', 'auto', 899, false, '8,99'],
  ['ar', 'auto', 899, false, '٨٫٩٩'],
  ['en', 'auto', 48000, true, '480'],
  ['nl', 'auto', 48000, true, '480'],
  ['ar', 'auto', 48000, true, '٤٨٠'],
  ['ar', 'latn', 48000, true, '480'],
  ['nl', 'auto', -1250, false, '-12,50'],
] as const)('%s (%s digits) %i cents, whole %s → "%s"', (lang, digits, cents, whole, text) => {
  expect(prefillAmount(cents, { lang, digits, whole })).toBe(text);
});

const LANGS: Lang[] = ['en', 'nl', 'ar'];
const DIGITS: DigitsChoice[] = ['auto', 'latn', 'arab'];
const CENTS = [0, 1, 5, 99, 100, 899, 1250, 48000, 100000, 128450, 330000, 123456789, -1250];
test.each(LANGS.flatMap((l) => DIGITS.map((d) => [l, d] as const)))('round trip in %s with %s digits', (lang, digits) => {
  for (const cents of CENTS) {
    expect(parseAmount(prefillAmount(cents, { lang, digits }), lang)).toBe(cents);
    if (cents % 100 === 0) expect(parseAmount(prefillAmount(cents, { lang, digits, whole: true }), lang)).toBe(cents);
  }
});
