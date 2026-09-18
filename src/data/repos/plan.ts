import { eq, sql } from 'drizzle-orm';
import type { Db } from '../db';
import { goals, liabilities, provisions } from '../schema';

export interface PlanTotals {
  provisionsMonthlyCents: number;
  savingsMonthlyCents: number;
  liabilitiesOutstandingCents: number;
  buffer: { targetCents: number; savedCents: number; monthlyCents: number } | null;
}

export async function planTotals(db: Db): Promise<PlanTotals> {
  const [provisionsRow] = await db
    .select({ v: sql<number>`coalesce(sum(${provisions.monthlySetAsideCents}), 0)`.mapWith(Number) })
    .from(provisions)
    .where(eq(provisions.active, 1));
  const [savingsRow] = await db
    .select({ v: sql<number>`coalesce(sum(${goals.monthlyContributionCents}), 0)`.mapWith(Number) })
    .from(goals)
    .where(eq(goals.active, 1));
  const [liabilitiesRow] = await db
    .select({ v: sql<number>`coalesce(sum(${liabilities.currentBalanceCents}), 0)`.mapWith(Number) })
    .from(liabilities)
    .where(eq(liabilities.active, 1));

  const [b] = await db
    .select({
      targetCents: goals.targetCents,
      manualBalanceCents: goals.manualBalanceCents,
      monthlyContributionCents: goals.monthlyContributionCents,
    })
    .from(goals)
    .where(eq(goals.isBuffer, 1))
    .limit(1);

  return {
    provisionsMonthlyCents: provisionsRow?.v ?? 0,
    savingsMonthlyCents: savingsRow?.v ?? 0,
    liabilitiesOutstandingCents: liabilitiesRow?.v ?? 0,
    buffer: b ? { targetCents: b.targetCents, savedCents: b.manualBalanceCents ?? 0, monthlyCents: b.monthlyContributionCents } : null,
  };
}
