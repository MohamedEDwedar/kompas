import type { Db } from '../db';

/** Marks an account as one of the two together, or as an account of the owner alone again. */
export async function setJoint(_db: Db, _accountId: number, _on: boolean, _now: Date, _o: { counts?: boolean } = {}): Promise<void> { /* not built yet */ }
