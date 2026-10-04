import fs from 'node:fs';
import path from 'node:path';

const ROOT = path.join(__dirname, '..', '..', '..', '..');
const PROVIDERS = path.join(ROOT, 'src', 'integrations', 'secrets', 'providers') + path.sep;
const KEYS = path.join(ROOT, 'src', 'integrations', 'secrets', 'keys.ts');
const EXEMPT = [path.join(ROOT, 'src', 'data', 'demo') + path.sep, path.join(ROOT, 'src', 'test-utils') + path.sep, __filename];
const VENDOR = /from\s+['"]expo-secure-store['"]|require\(\s*['"]expo-secure-store['"]/;
const KEY_LITERAL = /['"`](llm\.key\.|eb\.(applicationId|key|session)|mail\.token\.|backup\.passphrase['"`]|secrets\.aesKey|share\.(key\.|member\.private|token\.))/;
const OWN_STORE = /interface\s+SecretStore\b/;
export const ALLOWLIST: string[] = [];

function files(dir: string, out: string[] = []): string[] {
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    if (e.name === 'node_modules' || e.name.startsWith('.')) continue;
    const p = path.join(dir, e.name);
    if (e.isDirectory()) files(p, out); else if (/\.(ts|tsx)$/.test(e.name)) out.push(p);
  }
  return out;
}
// Comments may name a key (`llm.key.<id>`); only code counts.
const code = (s: string) => s.replace(/\/\*[\s\S]*?\*\//g, '').replace(/(^|\s)\/\/.*$/gm, '');

test('only secrets/providers/ imports the keystore; key strings live in keys.ts; one SecretStore type', () => {
  const bad: string[] = [];
  for (const f of [...files(path.join(ROOT, 'src')), ...files(path.join(ROOT, 'app'))]) {
    const rel = path.relative(ROOT, f).split(path.sep).join('/');
    if (f.startsWith(PROVIDERS) || EXEMPT.some((e) => f.startsWith(e)) || rel.includes('/__tests__/') || ALLOWLIST.includes(rel)) continue;
    const src = code(fs.readFileSync(f, 'utf8'));
    if (VENDOR.test(src)) bad.push(`${rel}: imports expo-secure-store`);
    if (f !== KEYS && KEY_LITERAL.test(src)) bad.push(`${rel}: key literal`);
    if (OWN_STORE.test(src) && !rel.endsWith('secrets/types.ts')) bad.push(`${rel}: its own SecretStore`);
  }
  expect(bad).toEqual([]);
});
