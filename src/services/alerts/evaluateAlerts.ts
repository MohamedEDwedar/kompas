import type { Db } from '@/data/db';
import { buildAlertContext } from './context';
import { evaluate } from './evaluate';

// The sync's alert step (phone spec §12.1: every alert is evaluated at sync). Phase 5 introduced this entry point;
// Phase 6a builds the rule context and runs the pure rules (rules.ts). Returns how many alerts were new.
export async function evaluateAlerts(db: Db, now: Date, extras: { newTransactionIds: number[] } = { newTransactionIds: [] }): Promise<number> {
  return (await evaluate(db, await buildAlertContext(db, now, extras))).inserted;
}
