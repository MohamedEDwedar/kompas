import type { Db } from '../db';
import { cashLog } from '../schema';

// Phase 6b Task 6 (§15.14): a cash purchase noted by hand (Sheet/Cash) or by chat (Phase 8).
export async function addCashLog(db: Db, r: { amountCents: number; categoryId: number; note?: string | null; source?: 'manual' | 'chat' }, now: Date): Promise<number> {
  const [row] = await db.insert(cashLog).values({ spentAt: now.toISOString(), amountCents: r.amountCents, categoryId: r.categoryId, note: r.note ?? null, source: r.source ?? 'manual' }).returning({ id: cashLog.id });
  return row.id;
}
