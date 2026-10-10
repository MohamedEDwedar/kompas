import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { LEGACY } from '../legacyRoutes';

// The generator runs into a temp dir; the committed app/(legacy)/ must equal its output (last test).
const root = path.resolve(__dirname, '../../..');
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'legacy-stubs-'));
const dir = path.join(tmp, 'legacy');
beforeAll(() => { execFileSync('node', [path.join(root, 'tools/clarity/gen-legacy-stubs.mjs'), dir], { stdio: 'pipe' }); });
afterAll(() => fs.rmSync(tmp, { recursive: true, force: true }));

function files(d: string): string[] {
  return fs.readdirSync(d, { withFileTypes: true }).flatMap((e) => (e.isDirectory() ? files(path.join(d, e.name)) : [path.join(d, e.name)]));
}
const expected = (from: string) => path.join(dir, from.replace(/:([a-z]+)/g, '[$1]').replace(/^\//, '') + '.tsx');

test('there is one stub per row of the table, and no other file', () => {
  expect(files(dir).sort()).toEqual(LEGACY.map((r) => expected(r.from)).sort());
});

test('every stub only re-exports LegacyRedirect', () => {
  for (const f of files(dir)) expect(fs.readFileSync(f, 'utf8').trim()).toBe("export { LegacyRedirect as default } from '@/navigation/LegacyRedirect';");
});

test('the committed app/(legacy) tree equals the generator output (no missing, no extra, same bodies)', () => {
  const committed = path.join(root, 'app/(legacy)');
  const rel = (base: string) => files(base).map((f) => path.relative(base, f)).sort();
  expect(rel(committed)).toEqual(rel(dir));
  for (const f of rel(dir)) expect(fs.readFileSync(path.join(committed, f), 'utf8').replace(/\r\n/g, '\n')).toBe(fs.readFileSync(path.join(dir, f), 'utf8'));
});
