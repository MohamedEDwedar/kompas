import { eq } from 'drizzle-orm';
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
  isBuffer: boolean;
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
    isBuffer: !!g.isBuffer,
  }));
}
