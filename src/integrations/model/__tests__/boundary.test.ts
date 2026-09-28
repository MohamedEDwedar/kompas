import fs from 'node:fs';
import path from 'node:path';

// The model layer's boundary (docs/model.md): only src/integrations/model/providers/ knows a provider's wire format.
// Every other source file (app code, tests and tools/) talks to the model through the neutral layer. This fails when
// a file outside providers/ uses a provider wire term, imports an adapter directly, or imports a pre-layer module.

const ROOT = path.join(__dirname, '..', '..', '..', '..');
const PROVIDERS = path.join(ROOT, 'src', 'integrations', 'model', 'providers') + path.sep;
const SELF = __filename;

/** The OpenAI-compatible wire vocabulary (split so this file does not match itself). */
const WIRE: [RegExp, string][] = [
  [new RegExp('chat' + '/completions'), 'the chat completions endpoint'],
  [new RegExp('image' + '_url'), 'the image_url part'],
  [new RegExp('tool' + '_calls'), 'the tool_calls field'],
  [new RegExp('response' + '_format'), 'response_format'],
  [new RegExp(`\\bfunction['"]?\\s*:\\s*(\\{|\\w+\\s*[,}])`), 'the function: tool wire shape'],
  [new RegExp(`type\\s*:\\s*['"]` + 'function' + `['"]`), "the type: 'function' tool wire shape"],
];

/** Module specifiers in import/export/require/jest.mock. */
const SPECIFIER = /(?:\bfrom\s+|\bimport\s*\(\s*|\brequire\s*\(\s*|\bjest\.(?:mock|requireActual|doMock)\s*\(\s*|^\s*import\s+)['"]([^'"]+)['"]/gm;
/** Modules the layer replaced: importing one means a caller bypasses the layer. */
const REMOVED = [/(^|\/)llm\/openaiCompatible$/, /(^|\/)llm\/providers$/, /(^|\/)llm\/types$/, /(^|\/)llm\/settings$/];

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
  if (file.startsWith(PROVIDERS) || file === SELF) return [];
  const out: string[] = [];
  for (const [re, what] of WIRE) if (re.test(text)) out.push(`uses ${what}`);
  for (const m of text.matchAll(SPECIFIER)) {
    const spec = m[1];
    const resolved = spec.startsWith('.') ? path.resolve(path.dirname(file), spec).split(path.sep).join('/') : spec;
    if (/model\/providers\/(?!types$|registry$)[^/]+$/.test(resolved) || /(^|\/)providers\/openaiCompatible$/.test(resolved)) out.push(`imports an adapter directly (${spec})`);
    else if (REMOVED.some((r) => r.test(resolved)) || (/(^|\/)llm\/openaiCompatible$/.test(resolved))) out.push(`imports a pre-layer module (${spec})`);
  }
  return out;
}

test('no file outside model/providers/ speaks a provider wire format or bypasses the layer', () => {
  const files = [...sources(path.join(ROOT, 'src')), ...sources(path.join(ROOT, 'tools')), ...sources(path.join(ROOT, 'app'))];
  expect(files.length).toBeGreaterThan(100);
  const found = files.flatMap((f) => violations(f, fs.readFileSync(f, 'utf8')).map((v) => `${path.relative(ROOT, f)}: ${v}`));
  expect(found).toEqual([]);
});

test('the guard catches what it guards against', () => {
  const outside = path.join(ROOT, 'src', 'integrations', 'mail', 'x.ts');
  const inLlm = path.join(ROOT, 'src', 'integrations', 'llm', 'x.ts');
  expect(violations(outside, "await fetch(`${base}/chat" + "/completions`)")).toEqual(['uses the chat completions endpoint']);
  expect(violations(outside, "const p = { type: 'image" + "_url', image" + "_url: { url } };")).toEqual(['uses the image_url part']);
  expect(violations(outside, 'if (msg.tool' + '_calls) {}')).toEqual(['uses the tool_calls field']);
  expect(violations(outside, 'body.response' + '_format = x;')).toEqual(['uses response_format']);
  expect(violations(outside, "tools.map((s) => ({ type: 'func" + "tion', func" + 'tion: s }))')).toEqual(['uses the function: tool wire shape', "uses the type: 'function' tool wire shape"]);
  expect(violations(outside, "import { openaiCompatible } from '@/integrations/model/providers/openai" + "Compatible';")).toEqual(['imports an adapter directly (@/integrations/model/providers/openaiCompatible)']);
  expect(violations(path.join(ROOT, 'src', 'integrations', 'model', 'index.ts'), "import { x } from './providers/openai" + "Compatible';")).toEqual(['imports an adapter directly (./providers/openaiCompatible)']);
  expect(violations(inLlm, "import { complete } from './openai" + "Compatible';")).toEqual(['imports a pre-layer module (./openaiCompatible)']);
  expect(violations(outside, "jest.mock('@/integrations/llm/sett" + "ings', () => ({}));")).toEqual(['imports a pre-layer module (@/integrations/llm/settings)']);
  // The neutral layer, its registry and its provider interface are fine to import; so is anything inside providers/.
  expect(violations(outside, "import { generate } from '@/integrations/model';\nimport type { ModelProvider } from '@/integrations/model/providers/types';")).toEqual([]);
  expect(violations(path.join(PROVIDERS, 'openaiCompatible.ts'), 'body.response' + '_format = x;')).toEqual([]);
});
