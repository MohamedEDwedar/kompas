// Review M3: gen-strings --check exempted any string whose present entries read as the English — so a string with no Dutch
// and no Arabic at all, or with one entry copied from the English, passed as a "brand". Now a missing entry fails unless
// the English is on the prototype's explicit BRANDS list (prototype/parts/9-i18n.html).
import { execFileSync } from 'node:child_process';
import path from 'node:path';
import { readFileSync } from 'node:fs';
import strings from '../../../design/strings.json';

const root = path.resolve(__dirname, '../../..');
// The rule runs in Node, as the tool does; the strings go in on stdin.
const check = (s: unknown, brands: unknown): string[] =>
  JSON.parse(execFileSync(process.execPath, ['--input-type=module', '-e', `
    import { missingTranslations } from './tools/design-sync/missing.mjs';
    let raw = ''; process.stdin.on('data', (c) => { raw += c; });
    process.stdin.on('end', () => { const i = JSON.parse(raw); process.stdout.write(JSON.stringify(missingTranslations(i.s, i.brands))); });
  `], { cwd: root, encoding: 'utf8', input: JSON.stringify({ s, brands }) }));

test('a string missing an entry fails unless it is a listed brand whose entries read as the English', () => {
  const s = {
    complete: { en: 'Save', nl: 'Opslaan', ar: 'حفظ' },
    'same-everywhere': { en: 'Klarna', nl: 'Klarna', ar: 'Klarna' },
    'no-entries': { en: 'New text', nl: null, ar: null },
    'copied-dutch': { en: 'Brand-like text', nl: 'Brand-like text', ar: null },
    'listed-brand': { en: 'Bakkerij Van Dijk', nl: 'Bakkerij Van Dijk', ar: null },
    'listed-but-translated': { en: 'Jumbo', nl: 'Jumbo NL', ar: null },
  };
  expect(check(s, ['Bakkerij Van Dijk', 'Jumbo']).sort()).toEqual(['copied-dutch', 'listed-but-translated', 'no-entries']);
});

test('the prototype lists its brands, and every string today is complete or a listed brand', () => {
  const src = strings as unknown as { strings: Record<string, unknown>; brands?: string[] };
  expect(Array.isArray(src.brands)).toBe(true);
  expect(check(src.strings, src.brands)).toEqual([]);
});

test('gen-strings --check uses that rule', () => {
  const gen = readFileSync(path.join(root, 'tools/design-sync/gen-strings.mjs'), 'utf8');
  expect(gen).toMatch(/missingTranslations\(src\.strings, src\.brands/);
  expect(() => execFileSync(process.execPath, ['tools/design-sync/gen-strings.mjs', '--check'], { cwd: root, stdio: 'pipe' })).not.toThrow();
});
