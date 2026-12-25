import type { Db } from '@/data/db';

// Stubs: the tests come first.
export const monthKey = (_now: Date): string => '';
export const charsThisMonth = async (_db: Db, _now: Date): Promise<number> => -1;
export const addChars = async (_db: Db, _now: Date, _n: number): Promise<void> => undefined;
export const canSpend = async (_db: Db, _now: Date, _n: number): Promise<boolean> => false;
