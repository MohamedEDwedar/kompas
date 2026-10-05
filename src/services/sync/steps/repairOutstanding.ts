import { and, eq, isNull } from 'drizzle-orm';
import type { Db } from '@/data/db';
import { alerts, liabilities } from '@/data/schema';
import { afterLiabilityChange } from '@/data/repos/liabilityLedger';
import { answerPayLater } from '@/data/repos/rules';
import { getSetting, setSetting } from '@/data/repos/settings';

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
