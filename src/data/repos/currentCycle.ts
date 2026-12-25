import { and, desc, eq, gte, sql } from 'drizzle-orm';
import type { Db } from '../db';
import { transactions } from '../schema';
import { cycleFor, type Cycle } from '@/engine/cycle';
import { getClock } from '@/lib/clock';
import { monthsAgo } from '@/lib/dateMath';
import { getSetting } from './settings';

// The period of today, apart from the engine's inputs: the writers of shared records need it too (countedOn.ts), and those are loaded before the readers.

// Booking dates of the main income's credits in the last 14 months, newest first: the early-salary snap.
export async function listSalaryDates(db: Db): Promise<string[]> {
  // One statement: the first active primary source is a subquery, not a round trip (Q2 added this read to every screen).
  const since = monthsAgo(getClock()(), 14);
  const rows = await db
    .select({ d: transactions.bookingDate })
    .from(transactions)
    .where(and(eq(transactions.incomeSourceId, sql`(select id from income_sources where is_primary = 1 and active = 1 limit 1)`), gte(transactions.bookingDate, since)))
    .orderBy(desc(transactions.bookingDate));
  return rows.map((r) => r.d);
}

/**
 * The one current cycle every screen uses: the payday plus the salary's real credit dates (the early-salary snap), as
 * Today shows it. A missing payday is the calendar month (the engine's own fallback). The demo has no real salary.
 */
export async function currentCycle(db: Db, now: Date, o: { payday?: number | null; demo?: boolean } = {}): Promise<{ cycle: Cycle; payday: number | null; salaryDates: string[] }> {
  const payday = o.payday !== undefined ? o.payday : (await getSetting<number>(db, 'payday')) ?? null;
  const salaryDates = o.demo || payday == null ? [] : await listSalaryDates(db);
  return { cycle: cycleFor(payday, now, salaryDates), payday, salaryDates };
}
