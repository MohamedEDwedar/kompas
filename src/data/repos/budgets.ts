import { amsterdamWindow } from '@/lib/dateMath';
import { and, asc, eq, gte, isNull, lt, lte, sql, type SQL } from 'drizzle-orm';
import type { Db } from '../db';
import { budgets, cashLog, categories, referenceBudgets, transactions } from '../schema';
import { budgetShare, parseShareDeltas, shareDeltasJson } from './myShare';
import { getSetting } from './settings';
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

/**
 * Every budget with its spend in the cycle (variable debits that are not a fixed cost, less refunds in the same category, as the headline figure does, at your share of what
 * is shared, plus cash noted by hand) and its Nibud line. Performance A: one statement (it was five): per budget, scalar subqueries over the category's own index
 * range (category_id, booking_date) of the cycle. `household` (the setting) when the caller has read it already.
 */
export async function listBudgetsWithSpend(db: Db, cycleStart: string, cycleEnd: string, household?: string | null): Promise<BudgetWithSpend[]> {
  // F17 (Phase 3): the Nibud line comes from reference_budgets for the household type setting (nothing sets it
  // since the Nibud profile sheet went: the default household, single), falling back to the budget row's own reference; the newest year wins.
  const hh = household === undefined ? await getSetting<string>(db, 'householdType') : household;
  const win = amsterdamWindow(cycleStart, cycleEnd);
  const rows = (await db.values<BudgetTuple>(sql`
    select b.category_id, c.key, c.name, b.limit_cents, b.reference_cents, b.median_cents,
      (select -coalesce(sum(t.amount_cents), 0) from transactions t
        where t.category_id = b.category_id and t.booking_date >= ${cycleStart} and t.booking_date <= ${cycleEnd} and t.commitment_id is null),
      (select coalesce(sum(l.amount_cents), 0) from cash_log l where l.category_id = b.category_id and l.spent_at >= ${win.from} and l.spent_at < ${win.to}),
      (select r.monthly_cents from reference_budgets r where r.category_id = b.category_id and r.household_type = ${hh ?? 'single'} order by r.valid_year desc limit 1),
      ${onFirstBudget(shareDeltasJson(cycleStart, cycleEnd))}
    from budgets b join categories c on c.id = b.category_id
    order by b.id`)) as unknown as BudgetTuple[]; // prototype BUDGETS order (7-js.html); never rely on SQLite's scan order
  const deltas = parseShareDeltas(rows.find((r) => r[9] != null)?.[9]);
  // Variable spend excludes commitment rows (fixed costs), same rule as src/data/demo/fixture.ts's own comment and
  // Stage 0's fixture.test.ts; Phase 6b (§15.14): cash noted by hand counts in its own category.
  return rows.map(([categoryId, key, label, limitCents, referenceCents, medianCents, spent, cash, ref]) => ({
    categoryId, key, label, limitCents, medianCents,
    referenceCents: ref ?? referenceCents,
    spentCents: Math.max(0, Number(spent) + budgetShare(deltas, key)) + Number(cash),
  }));
}
type BudgetTuple = [categoryId: number, key: string, label: string, limitCents: number, referenceCents: number | null, medianCents: number | null, spent: number, cash: number, ref: number | null, share: unknown];

/** A value for the whole read that rides on one row of `budgets b` (no statement of its own). */
export const onFirstBudget = (value: SQL): SQL => sql`case when b.id = (select min(id) from budgets) then ${value} end`;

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
