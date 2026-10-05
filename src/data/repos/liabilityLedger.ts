import { eq, sql } from 'drizzle-orm';
import type { Db } from '../db';
import { liabilities, liabilityPayments, liabilityPurchases } from '../schema';
import { deriveRemaining } from '@/engine/outstanding';

/**
 * Called after a liability's purchases or payments changed (and by the receipts lane after a refund or an undo). The open remainders are
 * derived (oldest purchase first, never below zero); the balance follows them unless the owner typed it; with no purchase known and none
 * typed it is unknown (shown as "balance unknown · Edit", counted as 0).
 */
export async function afterLiabilityChange(db: Db, liabilityId: number, now: Date): Promise<void> {
  const [l] = await db.select().from(liabilities).where(eq(liabilities.id, liabilityId));
  if (!l) return;
  const purchases = await db.select().from(liabilityPurchases).where(eq(liabilityPurchases.liabilityId, liabilityId));
  const [paid] = await db.select({ c: sql<number>`coalesce(sum(${liabilityPayments.amountCents}), 0)`.mapWith(Number) }).from(liabilityPayments).where(eq(liabilityPayments.liabilityId, liabilityId));
  const { remaining, balanceCents } = deriveRemaining(purchases.map((p) => ({ id: p.id, amountCents: p.amountCents, createdAt: p.createdAt })), paid?.c ?? 0);
  for (const p of purchases) if (remaining.get(p.id) !== p.remainingCents) await db.update(liabilityPurchases).set({ remainingCents: remaining.get(p.id)! }).where(eq(liabilityPurchases.id, p.id));
  if (l.balanceSource === 'owner') return;
  const total = purchases.reduce((a, p) => a + p.amountCents, 0);
  await db.update(liabilities).set(purchases.length
    ? { balanceSource: 'derived' as const, currentBalanceCents: balanceCents, openingBalanceCents: total, updatedAt: now.toISOString() }
    : { balanceSource: 'unknown' as const, currentBalanceCents: 0, updatedAt: now.toISOString() }).where(eq(liabilities.id, liabilityId));
}
