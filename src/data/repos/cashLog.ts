import { and, eq, isNull } from 'drizzle-orm';
import type { Db } from '../db';
import { amsterdamDay } from '@/lib/dates';
import { cashLog } from '../schema';

// Phase 6b Task 6 (§15.14): a cash purchase noted by hand (Sheet/Cash) or by chat (Phase 8).
export async function addCashLog(db: Db, r: { amountCents: number; categoryId: number; note?: string | null; source?: 'manual' | 'chat' }, now: Date): Promise<number> {
  const [row] = await db.insert(cashLog).values({ spentAt: now.toISOString(), amountCents: r.amountCents, categoryId: r.categoryId, note: r.note ?? null, source: r.source ?? 'manual' }).returning({ id: cashLog.id });
  return row.id;
}

/** Phase 8 (chat): a cash note with the same day, amount, category and note, so a repeated tool call logs it once. */
export async function sameCashLogId(db: Db, r: { amountCents: number; categoryId: number; note: string | null }, now: Date): Promise<number | null> {
  const day = amsterdamDay(now);
  const rows = await db.select({ id: cashLog.id, spentAt: cashLog.spentAt }).from(cashLog)
    .where(and(eq(cashLog.amountCents, r.amountCents), eq(cashLog.categoryId, r.categoryId), r.note == null ? isNull(cashLog.note) : eq(cashLog.note, r.note)));
  return rows.find((x) => amsterdamDay(new Date(x.spentAt)) === day)?.id ?? null;
}
