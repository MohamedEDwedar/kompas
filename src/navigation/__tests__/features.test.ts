import fs from 'node:fs';
import path from 'node:path';
import en from '@i18n/en.json';
import nl from '@i18n/nl.json';
import ar from '@i18n/ar.json';
import { FEATURES, GROUP_LABEL, GROUP_ORDER, currentFeatureKey } from '../features';
import { LEGACY, matchLegacy } from '../legacyRoutes';

// Spec 2026-09-27 §2.2: the drawer renders from this one registry, so a route here that no screen serves is a
// dead row.
const APP = path.resolve(__dirname, '../../../app');
function routeFile(route: string): string | null {
  const rel = route === '/' ? '' : route.replace(/^\//, '');
  const candidates = [
    ...(rel ? [`(tabs)/${rel}.tsx`, `(tabs)/${rel}/index.tsx`, `(tabs)/${rel}/_layout.tsx`, `${rel}.tsx`, `${rel}/index.tsx`, `${rel}/_layout.tsx`] : ['(tabs)/index.tsx', 'index.tsx']),
  ];
  return candidates.map((c) => path.join(APP, c)).find((f) => fs.existsSync(f)) ?? null;
}


test('every route exists under app/', () => {
  const missing = FEATURES.filter((f) => routeFile(f.route) === null).map((f) => f.route);
  expect(missing).toEqual([]);
});

const TAB_ROOTS = ['/', '/money', '/plan', '/agenda', '/shopping'];
const HEADER = ['/inbox', '/assistant', '/settings'];

// Owner, 10 Oct 2026: the side menu holds only destinations the tab bar and the header do not reach, each once.
test('the side menu holds only unique links: no tab root, no header target, no duplicate, no legacy route', () => {
  const routes = FEATURES.map((f) => f.route);
  expect(new Set(routes).size).toBe(routes.length);
  expect(new Set(FEATURES.map((f) => f.key)).size).toBe(routes.length);
  for (const r of routes) {
    expect(TAB_ROOTS).not.toContain(r);
    expect(HEADER).not.toContain(r);
    expect(LEGACY.map((l) => l.from)).not.toContain(r);
    expect(matchLegacy(r)).toBeNull();
  }
  expect(routes).toEqual(['/money/transactions', '/money/changed', '/plan/income', '/plan/fixed', '/plan/outstanding', '/plan/budgets', '/plan/savings', '/plan/shared', '/plan/wishlist', '/shopping/products', '/shopping/shops', '/settings/sources', '/settings/household']);
  expect(GROUP_ORDER).toEqual(['money', 'plan', 'shopping', 'settings']);
  for (const g of GROUP_ORDER) expect(FEATURES.some((f) => f.group === g)).toBe(true);
});

test('every labelId (rows, group titles, Menu) exists in nl, en and ar', () => {
  const ids = [...FEATURES.map((f) => f.labelId), ...GROUP_ORDER.map((g) => GROUP_LABEL[g]), 'menu'];
  for (const dict of [nl, en, ar] as Record<string, string>[]) {
    expect(ids.filter((id) => !dict[id])).toEqual([]);
  }
});

test('the current row: the longest route that the path starts with; none on an area root', () => {
  expect(currentFeatureKey('/money/transactions')).toBe('transactions');
  expect(currentFeatureKey('/money/transactions/demo-tx-15')).toBe('transactions');
  expect(currentFeatureKey('/plan/wishlist')).toBe('wishlist');
  expect(currentFeatureKey('/plan/savings')).toBe('savings');
  expect(currentFeatureKey('/shopping/products/fruit')).toBe('products');
  expect(currentFeatureKey('/settings/sources/email')).toBe('sources');
  expect(currentFeatureKey('/shopping/shops/albert%20heijn')).toBe('shops');
  for (const r of ['/', '/money', '/plan', '/agenda', '/shopping', '/settings', '/nowhere']) expect(currentFeatureKey(r)).toBeNull();
});
