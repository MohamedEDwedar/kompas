// src/data/repos/money.ts
import { sql, type SQL } from 'drizzle-orm';
import type { PeriodWindow, ResolvedPeriod } from '@/engine/period';
import { CATEGORY_KEY } from '@/lib/categoryKeys';
import { amsterdamWindow } from '@/lib/dateMath';
import { scopeSql, type Scope } from '@/sharing/scope';
import type { Db } from '../db';
import { inScope, moneySharesJson, parseMoneyShares, type MoneyShare, type MoneyShares } from './moneyShare';
import { within } from './myShare';

// Money's In / Out / Kept (spec section 5, ruling in docs/superpowers/plans/2026-10-05-clarity-C5-money-outputs.md): what
// came into and left the account, never counting transfers between own accounts or money moved to own savings. One
// statement reads the period and the window it is compared with. Of what is shared with the household it is your share
// (moneyShare.ts): the corrections ride on that statement as one value, null while nothing is shared.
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
const during = (w: PeriodWindow) => sql`(t.booking_date >= ${w.start} and t.booking_date <= ${w.end})`;
const sumIf = (cond: SQL, expr: SQL) => sql`coalesce(sum(case when ${cond} then ${expr} end), 0)`;

export interface MoneyFigures { inCents: number; outFixedCents: number; outVariableCents: number; outCents: number; keptCents: number; savedCents: number }
export interface MoneyTotals { now: MoneyFigures; before: MoneyFigures }

const figuresSql = (w: PeriodWindow): SQL[] => [
  sumIf(sql`${during(w)} and ${IN}`, sql`t.amount_cents`),
  sumIf(sql`${during(w)} and ${COUNTED} and ${FIXED}`, sql`-t.amount_cents`),
  sumIf(sql`${during(w)} and ${COUNTED} and not ${FIXED}`, sql`-t.amount_cents`),
  sumIf(sql`${during(w)} and ${SAVED}`, sql`-t.amount_cents`),
];
const figuresOf = ([i, f, v, s]: number[]): MoneyFigures => ({ inCents: Number(i), outFixedCents: Number(f), outVariableCents: Number(v), outCents: Number(f) + Number(v), keptCents: Number(i) - Number(f) - Number(v), savedCents: Number(s) });
const sumOf = (list: readonly MoneyShare[], part?: MoneyShare['part']): number => list.reduce((a, x) => (!part || x.part === part ? a + x.cents : a), 0);
/** The bank's figures of a window with the corrections of its days. */
const withShares = ([i, f, v, s]: number[], list: readonly MoneyShare[]): number[] => [Number(i) + sumOf(list, 'in'), Number(f) + sumOf(list, 'fixed'), Number(v) + sumOf(list, 'variable'), s];
const span = (p: ResolvedPeriod) => ({ lo: p.compare.start < p.window.start ? p.compare.start : p.window.start, hi: p.compare.end > p.window.end ? p.compare.end : p.window.end });

export async function moneyTotals(db: Db, p: ResolvedPeriod, scope: Scope = 'all'): Promise<MoneyTotals> {
  const { lo, hi } = span(p);
  const [row] = (await db.values<unknown[]>(sql`select ${sql.join([...figuresSql(p.window), ...figuresSql(p.compare)], sql`, `)}, ${moneySharesJson(lo, hi)}
    from transactions t left join categories k on k.id = t.category_id
    where t.booking_date >= ${lo} and t.booking_date <= ${hi} ${scopeSql(scope)}`)) as unknown as unknown[][];
  const list = inScope(parseMoneyShares(row[8]).list, scope), of = (at: number, w: PeriodWindow) => figuresOf(withShares(row.slice(at, at + 4) as number[], within(list, w)));
  return { now: of(0, p.window), before: of(4, p.compare) };
}

/** `kind` is the category's kind. A fixed cost's debit in a variable category is fixed Out yet sits in a 'variable' row: take the Fixed and Variable totals from `moneyTotals`. */
export interface CategoryRow { key: string; label: string; kind: 'fixed' | 'variable'; cents: number; beforeCents: number; deltaCents: number }

/** Out by category, biggest first (a row with more refunds than spend is below zero); the rows sum to `moneyTotals(...).now.outCents`. `label` is the stored category name. */
export async function categoryTotals(db: Db, p: ResolvedPeriod, scope: Scope = 'all'): Promise<CategoryRow[]> {
  const { lo, hi } = span(p);
  const rows = (await db.values<[string | null, string, string, number, number]>(sql`select coalesce(k.key, ${CATEGORY_KEY.other}), coalesce(k.name, 'Overig'), coalesce(k.kind, 'variable'),
      ${sumIf(during(p.window), sql`-t.amount_cents`)}, ${sumIf(during(p.compare), sql`-t.amount_cents`)}
    from transactions t left join categories k on k.id = t.category_id
    where t.booking_date >= ${lo} and t.booking_date <= ${hi} and ${COUNTED} ${scopeSql(scope)}
    group by 1
    union all select null, ${moneySharesJson(lo, hi)}, null, 0, 0`)) as unknown as [string | null, string, string, number, number][];
  const shares = parseMoneyShares(rows.find((r) => r[0] == null)?.[1]);
  const out = new Map(rows.flatMap(([key, label, kind, cents, before]): [string, { label: string; kind: string; cents: number; beforeCents: number }][] => (key == null ? [] : [[key, { label, kind, cents: Number(cents), beforeCents: Number(before) }]])));
  for (const x of inScope(shares.list, scope)) {
    if (x.part === 'in') continue;
    const have = out.get(x.categoryKey) ?? { ...categoryIn(shares, x.categoryKey), cents: 0, beforeCents: 0 };
    if (within([x], p.window).length) have.cents += x.cents;
    if (within([x], p.compare).length) have.beforeCents += x.cents;
    out.set(x.categoryKey, have);
  }
  return [...out]
    .map(([key, r]) => ({ key, label: r.label, kind: r.kind === 'fixed' ? ('fixed' as const) : ('variable' as const), cents: r.cents, beforeCents: r.beforeCents, deltaCents: r.cents - r.beforeCents }))
    .filter((r) => r.cents !== 0 || r.beforeCents !== 0)
    .sort((a, b) => b.cents - a.cents || a.label.localeCompare(b.label));
}
/** A category that only another member's payment is in: its own name. */
const categoryIn = (shares: MoneyShares, key: string) => shares.categories.get(key) ?? { label: key === CATEGORY_KEY.other ? 'Overig' : key, kind: 'variable' };

/**
 * One category's row of `categoryTotals` in each of the given periods, in cents, oldest first: the same rows counted
 * the same way (scope all), so a category's page agrees with By category. One statement over all the periods.
 */
export async function categoryOutMany(db: Db, periods: { start: string; end: string }[], key: string): Promise<number[]> {
  if (!periods.length) return [];
  const values = sql.join(periods.map((c, i) => sql`(${i}, ${c.start}, ${c.end})`), sql`, `);
  const lo = periods.reduce((a, c) => (c.start < a ? c.start : a), periods[0].start), hi = periods.reduce((a, c) => (c.end > a ? c.end : a), periods[0].end);
  const rows = (await db.values<[number, unknown]>(sql`with c(idx, s, e) as (values ${values})
    select c.idx, coalesce(-sum(t.amount_cents), 0)
    from c join transactions t on t.booking_date >= c.s and t.booking_date <= c.e left join categories k on k.id = t.category_id
    where ${COUNTED} and coalesce(k.key, ${CATEGORY_KEY.other}) = ${key}
    group by c.idx
    union all select -1, ${moneySharesJson(lo, hi)}`)) as unknown as [number, unknown][];
  const byPeriod = new Map(rows.map(([i, cents]) => [Number(i), cents]));
  const list = ofCategory(parseMoneyShares(byPeriod.get(-1)).list, key);
  return periods.map((c, i) => Number(byPeriod.get(i) ?? 0) + sumOf(within(list, c)));
}
const ofCategory = (list: readonly MoneyShare[], key: string): MoneyShare[] => list.filter((x) => x.part !== 'in' && x.categoryKey === key);

/**
 * One category in one period: its Money row (as `categoryOutMany`), and what its budget counts that never left the account: the cash noted in it and
 * the orders paid later, at their full price on the day they were bought. One statement.
 */
export async function categoryAndUnbanked(db: Db, c: { start: string; end: string }, key: string): Promise<{ moneyCents: number; unbankedCents: number }> {
  const w = amsterdamWindow(c.start, c.end);
  const [r] = (await db.values<[number, number, number, unknown]>(sql`select ${sumIf(COUNTED, sql`-t.amount_cents`)}, ${sumIf(sql`not ${BANKED} and t.commitment_id is null`, sql`abs(t.amount_cents)`)},
      (select coalesce(sum(l.amount_cents), 0) from cash_log l join categories lk on lk.id = l.category_id where lk.key = ${key} and l.spent_at >= ${w.from} and l.spent_at < ${w.to}), ${moneySharesJson(c.start, c.end)}
    from transactions t left join categories k on k.id = t.category_id
    where t.booking_date >= ${c.start} and t.booking_date <= ${c.end} and coalesce(k.key, ${CATEGORY_KEY.other}) = ${key}`)) as unknown as [number, number, number, unknown][];
  return { moneyCents: Number(r[0]) + sumOf(ofCategory(parseMoneyShares(r[3]).list, key)), unbankedCents: Number(r[1]) + Number(r[2]) };
}

/** A category's share of Fixed or of Variable. A category may have both: a fixed cost paid in a variable category. */
export interface MoneyPart { key: string; label: string; fixed: boolean; cents: number }

/**
 * The period's figures and what Out is made of, in one statement, for the explain sheet. The parts follow the same
 * fixed / variable rule as `moneyTotals`, so each sums to its figure. Biggest first; `label` is the stored category name.
 */
/** `shares`: Out counts only your share of something in it. `forOthersCents`: what of the period's payments the other members have (never settled up here: that takes nothing off what was paid). */
export interface ExplainFigures { figures: MoneyFigures; parts: MoneyPart[]; shares: boolean; forOthersCents: number }
export async function explainFigures(db: Db, p: ResolvedPeriod, scope: Scope = 'all'): Promise<ExplainFigures> {
  const rows = (await db.values<[string | null, string, number, number, number, number]>(sql`select coalesce(k.key, ${CATEGORY_KEY.other}), coalesce(k.name, 'Overig'), ${FIXED},
      ${sumIf(COUNTED, sql`-t.amount_cents`)}, ${sumIf(IN, sql`t.amount_cents`)}, ${sumIf(SAVED, sql`-t.amount_cents`)}
    from transactions t left join categories k on k.id = t.category_id
    where t.booking_date >= ${p.window.start} and t.booking_date <= ${p.window.end} ${scopeSql(scope)}
    group by 1, 3
    union all select null, ${moneySharesJson(p.window.start, p.window.end)}, 0, 0, 0, 0`)) as unknown as [string | null, string, number, number, number, number][];
  const shares = parseMoneyShares(rows.find((r) => r[0] == null)?.[1]), list = inScope(shares.list, scope);
  const all = rows.flatMap(([key, label, fixed, cents]): MoneyPart[] => (key == null ? [] : [{ key, label, fixed: Number(fixed) === 1, cents: Number(cents) }]));
  for (const x of list) {
    if (x.part === 'in') continue;
    const have = all.find((r) => r.key === x.categoryKey && r.fixed === (x.part === 'fixed'));
    if (have) have.cents += x.cents;
    else all.push({ key: x.categoryKey, label: categoryIn(shares, x.categoryKey).label, fixed: x.part === 'fixed', cents: x.cents });
  }
  const parts = all.filter((r) => r.cents !== 0).sort((a, b) => b.cents - a.cents || a.label.localeCompare(b.label));
  const total = (at: 4 | 5) => rows.reduce((a, r) => a + Number(r[at]), 0);
  const out = (fixed: boolean) => parts.reduce((a, r) => a + (r.fixed === fixed ? r.cents : 0), 0);
  return { figures: figuresOf([total(4) + sumOf(list, 'in'), out(true), out(false), total(5)]), parts, shares: list.some((x) => x.scope === 'shared'), forOthersCents: 0 - sumOf(list.filter((x) => x.forOthers)) };
}

/** The bank's earliest booking date, null without one: how far back the period picker may step. A pay-later order's own row is no history. */
export async function firstBooking(db: Db): Promise<string | null> {
  const [r] = (await db.values<[string]>(sql`select booking_date from transactions t where ${BANKED} order by booking_date limit 1`)) as unknown as [string][];
  return r?.[0] ?? null;
}
