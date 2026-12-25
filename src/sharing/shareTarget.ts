import type { Db } from '@/data/db';
import type { DefaultSplit } from './defaults';

// Not built yet (C8, Task 5): the tests come first.
export type ShareTarget = { kind: 'transaction' | 'receipt' | 'commitment' | 'list'; id: number };
export const isShared = async (_db: Db, _t: ShareTarget): Promise<boolean> => false;
export const canShare = async (_db: Db, _t: ShareTarget): Promise<true | string> => 'gone';
export const setShared = async (_db: Db, _t: ShareTarget, _on: boolean, _o: { payerId?: string; split?: DefaultSplit }, _now: Date): Promise<void> => undefined;
