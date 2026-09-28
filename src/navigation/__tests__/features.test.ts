import fs from 'node:fs';
import path from 'node:path';
import en from '@i18n/en.json';
import nl from '@i18n/nl.json';
import ar from '@i18n/ar.json';
import legacyIds from '@i18n/legacy-ids.json'; // English first bridge: the registry still names old Dutch ids until Task 3
import { FEATURES, SETTINGS_FEATURE, GROUP_LABEL, GROUP_ORDER, GROUP_DEFAULT_OPEN, currentFeatureKey, groupOf } from '../features';

// Spec 2026-09-27 §2.2: the drawer renders from this one registry, so a route here that no screen serves is a
// dead row. expo-router files: `app/(tabs)/<route>.tsx`, `app/(tabs)/<route>/index.tsx`, or the same outside
// the (tabs) group.
const APP = path.resolve(__dirname, '../../../app');
function routeFile(route: string): string | null {
  const rel = route === '/' ? '' : route.replace(/^\//, '');
  const candidates = [
    ...(rel ? [`(tabs)/${rel}.tsx`, `(tabs)/${rel}/index.tsx`, `(tabs)/${rel}/_layout.tsx`, `${rel}.tsx`, `${rel}/index.tsx`, `${rel}/_layout.tsx`] : ['(tabs)/index.tsx', 'index.tsx']),
  ];
  return candidates.map((c) => path.join(APP, c)).find((f) => fs.existsSync(f)) ?? null;
}

const ALL = [...FEATURES, SETTINGS_FEATURE];

test('every non-planned route exists under app/', () => {
  const missing = ALL.filter((f) => !f.planned && routeFile(f.route) === null).map((f) => f.route);
  expect(missing).toEqual([]);
});

// Owner, 27 Sep: categories per purpose. The table in task-3b-brief.md, in drawer order.
test('the registry is in drawer order: the groups per purpose, planned rows marked', () => {
  expect(GROUP_ORDER).toEqual(['overview', 'spending', 'plan', 'commitments', 'shopping', 'todo', 'assistant']);
  expect(GROUP_DEFAULT_OPEN).toEqual(['overview', 'spending', 'todo']);
  expect(FEATURES.map((f) => `${f.group}:${f.route}${f.planned ? ' (planned)' : ''}`)).toEqual([
    'overview:/', 'overview:/insights', 'overview:/insights/health',
    'spending:/transactions', 'spending:/scan', 'spending:/insights/leaks', 'spending:/insights/movers', 'spending:/insights/compare',
    'plan:/plan', 'plan:/plan/budgets', 'plan:/plan/income', 'plan:/plan/fixed', 'plan:/plan/provisions', 'plan:/plan/goals', 'plan:/plan/what-if',
    'commitments:/plan/contracts', 'commitments:/plan/outstanding',
    'shopping:/lists (planned)', 'shopping:/stores (planned)', 'shopping:/insights/groceries', 'shopping:/plan/wishlist',
    'todo:/todo', 'todo:/inbox',
    'assistant:/chat',
  ]);
  // The registry order is the group order: no group's rows are split.
  const seen = FEATURES.map((f) => f.group).filter((g, i, a) => a.indexOf(g) === i);
  expect(seen).toEqual(GROUP_ORDER);
  expect(FEATURES.find((f) => f.route === '/todo')?.badge).toBe('openTasks');
  expect(FEATURES.find((f) => f.route === '/inbox')?.badge).toBe('unreadAlerts');
  expect(FEATURES.filter((f) => f.badge).map((f) => f.route)).toEqual(['/todo', '/inbox']);
  expect(SETTINGS_FEATURE).toMatchObject({ key: 'settings', route: '/settings', group: 'footer' });
});

test('every group in GROUP_ORDER has at least one non-planned row', () => {
  for (const g of GROUP_ORDER) expect([g, FEATURES.filter((f) => f.group === g && !f.planned).length > 0]).toEqual([g, true]);
});

test('every labelId (rows, group titles, Menu) exists in nl, en and ar', () => {
  const ids = [...ALL.map((f) => f.labelId), ...GROUP_ORDER.map((g) => GROUP_LABEL[g]), 'menu'].map((id) => (legacyIds as Record<string, string>)[id] ?? id);
  for (const dict of [nl, en, ar] as Record<string, string>[]) {
    expect(ids.filter((id) => !dict[id])).toEqual([]);
  }
});

test('no route or key appears twice', () => {
  const routes = ALL.map((f) => f.route);
  const keys = ALL.map((f) => f.key);
  expect(routes.filter((r, i) => routes.indexOf(r) !== i)).toEqual([]);
  expect(keys.filter((k, i) => keys.indexOf(k) !== i)).toEqual([]);
});

test('the current row: the longest route that the path starts with; "/" only on Today itself', () => {
  expect(currentFeatureKey('/')).toBe('index');
  expect(currentFeatureKey('/transactions')).toBe('transactions');
  expect(currentFeatureKey('/transactions/demo-tx-15')).toBe('transactions');
  expect(currentFeatureKey('/plan')).toBe('plan');
  expect(currentFeatureKey('/plan/wishlist')).toBe('wishlist');
  expect(currentFeatureKey('/plan/budgets')).toBe('budgets');
  expect(currentFeatureKey('/plan/proposal')).toBe('plan');
  expect(currentFeatureKey('/insights/groceries/fruit')).toBe('groceries');
  expect(currentFeatureKey('/insights/category/boodschappen')).toBe('insights');
  expect(currentFeatureKey('/settings/mail')).toBe('settings');
  expect(currentFeatureKey('/review')).toBeNull();
});

test('the current route\'s group: none for the footer or an unlisted screen', () => {
  expect(groupOf('/')).toBe('overview');
  expect(groupOf('/plan/outstanding')).toBe('commitments');
  expect(groupOf('/insights/groceries/fruit')).toBe('shopping');
  expect(groupOf('/inbox')).toBe('todo');
  expect(groupOf('/settings/mail')).toBeNull();
  expect(groupOf('/review')).toBeNull();
});
