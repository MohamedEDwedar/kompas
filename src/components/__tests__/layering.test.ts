import fs from 'node:fs';
import path from 'node:path';

// A3 (AGENTS layering: screens, hooks, repos): no screen or sheet opens the database itself. Writes go through
// use*Writes / useSettingWrite hooks, which also name the write for invalidation. DbGate is the gate that opens it;
// the Share* sheets belong to the sharing branch and are listed until it moves them.
const ALLOWED = new Set(['DbGate.tsx', 'ShareImport.tsx', 'ShareSend.tsx']);
function files(dir: string): string[] {
  return fs.readdirSync(dir, { withFileTypes: true }).flatMap((e) => {
    const p = path.join(dir, e.name);
    return e.isDirectory() ? (e.name === '__tests__' ? [] : files(p)) : /\.tsx?$/.test(e.name) ? [p] : [];
  });
}

test('no screen or component imports @/data/db', () => {
  const offenders = ['src/screens', 'src/components'].flatMap(files).filter((f) => !ALLOWED.has(path.basename(f)) && /from '@\/data\/db'/.test(fs.readFileSync(f, 'utf8')));
  expect(offenders).toEqual([]);
});
