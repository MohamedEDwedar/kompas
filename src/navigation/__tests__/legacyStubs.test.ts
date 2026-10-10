import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { LEGACY } from '../legacyRoutes';

// Task 1 runs the generator into a temp dir; Task 2 commits app/(legacy)/ and adds the check that it equals this output.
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
