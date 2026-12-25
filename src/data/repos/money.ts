// src/data/repos/money.ts
import { sql, type SQL } from 'drizzle-orm';
import type { PeriodWindow, ResolvedPeriod } from '@/engine/period';
import { CATEGORY_KEY } from '@/lib/categoryKeys';
import { amsterdamWindow } from '@/lib/dateMath';
import { scopeSql, type Scope } from '@/sharing/scope';
import type { Db } from '../db';

// Money's In / Out / Kept (spec section 5, ruling in docs/superpowers/plans/2026-10-05-clarity-C5-money-outputs.md): what
// came into and left the account, never counting transfers between own accounts or money moved to own savings. One
// statement reads the period and the window it is compared with.
const SAVINGS_IBAN = sql`(select iban from accounts where role = 'savings' and iban is not null)`;
// A pay-later order's own row (`recordPurchase`, `bookReceiptSpend`: the only writers of source 'manual') says what was
// bought; it never left the account. Its instalments are the bank's debits, in `openstaand`.
const BANKED = sql`t.source <> 'manual'`;
// The Refund category's stored kind is `income`, but money a shop gives back lowers Out (DECISIONS, C5): it counts here
// with both signs, as variable, and not in In.
const REFUND = sql`coalesce(k.key, '') = ${CATEGORY_KEY.refund}`;
// The last condition: money in that nobody has sorted is not a refund, so it does not lower Out.
const COUNTED = sql`(${BANKED} and (coalesce(k.kind, 'variable') in ('fixed', 'variable') or ${REFUND}) and t.income_source_id is null and (t.counterparty_iban is null or t.counterparty_iban not in ${SAVINGS_IBAN}) and (t.category_id is not null or t.amount_cents < 0))`;
const FIXED = sql`(t.commitment_id is not null or coalesce(k.kind, '') = 'fixed')`;
// In is money in from an income source or category; Saved is money moved to an own savings account.
const IN = sql`(t.amount_cents > 0 and (t.income_source_id is not null or (k.kind = 'income' and not ${REFUND})))`;
const SAVED = sql`(t.amount_cents < 0 and t.counterparty_iban in ${SAVINGS_IBAN})`;
const within = (w: PeriodWindow) => sql`(t.booking_date >= ${w.start} and t.booking_date <= ${w.end})`;
const sumIf = (cond: SQL, expr: SQL) => sql`coalesce(sum(case when ${cond} then ${expr} end), 0)`;

export interface MoneyFigures { inCents: number; outFixedCents: number; outVariableCents: number; outCents: number; keptCents: number; savedCents: number }
export interface MoneyTotals { now: MoneyFigures; before: MoneyFigures }

const figuresSql = (w: PeriodWindow): SQL[] => [
  sumIf(sql`${within(w)} and ${IN}`, sql`t.amount_cents`),
  sumIf(sql`${within(w)} and ${COUNTED} and ${FIXED}`, sql`-t.amount_cents`),
  sumIf(sql`${within(w)} and ${COUNTED} and not ${FIXED}`, sql`-t.amount_cents`),
  sumIf(sql`${within(w)} and ${SAVED}`, sql`-t.amount_cents`),
];
const figuresOf = ([i, f, v, s]: number[]): MoneyFigures => ({ inCents: Number(i), outFixedCents: Number(f), outVariableCents: Number(v), outCents: Number(f) + Number(v), keptCents: Number(i) - Number(f) - Number(v), savedCents: Number(s) });
const span = (p: ResolvedPeriod) => ({ lo: p.compare.start < p.window.start ? p.compare.start : p.window.start, hi: p.compare.end > p.window.end ? p.compare.end : p.window.end });

export async function moneyTotals(db: Db, p: ResolvedPeriod, scope: Scope = 'all'): Promise<MoneyTotals> {
  const { lo, hi } = span(p);
  const [row] = (await db.values<number[]>(sql`select ${sql.join([...figuresSql(p.window), ...figuresSql(p.compare)], sql`, `)}
    from transactions t left join categories k on k.id = t.category_id
    where t.booking_date >= ${lo} and t.booking_date <= ${hi} ${scopeSql(scope)}`)) as unknown as number[][];
  return { now: figuresOf(row.slice(0, 4)), before: figuresOf(row.slice(4, 8)) };
}

/** `kind` is the category's kind. A fixed cost's debit in a variable category is fixed Out yet sits in a 'variable' row: take the Fixed and Variable totals from `moneyTotals`. */
export interface CategoryRow { key: string; label: string; kind: 'fixed' | 'variable'; cents: number; beforeCents: number; deltaCents: number }

/** Out by category, biggest first (a row with more refunds than spend is below zero); the rows sum to `moneyTotals(...).now.outCents`. `label` is the stored category name. */
export async function categoryTotals(db: Db, p: ResolvedPeriod, scope: Scope = 'all'): Promise<CategoryRow[]> {
  const { lo, hi } = span(p);
  const rows = (await db.values<[string, string, string, number, number]>(sql`select coalesce(k.key, ${CATEGORY_KEY.other}), coalesce(k.name, 'Overig'), coalesce(k.kind, 'variable'),
      ${sumIf(within(p.window), sql`-t.amount_cents`)}, ${sumIf(within(p.compare), sql`-t.amount_cents`)}
    from transactions t left join categories k on k.id = t.category_id
    where t.booking_date >= ${lo} and t.booking_date <= ${hi} and ${COUNTED} ${scopeSql(scope)}
    group by 1`)) as unknown as [string, string, string, number, number][];
  return rows
    .map(([key, label, kind, cents, before]) => ({ key, label, kind: kind === 'fixed' ? ('fixed' as const) : ('variable' as const), cents: Number(cents), beforeCents: Number(before), deltaCents: Number(cents) - Number(before) }))
    .filter((r) => r.cents !== 0 || r.beforeCents !== 0)
    .sort((a, b) => b.cents - a.cents || a.label.localeCompare(b.label));
}

/**
 * One category's row of `categoryTotals` in each of the given periods, in cents, oldest first: the same rows counted
 * the same way (scope all), so a category's page agrees with By category. One statement over all the periods.
 */
export async function categoryOutMany(db: Db, periods: { start: string; end: string }[], key: string): Promise<number[]> {
  if (!periods.length) return [];
  const values = sql.join(periods.map((c, i) => sql`(${i}, ${c.start}, ${c.end})`), sql`, `);
  const rows = (await db.values<[number, number]>(sql`with c(idx, s, e) as (values ${values})
    select c.idx, coalesce(-sum(t.amount_cents), 0)
    from c join transactions t on t.booking_date >= c.s and t.booking_date <= c.e left join categories k on k.id = t.category_id
    where ${COUNTED} and coalesce(k.key, ${CATEGORY_KEY.other}) = ${key}
    group by c.idx`)) as unknown as [number, number][];
  const byPeriod = new Map(rows.map(([i, cents]) => [Number(i), Number(cents)]));
  return periods.map((_c, i) => byPeriod.get(i) ?? 0);
}

/**
 * One category in one period: its Money row (as `categoryOutMany`), and what its budget counts that never left the account: the cash noted in it and
 * the orders paid later, at their full price on the day they were bought. One statement.
 */
export async function categoryAndUnbanked(db: Db, c: { start: string; end: string }, key: string): Promise<{ moneyCents: number; unbankedCents: number }> {
  const w = amsterdamWindow(c.start, c.end);
  const [r] = (await db.values<[number, number, number]>(sql`select ${sumIf(COUNTED, sql`-t.amount_cents`)}, ${sumIf(sql`not ${BANKED} and t.commitment_id is null`, sql`abs(t.amount_cents)`)},
      (select coalesce(sum(l.amount_cents), 0) from cash_log l join categories lk on lk.id = l.category_id where lk.key = ${key} and l.spent_at >= ${w.from} and l.spent_at < ${w.to})
    from transactions t left join categories k on k.id = t.category_id
    where t.booking_date >= ${c.start} and t.booking_date <= ${c.end} and coalesce(k.key, ${CATEGORY_KEY.other}) = ${key}`)) as unknown as [number, number, number][];
  return { moneyCents: Number(r[0]), unbankedCents: Number(r[1]) + Number(r[2]) };
}

/** A category's share of Fixed or of Variable. A category may have both: a fixed cost paid in a variable category. */
export interface MoneyPart { key: string; label: string; fixed: boolean; cents: number }

/**
 * The period's figures and what Out is made of, in one statement, for the explain sheet. The parts follow the same
 * fixed / variable rule as `moneyTotals`, so each sums to its figure. Biggest first; `label` is the stored category name.
 */
export async function explainFigures(db: Db, p: ResolvedPeriod, scope: Scope = 'all'): Promise<{ figures: MoneyFigures; parts: MoneyPart[] }> {
  const rows = (await db.values<[string, string, number, number, number, number]>(sql`select coalesce(k.key, ${CATEGORY_KEY.other}), coalesce(k.name, 'Overig'), ${FIXED},
      ${sumIf(COUNTED, sql`-t.amount_cents`)}, ${sumIf(IN, sql`t.amount_cents`)}, ${sumIf(SAVED, sql`-t.amount_cents`)}
    from transactions t left join categories k on k.id = t.category_id
    where t.booking_date >= ${p.window.start} and t.booking_date <= ${p.window.end} ${scopeSql(scope)}
    group by 1, 3`)) as unknown as [string, string, number, number, number, number][];
  const parts = rows
    .map(([key, label, fixed, cents]) => ({ key, label, fixed: Number(fixed) === 1, cents: Number(cents) }))
    .filter((r) => r.cents !== 0)
    .sort((a, b) => b.cents - a.cents || a.label.localeCompare(b.label));
  const total = (at: 4 | 5) => rows.reduce((a, r) => a + Number(r[at]), 0);
  const out = (fixed: boolean) => parts.reduce((a, r) => a + (r.fixed === fixed ? r.cents : 0), 0);
  return { figures: figuresOf([total(4), out(true), out(false), total(5)]), parts };
}

/** The bank's earliest booking date, null without one: how far back the period picker may step. A pay-later order's own row is no history. */
export async function firstBooking(db: Db): Promise<string | null> {
  const [r] = (await db.values<[string]>(sql`select booking_date from transactions t where ${BANKED} order by booking_date limit 1`)) as unknown as [string][];
  return r?.[0] ?? null;
}
