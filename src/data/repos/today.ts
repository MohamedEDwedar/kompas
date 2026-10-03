import { sql } from 'drizzle-orm';
import type { Db } from '../db';
import { settings } from '../schema';
import { log } from '@/lib/log';
import { getClock } from '@/lib/clock';
import { daysBetween } from '@/lib/dateMath';
import type { Cycle } from '@/engine/cycle';
import { setSetting } from './settings';

/*
 * Performance A: Today's reads, each in as few statements as the data allows (useToday ran 52): the settings it needs in
 * one `IN`, its counts in one row of scalar subqueries, the day bars as one GROUP BY. The cycle's own figures come from
 * loadCycleInputs and listBudgetsWithSpend, which are one to three statements each.
 */

/** The settings in `keys`, parsed (a malformed row reads as unset, as getSetting). */
export async function getSettings(db: Db, keys: readonly string[]): Promise<Map<string, unknown>> {
  if (!keys.length) return new Map();
  const rows = await db.values<[string, string]>(sql`select key, value from ${settings} where key in (${sql.join(keys.map((k) => sql`${k}`), sql`, `)})`);
  const out = new Map<string, unknown>();
  for (const [key, value] of rows as unknown as [string, string][]) {
    try {
      out.set(key, JSON.parse(value));
    } catch (e) {
      log.error('getSettings: malformed JSON, treating as unset', { key, error: String(e) });
    }
  }
  return out;
}

/** The main income's credits of the last 14 months, newest first (engineInputs.listSalaryDates, one statement). */
export async function salaryDates(db: Db): Promise<string[]> {
  const since = getClock()();
  since.setMonth(since.getMonth() - 14);
  const rows = await db.values<[string]>(sql`select booking_date from transactions
    where income_source_id = (select id from income_sources where is_primary = 1 and active = 1 limit 1) and booking_date >= ${since.toISOString().slice(0, 10)}
    order by booking_date desc`);
  return (rows as unknown as [string][]).map((r) => r[0]);
}

export interface TodayCounts {
  /** Fixed costs waiting for the owner (Plan → Te bevestigen), sure or not; `onlySure` (the demo) counts the sure ones. */
  commitmentsToConfirm: number;
  receiptsToConfirm: number;
  /** The newest receipt still to confirm (where the chip opens the review). */
  firstReceiptId: number | null;
  /** Transactions with the "?" flag (the weekly review's to-do). */
  needsReviewTx: number;
  buffer: { label: string; monthlyCents: number } | null;
  /** Moved to the owner's own savings accounts in the cycle (0 without a cycle). */
  savingsMovedCents: number;
  provisionsCents: number;
  savingsCents: number;
  liabilitiesCents: number;
}

/** Today's counts and sums in one statement (the audit found them spread over a dozen). */
export async function todayCounts(db: Db, cycle: Cycle | null, o: { onlySure?: boolean } = {}): Promise<TodayCounts> {
  const s = cycle?.start ?? '', e = cycle?.end ?? '';
  const [r] = await db.values<unknown[]>(sql`select
    (select count(*) from commitments where confirmed = 0 and active = 1${o.onlySure ? sql` and case when json_valid(detected_json) then json_extract(detected_json, '$.sure') end = 1` : sql``}),
    (select count(*) from receipts where status in ('parsed', 'needs_review')),
    (select id from receipts where status in ('parsed', 'needs_review') order by purchased_at desc, id desc limit 1),
    (select count(*) from transactions where needs_review = 1),
    (select label from goals where is_buffer = 1 and active = 1 limit 1),
    (select monthly_contribution_cents from goals where is_buffer = 1 and active = 1 limit 1),
    ${cycle ? sql`(select coalesce(-sum(amount_cents), 0) from transactions where booking_date >= ${s} and booking_date <= ${e} and amount_cents < 0
      and counterparty_iban in (select iban from accounts where role = 'savings' and iban is not null))` : sql`0`},
    (select coalesce(sum(monthly_set_aside_cents), 0) from provisions where active = 1),
    (select coalesce(sum(monthly_contribution_cents), 0) from goals where active = 1),
    (select coalesce(sum(current_balance_cents), 0) from liabilities where active = 1)`);
  const v = r as unknown as [number, number, number | null, number, string | null, number | null, number, number, number, number];
  return {
    commitmentsToConfirm: Number(v[0]),
    receiptsToConfirm: Number(v[1]),
    firstReceiptId: v[2] ?? null,
    needsReviewTx: Number(v[3]),
    buffer: v[4] != null ? { label: v[4], monthlyCents: Number(v[5] ?? 0) } : null,
    savingsMovedCents: Number(v[6]),
    provisionsCents: Number(v[7]),
    savingsCents: Number(v[8]),
    liabilitiesCents: Number(v[9]),
  };
}

/**
 * The DayBars: variable spend per day of the cycle up to `today` — debits in a budgeted category that are neither
 * income nor a fixed cost (engine/daily.ts dailySpendCents, as one GROUP BY instead of every cycle row into JS).
 */
export async function dailySpend(db: Db, cycleStart: string, today: string, budgetKeys: string[]): Promise<number[]> {
  const days = Math.max(0, daysBetween(cycleStart, today) + 1);
  const out = new Array<number>(days).fill(0);
  if (!days || !budgetKeys.length) return out;
  const rows = await db.values<[string, number]>(sql`select substr(t.booking_date, 1, 10), -sum(t.amount_cents) from transactions t join categories c on c.id = t.category_id
    where t.booking_date >= ${cycleStart} and t.booking_date <= ${`${today}￿`} and t.amount_cents < 0 and t.income_source_id is null and t.commitment_id is null
      and c.key in (${sql.join(budgetKeys.map((k) => sql`${k}`), sql`, `)})
    group by substr(t.booking_date, 1, 10)`);
  for (const [day, cents] of rows as unknown as [string, number][]) {
    const i = daysBetween(cycleStart, day);
    if (i >= 0 && i < days) out[i] += Number(cents);
  }
  return out;
}

/**
 * When the first transaction came in (Today's backup banner counts its 7 days from here): the stored setting, else the
 * oldest row's created_at, stored once so the next read is the settings row alone.
 */
export async function firstImportAt(db: Db, stored: string | null | undefined): Promise<string | null> {
  if (stored) return stored;
  const [r] = await db.values<[string | null]>(sql`select min(created_at) from transactions`);
  const at = r?.[0] ?? null;
  if (at) await setSetting(db, 'firstImportAt', at);
  return at;
}
