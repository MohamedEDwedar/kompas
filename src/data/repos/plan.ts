import { eq, sql } from 'drizzle-orm';
import type { Db } from '../db';
import { budgets, commitments, goals, liabilities, provisions, wishlist } from '../schema';

export interface PlanTotals {
  provisionsMonthlyCents: number;
  savingsMonthlyCents: number;
  liabilitiesOutstandingCents: number;
  buffer: { targetCents: number; savedCents: number; monthlyCents: number } | null;
  // Plan hub (Task 5/6): one bundled query for the hub's own row values.
  fixedMonthlyCents: number;
  fixedCount: number;
  budgetsTotalCents: number;
  wishlistParkedCents: number;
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
  const [fixedRow] = await db
    .select({ v: sql<number>`coalesce(sum(${commitments.amountCents}), 0)`.mapWith(Number), n: sql<number>`count(*)`.mapWith(Number) })
    .from(commitments)
    .where(eq(commitments.active, 1));
  const [budgetsRow] = await db.select({ v: sql<number>`coalesce(sum(${budgets.limitCents}), 0)`.mapWith(Number) }).from(budgets);
  const [wishlistRow] = await db
    .select({ v: sql<number>`coalesce(sum(${wishlist.amountCents}), 0)`.mapWith(Number) })
    .from(wishlist)
    .where(eq(wishlist.status, 'parked'));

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
    fixedMonthlyCents: fixedRow?.v ?? 0,
    fixedCount: fixedRow?.n ?? 0,
    budgetsTotalCents: budgetsRow?.v ?? 0,
    wishlistParkedCents: wishlistRow?.v ?? 0,
  };
}

/**
 * The demo's one active liability (Klarna, dueDay 5) — TransactionDetail/PurchasePlan and the
 * Transactions list (Task 9) use its dueDay to compute a pending purchase's next instalment date.
 * There's no per-purchase instalment-plan table yet (fixture.ts: "Phase 6 moves it"), so a purchase's
 * own instalment amount is derived from its own amountCents (Klarna's fixed "pay in 3" plan), not from
 * this row's aggregate instalmentCents (which is the whole outstanding balance's rolled-up plan).
 */
export async function getPrimaryLiabilityDueDay(db: Db): Promise<number | null> {
  const [row] = await db.select({ dueDay: liabilities.dueDay }).from(liabilities).where(eq(liabilities.active, 1)).limit(1);
  return row?.dueDay ?? null;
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
