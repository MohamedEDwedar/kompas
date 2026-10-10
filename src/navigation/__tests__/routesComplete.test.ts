import fs from 'node:fs';
import path from 'node:path';
import { APP_ROUTES } from '../routes';

// The routes of app/ as patterns: groups removed, index and _layout dropped, [x] to :x. (legacy) stubs are the redirects, not routes.
const APP = path.resolve(__dirname, '../../../app');
function walk(d: string): string[] {
  return fs.readdirSync(d, { withFileTypes: true }).flatMap((e) => (e.isDirectory() ? walk(path.join(d, e.name)) : [path.join(d, e.name)]));
}
const patterns = walk(APP)
  .map((f) => path.relative(APP, f).replaceAll(path.sep, '/'))
  .filter((f) => !f.startsWith('(legacy)/') && !f.startsWith('+') && !/(^|\/)_layout\.tsx$/.test(f))
  .map((f) => '/' + f.replace(/\.tsx$/, '').split('/').filter((s) => !/^\(.*\)$/.test(s)).join('/').replace(/\/index$/, '').replace(/^index$/, '').replace(/\[([a-z]+)\]/g, ':$1'))
  .map((p) => (p === '/' ? '/' : p.replace(/\/$/, '')));

test('app/ has exactly the routes of APP_ROUTES', () => {
  expect([...new Set(patterns)].sort()).toEqual([...APP_ROUTES].sort());
});
