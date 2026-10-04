import type { IconName } from '@/components/icons.gen';

// The side navigation's one registry (spec 2026-09-27 §2.2; prototype/parts/5b-extra-sheets.html `sh-menu`): the
// drawer renders these rows in this order, so adding a feature is one entry here. Groups are categories per
// purpose (owner, 27 Sep; task-3b-brief.md), each collapsible. `labelId` is an i18n id; `badge` names the count
// shown at the row's end (Te doen: open tasks, Inbox: unread alerts). `planned` marks a row whose screen a later
// plan builds: it is not rendered until the route exists (and the route test skips it).
export type FeatureGroup = 'overview' | 'spending' | 'plan' | 'commitments' | 'shopping' | 'todo' | 'assistant';
export interface Feature {
  key: string;
  route: string;
  icon: IconName;
  labelId: string;
  /** 'footer': Instellingen, below the groups. */
  group: FeatureGroup | 'footer';
  badge?: 'openTasks' | 'unreadAlerts';
  planned?: true;
}

export const FEATURES: Feature[] = [
  { key: 'index', route: '/', icon: 'sun', labelId: 'today', group: 'overview' },
  { key: 'insights', route: '/insights', icon: 'insight', labelId: 'insights', group: 'overview' },
  { key: 'health', route: '/insights/health', icon: 'heart', labelId: 'financial-health', group: 'overview' },
  { key: 'household', route: '/settings/sharing', icon: 'users', labelId: 'household-2', group: 'overview' },

  { key: 'transactions', route: '/transactions', icon: 'tx', labelId: 'transactions', group: 'spending' },
  { key: 'scan', route: '/scan', icon: 'camera', labelId: 'scan-receipts', group: 'spending' },
  { key: 'leaks', route: '/insights/leaks', icon: 'drop', labelId: 'leaks', group: 'spending' },
  { key: 'movers', route: '/insights/movers', icon: 'trend', labelId: 'movers-up-and-down', group: 'spending' },
  { key: 'compare', route: '/insights/compare', icon: 'compare', labelId: 'compare', group: 'spending' },

  // The Plan hub's own icons (prototype plan screen), except Reserveringen (i-plan is the Plan row's).
  { key: 'plan', route: '/plan', icon: 'plan', labelId: 'plan', group: 'plan' },
  { key: 'budgets', route: '/plan/budgets', icon: 'scale', labelId: 'budgets', group: 'plan' },
  { key: 'income', route: '/plan/income', icon: 'cash', labelId: 'income', group: 'plan' },
  { key: 'fixed', route: '/plan/fixed', icon: 'bank', labelId: 'fixed-costs', group: 'plan' },
  { key: 'provisions', route: '/plan/provisions', icon: 'shield', labelId: 'provisions-2', group: 'plan' },
  { key: 'goals', route: '/plan/goals', icon: 'star', labelId: 'savings-goals', group: 'plan' },
  { key: 'what-if', route: '/plan/what-if', icon: 'activity', labelId: 'what-if', group: 'plan' },

  { key: 'contracts', route: '/plan/contracts', icon: 'file', labelId: 'contracts', group: 'commitments' },
  { key: 'outstanding', route: '/plan/outstanding', icon: 'coins', labelId: 'outstanding', group: 'commitments' },

  // Boodschappenlijst: spec 2026-09-27 Boodschappenlijst, built by its own plan. Winkels: stores spec §3.1.
  { key: 'lists', route: '/lists', icon: 'list', labelId: 'shopping-list', group: 'shopping', planned: true },
  { key: 'stores', route: '/stores', icon: 'store', labelId: 'shops', group: 'shopping' },
  { key: 'groceries', route: '/insights/groceries', icon: 'cart', labelId: 'groceries', group: 'shopping' },
  { key: 'wishlist', route: '/plan/wishlist', icon: 'bookmark', labelId: 'wishlist', group: 'shopping' },

  { key: 'todo', route: '/todo', icon: 'todo', labelId: 'to-do', group: 'todo', badge: 'openTasks' },
  { key: 'inbox', route: '/inbox', icon: 'inbox', labelId: 'inbox', group: 'todo', badge: 'unreadAlerts' },

  { key: 'chat', route: '/chat', icon: 'chat', labelId: 'chat', group: 'assistant' },
];

// The footer row, below a rule.
export const SETTINGS_FEATURE: Feature = { key: 'settings', route: '/settings', icon: 'settings', labelId: 'settings', group: 'footer' };

// Groups in drawer order, their titles, and the ones open until the owner chooses (setting `drawer.groups`).
export const GROUP_ORDER: FeatureGroup[] = ['overview', 'spending', 'plan', 'commitments', 'shopping', 'todo', 'assistant'];
export const GROUP_LABEL: Record<FeatureGroup, string> = {
  overview: 'overview',
  spending: 'spending',
  plan: 'plan-save',
  commitments: 'commitments',
  shopping: 'shopping',
  todo: 'to-do-messages',
  assistant: 'assistant',
};
export const GROUP_DEFAULT_OPEN: FeatureGroup[] = ['overview', 'spending', 'todo'];

function currentFeature(pathname: string): Feature | null {
  let best: Feature | null = null;
  for (const f of [...FEATURES, SETTINGS_FEATURE]) {
    if (f.planned) continue;
    const hit = f.route === '/' ? pathname === '/' : pathname === f.route || pathname.startsWith(`${f.route}/`);
    if (hit && (!best || f.route.length > best.route.length)) best = f;
  }
  return best;
}

// The row of the screen the drawer was opened on: the longest route the path starts with (so /plan/wishlist is
// Wensenlijst, /plan/proposal is Plan); '/' only on Today itself.
export function currentFeatureKey(pathname: string): string | null {
  return currentFeature(pathname)?.key ?? null;
}

// The group of that row, which the drawer always opens; none for Instellingen or a screen with no row.
export function groupOf(pathname: string): FeatureGroup | null {
  const g = currentFeature(pathname)?.group;
  return g && g !== 'footer' ? g : null;
}
