import { and, eq, isNull } from 'drizzle-orm';
import type { Db } from '@/data/db';
import { alerts, liabilities, liabilityPurchases } from '@/data/schema';
import { afterLiabilityChange } from '@/data/repos/liabilityLedger';
import { answerPayLater } from '@/data/repos/rules';
import { getSetting, setSetting } from '@/data/repos/settings';
import { log } from '@/lib/log';

export const OUTSTANDING_MARKER = 'liabilities.derived.v1';

/** Clarity C1 decision 7, once: a pay-later question still open is applied as Yes (nothing waits any more), and every liability's remainders and balance are derived. */
export async function repairOutstanding(db: Db, now: Date): Promise<{ answered: number; recomputed: number }> {
  if ((await getSetting<string>(db, OUTSTANDING_MARKER)) === 'done') return { answered: 0, recomputed: 0 };
  const open = await db.select({ id: alerts.id }).from(alerts).where(and(eq(alerts.kind, 'paylater_question'), isNull(alerts.acknowledgedAt)));
  for (const q of open) await answerPayLater(db, q.id, true, now);
  const ls = await db.select({ id: liabilities.id }).from(liabilities).where(eq(liabilities.active, 1));
  for (const l of ls) await afterLiabilityChange(db, l.id, now);
  await setSetting(db, OUTSTANDING_MARKER, 'done');
  return { answered: open.length, recomputed: ls.length };
}

export const DIVIDED_MARKER = 'liabilities.derived.v2';

/**
 * Once (25 Dec 2026): which order a payment paid is worked out in another way (engine/outstanding.ts): not one placed later, and what was
 * paid on a refunded order pays no other. Only the derived figures change; a balance the owner typed stays. A liability whose figures did is
 * in the log, by id only. True when one did.
 */
export async function recalcOutstanding(db: Db, now: Date): Promise<boolean> {
  if ((await getSetting<string>(db, DIVIDED_MARKER)) === 'done') return false;
  const figures = async (id: number) => JSON.stringify([
    await db.select({ cents: liabilities.currentBalanceCents, source: liabilities.balanceSource }).from(liabilities).where(eq(liabilities.id, id)),
    await db.select({ id: liabilityPurchases.id, cents: liabilityPurchases.remainingCents }).from(liabilityPurchases).where(eq(liabilityPurchases.liabilityId, id)).orderBy(liabilityPurchases.id),
  ]);
  let changed = false;
  for (const { id } of await db.select({ id: liabilities.id }).from(liabilities).where(eq(liabilities.active, 1))) {
    const before = await figures(id);
    await afterLiabilityChange(db, id, now);
    if ((await figures(id)) === before) continue;
    log.info('repair.outstanding worked out again', { liability: id });
    changed = true;
  }
  await setSetting(db, DIVIDED_MARKER, 'done');
  return changed;
}
