import type { Db } from '@/data/db';
import { currentCycle } from '@/data/repos/engineInputs';
import { firstBooking } from '@/data/repos/money';
import type { PeriodEnv } from '@/engine/period';
import { amsterdamDay } from '@/lib/dates';

/** What decides a period's days: the payday, the salary's real dates and today. Enough for a reader that shows no arrows. */
export async function cycleEnv(db: Db, now: Date): Promise<PeriodEnv> {
  const { payday, salaryDates } = await currentCycle(db, now);
  return { payday, today: amsterdamDay(now), salaryDates, firstBooking: null };
}

/** `cycleEnv` and the first booking, which is how far back the period picker may step. */
export async function periodEnv(db: Db, now: Date): Promise<PeriodEnv> {
  return { ...(await cycleEnv(db, now)), firstBooking: await firstBooking(db) };
}
