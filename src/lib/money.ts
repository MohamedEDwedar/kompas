// Amounts in the language's own notation (src/lib/format.ts has the tables and the reasoning): English €1,284.50 / −€12.50,
// Dutch € 1.284,50 / − € 12,50 (unchanged), Arabic ١٬٢٨٤٫٥٠ يورو / −١٢٫٥٠ يورو. `lang` is required so no caller can fall
// back to one language's notation by accident; `digits` defaults to the owner's choice (the session's, Arabic's own).
import { useSession, type Lang, type Digits, type DigitsChoice } from '@/state/session';
import { formatAmount, formatEuroAmount, formatNumber, splitAmount, resolveDigits, toDigits, RULES, MINUS, SOURCE, type NumberRules } from './format';

export { RULES, MINUS, type NumberRules };

// The digits the owner sees in a language now: the session's choice resolved (src/lib/format.ts resolveDigits).
export function currentDigits(lang: Lang): Digits {
  return resolveDigits(lang, useSession.getState().digits);
}

export function formatCents(cents: number, o: { lang: Lang; digits?: Digits; sign?: 'none' | 'plus' | 'auto'; whole?: boolean }): string {
  return formatAmount(cents, { ...o, digits: o.digits ?? currentDigits(o.lang) });
}

// An amount in the source notation (€ 1.284,50, as the dictionaries and rules write it), for data that a screen shows
// through tr() / trStored() later (src/data/repos/analytics.ts's English-source strings): they show it in the language's own.
export function sourceCents(cents: number, o: { sign?: 'none' | 'plus' | 'auto'; whole?: boolean } = {}): string {
  return formatAmount(cents, { ...o, lang: SOURCE, digits: 'latn' });
}

// A pre-filled amount field's text: the language's decimal mark and digits, without the currency or grouping, so it reads as
// typed and parseAmount (src/lib/parseAmount.ts) reads it back — English "3300.00", Dutch "3300,00", Arabic "٣٣٠٠٫٠٠"
// (the prototype's amountInputText). `digits` is the owner's choice (default: the session's); `whole` drops the cents ("480").
export function prefillAmount(cents: number, o: { lang: Lang; digits?: DigitsChoice; whole?: boolean }): string {
  const abs = Math.abs(cents);
  const num = o.whole ? String(Math.round(abs / 100)) : `${Math.floor(abs / 100)}${RULES[o.lang].decimal}${String(abs % 100).padStart(2, '0')}`;
  const digits = o.digits === undefined ? currentDigits(o.lang) : resolveDigits(o.lang, o.digits);
  return (cents < 0 ? '-' : '') + toDigits(num, digits);
}

// A count or other whole number shown on its own (a badge, a ring's days, an item quantity) in the language's digits and
// grouping ("3", "١٢", "1,842").
export function formatCount(n: number, o: { lang: Lang; digits?: Digits }): string {
  return formatNumber(n, { lang: o.lang, digits: o.digits ?? currentDigits(o.lang) });
}
// A whole percentage ("65 %", "٦٥ %"), rounded.
export function formatPercent(pct: number, o: { lang: Lang; digits?: Digits }): string {
  return `${formatCount(Math.round(pct), o)} %`;
}

// An amount in euros with its own number of decimals ("€0.002").
export function formatEuros(euros: number, o: { lang: Lang; digits?: Digits; decimals: number }): string {
  return formatEuroAmount(euros, { ...o, digits: o.digits ?? currentDigits(o.lang) });
}

// The Today hero: the amount up to its decimal mark, and the cents (with Arabic's currency word after them).
export function splitCents(cents: number, o: { lang: Lang; digits?: Digits; sign?: 'none' | 'plus' | 'auto' }): { euros: string; cents: string } {
  return splitAmount(cents, { ...o, digits: o.digits ?? currentDigits(o.lang) });
}
