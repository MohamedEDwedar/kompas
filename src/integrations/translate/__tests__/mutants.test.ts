import fs from 'node:fs';
import path from 'node:path';
import * as real from '../mask';

// TEMPORARY, not to stay: takes away one pattern of mask.ts at a time and looks whether any text of the tests notices.
const KINDS = ['tx_text', 'agenda_text', 'order_line', 'receipt_line'] as const;
const dir = path.join(__dirname, '..');
const src = fs.readFileSync(path.join(dir, 'mask.ts'), 'utf8');
const load = (code: string): typeof real => {
  const out = require('@babel/core').transformSync(code, { filename: path.join(dir, 'mask.ts'), cwd: path.join(__dirname, '../../../..'), babelrc: true, configFile: true, sourceMaps: false }).code;
  const m = { exports: {} as any };
  const req = (n: string) => (n === './words' ? require('../words') : n === '@/lib/iban' ? require('@/lib/iban') : n === '@/lib/pii' ? require('@/lib/pii') : n.startsWith('./') ? {} : require(n));
  new Function('require', 'module', 'exports', out)(req, m, m.exports);
  return m.exports;
};
const texts = [...new Set(['mask.test.ts', 'review.test.ts'].flatMap((f) => [...fs.readFileSync(path.join(__dirname, f), 'utf8').matchAll(/'((?:[^'\\\n]|\\.)+)'|"((?:[^"\\\n]|\\.)+)"/g)].map((m) => { try { return JSON.parse(`"${(m[1] ?? m[2]).replace(/\\'/g, "'").replace(/(^|[^\\])"/g, '$1\\"')}"`) as string; } catch { return ''; } })))].filter((s) => s.length > 3 && s.length < 200);
const outcome = (m: typeof real) => texts.flatMap((t) => KINDS.map((k) => m.prepare(k, t, []).source));

test('every pattern is noticed by some text', () => {
  const base = outcome(load(src));
  expect(texts.length).toBeGreaterThan(200);
  const names = [...src.matchAll(/^const ([A-Z_]+) = (?:new RegExp\(|\/)/gm)].map((m) => m[1]).filter((n) => !['INVISIBLE', 'WORD', 'NAME_WORD', 'LETTER_OR_DIGIT', 'TOUCHING', 'MIXED', 'LEAD', 'ARABIC_NAME'].includes(n));
  const dead: string[] = [];
  const count = (code: string) => { const now = outcome(load(code)); return now.filter((s, i) => s !== base[i]).length; };
  const seen: Record<string, number> = {};
  for (const n of names) {
    const flags = /, '([gi]*)'\);$|\/([gi]*);$/.exec(src.split('\n').find((l) => l.startsWith(`const ${n} = `))!);
    const g = (flags?.[1] ?? flags?.[2] ?? '').includes('g') ? 'g' : '';
    seen[n] = count(src.replace(new RegExp(`^const ${n} = .*$`, 'm'), () => `const ${n} = /(?!)/${g};`));
    if (!seen[n]) dead.push(n);
  }
  for (const n of ['PHONE_INTL', 'PHONE_NL']) { seen[n] = count(src.replace(`, ${n}`, '').replace(new RegExp(`SPELLED_MAIL(.*), ${n}`), 'SPELLED_MAIL$1')); if (!seen[n]) dead.push(n); }
  seen.ibanRegex = count(src.replace('for (const re of [ibanRegex(), ...VALUES', 'for (const re of [...VALUES')); if (!seen.ibanRegex) dead.push('ibanRegex');
  console.log('SEEN', JSON.stringify(seen));
  expect(dead).toEqual([]);
}, 120_000);

test('the slow texts notice a pattern that starts again at every hyphen', () => {
  const slow = load(src.replace(/^const START_WORD = .*$/m, 'const START_WORD = START;'));
  const clean = load(src);
  const quickest = (m: typeof real, piece: string, chars: number) => { const raw = piece.repeat(Math.ceil(chars / piece.length)); let ms = Infinity; for (let r = 0; r < 6; r++) { const t0 = performance.now(); for (let i = 0; i < 10; i++) for (const k of ['tx_text', 'order_line'] as const) m.prepare(k, raw, ['Lisa Jansen']); ms = Math.min(ms, performance.now() - t0); } return ms; };
  const growth = (m: typeof real, p: string) => { quickest(m, p, 500); return Math.round((quickest(m, p, 2000) / quickest(m, p, 500)) * 10) / 10; };
  const got = ['a-', "'-", "o'", 'a', 'A', '1', 'a@', 'a.', 'A. ', 'de ', 'Aa ', '1 ', 'klant', 'naam '].map((p) => [p, growth(clean, p), growth(slow, p)]);
  console.log('GROWTH', JSON.stringify(got));
  expect(got.every(([, c]) => (c as number) < 8) && got.slice(0, 3).every(([, , s]) => (s as number) > 8)).toBe(true);
}, 240_000);
