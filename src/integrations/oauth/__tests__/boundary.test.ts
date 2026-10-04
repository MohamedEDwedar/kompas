import fs from 'node:fs';
import path from 'node:path';

const ROOT = path.join(__dirname, '..', '..', '..', '..');
const OAUTH = path.join(ROOT, 'src', 'integrations', 'oauth') + path.sep;
const PROVIDERS = OAUTH + 'providers' + path.sep;
const PKCE = OAUTH + 'pkce.ts';
// Exempt, with the reason: demo data and test helpers; the global crypto polyfill (getRandomValues for the app's own
// encryption) is not an OAuth flow.
const EXEMPT = [path.join(ROOT, 'src', 'data', 'demo') + path.sep, path.join(ROOT, 'src', 'test-utils') + path.sep, path.join(ROOT, 'src', 'lib', 'cryptoPolyfill.ts')];
const BROWSER_SDK = /from\s+['"](expo-auth-session|expo-web-browser)['"]|require\(\s*['"](expo-auth-session|expo-web-browser)['"]/;
const CRYPTO = /from\s+['"]expo-crypto['"]|require\(\s*['"]expo-crypto['"]/;
const FLOW_API = /\b(AuthRequest|exchangeCodeAsync|refreshAsync|revokeAsync)\b|code_verifier/;
export const ALLOWLIST: string[] = [];

function files(dir: string, out: string[] = []): string[] {
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    if (e.name === 'node_modules' || e.name.startsWith('.')) continue;
    const p = path.join(dir, e.name);
    if (e.isDirectory()) files(p, out); else if (/\.(ts|tsx)$/.test(e.name)) out.push(p);
  }
  return out;
}
const code = (s: string) => s.replace(/\/\*[\s\S]*?\*\//g, '').replace(/(^|\s)\/\/.*$/gm, '');

test('the OAuth SDKs and the PKCE token fields live only in oauth/; expo-crypto only in oauth/providers and oauth/pkce.ts', () => {
  const bad: string[] = [];
  for (const f of [...files(path.join(ROOT, 'src')), ...files(path.join(ROOT, 'app'))]) {
    const rel = path.relative(ROOT, f).split(path.sep).join('/');
    if (EXEMPT.some((e) => f.startsWith(e)) || rel.includes('/__tests__/') || ALLOWLIST.includes(rel)) continue;
    const src = code(fs.readFileSync(f, 'utf8'));
    const inProviders = f.startsWith(PROVIDERS);
    if (BROWSER_SDK.test(src) && !inProviders) bad.push(`${rel}: imports an OAuth browser SDK`);
    if (CRYPTO.test(src) && !inProviders && f !== PKCE) bad.push(`${rel}: imports expo-crypto`);
    if (FLOW_API.test(src) && !f.startsWith(OAUTH)) bad.push(`${rel}: uses the OAuth flow API or code_verifier`);
  }
  expect(bad).toEqual([]);
});

test('oauth/providers/ is imported only by its registry (a form helper is not a provider)', () => {
  const bad: string[] = [];
  for (const f of [...files(path.join(ROOT, 'src')), ...files(path.join(ROOT, 'app'))]) {
    const rel = path.relative(ROOT, f).split(path.sep).join('/');
    if (rel.includes('/__tests__/') || f.startsWith(PROVIDERS) || f === OAUTH + 'registry.ts') continue;
    if (/oauth\/providers\//.test(code(fs.readFileSync(f, 'utf8')))) bad.push(rel);
  }
  expect(bad).toEqual([]);
  expect(fs.readdirSync(PROVIDERS).sort()).toEqual(['auth-session', 'memory']);
});
