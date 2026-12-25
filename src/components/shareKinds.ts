import { CATEGORY_KEY } from '@/lib/categoryKeys';
import type { IconName } from './icons.gen';
import type { SendKind, ShareKind } from '@/hooks/useSharing';

// prototype/parts/areas/settings-sheets.html Sheet/ShareTypes and settings-screens.html `What is shared`: each switch's icon, hue and words.
// `sub` is the sheet's second line; lists and wishes append their count (`counted`).
export const KIND_ROWS: { kind: ShareKind; icon: IconName; hue: string; label: string; sub: string; counted?: 'list' | 'wish' }[] = [
  { kind: 'list', icon: 'list', hue: CATEGORY_KEY.delivery, label: 'Shopping lists', sub: 'lists, items and ticks', counted: 'list' },
  { kind: 'wish', icon: 'bookmark', hue: CATEGORY_KEY.coffee, label: 'Wishes', sub: 'what, price and decision day', counted: 'wish' },
  { kind: 'purchase', icon: 'receipt', hue: 'vers', label: 'Receipts', sub: 'Every e-mail receipt, earlier ones too, with its items.' },
  { kind: 'goal', icon: 'star', hue: CATEGORY_KEY.savings, label: 'Savings goals', sub: 'the goal, its target and amounts only' },
  { kind: 'task', icon: 'todo', hue: CATEGORY_KEY.subscriptions, label: 'To-dos you typed', sub: 'never to-dos from your e-mail' },
];

/** Send changes: the same rows, then what has no switch, with the icon, hue and words the import sheet gives it. */
export const SEND_ROWS: { kind: SendKind; icon: IconName; hue: string; label: string }[] = [
  ...KIND_ROWS,
  { kind: 'split', icon: 'users', hue: CATEGORY_KEY.subscriptions, label: 'Shared costs' },
  { kind: 'settle', icon: 'check', hue: CATEGORY_KEY.savings, label: 'Settle-ups' },
];
