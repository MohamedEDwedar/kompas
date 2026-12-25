import { sql, type SQL } from 'drizzle-orm';
import type { Db } from '../db';

export interface ShareDelta { day: string; categoryKey: string; variable: boolean; fixedCost: boolean; payLater: boolean; debit: boolean; cents: number; transactionId: number | null }
// Not written yet: the tests come first.
export const shareDeltasJson = (_from: string, _to: string): SQL => sql`null`;
export const parseShareDeltas = (_json: unknown): ShareDelta[] => [];
export async function shareDeltas(_db: Db, _from: string, _to: string): Promise<ShareDelta[]> { return []; }
