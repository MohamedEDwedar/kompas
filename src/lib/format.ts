// Numbers, amounts, dates and times per language, from our own tables — never the runtime's Intl, which Hermes on Android
// supports unevenly (English first, docs/superpowers/specs/2026-09-27-english-first-design.md §2.3). The table is the
// prototype's (prototype/parts/9-i18n.html NUMBER_FORMATS → i18n/numbers.json); a new currency or language is one entry there.
//
// One notation for the source, each language's own on screen. The prototype's text, the dictionaries and the pattern rules
// write every number in one notation, Dutch's own (€ 1.234,56 · − € 12,50 · 2,8 s): the SOURCE notation. What the owner
// sees is the language's own: English €1,234.56 / −€12.50 / 2.8 s, Dutch unchanged, Arabic ١٬٢٣٤٫٥٦ يورو / −١٢٫٥٠ يورو /
// ٢٫٨ s. The formatters below build a number straight in a language's notation; localizeNumbers() turns a text's
// source-notation numbers into the language's (the i18n layer runs it on every text it returns, src/i18n/index.ts); and
// sourceNotation() reads any language's amounts and digits back, so a composed sentence can take already-formatted values
// and still meet its dictionary entry or rule.
//
// Digits are applied here and only here: by the formatters and by localizeNumbers(), never at render (Txt only isolates).
// Pure: no app imports, so the translation engine and tools can use it too.
import numbers from '@i18n/numbers.json';
import type { Lang, Digits, DigitsChoice } from '@/state/session';

export interface NumberRules {
  decimal: string;
  group: string;
  // gap: what joins the label to the number — none (English €1.19), a space (Dutch € 1,19) or a no-break space (Arabic
  // ١٫١٩ يورو: the word must never wrap away from its number).
  currency: { symbol: string; position: 'before' | 'after'; gap: string };
  // gap: what follows a sign (Dutch "− € 12,50"; none in English "−€12.50" and Arabic).
  sign: { gap: string };
  // An invisible bidi mark before every amount, signed or not — Arabic's is the Arabic letter mark U+061C, as in CLDR's
  // Arabic minus. It makes the whole amount one right-to-left run in any direction, also inside an LTR isolate, an LTR hero
  // or an LTR amount field: the sign stays with the number, and يورو sits left of the number with Arabic-Indic and with
  // Latin digits alike (with the mark before signs only, a Latin-digit "12٫50 يورو" drew يورو on the right; review I1).
  mark: string;
  digits: Digits;
}
export const RULES = numbers as Record<Lang, NumberRules>;
// The notation the source text, the dictionaries and the rules write numbers in.
export const SOURCE: Lang = 'nl';
// The minus the app has always shown (U+2212, not the ASCII hyphen the spec's examples use): it is as wide as the plus and
// reads as a minus to a screen reader.
export const MINUS = '−';

// The owner's digits choice is Arabic's own (Settings → Language & theme): 'auto', the default, is the language's own
// (Arabic-Indic in Arabic); Latin or Arabic-Indic once chosen. Other languages always use their table's digits.
export function resolveDigits(lang: Lang, choice: DigitsChoice = 'auto'): Digits {
  return lang === 'ar' && choice !== 'auto' ? choice : RULES[lang].digits;
}

const ARAB = '٠١٢٣٤٥٦٧٨٩';
export function toDigits(text: string, digits: Digits): string {
  return digits === 'arab' ? text.replace(/[0-9]/g, (d) => ARAB[Number(d)]) : text;
}
const toLatin = (text: string) => text.replace(/[٠-٩]/g, (d) => String(ARAB.indexOf(d)));

// "1284" + "50" → "1,284.50" / "1.284,50" / "1٬284٫50" (Latin digits; toDigits() maps them after).
function layoutNumber(int: string, frac: string | undefined, lang: Lang): string {
  const r = RULES[lang];
  return int.replace(/\B(?=(\d{3})+(?!\d))/g, r.group) + (frac != null ? r.decimal + frac : '');
}
const layoutSign = (sign: string, lang: Lang) => (sign ? sign + RULES[lang].sign.gap : '');
function layoutAmount(sign: string, num: string, lang: Lang): string {
  const c = RULES[lang].currency;
  return RULES[lang].mark + layoutSign(sign, lang) + (c.position === 'before' ? c.symbol + c.gap + num : num + c.gap + c.symbol);
}
function signOf(cents: number, sign: 'none' | 'plus' | 'auto'): string {
  if (cents < 0 && sign !== 'none') return MINUS;
  if (cents > 0 && sign === 'plus') return '+';
  return '';
}

export interface AmountOptions { lang: Lang; digits?: Digits; sign?: 'none' | 'plus' | 'auto'; whole?: boolean }
// An amount in cents in the language's notation. sign: 'none' shows the size only, 'auto' a minus when negative, 'plus'
// also a plus when positive. whole: rounded to whole euros, no cents.
export function formatAmount(cents: number, o: AmountOptions): string {
  const abs = Math.abs(cents);
  const num = o.whole ? layoutNumber(String(Math.round(abs / 100)), undefined, o.lang) : layoutNumber(String(Math.floor(abs / 100)), String(abs % 100).padStart(2, '0'), o.lang);
  return toDigits(layoutAmount(signOf(cents, o.sign ?? 'none'), num, o.lang), o.digits ?? RULES[o.lang].digits);
}

// An amount in euros with its own number of decimals (AiTest's cost per 100 calls, "€0.002").
export function formatEuroAmount(euros: number, o: { lang: Lang; digits?: Digits; decimals: number }): string {
  const [int, frac] = Math.abs(euros).toFixed(o.decimals).split('.');
  return toDigits(layoutAmount(euros < 0 ? MINUS : '', layoutNumber(int, frac, o.lang), o.lang), o.digits ?? RULES[o.lang].digits);
}

// The Today hero sets the cents smaller: the amount up to and including the decimal mark, and the cents — with the
// currency word after them where the language puts it after the number (Arabic "؜٤١٢٫" + "٣٠ يورو"). The two pieces are one
// amount: they are shown in ONE paragraph, the cents nested inside it (src/components/MoneyText.tsx, the prototype's
// localizeHero), never as two sibling texts, which bidi would order apart ("٤١٢٫يورو ٣٠", review C1). euros + cents is
// exactly formatAmount's text.
export function splitAmount(cents: number, o: Omit<AmountOptions, 'whole'>): { euros: string; cents: string } {
  const r = RULES[o.lang];
  const c = r.currency;
  const abs = Math.abs(cents);
  const digits = o.digits ?? r.digits;
  const sign = signOf(cents, o.sign ?? 'none');
  const int = layoutNumber(String(Math.floor(abs / 100)), undefined, o.lang) + r.decimal;
  const head = r.mark + layoutSign(sign, o.lang) + (c.position === 'before' ? c.symbol + c.gap + int : int);
  const tail = String(abs % 100).padStart(2, '0') + (c.position === 'after' ? c.gap + c.symbol : '');
  return { euros: toDigits(head, digits), cents: toDigits(tail, digits) };
}

// A plain number in the language's notation ("2.13" / "2,13" / "٢٫١٣"; "1,842" / "1.842" / "١٬٨٤٢").
export function formatNumber(value: number, o: { lang: Lang; digits?: Digits; decimals?: number }): string {
  const fixed = Math.abs(value).toFixed(o.decimals ?? 0);
  const [int, frac] = fixed.split('.');
  return toDigits((value < 0 ? MINUS : '') + layoutNumber(int, frac, o.lang), o.digits ?? RULES[o.lang].digits);
}
// The same number in the source notation, for a composed sentence handed to tr() (which shows it in the language's own):
// a plain number cannot be read back from English ("1,842" is a thousand in English and a decimal in the source).
export function sourceNumber(value: number, decimals = 0): string {
  return formatNumber(value, { lang: SOURCE, digits: 'latn', decimals });
}

// ---------- shapes ----------
const esc = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
const numShape = (r: NumberRules) => `[0-9٠-٩]+(?:${esc(r.group)}[0-9٠-٩]{3})*(?:${esc(r.decimal)}[0-9٠-٩]+)?`;
// One language's amount, a range ("€ 2.000–2.750") included; a sign may carry a space ("+ € 6") and a bidi mark.
function amountShape(r: NumberRules): string {
  const num = `${numShape(r)}(?:–${numShape(r)})?`;
  const c = r.currency;
  const gap = c.gap ? '[ \\u00a0]' : '';
  return '\\u061c?(?:[−+][ \\u00a0]?)?' + (c.position === 'before' ? `${esc(c.symbol)}${gap}${num}` : `${num}${gap}${esc(c.symbol)}`);
}
const LANGS = Object.keys(RULES) as Lang[];
const OTHERS = LANGS.filter((l) => l !== SOURCE);
// Every language's amount shape, one capture group per language (sourceNotation reads which one matched).
const ANY_AMOUNT = LANGS.map((l) => amountShape(RULES[l])).join('|');
const ISOLATE_RE = new RegExp(`[⁦⁨][^⁩]*⁩|${ANY_AMOUNT}`, 'g');
// Some digits are not numbers (review I2, ruling T4): they keep their notation and Latin digits. A run a translation wraps in
// a first-strong isolate (FSI U+2068 … PDI U+2069, the text form of <bdi>) — the dictionary's translate="no", e.g. the Arabic
// of "'Your order 12345'" (an LTR isolate, U+2066, is only bidi: a rule's "⁦$2⁩" time still takes the digits) — and
// identifiers: an IBAN, digits after Latin letters (PSD2, in3, MT940, CAMT.053, a URL's), after "#" or "•" (an order number,
// a masked account), and a dotted run that is not a source-notation number (a version, "0.8"; a dotted date). An English
// ordinal or unit ("24th", "500g", "1,5L") starts with its digits and is a number. Data (a name the owner typed, a bank
// line) never goes through the pass at all (src/i18n/index.ts trStored / trName).
const KEEP_AS_WRITTEN = [
  '\u2068[^\u2069]*\u2069',
  '[A-Z]{2}[0-9]{2}(?: ?[A-Z0-9]{4}){2,7}(?: ?[A-Z0-9]{1,3})?',
  '[A-Za-z]+(?:[._/@:-][A-Za-z]+)*[._/@:-]?[0-9][A-Za-z0-9]*(?:[._/@:-][A-Za-z0-9]+)*',
  '#[0-9]+', '•+[ \u00a0]?[0-9]+',
  '(?![0-9]{1,3}(?:\\.[0-9]{3})+(?![0-9.]))[0-9]+(?:\\.[0-9]+)+',
].join('|');
// localizeNumbers: a run kept as written | an amount already in a language's own notation (only its digits) | a
// source-notation amount | a source-notation number (thousands dots and/or a decimal comma) | a bare integer (reads the same
// everywhere; only its digits).
const NUMBER_RE = new RegExp(`(${KEEP_AS_WRITTEN})|(${OTHERS.map((l) => amountShape(RULES[l])).join('|')})|((?:[−+][ \\u00a0]?)?€[ \\u00a0]\\d(?:[\\d.,–]*\\d)?)|((?:\\d{1,3}(?:\\.\\d{3})+(?:,\\d+)?|\\d+,\\d+)(?![\\d]|[.,]\\d))|([0-9]+)`, 'g');
const SRC_INT = '(\\d{1,3}(?:\\.\\d{3})+|\\d+)';
const SRC_AMOUNT = new RegExp(`^([−+])?[ \\u00a0]?€[ \\u00a0]${SRC_INT}(?:,(\\d+))?(?:–${SRC_INT}(?:,(\\d+))?)?$`);

// A "+" or "−" right after a letter or a digit belongs to the word before it ("Disney+", "C+", "3+"), not to the amount
// after it (review M1): the pass leaves it, and the space after it, where they are.
const WORDISH = /[A-Za-z0-9À-ÖØ-öø-ɏ\u0620-\u064a٠-٩]/;
const brandSign = (amount: string, before: string | undefined): string => (WORDISH.test(before ?? '') ? /^[−+][ \u00a0]?/.exec(amount)?.[0] ?? '' : '');

// The Arabic zero is a dot: from right to left the "·" between two parts stands beside the number after it, and "· ٥" reads as 50. Before such a number the parts are divided by
// a comma (F11). With the digits 0 to 9 the dot stays.
const DOT_BEFORE_DIGIT = / · (?=[\u061c\u200f\u2066-\u2069]*[−+]?[٠-٩])/g;

// Arabic keeps every amount — number, currency word and sign — in one left-to-right isolate (LRI…PDI), so right-to-left
// text never splits it or moves its sign ("من ⁦٤٨٠ يورو⁩"). An already-isolated run (LRI, or a kept-as-written FSI run) is
// kept whole, so a second pass is a no-op; a bare space before an amount stays outside the isolate, and the isolate ends at
// the amount's last character.
export function isolateAmountsAr(text: string): string {
  return text.replace(ISOLATE_RE, (a: string, at: number, str: string) => {
    if (a.startsWith('⁦') || a.startsWith('⁨')) return a;
    const lead = brandSign(a, str[at - 1]);
    return `${lead}⁦${a.slice(lead.length)}⁩`;
  }).replace(DOT_BEFORE_DIGIT, '، ');
}

// Source-notation numbers in a text → the language's notation and digits (+ Arabic's isolates). Dutch is the source
// notation, so a Dutch text is returned as it is.
export function localizeNumbers(text: string, lang: Lang, digits: Digits = RULES[lang].digits): string {
  if (lang === SOURCE) return text;
  if (!/[0-9]/.test(text)) return lang === 'ar' && /[٠-٩]/.test(text) ? isolateAmountsAr(text) : text; // nothing to reshape
  const out = text.replace(NUMBER_RE, (m: string, keep: string | undefined, own: string | undefined, amount: string | undefined, plain: string | undefined, bare: string | undefined, at: number, str: string) => {
    if (keep) return m;
    const lead = amount ? brandSign(amount, str[at - 1]) : '';
    // (the tail of a longer number, "1.12.345", is not a number of its own)
    if (own || bare || (!lead && /[\d.,]/.test(str[at - 1] ?? ''))) return toDigits(m, digits);
    if (amount) {
      const a = SRC_AMOUNT.exec(amount.slice(lead.length));
      if (!a) return toDigits(m, digits);
      const num = layoutNumber(a[2].replace(/\./g, ''), a[3], lang) + (a[4] ? `–${layoutNumber(a[4].replace(/\./g, ''), a[5], lang)}` : '');
      return lead + toDigits(layoutAmount(a[1] ?? '', num, lang), digits);
    }
    const [int, frac] = plain!.split(',');
    return toDigits(layoutNumber(int.replace(/\./g, ''), frac, lang), digits);
  });
  return lang === 'ar' ? isolateAmountsAr(out) : out;
}

// Any language's amounts and digits → the source notation, isolates around them dropped: what tr() matches its dictionary
// and rules against, so a composed sentence can take already-formatted values ("Item sum ١٢٫٣٤ يورو ✓" meets the rule
// for "Item sum € 12,34 ✓"). English plain numbers stay as they are (they cannot be told from the source's); English text
// never goes through the rules.
const AMOUNT_GROUPS = new RegExp(`⁦(${ANY_AMOUNT})⁩|${LANGS.map((l) => `(${amountShape(RULES[l])})`).join('|')}`, 'g');
function readAmount(a: string, r: NumberRules): string {
  const latin = toLatin(a).replace(/\u061c/g, '');
  const sign = /^[−+]/.exec(latin)?.[0] ?? '';
  const body = latin.slice(sign.length).replace(r.currency.symbol, '').replace(/[ \u00a0]/g, '');
  const toSource = (n: string) => {
    const [int, frac] = n.split(r.decimal);
    return layoutNumber(int.split(r.group).join(''), frac, SOURCE);
  };
  return layoutAmount(sign, body.split('–').map(toSource).join('–'), SOURCE);
}
export function sourceNotation(text: string): string {
  const amounts = text.replace(AMOUNT_GROUPS, (m: string, ...groups: unknown[]) => {
    const inner = typeof groups[0] === 'string' ? (groups[0] as string) : m;
    const lang = LANGS.find((l) => new RegExp(`^${amountShape(RULES[l])}$`).test(inner));
    return lang ? readAmount(inner, RULES[lang]) : inner;
  });
  // Arabic-Indic digits and Arabic's own marks between digits.
  const ar = RULES.ar;
  return toLatin(amounts).replace(new RegExp(`(\\d)${esc(ar.decimal)}(?=\\d)`, 'g'), `$1${RULES[SOURCE].decimal}`).replace(new RegExp(`(\\d)${esc(ar.group)}(?=\\d)`, 'g'), `$1${RULES[SOURCE].group}`);
}
