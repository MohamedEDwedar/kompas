import fs from 'node:fs';
import path from 'node:path';

const ROOT = path.join(__dirname, '..', '..', '..', '..');
const BACKUP = path.join(ROOT, 'src', 'integrations', 'backup');
const VENDOR = /expo-file-system|expo-updates|DevSettings|expo-secure-store/;

function files(dir: string, out: string[] = []): string[] {
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    const p = path.join(dir, e.name);
    if (e.isDirectory()) files(p, out); else if (/\.tsx?$/.test(e.name)) out.push(p);
  }
  return out;
}
const code = (s: string) => s.replace(/\/\*[\s\S]*?\*\//g, '').replace(/(^|\s)\/\/.*$/gm, '');

test('only backup/providers/ names a vendor module', () => {
  const bad = files(BACKUP).filter((f) => !f.includes(`${path.sep}providers${path.sep}`) && !f.includes('__tests__') && VENDOR.test(code(fs.readFileSync(f, 'utf8'))));
  expect(bad.map((f) => path.relative(ROOT, f))).toEqual([]);
});

test('no BackupPlatform or platform object is left in src/', () => {
  const bad = files(path.join(ROOT, 'src')).filter((f) => f !== __filename && /\bBackupPlatform\b/.test(fs.readFileSync(f, 'utf8')));
  expect(bad.map((f) => path.relative(ROOT, f))).toEqual([]);
});

test('nothing outside __tests__ imports __forGoldenTests', () => {
  const bad = files(path.join(ROOT, 'src')).filter((f) => !f.includes('__tests__') && !f.endsWith(`${path.sep}crypto.ts`) && fs.readFileSync(f, 'utf8').includes('__forGoldenTests'));
  expect(bad.map((f) => path.relative(ROOT, f))).toEqual([]);
});
