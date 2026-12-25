import fs from 'node:fs';
import path from 'node:path';
import type * as Mask from '../mask';

// TEMPORARY, not to stay: takes away one rule of the masking at a time and looks whether any text of the tests notices.
const dir = path.join(__dirname, '..');
const FILES = ['mask', 'bank', 'line', 'places', 'text'] as const;
type File = (typeof FILES)[number];
const src = Object.fromEntries(FILES.map((f) => [f, fs.readFileSync(path.join(dir, `${f}.ts`), 'utf8')])) as Record<File, string>;
const compile = (f: File, code: string): string => require('@babel/core').transformSync(code, { filename: path.join(dir, `${f}.ts`), cwd: path.join(__dirname, '../../../..'), babelrc: true, configFile: true, sourceMaps: false }).code;
const plain = Object.fromEntries(FILES.map((f) => [f, compile(f, src[f])])) as Record<File, string>;
function load(changed: Partial<Record<File, string>> = {}): typeof Mask {
  const done: Record<string, any> = {};
  const get = (n: string): any => {
    const f = n.replace('./', '') as File;
    if (n.startsWith('./') && FILES.includes(f)) {
      if (!done[f]) { const m = { exports: {} as any }; done[f] = m.exports; new Function('require', 'module', 'exports', changed[f] === undefined ? plain[f] : compile(f, changed[f]!))(get, m, m.exports); done[f] = m.exports; }
      return done[f];
    }
    if (n === './words') return require('../words');
    if (n === '@/lib/iban') return require('@/lib/iban');
    if (n === '@/lib/pii') return require('@/lib/pii');
    return n.startsWith('./') ? {} : require(n);
  };
  return get('./mask');
}
const texts = [...new Set(['mask.test.ts', 'review.test.ts', 'review2.test.ts'].flatMap((f) => [...fs.readFileSync(path.join(__dirname, f), 'utf8').matchAll(/'((?:[^'\\\n]|\\.)+)'|"((?:[^"\\\n]|\\.)+)"/g)].map((m) => { try { return JSON.parse(`"${(m[1] ?? m[2]).replace(/\\'/g, "'").replace(/(^|[^\\])"/g, '$1\\"')}"`) as string; } catch { return ''; } })))].filter((s) => s.length > 3 && s.length < 200 && !s.includes('⟦'));
type Kind = 'tx_text' | 'agenda_text' | 'order_line' | 'receipt_line';
const outcome = (m: typeof Mask, kinds: readonly Kind[]) => texts.flatMap((t) => kinds.map((k) => { const p = m.prepare(k, t, []); return `${p.source}|${p.listed}`; }));
const LINES: Kind[] = ['order_line', 'receipt_line'];
const ALL: Kind[] = ['tx_text', 'agenda_text', 'order_line', 'receipt_line'];

const never = (code: string, name: string) => {
  const l = code.split('\n').find((x) => new RegExp(`^(?:export )?const ${name} = `).test(x))!;
  const flags = /, '([gimy]*)'\);$|\/([gimy]*);$/.exec(l);
  return code.replace(l, () => `${/^export/.exec(l) ? 'export ' : ''}const ${name} = /(?!)/${flags?.[1] ?? flags?.[2] ?? ''};`);
};
const constants = (code: string) => [...code.matchAll(/^(?:export )?const ([A-Z_]+) = (?:new RegExp\(|\/)/gm)].map((m) => m[1]).filter((n) => !['WORD', 'INVISIBLE', 'NAME_WORD', 'LETTER_OR_DIGIT', 'TOUCHING', 'MIXED', 'LEAD', 'ARABIC_NAME', 'PLACEHOLDER', 'LABEL'].includes(n));

test('every rule is noticed by some text', () => {
  const mutants: { name: string; file: File; code: string; kinds: Kind[] }[] = [];
  for (const f of ['mask', 'line', 'bank', 'places'] as const) for (const n of constants(src[f])) mutants.push({ name: `${f}.${n}`, file: f, code: never(src[f], n), kinds: f === 'line' && n !== 'ARABIC_TITLE' ? LINES : f === 'bank' ? ['tx_text'] : ALL });
  // each word of the labels on a line, and each pattern of a list
  const label = /const LABEL = [\s\S]*?\n\)\}\)/.exec(src.line)![0];
  for (const m of label.matchAll(/'((?:[^'\\]|\\.)+)'/g)) mutants.push({ name: `LABEL ${m[1]}`, file: 'line', code: src.line.replace(label, () => label.replace(m[0], () => "'(?!x)x'")), kinds: LINES });
  for (const list of ['VAN', 'ABROAD']) for (let i = 0; i < 3; i++) mutants.push({ name: `${list}[${i}]`, file: 'line', code: src.line.replace(`...${list}`, `...${list}.filter((_r, i) => i !== ${i})`), kinds: LINES });
  const edit = (name: string, file: File, from: string, to: string, kinds: Kind[]) => { if (!src[file].includes(from)) throw new Error(`gone: ${name}`); mutants.push({ name, file, code: src[file].replace(from, () => to), kinds }); };
  edit('flight', 'line', 'if (FLIGHT.test(t) && SLASH.test(t)) return true;', '', LINES);
  edit('role in a small line', 'line', '(small && here(', '(false && here(', LINES);
  edit('postcode', 'line', 'postcodes(t, listed).some(', '([] as any[]).some(', LINES);
  edit('postcodes', 'mask', "postcodes(t, kind === 'tx_text' ? inBankLists : listed)", '([] as any[])', ['tx_text', 'agenda_text']);
  for (const s of ['STREET, ', 'STREET_APART, ', 'STREET_ALONE, ', 'LANE_OF, ', 'ENGLISH_STREET, ', ', ARABIC_STREET']) edit(`street ${s}`, 'line', 'return [STREET, STREET_APART, STREET_ALONE, LANE_OF, ENGLISH_STREET, ARABIC_STREET].some', `return [STREET, STREET_APART, STREET_ALONE, LANE_OF, ENGLISH_STREET, ARABIC_STREET].filter((r) => r !== ${s.replace(/[, ]/g, '')}).some`, LINES);
  edit('word of no list', 'bank', "inBankLists(w.low) ? null : 'unknown'", "true ? null : 'unknown'", ['tx_text']);
  edit('behind a title', 'bank', '|| TITLES.has(w.low))', '|| false)', ['tx_text']);
  edit('behind a letter', 'bank', 'if (i === last || !(letter ||', 'if (i === last || !(false ||', ['tx_text']);
  edit('behind t.n.v.', 'bank', 'titles.has(w.from) ||', 'false ||', ['tx_text']);
  edit('over van and de', 'bank', 'while (j < last && PARTICLES', 'while (false && PARTICLES', ['tx_text']);
  edit('mevr. Le', 'bank', "why[j] = 'said'; return; }", 'return; }', ['tx_text']);
  edit('dhr en mevr', 'bank', 'if (JOINERS.has(low) || (!letter && TITLES.has(low) && !ALSO_SURNAMES.has(low))) return;', '', ['tx_text']);
  edit('an initial', 'bank', "if (letter) why[i] = 'said';", '', ['tx_text']);
  edit('touches', 'bank', "ALSO_SURNAMES.has(words[i].low) && near(i)", 'false', ['tx_text']);
  edit('field before the account', 'mask', "if (kind === 'tx_text') for (const m of t.matchAll(ibanRegex()))", "if (false) for (const m of t.matchAll(ibanRegex()))", ['tx_text']);
  edit('bridged', 'mask', "=== ' ') last[1] = to;", "=== 'no') last[1] = to;", ALL);
  edit('Arabic behind a Latin title', 'mask', 'else if (arabicName && isArabic', 'else if (false && arabicName && isArabic', ['agenda_text']);

  expect(texts.length).toBeGreaterThan(400);
  const base = new Map<string, string[]>();
  const of = (kinds: Kind[]) => { const k = kinds.join(); if (!base.has(k)) base.set(k, outcome(load(), kinds)); return base.get(k)!; };
  const seen: Record<string, number> = {};
  for (const m of mutants) { const was = of(m.kinds); const now = outcome(load({ [m.file]: m.code }), m.kinds); seen[m.name] = now.filter((s, i) => s !== was[i]).length; }
  console.log('SEEN', JSON.stringify(seen));
  expect(Object.keys(seen).filter((k) => !seen[k])).toEqual([]);
}, 600_000);
