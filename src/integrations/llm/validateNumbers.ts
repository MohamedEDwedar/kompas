// Build spec §27.7: model prose may only quote amounts the input carried. Every euro amount in the prose must be
// one of the input's cent values — exactly, or rounded to whole euros as the app shows them.
//
// It fails closed (review I3): an amount the validator cannot see is an amount it cannot check. It reads the currency
// before or after the number (€ 12, 12 €, 12 يورو, يورو 12), as €, EUR, euro, euros, يورو or اليورو (with the article), with
// Latin, Arabic-Indic or Persian digits and any language's separators (the Latin-digit Arabic "123.45 يورو" and
// "123٫45 يورو" are 12345 cents, review M6); and a digit next to a currency word that it cannot read as an amount rejects
// the prose.

// Bidi marks and isolates around an amount (src/lib/format.ts puts U+061C before and U+2066/U+2069 around Arabic ones).
const MARKS = /[\u061c\u200e\u200f\u202a-\u202e\u2066-\u2069]/g;
// Arabic-Indic (U+0660…) and Persian (U+06F0…) digits → Latin.
const toLatin = (s: string) => s.replace(/[\u0660-\u0669\u06f0-\u06f9]/g, (d) => String((d.charCodeAt(0) - 0x660) % 0x90));
const CUR = '(?:€|(?<![a-z])eur(?:os?)?(?![a-z])|(?:ال)?يورو)';
const NUM = '\\d(?:[\\d.,\\u066b\\u066c]*\\d)?';
const GAP = '[\\s\\u00a0]*';
const AMOUNT = new RegExp(`${CUR}${GAP}[−+-]?${GAP}(${NUM})|(${NUM})${GAP}${CUR}`, 'gi');
// What is left once the amounts are read: a digit next to a currency word (only spaces, separators or a sign between).
const LEFTOVER = new RegExp(`${CUR}[\\s\\u00a0.,\\u066b\\u066c−+-]*\\d|\\d[\\s\\u00a0.,\\u066b\\u066c]*${CUR}`, 'i');

function toCents(raw: string): number {
  // Arabic's own separators: ٫ decimal, ٬ grouping.
  if (/[\u066b\u066c]/.test(raw)) {
    if (/[.,]/.test(raw) || (raw.match(/\u066b/g) ?? []).length > 1) return NaN;
    const [int, frac = ''] = raw.split('\u066b');
    if (!/^\d{1,3}(?:\u066c\d{3})*$|^\d+$/.test(int)) return NaN;
    return Math.round(Number(`${int.replace(/\u066c/g, '')}.${frac || '0'}`) * 100);
  }
  const lastDot = raw.lastIndexOf('.');
  const lastComma = raw.lastIndexOf(',');
  let euros: string;
  if (lastDot >= 0 && lastComma >= 0) euros = lastComma > lastDot ? raw.replace(/\./g, '').replace(',', '.') : raw.replace(/,/g, '');
  else if (lastComma >= 0) euros = /^\d+,\d{1,2}$/.test(raw) ? raw.replace(',', '.') : /^\d{1,3}(,\d{3})+$/.test(raw) ? raw.replace(/,/g, '') : 'x';
  else if (lastDot >= 0) euros = /^\d{1,3}(\.\d{3})+$/.test(raw) ? raw.replace(/\./g, '') : raw;
  else euros = raw;
  return Math.round(Number(euros) * 100);
}

/** Every euro amount in a text, in cents without its sign; `unreadable` when a digit next to a currency word is not one. */
function scan(text: string): { cents: number[]; unreadable: boolean } {
  const plain = toLatin(text.replace(MARKS, ''));
  const cents: number[] = [];
  let unreadable = false;
  const rest = plain.replace(AMOUNT, (_m: string, after: string | undefined, before: string | undefined) => {
    const c = toCents((after ?? before)!);
    if (Number.isFinite(c)) cents.push(c);
    else unreadable = true;
    return ' ';
  });
  return { cents, unreadable: unreadable || LEFTOVER.test(rest) };
}

/** Every euro amount in a text ("€ …", "… €", "EUR …", "… euros", Arabic's "… يورو" / "يورو …"), in cents, without its sign. */
export function amountsIn(text: string): number[] {
  return scan(text).cents;
}

function allowed(input: unknown, out = new Set<number>(), key = ''): Set<number> {
  const add = (c: number) => { out.add(Math.abs(c)); out.add(Math.round(Math.abs(c) / 100) * 100); };
  if (Array.isArray(input)) input.forEach((x) => allowed(x, out, key));
  else if (input && typeof input === 'object') for (const [k, v] of Object.entries(input)) allowed(v, out, k);
  else if (typeof input === 'number' && /(_cents|Cents)$/.test(key)) add(input);
  else if (typeof input === 'string') amountsIn(input).forEach(add);
  return out;
}

export function validateNumbers(prose: string, input: unknown): boolean {
  const ok = allowed(input);
  const { cents, unreadable } = scan(prose);
  return !unreadable && cents.every((c) => ok.has(c));
}
