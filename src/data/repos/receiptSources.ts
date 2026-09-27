import { and, count, eq, gte, lte } from 'drizzle-orm';
import type { Db } from '../db';
import { receipts, receiptSources } from '../schema';

// Phase 7 (phone spec §24.2): the status of each store receipt source — Settings → Bonnen and the failure alert.
export type SourceRow = typeof receiptSources.$inferSelect;

export async function getSourceRow(db: Db, sourceId: string): Promise<SourceRow | null> {
  const [r] = await db.select().from(receiptSources).where(eq(receiptSources.sourceId, sourceId));
  return r ?? null;
}
export const listSourceRows = (db: Db) => db.select().from(receiptSources);

/** Merges the given fields into the source's row (made on first write). */
export async function upsertSourceRow(db: Db, row: Partial<Omit<SourceRow, 'updatedAt'>> & { sourceId: string }, now: Date = new Date()): Promise<void> {
  const { sourceId, ...patch } = row;
  await db.insert(receiptSources).values({ sourceId, ...patch, updatedAt: now.toISOString() })
    .onConflictDoUpdate({ target: receiptSources.sourceId, set: { ...patch, updatedAt: now.toISOString() } });
}

/** Receipts from one source bought in the cycle (the "12 bonnen" of a source's row). */
export async function countReceiptsThisCycle(db: Db, sourceId: string, cycleStart: string, cycleEnd: string): Promise<number> {
  const [r] = await db.select({ n: count() }).from(receipts)
    .where(and(eq(receipts.source, sourceId as typeof receipts.$inferSelect.source), gte(receipts.purchasedAt, cycleStart), lte(receipts.purchasedAt, `${cycleEnd}T23:59:59`)));
  return r?.n ?? 0;
}
