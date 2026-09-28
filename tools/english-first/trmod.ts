// English first, Task 3: turns every tr('Dutch …') / tr(`Dutch ${x} …`) in src/ and app/ into its English source text.
// Dev-only, one-off. The English is what the app showed in English (the Dutch-source translator of the app before the
// switch, tools/design-sync/english-first/legacy/*), and a conversion is written only when it round-trips: the
// English-source translator (src/i18n/engine.ts) gives back exactly the same Dutch and the same Arabic.
// It ran once, on the tree of 5f53a1d; the commit that adds it also removes those Dutch-source tables with the rest of
// the English-first bridge, so it runs only against a checkout of 5f53a1d. Kept as the record of the conversion.
//   node tools/english-first/trmod.ts [--write] [--file <path>]   → report: tools/english-first/tr-report.md
// A template's expressions are filled with sample values (numbers, amounts, names, times); the typing that
// translates the most words wins, and it is checked with other values (1, 2, 5, 11 for the Arabic plural forms).
// Not converted, listed: a tr() whose argument is not a literal or template, a template whose expressions hold
// Dutch words (a plural helper, a conditional word), and anything that does not round-trip.
import ts from 'typescript';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { makeTranslator, type Lang } from '../../src/i18n/engine.ts';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const J = (p: string) => JSON.parse(fs.readFileSync(path.join(root, p), 'utf8'));
const dict = { en: J('i18n/en.json'), nl: J('i18n/nl.json'), ar: J('i18n/ar.json') } as Record<Lang, Record<string, string>>;
const neu = makeTranslator({ dict, patterns: J('i18n/patterns.json'), months: J('i18n/months.json') });

// The app's tr() before English first (src/i18n/index.ts at e763e82), with the ids of today's tables.
function makeOld() {
  const patterns = J('tools/design-sync/english-first/legacy/patterns.json') as { source: string; en: unknown; ar: unknown }[];
  const months = J('tools/design-sync/english-first/legacy/months.json') as Record<'en' | 'ar', Record<string, string>>;
  const NL_TO_ID = new Map(Object.entries(dict.nl).map(([id, v]) => [v, id]));
  const RULES = patterns.filter((p) => typeof p.en === 'string' && typeof p.ar === 'string' && p.en !== '(function)' && p.ar !== '(function)')
    .flatMap((p) => { const m = /^\/(.*)\/([a-z]*)$/s.exec(p.source); return m ? [{ re: new RegExp(m[1], m[2]), en: p.en as string, ar: p.ar as string }] : []; });
  const WORD_RE = /[A-Za-zÀ-ÿ&+.'’-]+(?: [A-Za-zÀ-ÿ&+.'’-]+)*/g;
  const MONTH = Object.keys(months.en).join('|');
  const DM = new RegExp(`\\b(\\d{1,2}) (${MONTH})\\b`, 'g'), MY = new RegExp(`\\b(${MONTH}) '(\\d\\d)\\b`, 'g');
  const tokenPass = (text: string, lang: Lang) => {
    if (lang === 'nl') return text;
    const m = months[lang as 'en' | 'ar'];
    return text.replace(DM, (_, d, mo) => `${d} ${m[mo]}`).replace(MY, (_, mo, y) => `${m[mo]} '${y}`)
      .replace(WORD_RE, (w) => { const id = NL_TO_ID.get(w); return id && dict[lang][id] ? dict[lang][id] : w; });
  };
  const applyRule = (text: string, re: RegExp, tpl: string, lang: Lang) => {
    let out = '', last = 0; re.lastIndex = 0; let m = re.exec(text);
    while (m) { out += tokenPass(text.slice(last, m.index), lang); const mm = m; out += tpl.replace(/\$(\d)/g, (_, n) => tokenPass(mm[Number(n)] ?? '', lang)); last = m.index + m[0].length; if (!re.global) break; if (m[0].length === 0) re.lastIndex += 1; m = re.exec(text); }
    return out + tokenPass(text.slice(last), lang);
  };
  return (text: string, lang: Lang) => {
    if (lang === 'nl') return text;
    const id = NL_TO_ID.get(text);
    if (id && dict[lang][id]) return dict[lang][id];
    for (const r of RULES) { r.re.lastIndex = 0; if (r.re.test(text)) return applyRule(text, r.re, lang === 'ar' ? r.ar : r.en, lang); }
    return tokenPass(text, lang);
  };
}
const old = makeOld();

// The English of a Dutch text, and whether it round-trips.
function check(dutch: string, english: string): string[] {
  const why: string[] = [];
  if (old(dutch, 'en') !== english) why.push(`en ${JSON.stringify(english)} ≠ ${JSON.stringify(old(dutch, 'en'))}`);
  if (neu.translate(english, 'nl') !== dutch) why.push(`nl ${JSON.stringify(neu.translate(english, 'nl'))} ≠ ${JSON.stringify(dutch)}`);
  if (neu.translate(english, 'ar') !== old(dutch, 'ar')) why.push(`ar ${JSON.stringify(neu.translate(english, 'ar'))} ≠ ${JSON.stringify(old(dutch, 'ar'))}`);
  return why;
}

const PH = (i: number) => String.fromCharCode(0xe000 + i);
const PH_RE = /[\ue000-\ue0ff]/g;
// Sample values per type, [Dutch, English]: a day label or a day word reads differently per language.
type Gen = (j: number) => [string, string];
const same = (f: (j: number) => string): Gen => (j) => [f(j), f(j)];
const SAMPLES: Gen[] = [same((j) => String(73 + 11 * j)), same((j) => '€ ' + (47 + 11 * j)), same((j) => ['Zalando', 'Coolblue', 'Hema', 'Bever'][j]), same((j) => ['14:02', '09:41', '07:15', '22:30'][j]),
  (j) => [['24 sep', '11 okt', '3 mrt', '15 aug'][j], ['24 Sep', '11 Oct', '3 Mar', '15 Aug'][j]], (j) => [['gisteren', 'vandaag', 'gisteren', 'vandaag'][j], ['yesterday', 'today', 'yesterday', 'today'][j]]];
const CHECK: Gen[] = [same((j) => String(64 + 13 * j)), same((j) => '€ ' + (29 + 13 * j) + ',50'), same((j) => ['Gamma', 'Praxis', 'Kruidvat', 'Etos'][j]), same((j) => ['08:05', '17:45', '11:11', '06:30'][j]),
  (j) => [['2 jul', '30 nov', '9 mei', '17 feb'][j], ['2 Jul', '30 Nov', '9 May', '17 Feb'][j]], (j) => [['vandaag', 'gisteren', 'vandaag', 'gisteren'][j], ['today', 'yesterday', 'today', 'yesterday'][j]]];
const fill = (v: string, types: number[], gen: Gen[], side: 0 | 1) => v.replace(PH_RE, (ch) => { const j = ch.charCodeAt(0) - 0xe000; return gen[types[j]](j)[side]; });

type Result = { english: string } | { why: string[] };
export function englishOf(dutchTpl: string, n: number): Result {
  if (!n) { const e = old(dutchTpl, 'en'); const why = check(dutchTpl, e); return why.length ? { why } : { english: e }; }
  if (n > 4) return { why: ['more than 4 expressions'] };
  const combos: number[][] = []; const rec = (a: number[]) => { if (a.length === n) { combos.push(a); return; } for (let t = 0; t < SAMPLES.length; t++) rec([...a, t]); }; rec([]);
  const words = (s: string) => s.replace(PH_RE, ' ').split(/\s+/).filter(Boolean);
  const cands: { eT: string; score: number; why: string[] }[] = [];
  for (const types of combos) {
    const s = fill(dutchTpl, types, SAMPLES, 0); const e = old(s, 'en');
    let eT = e; let ok = true;
    for (let j = 0; j < n; j++) { const val = SAMPLES[types[j]](j)[1]; const k = eT.indexOf(val); if (k < 0 || eT.indexOf(val, k + 1) >= 0) { ok = false; break; } eT = eT.slice(0, k) + PH(j) + eT.slice(k + val.length); }
    if (!ok) continue;
    const why: string[] = [];
    const tries: [string, string][] = [[s, fill(eT, types, SAMPLES, 1)], [fill(dutchTpl, types, CHECK, 0), fill(eT, types, CHECK, 1)]];
    for (const p of ['1', '2', '5', '11']) { const g = SAMPLES.map((x, i) => (i === 0 ? () => [p, p] as [string, string] : x)); tries.push([fill(dutchTpl, types, g, 0), fill(eT, types, g, 1)]); }
    for (const [d, en] of tries) { const w = check(d, en); if (w.length) { why.push(`${JSON.stringify(d)}: ${w.join('; ')}`); break; } }
    const dw = words(dutchTpl);
    cands.push({ eT, score: words(eT).filter((w) => !dw.includes(w)).length, why });
  }
  const good = cands.filter((c) => !c.why.length).sort((a, b) => b.score - a.score);
  if (good.length) return { english: good[0].eT };
  return { why: cands.length ? cands[0].why : ['no sample typing reads differently in English'] };
}

const esc = (s: string) => s.replace(/\\/g, '\\\\').replace(/`/g, '\\`').replace(/\$\{/g, '\\${');
function run() {
  const write = process.argv.includes('--write');
  const only = process.argv.includes('--file') ? path.resolve(process.argv[process.argv.indexOf('--file') + 1]) : null;
  const walk = (d: string, o: string[] = []): string[] => { for (const e of fs.readdirSync(d, { withFileTypes: true })) { const p = path.join(d, e.name); if (e.isDirectory()) { if (!['node_modules', '__tests__'].includes(e.name)) walk(p, o); } else if (/\.tsx?$/.test(e.name) && !e.name.endsWith('.d.ts')) o.push(p); } return o; };
  const files = only ? [only] : [...walk(path.join(root, 'src')), ...walk(path.join(root, 'app'))];
  const rows: string[] = []; let conv = 0, left = 0;
  for (const f of files) {
    const src = fs.readFileSync(f, 'utf8');
    const sf = ts.createSourceFile(f, src, ts.ScriptTarget.Latest, true, f.endsWith('x') ? ts.ScriptKind.TSX : ts.ScriptKind.TS);
    const edits: { s: number; e: number; t: string }[] = [];
    const rel = path.relative(root, f);
    const v = (n: ts.Node) => {
      if (ts.isCallExpression(n) && ts.isIdentifier(n.expression) && n.expression.text === 'tr' && n.arguments.length) {
        const args: ts.Expression[] = [];
        const branches = (e: ts.Expression) => { if (ts.isConditionalExpression(e)) { branches(e.whenTrue); branches(e.whenFalse); } else if (ts.isParenthesizedExpression(e)) branches(e.expression); else args.push(e); };
        branches(n.arguments[0]);
        for (const a of args) one(a);
      }
      n.forEachChild(v);
    };
    const one = (a: ts.Expression) => {
      {
        const line = sf.getLineAndCharacterOfPosition(a.getStart()).line + 1;
        const note = (msg: string) => { rows.push(`| ${rel}:${line} | \`${a.getText().replace(/\|/g, '\\|').replace(/\s+/g, ' ').slice(0, 110)}\` | ${msg.replace(/\|/g, '\\|').slice(0, 300)} |`); left++; };
        if (ts.isStringLiteral(a) || ts.isNoSubstitutionTemplateLiteral(a)) {
          const r = englishOf(a.text, 0);
          if ('why' in r) note('NOT converted: ' + r.why.join('; '));
          else if (r.english !== a.text) {
            // an English text with two translations reaches the first by text: the other needs its id
            const id = neu.idOfEnglish(r.english);
            if (id && dict.nl[id] !== a.text) note(`English "${r.english}" has two translations: use t() with the id of "${a.text}"`);
            else { const q = a.getText()[0]; edits.push({ s: a.getStart(), e: a.getEnd(), t: q === '`' ? '`' + esc(r.english) + '`' : q + r.english.replace(/\\/g, '\\\\').split(q).join('\\' + q) + q }); conv++; }
          }
        } else if (ts.isTemplateExpression(a)) {
          const spans = a.templateSpans;
          if (spans.some((s) => /['"`][^'"`]*[A-Za-z][^'"`]*['"`]/.test(s.expression.getText()))) { note('NOT converted: an expression holds words'); }
          else {
            const tpl = a.head.text + spans.map((s, i) => PH(i) + s.literal.text).join('');
            const r = englishOf(tpl, spans.length);
            if ('why' in r) note('NOT converted: ' + r.why.join('; '));
            else if (r.english !== tpl) {
              const txt = '`' + r.english.split(/([\ue000-\ue0ff])/).map((p) => (/^[\ue000-\ue0ff]$/.test(p) ? '${' + spans[p.charCodeAt(0) - 0xe000].expression.getText() + '}' : esc(p))).join('') + '`';
              edits.push({ s: a.getStart(), e: a.getEnd(), t: txt }); conv++;
            }
          }
        } else note('dynamic argument');
      }
    };
    v(sf);
    if (write && edits.length) { let s = src; for (const e of edits.sort((x, y) => y.s - x.s)) s = s.slice(0, e.s) + e.t + s.slice(e.e); fs.writeFileSync(f, s); }
  }
  fs.writeFileSync(path.join(root, 'tools/english-first/tr-report.md'), ['# English first — tr() calls not converted automatically', '', `Converted: ${conv}. Listed: ${left}.`, '', '| Where | Argument | Why |', '|---|---|---|', ...rows].join('\n') + '\n');
  console.log(`${write ? 'converted' : 'would convert'} ${conv}; ${left} listed`);
}
if (process.argv[1] && import.meta.url.endsWith(path.basename(process.argv[1]))) run();
