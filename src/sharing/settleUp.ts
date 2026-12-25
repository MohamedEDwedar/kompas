import type { Db } from '@/data/db';
import { matchSettlements } from './settle';

// Not built yet (C8, Task 3): the tests come first. The step is what S2 did, the rest does nothing.
export { linkSettlement } from './settle';
export const settleStep = matchSettlements;
export const undoSettlement = async (_db: Db, _shareId: string, _now: Date): Promise<boolean> => false;
export const notASettlement = async (_db: Db, _transactionId: number): Promise<boolean> => false;
export const settlementsFor = async (_db: Db, _transactionId: number): Promise<{ shareId: string; memberId: string; name: string }[]> => [];
export const linkPayment = async (_db: Db, _shareId: string, _transactionId: number): Promise<boolean> => false;
