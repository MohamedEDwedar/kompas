import en from '@i18n/en.json';
import nl from '@i18n/nl.json';
import ar from '@i18n/ar.json';
import patterns from '@i18n/patterns.json';
import months from '@i18n/months.json';
import { useSession, type Lang, type Digits } from '@/state/session';
import { makeTranslator } from './engine';
import { localizeNumbers, sourceNotation, isolateAmountsAr, resolveDigits } from '@/lib/format';

// English is the source language (English first, docs/superpowers/specs/2026-09-27-english-first-design.md): string ids
// are slugs of the English, DICT.en is the source and the final fallback, and tr() translates English text.
type Dict = Record<string, string>;
const DICT: Record<Lang, Dict> = { en, nl, ar };
const engine = makeTranslator({ dict: DICT, patterns, months });

export function ruleCount(): number { return engine.ruleCount(); }

export function dirOf(lang: Lang): 'ltr' | 'rtl' { return lang === 'ar' ? 'rtl' : 'ltr'; }

// prototype/parts/9-i18n.html localizeNumbers — in Arabic every amount, number, currency word and sign, sits in one LTR
// isolate (LRI…PDI), so right-to-left text never splits it or moves its sign. Isolation only: it matches every language's
// amount shape (€1.19, € 1,19, ١٫١٩ يورو, 1٫19 يورو) and keeps an already-isolated run whole, so a second pass (nested
// composers, Txt over tr() output) is a no-op. A bare space before an amount stays outside the isolate (review I1).
export function isolateAmounts(text: string, lang: Lang): string {
  return lang === 'ar' ? isolateAmountsAr(text) : text;
}

// Every text this layer returns shows its numbers in the language's own notation and digits (src/lib/format.ts): the
// dictionaries and rules write them in the source notation, and this is the one place — with the formatters — that turns
// them into the owner's. The digits are the owner's choice (the session's, Arabic's own) unless a caller passes them.
const digitsFor = (lang: Lang, digits?: Digits): Digits => digits ?? resolveDigits(lang, useSession.getState().digits);
export function localizeText(text: string, lang: Lang, digits?: Digits): string {
  return localizeNumbers(text, lang, digitsFor(lang, digits));
}

export function t(id: string, lang: Lang = useSession.getState().lang, digits?: Digits): string {
  return localizeText(DICT[lang][id] ?? DICT.en[id] ?? id, lang, digits);
}

// English text → the language: the dictionary, else the first pattern rule, else the token pass (src/i18n/engine.ts). A
// composed sentence may carry values already formatted for the language ("Item sum ١٢٫٣٤ يورو ✓"): they are read back
// into the source notation first, so the sentence meets its dictionary entry or rule, and shown in the language's own after.
export function tr(text: string, lang: Lang = useSession.getState().lang, digits?: Digits): string {
  const d = digitsFor(lang, digits);
  return memo('tr', lang, d, text, () => localizeNumbers(translate(lang === 'en' ? text : readBack(text), lang), lang, d));
}

// Performance (review M2, AGENTS.md §7): a dictionary hit is O(1), but a miss runs every pattern rule, and a list shows the
// same merchants, labels and sentences over and over. tr(), trStored() and trName() remember their answers in a bounded LRU
// keyed by the function, language, digits and text; it is cleared when the language or the digits change. A text without a
// digit needs no sourceNotation.
export const MEMO_MAX = 2000;
const MEMO = new Map<string, string>();
let misses = 0;
function memo(fn: string, lang: Lang, digits: Digits, text: string, compute: () => string): string {
  const key = `${fn}\u0000${lang}\u0000${digits}\u0000${text}`;
  const hit = MEMO.get(key);
  if (hit !== undefined) {
    MEMO.delete(key); // most recently used last
    MEMO.set(key, hit);
    return hit;
  }
  const out = compute();
  MEMO.set(key, out);
  if (MEMO.size > MEMO_MAX) MEMO.delete(MEMO.keys().next().value as string);
  return out;
}
useSession.subscribe((s, prev) => { if (s.lang !== prev.lang || s.digits !== prev.digits) MEMO.clear(); });
/** How many texts the memo holds (tests). */
export const memoSize = () => MEMO.size;
/** How many times a text went to the translation engine (tests). */
export const engineMisses = () => misses;
const translate = (text: string, lang: Lang) => { misses++; return engine.translate(text, lang); };
const hasDigit = (text: string) => /[0-9\u0660-\u0669]/.test(text);
const readBack = (text: string) => (hasDigit(text) ? sourceNotation(text) : text);

// A value from the database (a category or goal name, a merchant, a label the owner typed), not source copy. Stored
// data from before English first, and whatever the owner typed in Dutch, is Dutch: a value that is a whole value of the
// dictionary (English or Dutch) is dictionary text and translates from that entry; any other value is the owner's own and
// is never reinterpreted (review I2): its words may be dictionary words ("Energie · Vattenfall" → "Energy · Vattenfall"),
// but its numbers are shown exactly as typed — no separator swap, no digit swap ("Trip 1,500" stays "Trip 1,500"; read in
// another notation it would be another number) — only its amounts isolated in Arabic.
const NL_TO_ID = new Map<string, string>();
for (const [id, v] of Object.entries(nl as Dict)) if (!NL_TO_ID.has(v)) NL_TO_ID.set(v, id);
// A stored "Huishouden" is the goods category/subcategory (id household-2-2, ar منزلي); the first nl match, household-2, is the
// idea Household (ar الأسرة), which is only ever reached by its id. One rule for every trStored/trName caller.
NL_TO_ID.set('Huishouden', 'household-2-2');
/** Whether the dictionary has a value as a whole in Dutch: then trName shows it in the app's language by itself. */
export const inWordList = (value: string): boolean => NL_TO_ID.has(value);
const WORD_RE = /[A-Za-zÀ-ÿ&+.'’-]+(?: [A-Za-zÀ-ÿ&+.'’-]+)*/g;
const dutchWords = (text: string, lang: Lang) => text.replace(WORD_RE, (w) => {
  const wid = NL_TO_ID.get(w);
  return wid && DICT[lang][wid] ? DICT[lang][wid] : w;
});
export function trStored(value: string, lang: Lang = useSession.getState().lang): string {
  return memo('stored', lang, digitsFor(lang), value, () => {
    if (hasEntry(value)) return tr(value, lang);
    const id = NL_TO_ID.get(value);
    if (id) return t(id, lang);
    return isolateAmounts(dutchWords(translate(value, lang), lang), lang);
  });
}

// A name from the data (a merchant as the bank wrote it, a receipt line as the shop printed it, a product): a proper
// name that may be, or contain, a Dutch dictionary value ("Huur · Woningstichting", "Banaan"), never an English word
// to translate — the shop "Action" stays "Action". Only its Dutch reading is translated; its numbers and identifiers (an
// IBAN in a raw bank line) are shown as written (review I2).
export function trName(value: string, lang: Lang = useSession.getState().lang): string {
  const id = NL_TO_ID.get(value);
  if (id) return t(id, lang);
  if (lang === 'nl') return value;
  return memo('name', lang, digitsFor(lang), value, () => isolateAmounts(dutchWords(value, lang), lang));
}

// The English source form of a stored value: an English value as it is, a whole Dutch dictionary value as its
// English ("Huur" → "Rent"), anything else (a name) unchanged. A composer puts it in its English sentence so the
// whole sentence can hit its own dictionary entry ("Rent, 24 Sep").
export function englishOf(value: string): string {
  return trStored(value, 'en');
}
// Whether an English text is a whole value of the dictionary (so tr() translates it from its own entry); its amounts may be
// in any language's notation.
export function hasEntry(english: string): boolean {
  return engine.idOfEnglish(english) !== undefined || (hasDigit(english) && engine.idOfEnglish(sourceNotation(english)) !== undefined);
}
