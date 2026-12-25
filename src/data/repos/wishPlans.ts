import { and, eq } from 'drizzle-orm';
import { cycleForDay } from '@/engine/cycle';
import { savedBeforeCents } from '@/engine/savings';
import { addDays } from '@/lib/dateMath';
import type { Db } from '../db';
import { goals } from '../schema';
import { planOf } from './goals';
import { listSalaryDates } from './salary';
import { getSetting } from './settings';

/**
 * Clarity C7 (P-5). A saving plan ends with its wish: bought on `day`, or let go. The periods that are over keep what it took off them; from the one that holds
 * `day` on it takes nothing more. Returned is what those had put aside, which that period does not have to pay again. Null: there is no plan (any more).
 * The household's adapter for wishes uses this too, so nothing here may import the sharing code (record.ts registers the adapters while it loads).
 */
export async function closePlan(db: Db, goalId: number | null | undefined, day: string, now: Date): Promise<number | null> {
  if (goalId == null) return null;
  const [g] = await db.select().from(goals).where(and(eq(goals.id, goalId), eq(goals.active, 1)));
  const plan = g && planOf(g);
  if (!plan) return null;
  const payday = (await getSetting<number>(db, 'payday')) ?? null;
  const period = cycleForDay(payday, day, payday == null ? [] : await listSalaryDates(db)), last = addDays(period.start, -1);
  await db.update(goals).set({ active: 0, deadline: plan.deadline < last ? plan.deadline : last, updatedAt: now.toISOString() }).where(eq(goals.id, goalId));
  return savedBeforeCents(plan, period);
}
