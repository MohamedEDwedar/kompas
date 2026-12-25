import { sql } from 'drizzle-orm';
import type { Db } from '../db';
import { settings } from '../schema';
import { log } from '@/lib/log';
import { getClock } from '@/lib/clock';
import { daysBetween, monthsAgo } from '@/lib/dateMath';
import type { Cycle } from '@/engine/cycle';
import { inDayBars, parseShareDeltas, shareDeltasJson } from './myShare';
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
  const since = monthsAgo(getClock()(), 14);
  const rows = await db.values<[string]>(sql`select booking_date from transactions
    where income_source_id = (select id from income_sources where is_primary = 1 and active = 1 limit 1) and booking_date >= ${since}
    order by booking_date desc`);
  return (rows as unknown as [string][]).map((r) => r[0]);
}

export interface TodayCounts {
  buffer: { label: string; monthlyCents: number } | null;
  /** Moved to the owner's own savings accounts in the cycle (0 without a cycle). */
  savingsMovedCents: number;
  savingsCents: number;
  liabilitiesCents: number;
  /** A provider is known but what is owed is not (balance_source = 'unknown'): Today shows "balance unknown · Edit". */
  liabilitiesUnknown: boolean;
}

/** Today's counts and sums in one statement (the audit found them spread over a dozen). */
export async function todayCounts(db: Db, cycle: Cycle | null): Promise<TodayCounts> {
  const s = cycle?.start ?? '', e = cycle?.end ?? '';
  const [r] = await db.values<unknown[]>(sql`select
    (select label from goals where is_buffer = 1 and active = 1 limit 1),
    (select monthly_contribution_cents from goals where is_buffer = 1 and active = 1 limit 1),
    ${cycle ? sql`(select coalesce(-sum(amount_cents), 0) from transactions where booking_date >= ${s} and booking_date <= ${e} and amount_cents < 0
      and counterparty_iban in (select iban from accounts where role = 'savings' and iban is not null))` : sql`0`},
    (select coalesce(sum(monthly_contribution_cents), 0) from goals where active = 1),
    (select coalesce(sum(current_balance_cents), 0) from liabilities where active = 1),
    (select count(*) from liabilities where active = 1 and balance_source = 'unknown')`);
  const v = r as unknown as [string | null, number | null, number, number, number, number];
  return {
    buffer: v[0] != null ? { label: v[0], monthlyCents: Number(v[1] ?? 0) } : null,
    savingsMovedCents: Number(v[2]),
    savingsCents: Number(v[3]),
    liabilitiesCents: Number(v[4]),
    liabilitiesUnknown: Number(v[5]) > 0,
  };
}

export interface UnknownLiability { liabilityId: number; label: string; currentBalanceCents: number; balanceSource: 'unknown'; instalmentCents: number | null; dueDay: number | null; firstPaymentDate: string | null }

/** The first provider whose balance is unknown: what Today's "balance unknown · Edit" opens the edit sheet with (one statement). */
export async function firstUnknownLiability(db: Db): Promise<UnknownLiability | null> {
  const [r] = await db.values<[number, string, number | null, number | null, string | null]>(sql`select l.id, l.label, l.instalment_cents, l.due_day,
      (select min(p.date) from liability_payments p where p.liability_id = l.id)
    from liabilities l where l.active = 1 and l.balance_source = 'unknown' order by l.id limit 1`);
  if (!r) return null;
  return { liabilityId: Number(r[0]), label: String(r[1]), currentBalanceCents: 0, balanceSource: 'unknown', instalmentCents: r[2] == null ? null : Number(r[2]), dueDay: r[3] == null ? null : Number(r[3]), firstPaymentDate: r[4] };
}

/**
 * The DayBars: variable spend per day of the cycle up to `today` — debits in a budgeted category that are neither
 * income nor a fixed cost (engine/daily.ts dailySpendCents, as one GROUP BY instead of every cycle row into JS), at your
 * share of what is shared. A day on which less came to count than before has no bar.
 */
export async function dailySpend(db: Db, cycleStart: string, today: string): Promise<number[]> {
  const days = Math.max(0, daysBetween(cycleStart, today) + 1);
  const out = new Array<number>(days).fill(0);
  if (!days) return out;
  const rows = await db.values<[string | null, unknown]>(sql`select substr(t.booking_date, 1, 10), -sum(t.amount_cents) from transactions t join categories c on c.id = t.category_id
    where t.booking_date >= ${cycleStart} and t.booking_date <= ${`${today}￿`} and t.amount_cents < 0 and t.income_source_id is null and t.commitment_id is null
      and c.kind = 'variable'
    group by substr(t.booking_date, 1, 10)
    union all select null, ${shareDeltasJson(cycleStart, today)}`);
  const add = (day: string, cents: number) => {
    const i = daysBetween(cycleStart, day);
    if (i >= 0 && i < days) out[i] += cents;
  };
  for (const [day, value] of rows as unknown as [string | null, unknown][]) {
    if (day != null) add(day, Number(value));
    else for (const d of parseShareDeltas(value).filter(inDayBars)) add(d.day, d.cents);
  }
  return out.map((cents) => Math.max(0, cents));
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
