import { and, eq } from 'drizzle-orm';
import { monthlyFixedCents } from '@/engine/budget';
import { ESTIMATE_KEY } from '@/engine/fixedContract';
import { incomeMonthlyCents } from '@/engine/income';
import type { Db } from '../db';
import { accounts, commitments, goals, incomeSources } from '../schema';
import { getSetting } from './settings';

// F21 (docs/DECISIONS.md #17): the Buffer goal comes first. Target = 1 × the confirmed monthly fixed costs
// (quarterly ÷ 3, yearly ÷ 12), 3 × once six cycles have closed (Phase 3 writes settings.closedCycles);
// contribution = 10 % of the main income; the balance source is the first savings account, if any.
// A converted or seeded yearly cost is an estimate, not a bill known from the bank: the target leaves it out (Clarity C6, P-14).
// Idempotent: an existing Buffer goal is returned as is.
export async function ensureBufferGoal(db: Db): Promise<number | null> {
  const [existing] = await db.select({ id: goals.id, targetCents: goals.targetCents }).from(goals).where(and(eq(goals.isBuffer, 1), eq(goals.active, 1)));
  // A Buffer made before any fixed cost was confirmed (the salary usually comes first) still has target 0:
  // it takes its target as soon as there is one. A target the owner set is never touched.
  if (existing && existing.targetCents > 0) return existing.id;
  const [primary] = await db.select({ amountCents: incomeSources.amountCents, cadence: incomeSources.cadence }).from(incomeSources).where(and(eq(incomeSources.isPrimary, 1), eq(incomeSources.active, 1)));
  if (!primary && !existing) return null;
  const fixed = await db.select({ amountCents: commitments.amountCents, cadence: commitments.cadence, key: commitments.merchantKey }).from(commitments).where(and(eq(commitments.confirmed, 1), eq(commitments.active, 1)));
  const months = ((await getSetting<number>(db, 'closedCycles')) ?? 0) >= 6 ? 3 : 1;
  // The months go in before the sum, so that it is rounded once.
  const targetCents = monthlyFixedCents(fixed.map((c) => ({ amountCents: c.amountCents * months, cadence: c.cadence, estimate: ESTIMATE_KEY.test(c.key ?? '') })));
  if (existing) {
    if (targetCents > 0) await db.update(goals).set({ targetCents }).where(eq(goals.id, existing.id));
    return existing.id;
  }
  const [savings] = await db.select({ id: accounts.id }).from(accounts).where(eq(accounts.role, 'savings')).limit(1);
  const [row] = await db
    .insert(goals)
    .values({ label: 'Buffer', targetCents, monthlyContributionCents: Math.round(incomeMonthlyCents(primary!.cadence, primary!.amountCents) / 10), savingsAccountId: savings?.id ?? null, isBuffer: 1, active: 1 })
    .returning({ id: goals.id });
  return row.id;
}
