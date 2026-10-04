import type { Hlc } from './hlc';

export type SharedType = 'list' | 'listItem' | 'wish' | 'purchase' | 'goal' | 'task' | 'split' | 'settle' | 'member';
export interface ChangeRecord { id: string; entity: { type: SharedType; shareId: string }; field: string; value: unknown; hlc: Hlc; author: string; keyGen: number }

/** A list's items are switched with the list: the one place that says so. */
export const switchOf = (t: SharedType): SharedType => (t === 'listItem' ? 'list' : t);
