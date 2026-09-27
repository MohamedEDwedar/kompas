import { and, eq } from 'drizzle-orm';
import type { Db } from '../db';
import { accounts, commitments, goals, incomeSources } from '../schema';
import { getSetting } from './settings';

// F21 (docs/DECISIONS.md #17): the Buffer goal comes first. Target = 1 × the confirmed monthly fixed costs
// (quarterly ÷ 3, yearly ÷ 12), 3 × once six cycles have closed (Phase 3 writes settings.closedCycles);
// contribution = 10 % of the main income; the balance source is the first savings account, if any.
// Idempotent: an existing Buffer goal is returned as is.
export async function ensureBufferGoal(db: Db): Promise<number | null> {
  const [existing] = await db.select({ id: goals.id }).from(goals).where(and(eq(goals.isBuffer, 1), eq(goals.active, 1)));
  if (existing) return existing.id;
  const [primary] = await db.select({ amountCents: incomeSources.amountCents }).from(incomeSources).where(and(eq(incomeSources.isPrimary, 1), eq(incomeSources.active, 1)));
  if (!primary) return null;
  const fixed = await db.select({ amountCents: commitments.amountCents, cadence: commitments.cadence }).from(commitments).where(and(eq(commitments.confirmed, 1), eq(commitments.active, 1)));
  const perMonth = fixed.reduce((a, c) => a + (c.cadence === 'monthly' ? c.amountCents : c.cadence === 'quarterly' ? c.amountCents / 3 : c.amountCents / 12), 0);
  const multiple = ((await getSetting<number>(db, 'closedCycles')) ?? 0) >= 6 ? 3 : 1;
  const [savings] = await db.select({ id: accounts.id }).from(accounts).where(eq(accounts.role, 'savings')).limit(1);
  const [row] = await db
    .insert(goals)
    .values({ label: 'Buffer', targetCents: Math.round(perMonth * multiple), monthlyContributionCents: Math.round(primary.amountCents / 10), savingsAccountId: savings?.id ?? null, isBuffer: 1, active: 1 })
    .returning({ id: goals.id });
  return row.id;
}
