import { eq, sql } from 'drizzle-orm';
import type { Db } from '../db';
import { accounts, goals, liabilities, mailSenders, provisions } from '../schema';
import { savedCentsOf } from './goals';
import { countCommitmentsToConfirm } from './commitments';
import { countIncomeSourcesToConfirm } from './income';
import { HUB_COUNTS } from '../demo/plan';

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
      isBuffer: goals.isBuffer,
      accountConnectionId: accounts.connectionId,
      accountBalanceCents: accounts.balanceCents,
    })
    .from(goals)
    .leftJoin(accounts, eq(goals.savingsAccountId, accounts.id))
    .where(eq(goals.isBuffer, 1))
    .limit(1);

  return {
    provisionsMonthlyCents: provisionsRow?.v ?? 0,
    savingsMonthlyCents: savingsRow?.v ?? 0,
    liabilitiesOutstandingCents: liabilitiesRow?.v ?? 0,
    buffer: b ? { targetCents: b.targetCents, savedCents: savedCentsOf(b), monthlyCents: b.monthlyContributionCents } : null,
  };
}

// Plan hub (Task 5/6): "12 vaste lasten", "2 inkomen", "2 afzenders" (prototype/parts/3-scan-plan.html's
// three chip badges) are hand-authored demo counts the fixture's own tables don't back 1:1 (task-5-fix1.md
// ruling R5) — real once the fixed-cost confirm queue, income-source list and inbox-sender list exist for
// real; in demo mode this returns the prototype's own literal numbers. In non-demo mode the badges count
// items still waiting to be confirmed (task-5-fix2.md ruling W4), the same "sure" detector rule the
// confirm queue itself uses (commitments.ts's countCommitmentsToConfirm / income.ts's
// countIncomeSourcesToConfirm), not every active row.
export async function getHubCounts(db: Db, demo: boolean): Promise<{ fixed: number; income: number; senders: number }> {
  if (demo) return HUB_COUNTS;
  const [fixed, income, proposed] = await Promise.all([countCommitmentsToConfirm(db), countIncomeSourcesToConfirm(db), db.select({ id: mailSenders.id }).from(mailSenders).where(eq(mailSenders.status, 'proposed'))]);
  // Phase 6c: the mail senders discovery proposed.
  return { fixed, income, senders: proposed.length };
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
