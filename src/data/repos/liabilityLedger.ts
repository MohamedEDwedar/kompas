import type { Db } from '../db';

/** Called after a liability's purchases or payments changed. Task 21 (Outstanding lane) makes it recompute the derived balance; until then it does nothing. */
export async function afterLiabilityChange(_db: Db, _liabilityId: number, _now: Date): Promise<void> {}
