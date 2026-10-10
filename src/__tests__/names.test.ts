import fs from 'node:fs';
import path from 'node:path';
import { banHits, uiLiterals } from '../test-utils/banHits';

// No sentence or label the app can show reads a word the names table retired, in any language. Scanned in every non-test file of
// src and app: (a) the sentence builders, every literal; (b) every literal inside a tr / named / verbatim argument; (c) the values of
// the UI fields (label, sub, title, meta, text, hint, value, placeholder, accessibilityLabel). Dictionary ids are checked by idLiterals.
const root = path.resolve(__dirname, '../..');
const BUILDERS = ['src/i18n/compose.ts', 'src/services/alerts/copy.ts', 'src/data/demo/alertCopy.ts'];

function sources(dir: string, out: string[] = []): string[] {
  for (const e of fs.readdirSync(path.join(root, dir), { withFileTypes: true })) {
    const rel = `${dir}/${e.name}`;
    if (e.isDirectory()) { if (!['__tests__', '__fixtures__', 'node_modules'].includes(e.name)) sources(rel, out); }
    else if (/\.tsx?$/.test(e.name) && !/\.test\.tsx?$/.test(e.name)) out.push(rel);
  }
  return out;
}

// Not text a person reads: a dictionary id or an internal key (lower-case slug, checked by idLiterals), JSON data, a log line.
const readable = (text: string, builder: boolean) =>
  builder ? /\s/.test(text) : !/^[a-z0-9._-]+$/.test(text) && !/^[[{]/.test(text) && !/^\d\d:\d\d:\d\d /.test(text);

const hitsOf = (text: string) => (['en', 'nl', 'ar'] as const).flatMap((lang) => banHits(text, lang).map((h) => `${lang} [${h.id}] "${text.slice(0, 70)}" -> ${h.hint}`));

test('no retired word in a sentence builder, a tr/named/verbatim argument or a UI field', () => {
  const files = [...sources('src'), ...(fs.existsSync(path.join(root, 'app')) ? sources('app') : [])];
  const hits: string[] = [];
  for (const f of files) {
    const text = fs.readFileSync(path.join(root, f), 'utf8');
    for (const l of uiLiterals(text, f, BUILDERS.includes(f))) if (readable(l.text, BUILDERS.includes(f))) for (const h of hitsOf(l.text)) hits.push(`${f}:${l.line} ${h}`);
  }
  expect(hits).toEqual([]);
}, 120000);

test('the scan sees a planted literal in each place it looks', () => {
  const planted = [
    "export const a = tr(`Pay later · due ${d}`, lang);",
    "export const b = { label: 'Stores' };",
    "export const c = <Row title=\"Purchases\" />;",
    "export const d = verbatim(cond ? 'Chat only' : 'x', v, lang);",
  ].join('\n');
  const found = uiLiterals(planted, 'planted.tsx').filter((l) => hitsOf(l.text).length > 0);
  expect(found.length).toBe(4);
  expect(uiLiterals("export const e = log('purchase.add failed'); export const f = { key: 'Stores' };", 'planted.ts')).toEqual([]);
  expect(uiLiterals("const g = 'Stores of the day';", 'planted.ts', true).flatMap((l) => hitsOf(l.text)).length).toBeGreaterThan(0);
});
