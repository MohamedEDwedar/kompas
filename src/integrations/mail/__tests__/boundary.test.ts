import fs from 'node:fs';
import path from 'node:path';

// AGENTS.md §6 for mail: only integrations/mail/providers/ (and config/, demo data, tests) knows a mail vendor:
// its id, its hosts. Everything else reads the registry.
const ROOT = path.join(__dirname, '..', '..', '..', '..');
const PROVIDERS = path.join(ROOT, 'src', 'integrations', 'mail', 'providers') + path.sep;
const EXEMPT = [PROVIDERS, path.join(ROOT, 'src', 'data', 'demo') + path.sep, path.join(ROOT, 'src', 'test-utils') + path.sep];
// The Drive and OneDrive carriers use the same vendors' file APIs: exempt for HOSTS only, never for a mail vendor id.
const CARRIERS = ['drive', 'onedrive'].map((c) => path.join(ROOT, 'src', 'sharing', 'carriers', c) + path.sep);
const ID = /['"`](gmail_api|graph)['"`]|\b(gmail_api)\b/;
const HOSTS = /mail\.google\.com|googleapis\.com|graph\.microsoft\.com|login\.microsoftonline\.com|outlook\.(live|office)\.com/;

function files(dir: string, out: string[] = []): string[] {
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    if (e.name === 'node_modules' || e.name.startsWith('.')) continue;
    const p = path.join(dir, e.name);
    if (e.isDirectory()) files(p, out);
    else if (/\.(ts|tsx)$/.test(e.name)) out.push(p);
  }
  return out;
}

test('no mail vendor id or host outside providers/, config/, demo data and tests', () => {
  const bad: string[] = [];
  for (const f of [...files(path.join(ROOT, 'src')), ...files(path.join(ROOT, 'app'))]) {
    if (EXEMPT.some((e) => f.startsWith(e)) || f.split(path.sep).some((d) => d === '__tests__') || /\.test\.tsx?$/.test(f)) continue;
    const src = fs.readFileSync(f, 'utf8');
    if (ID.test(src)) bad.push(`${path.relative(ROOT, f)}: vendor id`);
    if (HOSTS.test(src) && !CARRIERS.some((c) => f.startsWith(c))) bad.push(`${path.relative(ROOT, f)}: vendor host`);
  }
  expect(bad).toEqual([]);
});
