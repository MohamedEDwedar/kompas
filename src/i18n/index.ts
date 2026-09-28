import en from '@i18n/en.json';
import nl from '@i18n/nl.json';
import ar from '@i18n/ar.json';
import patterns from '@i18n/patterns.json';
import months from '@i18n/months.json';
import { useSession, type Lang } from '@/state/session';
import { makeTranslator } from './engine';

// English is the source language (English first, docs/superpowers/specs/2026-09-27-english-first-design.md): string ids
// are slugs of the English, DICT.en is the source and the final fallback, and tr() translates English text.
type Dict = Record<string, string>;
const DICT: Record<Lang, Dict> = { en, nl, ar };
const engine = makeTranslator({ dict: DICT, patterns, months });

export function ruleCount(): number { return engine.ruleCount(); }

export function dirOf(lang: Lang): 'ltr' | 'rtl' { return lang === 'ar' ? 'rtl' : 'ltr'; }

// prototype/parts/9-i18n.html:56 — every translated Arabic string gets an LTR isolate (LRI…PDI) around
// each amount, so "من € 480" keeps "€ 480" in reading order instead of the bidi algorithm pulling the
// euro sign to the other side ("480 €"). Same regex as the prototype, plus a first alternative that
// matches an already-isolated run whole and keeps it, so a second pass (nested composers, Txt over tr()
// output) is a no-op instead of nesting isolates. A sign may carry its space ("+ € 6"), but a bare space
// before "€" stays outside the isolate (review I1): taking it in drew the space on the isolate's far side
// in RTL, so the amount touched the word before it ("€ 480من").
const AMOUNT_RE = /⁦[^⁩]*⁩|(?:[−+]\s?)?€\s?\d(?:[\d.,]*\d)?/g;
export function isolateAmounts(text: string, lang: Lang): string {
  return lang === 'ar' ? text.replace(AMOUNT_RE, (a) => (a.startsWith('⁦') ? a : `⁦${a}⁩`)) : text;
}

export function t(id: string, lang: Lang = useSession.getState().lang): string {
  return isolateAmounts(DICT[lang][id] ?? DICT.en[id] ?? id, lang);
}

// English text → the language: the dictionary, else the first pattern rule, else the token pass (src/i18n/engine.ts).
export function tr(text: string, lang: Lang = useSession.getState().lang): string {
  return isolateAmounts(engine.translate(text, lang), lang);
}

// A value from the database (a category or goal name, a merchant, a label the owner typed), not source copy. Stored
// data from before English first, and whatever the owner typed in Dutch, is Dutch: a value that is a whole Dutch value
// of the dictionary translates from that entry; any other value goes through tr() (English), and a run of words the
// token pass leaves alone may still be a Dutch dictionary word ("Energie · Vattenfall" → "Energy · Vattenfall").
const NL_TO_ID = new Map<string, string>();
for (const [id, v] of Object.entries(nl as Dict)) if (!NL_TO_ID.has(v)) NL_TO_ID.set(v, id);
const WORD_RE = /[A-Za-zÀ-ÿ&+.'’-]+(?: [A-Za-zÀ-ÿ&+.'’-]+)*/g;
export function trStored(value: string, lang: Lang = useSession.getState().lang): string {
  if (engine.idOfEnglish(value)) return tr(value, lang);
  const id = NL_TO_ID.get(value);
  if (id) return t(id, lang);
  const out = engine.translate(value, lang).replace(WORD_RE, (w) => {
    const wid = NL_TO_ID.get(w);
    return wid && DICT[lang][wid] ? DICT[lang][wid] : w;
  });
  return isolateAmounts(out, lang);
}

// A name from the data (a merchant as the bank wrote it, a receipt line as the shop printed it, a product): a proper
// name that may be, or contain, a Dutch dictionary value ("Huur · Woningstichting", "Banaan"), never an English word
// to translate — the shop "Action" stays "Action". Only its Dutch reading is translated.
export function trName(value: string, lang: Lang = useSession.getState().lang): string {
  const id = NL_TO_ID.get(value);
  if (id) return t(id, lang);
  if (lang === 'nl') return value;
  return isolateAmounts(value.replace(WORD_RE, (w) => {
    const wid = NL_TO_ID.get(w);
    return wid && DICT[lang][wid] ? DICT[lang][wid] : w;
  }), lang);
}

// The English source form of a stored value: an English value as it is, a whole Dutch dictionary value as its
// English ("Huur" → "Rent"), anything else (a name) unchanged. A composer puts it in its English sentence so the
// whole sentence can hit its own dictionary entry ("Rent, 24 Sep").
export function englishOf(value: string): string {
  return trStored(value, 'en');
}
// Whether an English text is a whole value of the dictionary (so tr() translates it from its own entry).
export function hasEntry(english: string): boolean {
  return engine.idOfEnglish(english) !== undefined;
}

export function useT() {
  const lang = useSession((s) => s.lang);
  return { lang, dir: dirOf(lang), t: (id: string) => t(id, lang), tr: (s: string) => tr(s, lang) };
}
