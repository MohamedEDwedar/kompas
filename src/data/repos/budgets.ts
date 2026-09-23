import { and, asc, eq, gte, isNull, lt, lte, sql } from 'drizzle-orm';
import type { Db } from '../db';
import { budgets, categories, transactions } from '../schema';
import { DISCRETIONARY_KEYS, PROPOSED_CENTS } from '../demo/proposal';

export interface BudgetWithSpend {
  categoryId: number;
  key: string;
  label: string;
  limitCents: number;
  spentCents: number;
  referenceCents: number | null;
  medianCents: number | null;
}

export async function listBudgetsWithSpend(db: Db, cycleStart: string, cycleEnd: string): Promise<BudgetWithSpend[]> {
  const budgetRows = await db
    .select({
      categoryId: budgets.categoryId,
      key: categories.key,
      label: categories.name,
      limitCents: budgets.limitCents,
      referenceCents: budgets.referenceCents,
      medianCents: budgets.medianCents,
    })
    .from(budgets)
    .innerJoin(categories, eq(budgets.categoryId, categories.id))
    .orderBy(asc(budgets.id)); // prototype BUDGETS order (7-js.html); never rely on SQLite's scan order

  const spendRows = await db
    .select({
      categoryId: transactions.categoryId,
      spentCents: sql<number>`-coalesce(sum(${transactions.amountCents}), 0)`.mapWith(Number),
    })
    .from(transactions)
    .where(
      and(
        gte(transactions.bookingDate, cycleStart),
        lte(transactions.bookingDate, cycleEnd),
        lt(transactions.amountCents, 0),
        // Variable spend excludes commitment rows (fixed costs), same rule as src/data/demo/fixture.ts's
        // own comment and Stage 0's fixture.test.ts.
        isNull(transactions.commitmentId),
      ),
    )
    .groupBy(transactions.categoryId);
  const spentByCategory = new Map(spendRows.map((r) => [r.categoryId, r.spentCents]));

  return budgetRows.map((b) => ({
    ...b,
    spentCents: spentByCategory.get(b.categoryId) ?? 0,
  }));
}

export interface ProposalOverrides {
  discretionaryKeys: Set<string>;
  proposedCents: Record<string, number>;
}

// PlanProposal's demo cut set (task-5-fix1.md ruling R5) — see src/data/demo/proposal.ts. Non-demo mode
// has no real "discretionary"/proposed-amount source yet (Phase 8), so it returns an empty override:
// propose() then treats every budget as non-discretionary and falls back to each one's own medianCents.
export async function getProposalOverrides(_db: Db, demo: boolean): Promise<ProposalOverrides> {
  if (!demo) return { discretionaryKeys: new Set(), proposedCents: {} };
  return { discretionaryKeys: new Set(DISCRETIONARY_KEYS), proposedCents: PROPOSED_CENTS };
}
