import type { IconName } from '@/components/icons.gen';

// The side navigation's one registry (spec 2026-09-27 §2.2; prototype/parts/5b-extra-sheets.html `sh-menu`): the
// drawer renders these rows in this order, so adding a feature is one entry here. `labelId` is an i18n id;
// `badge` names the count shown at the row's end (Te doen: open tasks, Inbox: unread alerts).
export type FeatureGroup = 'money' | 'todo' | 'tools';
export interface Feature { key: string; route: string; icon: IconName; labelId: string; group: FeatureGroup; badge?: 'openTasks' | 'unreadAlerts' }

export const FEATURES: Feature[] = [
  { key: 'index', route: '/', icon: 'sun', labelId: 'vandaag', group: 'money' },
  { key: 'transactions', route: '/transactions', icon: 'tx', labelId: 'transacties', group: 'money' },
  { key: 'plan', route: '/plan', icon: 'plan', labelId: 'plan', group: 'money' },
  { key: 'insights', route: '/insights', icon: 'insight', labelId: 'inzicht', group: 'money' },
  { key: 'todo', route: '/todo', icon: 'todo', labelId: 'te-doen', group: 'todo', badge: 'openTasks' },
  { key: 'inbox', route: '/inbox', icon: 'inbox', labelId: 'inbox', group: 'todo', badge: 'unreadAlerts' },
  { key: 'chat', route: '/chat', icon: 'chat', labelId: 'chat', group: 'tools' },
  { key: 'scan', route: '/scan', icon: 'camera', labelId: 'scannen', group: 'tools' },
  { key: 'wishlist', route: '/plan/wishlist', icon: 'bookmark', labelId: 'wensenlijst', group: 'tools' },
  { key: 'what-if', route: '/plan/what-if', icon: 'activity', labelId: 'wat-als', group: 'tools' },
];

// The footer row, below a rule.
export const SETTINGS_FEATURE: Feature = { key: 'settings', route: '/settings', icon: 'settings', labelId: 'instellingen', group: 'tools' };

// Group titles, in drawer order.
export const GROUP_LABEL: Record<FeatureGroup, string> = { money: 'geld', todo: 'te-doen-berichten', tools: 'hulpmiddelen' };

// The row of the screen the drawer was opened on: the longest route the path starts with (so /plan/wishlist is
// Wensenlijst, /plan/budgets is Plan); '/' only on Today itself.
export function currentFeatureKey(pathname: string): string | null {
  let best: Feature | null = null;
  for (const f of [...FEATURES, SETTINGS_FEATURE]) {
    const hit = f.route === '/' ? pathname === '/' : pathname === f.route || pathname.startsWith(`${f.route}/`);
    if (hit && (!best || f.route.length > best.route.length)) best = f;
  }
  return best?.key ?? null;
}
