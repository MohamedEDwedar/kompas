import fs from 'node:fs';
import path from 'node:path';

// AGENTS.md §6 for the receipt sources: only src/integrations/receipts/providers/ knows a store. Feature code reads
// the registry (descriptors()), never an adapter, a store host or a store id literal.
const ROOT = path.join(__dirname, '..', '..', '..', '..');
const PROVIDERS = path.join(ROOT, 'src', 'integrations', 'receipts', 'providers') + path.sep;
const REGISTRY = path.join(ROOT, 'src', 'integrations', 'receipts', 'registry.ts');
const EXEMPT = [path.join(ROOT, 'src', 'data', 'demo') + path.sep, path.join(ROOT, 'src', 'test-utils') + path.sep, __filename];
const HOSTS = /lidl\.com|lidlplus\.com|\bah\.nl\b|jumbo\.com/;
const ID_LITERAL = /(===?|!==?|case)\s*'(lidl|ah|jumbo)'|'(lidl|ah|jumbo)'\s*\||\|\s*'(lidl|ah|jumbo)'|\bid:\s*'(lidl|ah|jumbo)'|\b(lidl|ah|jumbo):\s*(await|\{|null|storeState)/;
const IMPORT = /(?:from\s+|require\(\s*|jest\.(?:mock|doMock|requireActual)\(\s*)['"][^'"]*receipts\/providers\//;

// Files still to convert (Tasks 2–5 remove their own lines; Task 6 asserts it is empty).
export const ALLOWLIST: string[] = [
  'src/data/schema.ts', 'src/data/repos/receipts.ts', 'src/data/repos/import.ts', 'src/data/repos/syncRuns.ts', 'src/data/repos/products.ts',
  'src/hooks/useDiagnostics.ts', 'src/hooks/useSettingsData.ts', 'src/hooks/useSettingsDemo.ts', 'src/screens/settings/Receipts.tsx',
  'src/screens/settings/WebViewLogin.tsx', 'src/integrations/receipts/storeBrands.ts', 'src/services/sync/steps/repairStoreReceipts.ts',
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
    if (f.startsWith(PROVIDERS) || EXEMPT.some((e) => f.startsWith(e))) continue;
    const rel = path.relative(ROOT, f).split(path.sep).join('/');
    if (ALLOWLIST.includes(rel) || rel.includes('/__tests__/')) continue;
    const src = fs.readFileSync(f, 'utf8');
    if (f !== REGISTRY && IMPORT.test(src)) bad.push(`${rel}: imports an adapter`);
    if (HOSTS.test(src)) bad.push(`${rel}: names a store host`);
    if (ID_LITERAL.test(src)) bad.push(`${rel}: store id literal`);
  }
  expect(bad).toEqual([]);
});
