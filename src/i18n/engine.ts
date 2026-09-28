// The translation engine behind tr() (src/i18n/index.ts), free of app imports so tools can run it too.
// English is the source language: tr(english, 'en') is the text itself; Dutch and Arabic come from
//   1. the dictionary: the whole text is an English value of i18n/en.json → that id's nl/ar value;
//   2. otherwise the first pattern rule (i18n/patterns.json, the prototype's RULES / AR_RULES) whose English regex
//      matches, its captures and the text around the match translated by the token pass;
//   3. otherwise the token pass alone: "24 Sep" / "Sep '26" take the month name from i18n/months.json, and each run
//      of words that is a whole English value of the dictionary takes its translation.
export type Lang = 'en' | 'nl' | 'ar';
type Dict = Record<string, string>;
export interface Tables {
  dict: Record<Lang, Dict>;
  patterns: { source: string; nl: unknown; ar: unknown }[];
  months: Record<'nl' | 'ar', Dict>;
}
type Rule = { re: RegExp; nl: string; ar: string };

const WORD_RE = /[A-Za-zÀ-ÿ&+.'’-]+(?: [A-Za-zÀ-ÿ&+.'’-]+)*/g;

export function makeTranslator(tb: Tables) {
  // English value → id. An English text with two translations (the English-first collision rule: "View" is
  // "Bekijken" and, as view-2, "Bekijk") reaches the first; the other is only reachable by its id through t().
  const EN_TO_ID = new Map<string, string>();
  for (const [id, v] of Object.entries(tb.dict.en)) if (!EN_TO_ID.has(v)) EN_TO_ID.set(v, id);
  // extract.mjs writes a JS replacer function as the string "(function)": such a rule cannot run here and is skipped
  // (its sentence is composed per language in src/i18n/compose.ts instead). A source that is not /regex/flags is skipped.
  const RULES: Rule[] = tb.patterns
    .filter((p) => typeof p.nl === 'string' && typeof p.ar === 'string' && p.nl !== '(function)' && p.ar !== '(function)')
    .flatMap((p) => {
      const m = /^\/(.*)\/([a-z]*)$/s.exec(p.source);
      return m ? [{ re: new RegExp(m[1], m[2]), nl: p.nl as string, ar: p.ar as string }] : [];
    });
  const MONTH = Object.keys(tb.months.nl).join('|');
  const DAY_MONTH_RE = new RegExp(`\\b(\\d{1,2}) (${MONTH})\\b`, 'g');
  const MONTH_YEAR_RE = new RegExp(`\\b(${MONTH}) '(\\d\\d)\\b`, 'g');

  function tokenPass(text: string, lang: Lang): string {
    if (lang === 'en') return text;
    const m = tb.months[lang];
    const dated = text.replace(DAY_MONTH_RE, (_, d, mo) => `${d} ${m[mo]}`).replace(MONTH_YEAR_RE, (_, mo, y) => `${m[mo]} '${y}`);
    return dated.replace(WORD_RE, (w) => {
      const id = EN_TO_ID.get(w);
      return id && tb.dict[lang][id] ? tb.dict[lang][id] : w;
    });
  }
  // One matched rule, against the English text as given: only its captures (the $n in the template) and the text the
  // regex leaves around the match go through the token pass, so the rule's own Dutch or Arabic is never re-translated.
  function applyRule(text: string, re: RegExp, template: string, lang: Lang): string {
    let out = '';
    let last = 0;
    re.lastIndex = 0;
    let m = re.exec(text);
    while (m) {
      out += tokenPass(text.slice(last, m.index), lang);
      out += template.replace(/\$(\d)/g, (_, n) => tokenPass(m![Number(n)] ?? '', lang));
      last = m.index + m[0].length;
      if (!re.global) break;
      if (m[0].length === 0) re.lastIndex += 1;
      m = re.exec(text);
    }
    out += tokenPass(text.slice(last), lang);
    return out;
  }
  // Steps 2 and 3 alone, and which of them carried the text (tools/design-sync/audit-strings.mjs probes with it).
  function byRules(text: string, lang: Exclude<Lang, 'en'>): { via: 'pattern' | 'token pass'; out: string } {
    for (const r of RULES) {
      r.re.lastIndex = 0;
      if (r.re.test(text)) return { via: 'pattern', out: applyRule(text, r.re, r[lang], lang) };
    }
    return { via: 'token pass', out: tokenPass(text, lang) };
  }
  function translate(text: string, lang: Lang): string {
    if (lang === 'en') return text;
    const id = EN_TO_ID.get(text);
    if (id && tb.dict[lang][id]) return tb.dict[lang][id];
    return byRules(text, lang).out;
  }
  return { translate, byRules, tokenPass, ruleCount: () => RULES.length, idOfEnglish: (text: string) => EN_TO_ID.get(text) };
}
