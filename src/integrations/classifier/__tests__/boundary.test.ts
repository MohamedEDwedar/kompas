import fs from 'node:fs';
import path from 'node:path';

// The classifier boundary (docs/classifier.md "The guard"): only src/integrations/classifier/providers/ knows a
// provider. Everywhere else in the app's code (src/, app/) — tests included:
//   1. no import of the old client (src/integrations/typesafe/), and no import of an adapter: outside the classifier
//      layer nothing under providers/ is imported at all; the layer itself reaches the adapters only through
//      providers/index.ts (the registry), providers/types.ts (the interface) and providers/fakes.ts (test support);
//   2. none of the provider's wire words: its host, its endpoint name, its yes/no primitive;
//   3. no wire question objects (the `instructions` / `criteria` keys).
// The words are spelled in pieces here so this file does not trip its own check.

const ROOT = path.resolve(__dirname, '../../../..');
const PROVIDERS = path.join(ROOT, 'src/integrations/classifier/providers') + path.sep;
const LAYER = path.join(ROOT, 'src/integrations/classifier') + path.sep;

const WIRE_WORDS = ['api.' + 'typesafe.ai', 'system' + 'one', 'no' + 'ul'];
const WIRE_KEYS = new RegExp(`(?:\\b|['"])(${['instruc' + 'tions', 'crite' + 'ria'].join('|')})['"]?\\s*:`);
const OLD_CLIENT = new RegExp(`integrations/${'type' + 'safe'}(/|['"])`);
const SPECIFIER = /(?:\bfrom\s+|\bimport\s*\(\s*|\brequire\s*\(\s*|\bjest\.(?:mock|requireActual|doMock)\s*\(\s*|^\s*import\s+)(['"])([^'"]+)\1/gm;
const LAYER_ENTRY = new Set(['index', 'types', 'fakes']);

function walk(dir: string, acc: string[] = []): string[] {
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    const p = path.join(dir, e.name);
    if (e.isDirectory()) {
      if (!['node_modules', '.expo', 'dist'].includes(e.name)) walk(p, acc);
    } else if (/\.(tsx?|jsx?|mjs|json)$/.test(e.name)) acc.push(p);
  }
  return acc;
}

/** Where an import specifier points, when it points into the repo (the `@/` alias or a relative path). */
function target(from: string, spec: string): string | null {
  if (spec.startsWith('@/')) return path.join(ROOT, 'src', spec.slice(2));
  if (spec.startsWith('.')) return path.resolve(path.dirname(from), spec);
  return null;
}

/** Every boundary problem in one file's source. */
export function problems(file: string, src: string): string[] {
  const out: string[] = [];
  const lower = src.toLowerCase();
  for (const w of WIRE_WORDS) if (lower.includes(w)) out.push(`contains "${w}"`);
  if (WIRE_KEYS.test(src)) out.push('builds a wire question object (instructions / criteria)');
  for (const m of src.matchAll(SPECIFIER)) {
    const spec = m[2];
    if (OLD_CLIENT.test(`${spec}'`)) out.push(`imports the old client path ${spec}`);
    const to = target(file, spec);
    if (!to || !(to + path.sep).startsWith(PROVIDERS) && !to.startsWith(PROVIDERS)) continue;
    const rest = path.relative(PROVIDERS, to).replace(/\.(tsx?|js)$/, '') || 'index';
    const layerEntry = file.startsWith(LAYER) && LAYER_ENTRY.has(rest);
    if (!layerEntry) out.push(`imports the provider module ${spec}`);
  }
  return out;
}

const files = [...walk(path.join(ROOT, 'src')), ...(fs.existsSync(path.join(ROOT, 'app')) ? walk(path.join(ROOT, 'app')) : [])].filter((f) => !f.startsWith(PROVIDERS));

test('the guard sees the app: every source file outside providers/ is scanned', () => {
  expect(files.length).toBeGreaterThan(300);
  expect(files.some((f) => f.endsWith(path.join('classifier', 'index.ts')))).toBe(true);
  expect(files.some((f) => f.startsWith(PROVIDERS))).toBe(false);
});

test('no file outside src/integrations/classifier/providers/ knows the provider', () => {
  const found = files.flatMap((f) => problems(f, fs.readFileSync(f, 'utf8')).map((p) => `${path.relative(ROOT, f)}: ${p}`));
  expect(found).toEqual([]);
});

test('src/integrations/typesafe/ is gone', () => {
  expect(fs.existsSync(path.join(ROOT, 'src/integrations', 'type' + 'safe'))).toBe(false);
});

describe('the guard catches each kind of leak', () => {
  const at = (rel: string) => path.join(ROOT, rel);
  const callSite = at('src/integrations/mail/example.ts');
  const layer = at('src/integrations/classifier/example.ts');

  test('an adapter import, from anywhere outside providers/ (the layer uses only index, types and fakes)', () => {
    expect(problems(callSite, "import { jev } from '@/integrations/classifier/providers/" + "jev';")).toEqual(['imports the provider module @/integrations/classifier/providers/jev']);
    expect(problems(callSite, "import { PROVIDERS } from '@/integrations/classifier/providers';")).toHaveLength(1);
    expect(problems(callSite, "jest.mock('../classifier/providers/jev', () => ({}));")).toHaveLength(1);
    expect(problems(layer, "import { jev } from './providers/jev';")).toHaveLength(1);
    expect(problems(layer, "import { PROVIDERS } from './providers';\nimport type { ClassifierProvider } from './providers/types';")).toEqual([]);
    expect(problems(callSite, "import { classify } from '@/integrations/classifier';")).toEqual([]);
  });

  test('the old client path', () => {
    expect(problems(callSite, `import { x } from '@/integrations/${'type' + 'safe'}/client';`)).toContain(`imports the old client path @/integrations/${'type' + 'safe'}/client`);
  });

  test('the wire words, in code or comments, in any case', () => {
    for (const w of WIRE_WORDS) expect(problems(callSite, `// see ${w.toUpperCase()}`)).toEqual([`contains "${w}"`]);
  });

  test('a wire question object', () => {
    expect(problems(callSite, `const q = { type: 'choice', ${'instruc' + 'tions'}: 'p', ${'crite' + 'ria'}: {} };`)).toEqual(['builds a wire question object (instructions / criteria)']);
    expect(problems(callSite, `const q = { "${'crite' + 'ria'}": [] };`)).toHaveLength(1);
    expect(problems(callSite, "const q = { kind: 'choice', prompt: 'p', options: {} }; // the criteria of a good test")).toEqual([]);
  });
});
