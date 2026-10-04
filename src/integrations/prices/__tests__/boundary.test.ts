import fs from 'node:fs';
import path from 'node:path';

// AGENTS.md §6 for price sources: only an integrations/*/providers/ folder knows a store. Everything else (types,
// registry, orchestrator, features) reads the registry, never an adapter, a store host or a store id literal.
const ROOT = path.join(__dirname, '..', '..', '..', '..');
const PROVIDERS_DIR = /[\\/]src[\\/]integrations[\\/][^\\/]+[\\/]providers[\\/]/;
const PRICES = path.join(ROOT, 'src', 'integrations', 'prices') + path.sep;
const REGISTRY = ['registry.ts', path.join('providers', 'index.ts')].map((f) => PRICES + f);
// Object keys named after a receipt source or a sender (not a price store), plus ListStores' per-chain hint table (Lane L2's file, to go to config).
const KEY_ALLOWED = ['components/sheets/LinkReceipt.tsx', 'components/sheets/ListStores.tsx', 'integrations/mail/senders.ts'].map((f) => path.join(ROOT, 'src', ...f.split('/')));
const EXEMPT = [path.join(ROOT, 'src', 'data', 'demo') + path.sep, path.join(ROOT, 'src', 'test-utils') + path.sep];
const HOSTS = /\bah\.nl\b|jumbo\.com|lidl\.com|lidlplus\.com|\bplus\.nl\b|\bdirk\.nl\b|hoogvliet\.com|vomar\.nl|aldi\.nl|githubusercontent\.com\/supermarkt/;
// 'plus' and 'dirk' are ordinary words ('plus' sign, icon names), so they are only caught as an `id:` field.
const IDS = '(ah|lidl|jumbo)';
const ID_LITERAL = new RegExp(String.raw`(===?|!==?|case)\s*'${IDS}'|'${IDS}'\s*\||\|\s*'${IDS}'|\bid:\s*'(ah|lidl|jumbo|plus|dirk)'|\b${IDS}:\s*(await|\{|null|')|\[\s*'${IDS}'`);
const ID_LITERAL_NOKEY = new RegExp(ID_LITERAL.source.replace("|')|", ")|"));
const IMPORT = /(?:from\s+|require\(\s*|jest\.(?:mock|doMock|requireActual)\(\s*)['"][^'"]*prices\/providers\//;

function files(dir: string, out: string[] = []): string[] {
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    if (e.name === 'node_modules' || e.name.startsWith('.')) continue;
    const p = path.join(dir, e.name);
    if (e.isDirectory()) files(p, out);
    else if (/\.(ts|tsx)$/.test(e.name)) out.push(p);
  }
  return out;
}

function violations(file: string, src: string): string[] {
  if (PROVIDERS_DIR.test(file) || EXEMPT.some((e) => file.startsWith(e)) || file.includes(`${path.sep}__tests__${path.sep}`)) return [];
  const bad: string[] = [];
  if (!REGISTRY.includes(file) && IMPORT.test(src)) bad.push('imports an adapter');
  if (HOSTS.test(src)) bad.push('names a store host');
  if (ID_LITERAL.test(src) && !(KEY_ALLOWED.includes(file) && !ID_LITERAL_NOKEY.test(src))) bad.push('store id literal');
  return bad;
}

test('no file outside providers/ imports a price adapter, names a store host or switches on a store id', () => {
  const bad: string[] = [];
  for (const f of [...files(path.join(ROOT, 'src')), ...files(path.join(ROOT, 'app'))]) {
    for (const v of violations(f, fs.readFileSync(f, 'utf8'))) bad.push(`${path.relative(ROOT, f)}: ${v}`);
  }
  expect(bad).toEqual([]);
});

test('the rule flags a store host in a feature file and not under a providers/ path', () => {
  const snippet = "const url = 'https://www.ah.nl/zoeken';";
  expect(violations(path.join(ROOT, 'src', 'features', 'x.ts'), snippet)).toEqual(['names a store host']);
  expect(violations(path.join(ROOT, 'src', 'integrations', 'prices', 'providers', 'ah', 'x.ts'), snippet)).toEqual([]);
  expect(violations(path.join(ROOT, 'src', 'features', 'x.ts'), "if (s === 'jumbo') {}")).toEqual(['store id literal']);
});

// A price adapter reaches a receipt provider only as ../../../receipts/providers/<its own folder id>/ (never the registry).
test('price adapters import receipt providers only via their own id', () => {
  const bad: string[] = [];
  const dir = path.join(PRICES, 'providers');
  for (const f of files(dir)) {
    if (f.includes(`${path.sep}__tests__${path.sep}`)) continue;
    const id = path.relative(dir, f).split(path.sep)[0];
    for (const m of fs.readFileSync(f, 'utf8').matchAll(/from\s+'([^']*receipts\/[^']*)'/g)) {
      if (/receipts\/(source|storeAuth)$/.test(m[1])) continue; // shared receipt contracts, not a provider
      if (!`${m[1]}/`.includes(`/receipts/providers/${id}/`)) bad.push(`${path.relative(ROOT, f)}: ${m[1]}`);
    }
  }
  expect(bad).toEqual([]);
});

// A price adapter depends on no sibling adapter: a providers/<x>/ file imports only ../common, ../../types, ../../chains,
// the receipts and config (checked above and by the config rule here) and its own folder.
test('price adapters import no sibling adapter', () => {
  const bad: string[] = [];
  const dir = path.join(PRICES, 'providers');
  const allowed = [path.join(dir, 'common'), path.join(PRICES, 'types'), path.join(PRICES, 'chains')];
  for (const f of files(dir)) {
    if (f.includes(`${path.sep}__tests__${path.sep}`) || path.dirname(f) === dir && path.basename(f) === 'index.ts') continue;
    const own = path.dirname(f) === dir ? null : path.join(dir, path.relative(dir, f).split(path.sep)[0]) + path.sep;
    for (const m of fs.readFileSync(f, 'utf8').matchAll(/from\s+'(\.[^']*)'/g)) {
      const target = path.resolve(path.dirname(f), m[1]);
      const ok = allowed.includes(target) || (own && (target + path.sep).startsWith(own)) || /\/(receipts|config)\//.test(target.split(path.sep).join('/') + '/');
      if (!ok) bad.push(`${path.relative(ROOT, f)}: ${m[1]}`);
    }
  }
  expect(bad).toEqual([]);
});

test('the store-id rule also catches the object-key form', () => {
  expect(violations(path.join(ROOT, 'src', 'lib', 'x.ts'), "const C = { ah: 'bezorgd' };")).toEqual(['store id literal']);
});
