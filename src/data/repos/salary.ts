import { sql } from 'drizzle-orm';
import { getClock } from '@/lib/clock';
import { monthsAgo } from '@/lib/dateMath';
import type { Db } from '../db';

// A file of its own: the household's adapter for wishes reads it (wishPlans.ts), so nothing here may import the sharing code, as engineInputs.ts does.

/** A credit `t` that is the income `s` itself: at least half of its amount. An employer pays other things too, an expense claim or a bonus (C7, C-22). */
export const IS_INCOME = sql`t.amount_cents > 0 and t.amount_cents * 2 >= s.amount_cents`;

/** Booking dates of the main income's credits in the last 14 months, newest first: the early-salary snap. One statement, every screen reads it. */
export async function listSalaryDates(db: Db): Promise<string[]> {
  const rows = await db.values<[string]>(sql`select t.booking_date from (select id, amount_cents from income_sources where is_primary = 1 and active = 1 limit 1) s
    join transactions t on t.income_source_id = s.id where t.booking_date >= ${monthsAgo(getClock()(), 14)} and ${IS_INCOME} order by t.booking_date desc`);
  return rows.map((r) => r[0]);
}
