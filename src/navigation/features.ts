import type { IconName } from '@/components/icons.gen';

// The side menu's one registry (spec 2026-09-27 §2.2, owner decision 10 Oct 2026; prototype/parts/areas/shell-sheets.html
// `sh-menu`): destinations the tab bar and the header do not reach, each once, in the drawer's order. `labelId` is an
// i18n id equal to the target frame's title. The groups are plain headings, always open.
export type FeatureGroup = 'money' | 'plan' | 'shopping' | 'settings';
export interface Feature {
  key: string;
  route: string;
  icon: IconName;
  labelId: string;
  group: FeatureGroup;
}

export const FEATURES: Feature[] = [
  { key: 'transactions', route: '/money/transactions', icon: 'tx', labelId: 'transactions', group: 'money' },
  { key: 'leaks', route: '/money/leaks', icon: 'drop', labelId: 'leaks', group: 'money' },
  { key: 'rising', route: '/money/rising', icon: 'trend', labelId: 'rising-2', group: 'money' },
  { key: 'compare', route: '/money/compare', icon: 'compare', labelId: 'compare-periods', group: 'money' },

  { key: 'income', route: '/plan/income', icon: 'cash', labelId: 'income', group: 'plan' },
  { key: 'fixed', route: '/plan/fixed', icon: 'bank', labelId: 'fixed-costs', group: 'plan' },
  { key: 'outstanding', route: '/plan/outstanding', icon: 'coins', labelId: 'outstanding', group: 'plan' },
  { key: 'budgets', route: '/plan/budgets', icon: 'scale', labelId: 'budgets', group: 'plan' },
  { key: 'goals', route: '/plan/goals', icon: 'star', labelId: 'savings', group: 'plan' },
  { key: 'shared', route: '/plan/shared', icon: 'users', labelId: 'shared', group: 'plan' },
  { key: 'wishlist', route: '/plan/wishlist', icon: 'bookmark', labelId: 'wishes', group: 'plan' },

  { key: 'products', route: '/shopping/products', icon: 'cart', labelId: 'products', group: 'shopping' },
  { key: 'shops', route: '/shopping/shops', icon: 'store', labelId: 'shops', group: 'shopping' },

  { key: 'sources', route: '/settings/sources', icon: 'bank', labelId: 'sources', group: 'settings' },
  { key: 'household', route: '/settings/household', icon: 'users', labelId: 'household-2', group: 'settings' },
];

// Groups in drawer order and their titles (the area names' ids).
export const GROUP_ORDER: FeatureGroup[] = ['money', 'plan', 'shopping', 'settings'];
export const GROUP_LABEL: Record<FeatureGroup, string> = { money: 'money', plan: 'plan', shopping: 'shopping', settings: 'settings' };

// The row of the screen the drawer was opened on: the longest route the path starts with (so /plan/fixed/ending is
// Fixed costs); null on a screen with no row (an area root, say).
export function currentFeatureKey(pathname: string): string | null {
  let best: Feature | null = null;
  for (const f of FEATURES) {
    if ((pathname === f.route || pathname.startsWith(`${f.route}/`)) && (!best || f.route.length > best.route.length)) best = f;
  }
  return best?.key ?? null;
}
