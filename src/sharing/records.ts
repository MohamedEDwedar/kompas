import type { Hlc } from './hlc';

export type SharedType = 'list' | 'listItem' | 'wish' | 'purchase' | 'goal' | 'task' | 'member';
export interface ChangeRecord { id: string; entity: { type: SharedType; shareId: string }; field: string; value: unknown; hlc: Hlc; author: string; keyGen: number }
