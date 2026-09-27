import fs from 'node:fs';
import path from 'node:path';
import en from '@i18n/en.json';
import nl from '@i18n/nl.json';
import ar from '@i18n/ar.json';
import { FEATURES, SETTINGS_FEATURE, GROUP_LABEL, currentFeatureKey } from '../features';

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
// The Te doen screen is built in Task 8 of the nav-drawer plan; its row is in the registry already.
const NOT_BUILT_YET = new Set(['/todo']);

const ALL = [...FEATURES, SETTINGS_FEATURE];

test('every feature route exists under app/', () => {
  const missing = ALL.filter((f) => !NOT_BUILT_YET.has(f.route) && routeFile(f.route) === null).map((f) => f.route);
  expect(missing).toEqual([]);
});

test('the registry is in drawer order: Geld, Te doen & berichten, Hulpmiddelen', () => {
  expect(FEATURES.map((f) => `${f.group}:${f.key}:${f.route}`)).toEqual([
    'money:index:/', 'money:transactions:/transactions', 'money:plan:/plan', 'money:insights:/insights',
    'todo:todo:/todo', 'todo:inbox:/inbox',
    'tools:chat:/chat', 'tools:scan:/scan', 'tools:wishlist:/plan/wishlist', 'tools:what-if:/plan/what-if',
  ]);
  expect(FEATURES.find((f) => f.key === 'todo')?.badge).toBe('openTasks');
  expect(FEATURES.find((f) => f.key === 'inbox')?.badge).toBe('unreadAlerts');
  expect(SETTINGS_FEATURE).toMatchObject({ key: 'settings', route: '/settings' });
});

test('labels exist in nl, en, ar', () => {
  const ids = [...ALL.map((f) => f.labelId), ...Object.values(GROUP_LABEL), 'menu'];
  for (const dict of [nl, en, ar] as Record<string, string>[]) {
    expect(ids.filter((id) => !dict[id])).toEqual([]);
  }
});

test('the current row: the longest route that the path starts with; "/" only on Today itself', () => {
  expect(currentFeatureKey('/')).toBe('index');
  expect(currentFeatureKey('/transactions')).toBe('transactions');
  expect(currentFeatureKey('/plan')).toBe('plan');
  expect(currentFeatureKey('/plan/wishlist')).toBe('wishlist');
  expect(currentFeatureKey('/plan/budgets')).toBe('plan');
  expect(currentFeatureKey('/settings/mail')).toBe('settings');
  expect(currentFeatureKey('/review')).toBeNull();
});
