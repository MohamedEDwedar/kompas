import fs from 'node:fs';
import path from 'node:path';

// AGENTS.md §6 for translation: only translate/providers/ knows the vendor's address and wire. And, because what is sent
// cannot be called back: a text goes out through one file, gate.ts, whichever of the three receivers it is for (Google, the
// classifier, the owner's model). gate.ts masks and checks again. Only the flow, inside the module, may use it. The words
// are spelled in pieces, so this file passes its own check.
const ROOT = path.join(__dirname, '..', '..', '..', '..');
const MODULE = path.join(ROOT, 'src', 'integrations', 'translate') + path.sep;
const PROVIDERS = path.join(MODULE, 'providers') + path.sep;
const TESTS = path.join(MODULE, '__tests__') + path.sep;
const at = (f: string) => MODULE + f;

const WIRE: [RegExp, string][] = [
  [new RegExp('translation' + '\\.googleapis'), "the vendor's address"],
  [new RegExp('detectedSource' + 'Language'), 'a wire field'],
  [new RegExp('translated' + 'Text'), 'a wire field'],
  [new RegExp('x-goog' + '-api-key'), "the vendor's key header"],
];
/** Who may import the files that send, or that lead to one that sends. The tests of the module may import all of them. */
const MAY_IMPORT: Record<string, string[]> = {
  registry: ['gate.ts', 'index.ts'], // index.ts hands on registerEngine only
  polish: ['gate.ts'],
  meaning: ['gate.ts'],
  gate: ['flow.ts', 'index.ts'], // index.ts hands on testKey only
};
/** The names of what sends, called by nobody else. */
const CALLS = /\b(?:engine\(\)|polish\(|checkMeaning\()/;
/** The question and the prompt of the two others: they are built inside the module only. */
const PARTS = /['"](?:@\/integrations|\.\.?(?:\/\.\.)*)\/(?:ai\/translateQuestions|llm\/prompts\/translate)['"]/;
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
  if (file.startsWith(TESTS)) return out;
  for (const m of text.matchAll(SPECIFIER)) {
    const to = m[1].startsWith('.') ? path.resolve(path.dirname(file), m[1]) : m[1].startsWith('@/') ? path.join(ROOT, 'src', m[1].slice(2)) : '';
    if (to.startsWith(PROVIDERS) && file !== at('registry.ts')) out.push(`imports an adapter (${m[1]})`);
    for (const [name, who] of Object.entries(MAY_IMPORT)) if (to === at(name) && !who.some((f) => file === at(f))) out.push(`goes past the gate (${m[1]})`);
  }
  if (PARTS.test(text) && !['meaning.ts', 'polish.ts'].some((f) => file === at(f))) out.push('builds the request itself');
  if (file.startsWith(MODULE) && ![at('gate.ts'), at('registry.ts'), at('polish.ts'), at('meaning.ts')].includes(file) && CALLS.test(text)) out.push('sends past the gate');
  return out;
}

test('only providers/ speaks the wire, and only gate.ts sends', () => {
  const files = [...sources(path.join(ROOT, 'src')), ...sources(path.join(ROOT, 'app'))];
  expect(files.length).toBeGreaterThan(300);
  const found = files.flatMap((f) => (f === __filename || ALLOWLIST.includes(f) ? [] : violations(f, fs.readFileSync(f, 'utf8')).map((v) => `${path.relative(ROOT, f)}: ${v}`)));
  expect(found).toEqual([]);
});

test('the module hands out nothing that sends a text', () => {
  const names = Object.keys(require('../index'));
  for (const name of ['engine', 'send', 'polish', 'checkMeaning']) expect(names).not.toContain(name);
  expect(names).toEqual(expect.arrayContaining(['prepare', 'leaks', 'restore', 'testKey', 'usableKey', 'incomingMode']));
});

test('the guard catches what it guards against', () => {
  const feature = path.join(ROOT, 'src', 'hooks', 'useX.ts');
  expect(violations(feature, "fetch('https://translation" + ".googleapis.com/language')")).toEqual(["uses the vendor's address"]);
  expect(violations(feature, 'const t = r.translated' + 'Text;')).toEqual(['uses a wire field']);
  expect(violations(feature, "import { google } from '@/integrations/translate/providers/google';")).toEqual(['imports an adapter (@/integrations/translate/providers/google)']);
  for (const name of ['registry', 'polish', 'meaning', 'gate']) expect(violations(feature, `import { x } from '@/integrations/translate/${name}';`)).toEqual([`goes past the gate (@/integrations/translate/${name})`]);
  expect(violations(feature, "import { buildTranslateMessages } from '@/integrations/llm/prompts/translate';")).toEqual(['builds the request itself']);
  expect(violations(at('flow.ts'), "import { polish } from './polish';\nawait polish(db, 'en', []);")).toEqual(['goes past the gate (./polish)', 'sends past the gate']);
  expect(violations(at('keys.ts'), "import { engine } from './registry';\nawait engine().translate([], 'en', key);")).toEqual(['goes past the gate (./registry)', 'sends past the gate']);
  expect(violations(at('flow.ts'), "import { send } from './gate';\nawait send(db, 'google', [], o);")).toEqual([]);
  expect(violations(feature, "import { usableKey } from '@/integrations/translate';")).toEqual([]);
});
