// src/data/repos/money.ts
import { sql, type SQL } from 'drizzle-orm';
import type { PeriodWindow, ResolvedPeriod } from '@/engine/period';
import { CATEGORY_KEY } from '@/lib/categoryKeys';
import { scopeSql, type Scope } from '@/sharing/scope';
import type { Db } from '../db';

// Money's In / Out / Kept (spec section 5, ruling in docs/superpowers/plans/2026-10-05-clarity-C5-money-outputs.md): what
// came into and left the account, never counting transfers between own accounts or money moved to own savings. One
// statement reads the period and the window it is compared with.
const SAVINGS_IBAN = sql`(select iban from accounts where role = 'savings' and iban is not null)`;
// The last condition: money in that nobody has sorted is not a refund, so it does not lower Out.
const COUNTED = sql`(coalesce(k.kind, 'variable') in ('fixed', 'variable') and t.income_source_id is null and (t.counterparty_iban is null or t.counterparty_iban not in ${SAVINGS_IBAN}) and (t.category_id is not null or t.amount_cents < 0))`;
const FIXED = sql`(t.commitment_id is not null or coalesce(k.kind, '') = 'fixed')`;
const within = (w: PeriodWindow) => sql`(t.booking_date >= ${w.start} and t.booking_date <= ${w.end})`;
const sumIf = (cond: SQL, expr: SQL) => sql`coalesce(sum(case when ${cond} then ${expr} end), 0)`;

export interface MoneyFigures { inCents: number; outFixedCents: number; outVariableCents: number; outCents: number; keptCents: number; savedCents: number }
export interface MoneyTotals { now: MoneyFigures; before: MoneyFigures }

const figuresSql = (w: PeriodWindow): SQL[] => [
  sumIf(sql`${within(w)} and t.amount_cents > 0 and (t.income_source_id is not null or k.kind = 'income')`, sql`t.amount_cents`),
  sumIf(sql`${within(w)} and ${COUNTED} and ${FIXED}`, sql`-t.amount_cents`),
  sumIf(sql`${within(w)} and ${COUNTED} and not ${FIXED}`, sql`-t.amount_cents`),
  sumIf(sql`${within(w)} and t.amount_cents < 0 and t.counterparty_iban in ${SAVINGS_IBAN}`, sql`-t.amount_cents`),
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

/** Out by category, biggest first; the rows sum to `moneyTotals(...).now.outCents`. `label` is the stored category name. */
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

/** The earliest booking date, null on an empty ledger: how far back the period picker may step. */
export async function firstBooking(db: Db): Promise<string | null> {
  const [r] = (await db.values<[string | null]>(sql`select min(booking_date) from transactions`)) as unknown as [string | null][];
  return r?.[0] ?? null;
}
