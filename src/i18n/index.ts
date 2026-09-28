import en from '@i18n/en.json';
import nl from '@i18n/nl.json';
import ar from '@i18n/ar.json';
// English first bridge (docs/superpowers/plans/2026-09-27-english-first.md, Task 2 → Task 3). The string tables are
// keyed by English ids now, but the app still calls t() with the old Dutch ids and tr() with Dutch text until the
// Task 3 codemod rewrites them. legacy-ids.json maps an old id to its new one; legacy-patterns.json and
// legacy-months.json are the Dutch-source rules and month names tr() used before the switch. Task 3 removes all three.
import legacyIds from '@i18n/legacy-ids.json';
import patterns from '@i18n/legacy-patterns.json';
import months from '@i18n/legacy-months.json';
import { useSession, type Lang } from '@/state/session';

type Dict = Record<string, string>;
const DICT: Record<Lang, Dict> = { en, nl, ar };
// An old (Dutch-slug) id resolves through the map first: every call site still uses old ids, and a few old ids equal
// a new id of a different string ("english" was "English", now "Engels"'s id).
const LEGACY_IDS: Dict = legacyIds;
const idOf = (id: string): string => LEGACY_IDS[id] ?? id;

// Dutch value → id, so tr() can translate an exact Dutch sentence without knowing its id.
const NL_TO_ID = new Map<string, string>(Object.entries(nl as Dict).map(([id, v]) => [v, id]));

type Rule = { re: RegExp; en: string; ar: string };
// extract.mjs serialises a JS replacer function as the literal string "(function)" (not an
// actual function value), so the plain `typeof === 'string'` check alone doesn't filter it —
// skip that sentinel explicitly. Also skip any entry whose `source` isn't a parseable
// `/regex/flags` string, rather than throwing at import time.
const RULES: Rule[] = (patterns as { source: string; en: unknown; ar: unknown }[])
  .filter((p) => typeof p.en === 'string' && typeof p.ar === 'string' && p.en !== '(function)' && p.ar !== '(function)')
  .flatMap((p) => {
    const m = /^\/(.*)\/([a-z]*)$/s.exec(p.source);
    return m ? [{ re: new RegExp(m[1], m[2]), en: p.en as string, ar: p.ar as string }] : [];
  });

export function ruleCount(): number { return RULES.length; }

const WORD_RE = /[A-Za-zÀ-ÿ&+.'’-]+(?: [A-Za-zÀ-ÿ&+.'’-]+)*/g;

// Month abbreviations and other single tokens left over after a pattern replace.
const MONTH = Object.keys(months.en).join('|');
const DAY_MONTH_RE = new RegExp(`\\b(\\d{1,2}) (${MONTH})\\b`, 'g');
const MONTH_YEAR_RE = new RegExp(`\\b(${MONTH}) '(\\d\\d)\\b`, 'g');

// The prototype's two date rules are JS functions (sentinels above), so they run here: "24 sep" and
// "sep '26" take the full month name from i18n/months.json; a bare "sep" keeps its short dictionary form.
function tokenPass(text: string, lang: Lang): string {
  if (lang === 'nl') return text;
  const m = months[lang] as Record<string, string>;
  const dated = text.replace(DAY_MONTH_RE, (_, d, mo) => `${d} ${m[mo]}`).replace(MONTH_YEAR_RE, (_, mo, y) => `${m[mo]} '${y}`);
  return dated.replace(WORD_RE, (w) => {
    const wid = NL_TO_ID.get(w);
    return wid && DICT[lang][wid] ? DICT[lang][wid] : w;
  });
}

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
  const k = idOf(id);
  return isolateAmounts(DICT[lang][k] ?? DICT.en[k] ?? id, lang);
}

// Applies one matched rule against the ORIGINAL Dutch text (never against already-tokenised
// text — a rule's own regex may contain literal Dutch words, e.g. "totaal", that would stop
// matching if tokenPass ran on the whole string first and happened to translate that word on
// its own). Only the regex's captured fragments get tokenPass'd through `$1`/`$2` placeholders
// in the template, so the rule's own English/Arabic literal text is never re-translated. Any
// text the rule's regex does not cover (leading/trailing, or between repeated matches for a
// global rule) is still Dutch and gets tokenPass'd on its own.
function applyRule(nlText: string, re: RegExp, template: string, lang: Lang): string {
  let out = '';
  let last = 0;
  re.lastIndex = 0;
  let m = re.exec(nlText);
  while (m) {
    out += tokenPass(nlText.slice(last, m.index), lang);
    out += template.replace(/\$(\d)/g, (_, n) => tokenPass(m![Number(n)] ?? '', lang));
    last = m.index + m[0].length;
    if (!re.global) break;
    if (m[0].length === 0) re.lastIndex += 1;
    m = re.exec(nlText);
  }
  out += tokenPass(nlText.slice(last), lang);
  return out;
}

export function tr(nlText: string, lang: Lang = useSession.getState().lang): string {
  return isolateAmounts(translate(nlText, lang), lang);
}

function translate(nlText: string, lang: Lang): string {
  if (lang === 'nl') return nlText;
  const id = NL_TO_ID.get(nlText);
  if (id && DICT[lang][id]) return DICT[lang][id];
  for (const r of RULES) {
    r.re.lastIndex = 0;
    if (r.re.test(nlText)) {
      return applyRule(nlText, r.re, lang === 'ar' ? r.ar : r.en, lang);
    }
  }
  return tokenPass(nlText, lang);
}

export function useT() {
  const lang = useSession((s) => s.lang);
  return { lang, dir: dirOf(lang), t: (id: string) => t(id, lang), tr: (s: string) => tr(s, lang) };
}
