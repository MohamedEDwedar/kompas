import fs from 'node:fs';
import path from 'node:path';

// AGENTS.md §6 for the receipt sources: only src/integrations/receipts/providers/ knows a store. Feature code reads
// the registry (descriptors()), never an adapter, a store host or a store id literal.
const ROOT = path.join(__dirname, '..', '..', '..', '..');
// Ruling R2: store hosts and ids are allowed in ANY src/integrations/*/providers/ folder.
const PROVIDERS_DIR = /[\\/]src[\\/]integrations[\\/][^\\/]+[\\/]providers[\\/]/;
const RECEIPTS = path.join(ROOT, 'src', 'integrations', 'receipts') + path.sep;
const REGISTRY = ['registry.ts', 'descriptors.ts', 'hosts.ts'].map((f) => RECEIPTS + f);
const EXEMPT = [path.join(ROOT, 'src', 'data', 'demo') + path.sep, path.join(ROOT, 'src', 'test-utils') + path.sep, __filename];
const HOSTS = /lidl\.com|lidlplus\.com|\bah\.nl\b|jumbo\.com/;
const ID_LITERAL = /(===?|!==?|case)\s*'(lidl|ah|jumbo)'|'(lidl|ah|jumbo)'\s*\||\|\s*'(lidl|ah|jumbo)'|\bid:\s*'(lidl|ah|jumbo)'|\b(lidl|ah|jumbo):\s*(await|\{|null|storeState)|\(\s*'(lidl|ah|jumbo)'|source:\s*'(lidl|ah|jumbo)'/;
const IMPORT = /(?:from\s+|require\(\s*|jest\.(?:mock|doMock|requireActual)\(\s*)['"][^'"]*receipts\/providers\//;

// Task 6: every file is converted; the test at the bottom keeps this empty.
export const ALLOWLIST: string[] = [
];

function files(dir: string, out: string[] = []): string[] {
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    if (e.name === 'node_modules' || e.name.startsWith('.')) continue;
    const p = path.join(dir, e.name);
    if (e.isDirectory()) files(p, out);
    else if (/\.(ts|tsx)$/.test(e.name)) out.push(p);
  }
  return out;
}

test('no file outside providers/ imports an adapter, names a store host or switches on a store id', () => {
  const bad: string[] = [];
  for (const f of [...files(path.join(ROOT, 'src')), ...files(path.join(ROOT, 'app'))]) {
    if (PROVIDERS_DIR.test(f) || EXEMPT.some((e) => f.startsWith(e))) continue;
    const rel = path.relative(ROOT, f).split(path.sep).join('/');
    if (ALLOWLIST.includes(rel) || rel.includes('/__tests__/')) continue;
    const src = fs.readFileSync(f, 'utf8');
    if (!REGISTRY.includes(f) && IMPORT.test(src)) bad.push(`${rel}: imports an adapter`);
    if (HOSTS.test(src)) bad.push(`${rel}: names a store host`);
    if (ID_LITERAL.test(src)) bad.push(`${rel}: store id literal`);
  }
  expect(bad).toEqual([]);
});

test('every file is converted: the allowlist is empty', () => { expect(ALLOWLIST).toEqual([]); });

// The data layer reads descriptors.ts (pure data); registry.ts and hosts.ts pull in every adapter and the WebView host.
test('no file under src/data imports registry.ts or hosts.ts', () => {
  const bad = files(path.join(ROOT, 'src', 'data')).filter((f) => /from\s+['"][^'"]*receipts\/(registry|hosts)['"]/.test(fs.readFileSync(f, 'utf8')));
  expect(bad.map((f) => path.relative(ROOT, f))).toEqual([]);
});
