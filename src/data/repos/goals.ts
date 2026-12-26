import { eq, sql, type SQL } from 'drizzle-orm';
import { MONTH_DAYS, type PlannedSaving } from '@/engine/savings';
import type { Db } from '../db';
import { accounts, goals } from '../schema';

export interface GoalRow {
  id: number;
  label: string;
  targetCents: number;
  monthlyContributionCents: number;
  deadline: string | null;
  savingsAccountShort: string;
  manualBalanceCents: number;
  /** What the goal shows as saved: see savedCentsOf. */
  savedCents: number;
  isBuffer: boolean;
  /** The goal of a saving plan (engine/savings.ts), which says what is put aside: `savedCents` is 0 there, for it is not money for a bad month. */
  plan?: PlannedSaving;
}

/**
 * DECISIONS #2: the Buffer reads the balance its bank-connected savings account last reported; until a bank
 * reports one (or for any other goal, which may share the account) the owner's own figure stands.
 */
export function savedCentsOf(g: { isBuffer: number | boolean; manualBalanceCents: number | null; accountConnectionId: number | null; accountBalanceCents: number | null }): number {
  if (g.isBuffer && g.accountConnectionId != null && g.accountBalanceCents != null) return g.accountBalanceCents;
  return g.manualBalanceCents ?? 0;
}

/** The saving plan of a goal that has one (Clarity C7, P-5). */
export const planOf = (g: { startsOn: string | null; deadline: string | null; monthlyContributionCents: number; targetCents: number }): PlannedSaving | undefined =>
  (g.startsOn && g.deadline ? { startsOn: g.startsOn, deadline: g.deadline, monthlyCents: g.monthlyContributionCents, targetCents: g.targetCents } : undefined);

/** The parts of a plan that have come by the end of a period, as `parts` in engine/savings.ts. */
const partsBy = (end: SQL): SQL => sql`cast(round((julianday(${end}, '+1 day') - julianday(g.starts_on)) / ${sql.raw(String(MONTH_DAYS))}) as integer)`;
/**
 * What the goals take off the period from `start` to `end`, the one place that says it, for every reader of Left to spend: an ordinary goal its monthly amount as long
 * as it is active; the goal of a saving plan its part of that period, as plannedInCents (engine/savings.ts) has it. A plan that ended early has its last day
 * moved (repos/wishPlans.ts), so the periods that are over do not change.
 */
export const savingsIn = (start: SQL, end: SQL): SQL => sql`(select coalesce(sum(case when g.starts_on is null then g.monthly_contribution_cents
      else max(0, min(g.monthly_contribution_cents, g.target_cents - g.monthly_contribution_cents * max(0, ${partsBy(end)} - 1))) end), 0)
    from goals g where case when g.starts_on is null then g.active = 1 else g.starts_on <= ${end} and g.deadline >= ${start} end)`;

export async function listGoals(db: Db): Promise<GoalRow[]> {
  const rows = await db
    .select({
      id: goals.id,
      label: goals.label,
      targetCents: goals.targetCents,
      monthlyContributionCents: goals.monthlyContributionCents,
      deadline: goals.deadline,
      startsOn: goals.startsOn,
      manualBalanceCents: goals.manualBalanceCents,
      isBuffer: goals.isBuffer,
      accountName: accounts.name,
      accountConnectionId: accounts.connectionId,
      accountBalanceCents: accounts.balanceCents,
    })
    .from(goals)
    .leftJoin(accounts, eq(goals.savingsAccountId, accounts.id))
    .where(eq(goals.active, 1));
  return rows.map((g) => ({
    id: g.id,
    label: g.label,
    targetCents: g.targetCents,
    monthlyContributionCents: g.monthlyContributionCents,
    deadline: g.deadline,
    savingsAccountShort: g.accountName?.split(' ').pop() ?? '',
    manualBalanceCents: g.manualBalanceCents ?? 0,
    savedCents: savedCentsOf(g),
    isBuffer: !!g.isBuffer,
    plan: planOf(g),
  }));
}
