import { and, eq } from 'drizzle-orm';
import type { SavingPlan } from '@/engine/afford';
import { cycleForDay } from '@/engine/cycle';
import { savedBeforeCents } from '@/engine/savings';
import { addDays } from '@/lib/dateMath';
import { atomic } from '../atomic';
import type { Db } from '../db';
import { goals } from '../schema';
import { currentCycle } from './engineInputs';
import { planOf } from './goals';
import { addWish } from './wishlist';

/**
 * "Save as a savings goal" (Clarity C7, P-5): a goal that counts in the periods of the plan only, and the wish it is for. The goal saves your part and stays on
 * this phone: a shared one would come off your partner's Left to spend too. The wish has the whole price and comes up on the day the plan is ready.
 */
export const savePlannedWish = (db: Db, w: { label: string; fullCents: number; yourCents: number; plan: SavingPlan }, now: Date): Promise<number> => atomic(db, async () => {
  const [{ id: goalId }] = await db.insert(goals).values({
    label: w.label, targetCents: w.yourCents, monthlyContributionCents: w.plan.perPeriodCents, startsOn: w.plan.startsOn, deadline: w.plan.readyOn, isBuffer: 0, active: 1, private: 1, updatedAt: now.toISOString(),
  }).returning({ id: goals.id });
  return addWish(db, { label: w.label, amountCents: w.fullCents, yourCents: w.yourCents < w.fullCents ? w.yourCents : null, fitsOn: w.plan.readyOn, goalId }, now);
});

/**
 * A plan ends with its wish: bought on `day`, or let go. The periods that are over keep what it took off them; from the one that holds `day` on it takes nothing
 * more. Returned is what those had put aside, which that period does not have to pay again. Null: there is no plan (any more).
 */
export async function closePlan(db: Db, goalId: number | null | undefined, day: string, now: Date): Promise<number | null> {
  if (goalId == null) return null;
  const [g] = await db.select().from(goals).where(and(eq(goals.id, goalId), eq(goals.active, 1)));
  const plan = g && planOf(g);
  if (!plan) return null;
  const { payday, salaryDates } = await currentCycle(db, now);
  const period = cycleForDay(payday, day, salaryDates), last = addDays(period.start, -1);
  await db.update(goals).set({ active: 0, deadline: plan.deadline < last ? plan.deadline : last, updatedAt: now.toISOString() }).where(eq(goals.id, goalId));
  return savedBeforeCents(plan, period);
}
