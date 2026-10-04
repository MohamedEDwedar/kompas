import fs from 'node:fs';
import path from 'node:path';

const ROOT = path.join(__dirname, '..', '..', '..', '..');
const SRC = path.join(ROOT, 'src');
const rel = (f: string) => path.relative(ROOT, f).split(path.sep).join('/');
function files(dir: string, out: string[] = []): string[] {
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    const p = path.join(dir, e.name);
    if (e.isDirectory()) files(p, out); else if (/\.tsx?$/.test(e.name) && !e.name.includes('.test.')) out.push(p);
  }
  return out;
}
const code = (s: string) => s.replace(/\/\*[\s\S]*?\*\//g, '').replace(/(^|\s)\/\/.*$/gm, '');
const outside = (re: RegExp, allowed: (r: string) => boolean) =>
  files(SRC).filter((f) => !allowed(rel(f)) && re.test(code(fs.readFileSync(f, 'utf8')))).map(rel);

test('image manipulation and picking live only in images/providers/', () => {
  expect(outside(/expo-image-manipulator|expo-image-picker/, (r) => r.startsWith('src/integrations/images/providers/'))).toEqual([]);
});

test('expo-file-system is named only inside provider folders', () => {
  const ok = ['src/integrations/images/providers/', 'src/integrations/secrets/providers/', 'src/integrations/backup/providers/', 'src/platform/providers/'];
  // ponytail: lib/logStore moves behind a provider in Task 12; no other exception.
  const logStore = /^src\/lib\/logStore/;
  expect(outside(/expo-file-system/, (r) => ok.some((p) => r.startsWith(p)) || logStore.test(r) || /\/providers\//.test(r))).toEqual([]);
});

test('no receipts/<year> path is built outside images/naming.ts and the store providers', () => {
  // Not photo paths: TabBar's route key 'receipts/[id]', and the demo fixture's fixed example rows.
  const notPhotoPaths = ['src/components/TabBar.tsx', 'src/data/demo/fixture.ts'];
  expect(outside(/['"`]receipts\//, (r) => r === 'src/integrations/images/naming.ts' || r.startsWith('src/integrations/images/providers/') || notPhotoPaths.includes(r))).toEqual([]);
});
