import test from 'node:test';
import assert from 'node:assert/strict';
import { rewriteSource } from '../rewrite-routes.mjs';

const table = [
  ['/insights/leaks', '/money/leaks'],
  ['/settings/banks/PLACEHOLDER0', '/settings/sources/banks/PLACEHOLDER0'],
  ['/stores/PLACEHOLDER0', '/shopping/shops/PLACEHOLDER0'],
  ['/todo', '/agenda?filter=todos'],
];
const resolve = (h) => table.find(([a]) => a === h.split('?')[0])?.[1] ?? h;

test('a plain literal in single, double and backtick quotes', () => {
  const src = "router.push('/insights/leaks'); a(\"/insights/leaks\"); b(`/insights/leaks`);";
  const { text, changes } = rewriteSource(src, resolve);
  assert.equal(text, "router.push('/money/leaks'); a(\"/money/leaks\"); b(`/money/leaks`);");
  assert.equal(changes, 3);
});

test('a template literal keeps its interpolation', () => {
  const { text } = rewriteSource('router.push(`/settings/banks/${c.id}`); go(`/stores/${encodeURIComponent(key)}`);', resolve);
  assert.equal(text, 'router.push(`/settings/sources/banks/${c.id}`); go(`/shopping/shops/${encodeURIComponent(key)}`);');
});

test('the query of the old literal is carried over', () => {
  const r2 = (h) => { const [p, s] = h.split('?'); return p === '/todo' ? '/agenda?filter=todos' + (s ? '&' + s : '') : h; };
  assert.equal(rewriteSource("push('/todo?state=empty')", r2).text, "push('/agenda?filter=todos&state=empty')");
});

test('a string that is not an old route is left alone', () => {
  const src = "const a = 'insights'; const b = '/plan/fixed'; const c = '/insights/unknown';";
  assert.equal(rewriteSource(src, resolve).text, src);
});
