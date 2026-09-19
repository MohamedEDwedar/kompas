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

// Accounts sheet (Task 8): "NL•• •••• 5678 · savings goal Buffer" needs the goal name for the account it
// saves into. A savings account can back more than one goal (the demo's account 2 backs both Buffer and
// Nieuwe laptop); the buffer goal wins the label since it's the one the prototype shows.
export async function goalLabelsBySavingsAccount(db: Db): Promise<Map<number, string>> {
  const rows = await db
    .select({ savingsAccountId: goals.savingsAccountId, label: goals.label, isBuffer: goals.isBuffer })
    .from(goals)
    .where(eq(goals.active, 1));
  const out = new Map<number, string>();
  for (const r of rows) {
    if (r.savingsAccountId == null) continue;
    if (r.isBuffer || !out.has(r.savingsAccountId)) out.set(r.savingsAccountId, r.label);
  }
  return out;
}
