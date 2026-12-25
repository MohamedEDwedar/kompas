import { eq } from 'drizzle-orm';
import type { PlannedSaving } from '@/engine/savings';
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

export async function listGoals(db: Db): Promise<GoalRow[]> {
  const rows = await db
    .select({
      id: goals.id,
      label: goals.label,
      targetCents: goals.targetCents,
      monthlyContributionCents: goals.monthlyContributionCents,
      deadline: goals.deadline,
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
  }));
}
