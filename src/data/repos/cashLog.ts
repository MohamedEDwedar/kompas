import { and, eq, isNull } from 'drizzle-orm';
import type { Db } from '../db';
import { cashLog } from '../schema';

// Phase 6b Task 6 (§15.14): a cash purchase noted by hand (Sheet/Cash) or by chat (Phase 8).
export async function addCashLog(db: Db, r: { amountCents: number; categoryId: number; note?: string | null; source?: 'manual' | 'chat' }, now: Date): Promise<number> {
  const [row] = await db.insert(cashLog).values({ spentAt: now.toISOString(), amountCents: r.amountCents, categoryId: r.categoryId, note: r.note ?? null, source: r.source ?? 'manual' }).returning({ id: cashLog.id });
  return row.id;
}

/** Phase 8 (chat): this run's own cash note (same `now`, amount, category, note), so a repeated tool call logs it once. A second purchase later the same day is a new one. */
export async function sameCashLogId(db: Db, r: { amountCents: number; categoryId: number; note: string | null }, now: Date): Promise<number | null> {
  const [row] = await db.select({ id: cashLog.id }).from(cashLog)
    .where(and(eq(cashLog.spentAt, now.toISOString()), eq(cashLog.amountCents, r.amountCents), eq(cashLog.categoryId, r.categoryId), r.note == null ? isNull(cashLog.note) : eq(cashLog.note, r.note))).limit(1);
  return row?.id ?? null;
}
