import en from '@i18n/en.json';
import nl from '@i18n/nl.json';
import ar from '@i18n/ar.json';
import patterns from '@i18n/patterns.json';
import { useSession, type Lang } from '@/state/session';

type Dict = Record<string, string>;
const DICT: Record<Lang, Dict> = { en, nl, ar };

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
function tokenPass(text: string, lang: Lang): string {
  return text.replace(WORD_RE, (w) => {
    const wid = NL_TO_ID.get(w);
    return wid && DICT[lang][wid] ? DICT[lang][wid] : w;
  });
}

export function dirOf(lang: Lang): 'ltr' | 'rtl' { return lang === 'ar' ? 'rtl' : 'ltr'; }

export function t(id: string, lang: Lang = useSession.getState().lang): string {
  return DICT[lang][id] ?? DICT.nl[id] ?? id;
}

export function tr(nlText: string, lang: Lang = useSession.getState().lang): string {
  if (lang === 'nl') return nlText;
  const id = NL_TO_ID.get(nlText);
  if (id && DICT[lang][id]) return DICT[lang][id];
  // Token pass first, on the Dutch text, so a rule never re-translates an already-translated
  // English/Arabic word that happens to collide with a Dutch dictionary value.
  const tokenised = tokenPass(nlText, lang);
  for (const r of RULES) {
    r.re.lastIndex = 0;
    if (r.re.test(tokenised)) {
      r.re.lastIndex = 0;
      return tokenised.replace(r.re, lang === 'ar' ? r.ar : r.en);
    }
  }
  return tokenised;
}

export function useT() {
  const lang = useSession((s) => s.lang);
  return { lang, dir: dirOf(lang), t: (id: string) => t(id, lang), tr: (s: string) => tr(s, lang) };
}
