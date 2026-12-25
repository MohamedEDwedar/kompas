import type { Db } from '@/data/db';

/** What was shared, and what was settled up, on a joint account before it was marked. */
export interface BeforeJoint { payments: number; settled: number }
export const beforeJoint = async (_db: Db, _now: Date): Promise<BeforeJoint> => ({ payments: 0, settled: 0 }); // not built yet
export const takeBackBefore = async (_db: Db, _now: Date): Promise<BeforeJoint> => ({ payments: 0, settled: 0 }); // not built yet
