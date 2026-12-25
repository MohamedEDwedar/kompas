import fs from 'node:fs';
import path from 'node:path';

// AGENTS.md §6 for translation: only translate/providers/ knows the vendor's address and wire. And, because what is sent
// there cannot be called back: a text goes to the vendor from two files only, the flow (which masks and checks every text)
// and keys.ts (the constant text of "Test translation"). The words are spelled in pieces, so this file passes its own check.
const ROOT = path.join(__dirname, '..', '..', '..', '..');
const MODULE = path.join(ROOT, 'src', 'integrations', 'translate') + path.sep;
const PROVIDERS = path.join(MODULE, 'providers') + path.sep;
const SENDERS = ['flow.ts', 'keys.ts'].map((f) => MODULE + f);
const REGISTRY = path.join(MODULE, 'registry.ts');

const WIRE: [RegExp, string][] = [
  [new RegExp('translation' + '\\.googleapis'), "the vendor's address"],
  [new RegExp('detectedSource' + 'Language'), 'a wire field'],
  [new RegExp('translated' + 'Text'), 'a wire field'],
  [new RegExp('x-goog' + '-api-key'), "the vendor's key header"],
];
const SPECIFIER = /(?:\bfrom\s+|\bimport\s*\(\s*|\brequire\s*\(\s*|\bjest\.(?:mock|requireActual|doMock)\s*\(\s*|^\s*import\s+)['"]([^'"]+)['"]/gm;
export const ALLOWLIST: string[] = [];

function sources(dir: string, out: string[] = []): string[] {
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    if (e.name === 'node_modules' || e.name.startsWith('.')) continue;
    const p = path.join(dir, e.name);
    if (e.isDirectory()) sources(p, out);
    else if (/\.(ts|tsx|js|mjs)$/.test(e.name)) out.push(p);
  }
  return out;
}

/** The violations in one file's text; `file` is its absolute path. */
export function violations(file: string, text: string): string[] {
  if (file.startsWith(PROVIDERS)) return [];
  const out: string[] = [];
  for (const [re, what] of WIRE) if (re.test(text)) out.push(`uses ${what}`);
  for (const m of text.matchAll(SPECIFIER)) {
    const to = m[1].startsWith('.') ? path.resolve(path.dirname(file), m[1]) : m[1].startsWith('@/') ? path.join(ROOT, 'src', m[1].slice(2)) : '';
    if (to.startsWith(PROVIDERS) && file !== REGISTRY) out.push(`imports an adapter (${m[1]})`);
    if (to === REGISTRY.replace(/\.ts$/, '') && !SENDERS.includes(file) && file !== `${MODULE}index.ts`) out.push(`reaches the vendor past the flow (${m[1]})`);
  }
  if (/\bengine\(\)/.test(text) && file.startsWith(MODULE) && !SENDERS.includes(file) && file !== REGISTRY) out.push('asks the vendor itself');
  return out;
}

test('only providers/ speaks the wire, and only the flow and the key test send a text', () => {
  const files = [...sources(path.join(ROOT, 'src')), ...sources(path.join(ROOT, 'app'))];
  expect(files.length).toBeGreaterThan(300);
  const found = files.flatMap((f) => (f === __filename || ALLOWLIST.includes(f) ? [] : violations(f, fs.readFileSync(f, 'utf8')).map((v) => `${path.relative(ROOT, f)}: ${v}`)));
  expect(found).toEqual([]);
});

test('the module does not hand out the vendor', () => {
  expect(Object.keys(require('../index'))).not.toContain('engine');
});

test('the guard catches what it guards against', () => {
  const feature = path.join(ROOT, 'src', 'hooks', 'useX.ts');
  expect(violations(feature, "fetch('https://translation" + ".googleapis.com/language')")).toEqual(["uses the vendor's address"]);
  expect(violations(feature, 'const t = r.translated' + 'Text;')).toEqual(['uses a wire field']);
  expect(violations(feature, "import { google } from '@/integrations/translate/providers/google';")).toEqual(['imports an adapter (@/integrations/translate/providers/google)']);
  expect(violations(feature, "import { engine } from '@/integrations/translate/registry';")).toEqual(['reaches the vendor past the flow (@/integrations/translate/registry)']);
  expect(violations(`${MODULE}polish.ts`, "import { engine } from './registry';\nawait engine().translate([], 'en', key);")).toEqual(['reaches the vendor past the flow (./registry)', 'asks the vendor itself']);
  expect(violations(`${MODULE}flow.ts`, "import { engine } from './registry';\nawait engine().translate([], 'en', key);")).toEqual([]);
  expect(violations(feature, "import { usableKey } from '@/integrations/translate';")).toEqual([]);
});
