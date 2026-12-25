import { CATEGORY_KEY } from '@/lib/categoryKeys';
import { amsterdamWindow } from '@/lib/dateMath';
import { and, eq, sql, type SQL } from 'drizzle-orm';
import type { Db } from '../db';
import type { Cycle } from '@/engine/cycle';
import type { CycleInputs } from '@/engine/budget';
import type { CategoryActual } from '@/engine/cycleClose';
import { incomeSources } from '../schema';
import { commitmentOf, debitedIn, debitRange, FIXED_COST_COLUMNS, VARIABLE_SPEND, type FixedCostRow } from './engineInputs';
import { loadInstalmentFacts } from './liabilities';
import { instalmentsDue } from '@/engine/outstanding';
import { applyShares, parseSplitData, settledToPayer, SPLIT_JSON } from '@/sharing/yourShare';

/*
 * Performance A: the rollover's catch-up (the first sync after a five-year import closes ~60 periods) read each period
 * with a dozen statements — 1 400 in all. These readers take every period at once: a `VALUES` list of the periods joins
 * the transactions by date range (one index range per period) and GROUP BY gives each period's figures, so the
 * statement count no longer grows with the number of periods. Each returns exactly what its one-period counterpart
 * (loadCycleInputs, categoryActuals, savingsMoved) returns for each period.
 */

// At most this many periods per statement (3 bound values each, well inside SQLite's limit).
const CHUNK = 200;
const periods = (cs: Cycle[], offset: number): SQL => sql`with c(idx, s, e, u0, u1) as (values ${sql.join(cs.map((c, i) => { const w = amsterdamWindow(c.start, c.end); return sql`(${offset + i}, ${c.start}, ${c.end}, ${w.from}, ${w.to})`; }), sql`, `)})`;

async function perChunk<T>(cycles: Cycle[], read: (cs: Cycle[], offset: number) => Promise<T[]>): Promise<T[]> {
  const out: T[] = [];
  for (let i = 0; i < cycles.length; i += CHUNK) out.push(...(await read(cycles.slice(i, i + CHUNK), i)));
  return out;
}
const rowsOf = <T,>(r: unknown) => r as unknown as T[];

/** loadCycleInputs for many periods: six statements whatever their number. */
export async function loadCycleInputsMany(db: Db, cycles: Cycle[]): Promise<CycleInputs[]> {
  if (!cycles.length) return [];
  const incomes = await db.select().from(incomeSources).where(and(eq(incomeSources.confirmed, 1), eq(incomeSources.active, 1)));
  const fixed = rowsOf<FixedCostRow>(await db.values(sql`
    select ${FIXED_COST_COLUMNS}
    from commitments c join categories k on k.id = c.category_id
    where c.confirmed = 1 and c.active = 1`));
  const [globals] = rowsOf<(number | null)[]>(await db.values(sql`select
    (select sum(balance_cents) from accounts where in_budget = 1 and balance_cents is not null),
    (select coalesce(sum(monthly_set_aside_cents), 0) from provisions where active = 1),
    (select coalesce(sum(monthly_contribution_cents), 0) from goals where active = 1),
    (select coalesce(sum(current_balance_cents), 0) from liabilities where active = 1),
    ${SPLIT_JSON}`));
  const [balance, provisions, savings, liabilities] = globals.slice(0, 4).map((v) => (v == null ? null : Number(v)));
  const sp = parseSplitData(globals[4]); // ruling 12: the splits ride on this row, no further statement

  const sums = new Map<number, [number, number, number]>();
  for (const [idx, received, variable, atm] of await perChunk(cycles, async (cs, o) => rowsOf<[number, number, number, number]>(await db.values(sql`${periods(cs, o)}
    select c.idx,
      coalesce(sum(case when t.income_source_id is not null then t.amount_cents end), 0),
      coalesce(-sum(case when ${VARIABLE_SPEND} then t.amount_cents end), 0),
      coalesce(-sum(case when k.key = ${CATEGORY_KEY.cash} and t.commitment_id is null then t.amount_cents end), 0)
    from c join transactions t on t.booking_date >= c.s and t.booking_date <= c.e left join categories k on k.id = t.category_id
    group by c.idx`)))) sums.set(idx, [Number(received), Number(variable), Number(atm)]);

  // The debits of all the periods and of the days around them, once: each period takes those that can pay a bill of it.
  const all = debitRange({ start: cycles.reduce((a, c) => (c.start < a ? c.start : a), cycles[0].start), end: cycles.reduce((a, c) => (c.end > a ? c.end : a), cycles[0].end) });
  const debits = new Map<number, string[]>();
  for (const [id, day] of rowsOf<[number, string]>(await db.values(sql`select commitment_id, booking_date from transactions
    where commitment_id is not null and amount_cents < 0 and booking_date >= ${all.from} and booking_date <= ${all.to} order by booking_date`))) {
    const have = debits.get(id);
    if (have) have.push(day);
    else debits.set(id, [day]);
  }

  const other = new Map<number, [number, number]>();
  for (const [idx, cash, wishes] of await perChunk(cycles, async (cs, o) => rowsOf<[number, number, number]>(await db.values(sql`${periods(cs, o)}
    select c.idx,
      (select coalesce(sum(amount_cents), 0) from cash_log where spent_at >= c.u0 and spent_at < c.u1),
      (select coalesce(sum(amount_cents), 0) from wishlist where status = 'bought' and transaction_id is null and decided_at >= c.u0 and decided_at < c.u1)
    from c`)))) other.set(idx, [Number(cash), Number(wishes)]);

  const costs = fixed.map(commitmentOf);
  const facts = await loadInstalmentFacts(db);
  return cycles.map((cycle, i) => {
    const [received, variable, atm] = sums.get(i) ?? [0, 0, 0];
    const [cash, wishes] = other.get(i) ?? [0, 0];
    let commitments: CycleInputs['commitments'] = costs;
    const near = debitRange(cycle);
    const debitDays = new Map(fixed.flatMap(([id]) => {
      const days = debits.get(id)?.filter((d) => d >= near.from && d <= near.to);
      return days?.length ? [[id, days] as const] : [];
    }));
    let paidCommitmentIds = debitedIn(cycle, fixed, debitDays);
    if (sp) {
      const a = applyShares(commitments, sp.lines, sp.members, sp.me, cycle, settledToPayer(sp.settles, sp.me, cycle));
      commitments = a.commitments;
      paidCommitmentIds = [...paidCommitmentIds, ...a.paidSyntheticIds];
    }
    return {
      cycle,
      incomes: incomes.map((r) => ({ id: r.id, amountCents: r.amountCents, cadence: r.cadence, anchorDate: r.anchorDate, dayOfMonth: r.dayOfMonth, month: r.month, isPrimary: !!r.isPrimary })),
      commitments,
      paidCommitmentIds,
      debitDays,
      receivedIncomeCents: received,
      provisionsMonthlyCents: provisions ?? 0,
      savingsTargetCents: savings ?? 0,
      variableSpentCents: Math.max(0, variable - (cash ? atm : 0)),
      cashCents: cash,
      pendingWishesCents: wishes,
      instalments: instalmentsDue(facts, cycle).map(({ label, date, amountCents }) => ({ label, date, amountCents })),
      liabilitiesCents: liabilities ?? 0,
      balanceNowCents: balance,
    };
  });
}

/** categoryActuals (listBudgetsWithSpend's budgets and spend) for many periods: three statements. */
export async function categoryActualsMany(db: Db, cycles: Cycle[]): Promise<CategoryActual[][]> {
  if (!cycles.length) return [];
  // The Nibud line is not part of an actual: the budget rows, in their order, and their spend.
  const budgets = rowsOf<[number, string, string, number]>(await db.values(sql`select b.category_id, c.key, c.name, b.limit_cents from budgets b join categories c on c.id = b.category_id order by b.id`));
  const spent = new Map<string, number>();
  const add = (idx: number, cat: number | null, cents: number) => spent.set(`${idx}:${cat}`, (spent.get(`${idx}:${cat}`) ?? 0) + Number(cents));
  for (const [idx, cat, cents] of await perChunk(cycles, async (cs, o) => rowsOf<[number, number | null, number]>(await db.values(sql`${periods(cs, o)}
    select c.idx, t.category_id, max(0, -coalesce(sum(t.amount_cents), 0))
    from c join transactions t on t.booking_date >= c.s and t.booking_date <= c.e
    where t.commitment_id is null
    group by c.idx, t.category_id`)))) add(idx, cat, cents);
  for (const [idx, cat, cents] of await perChunk(cycles, async (cs, o) => rowsOf<[number, number, number]>(await db.values(sql`${periods(cs, o)}
    select c.idx, l.category_id, coalesce(sum(l.amount_cents), 0)
    from c join cash_log l on l.spent_at >= c.u0 and l.spent_at < c.u1
    group by c.idx, l.category_id`)))) add(idx, cat, cents);
  return cycles.map((_c, i) => budgets.map(([categoryId, key, label, limitCents]) => ({ categoryKey: key, label, limitCents, spentCents: spent.get(`${i}:${categoryId}`) ?? 0 })));
}

/** savingsMoved for many periods: one statement. */
export async function savingsMovedMany(db: Db, cycles: Cycle[]): Promise<number[]> {
  if (!cycles.length) return [];
  const moved = new Map<number, number>();
  for (const [idx, cents] of await perChunk(cycles, async (cs, o) => rowsOf<[number, number]>(await db.values(sql`${periods(cs, o)}
    select c.idx, coalesce(-sum(t.amount_cents), 0)
    from c join transactions t on t.booking_date >= c.s and t.booking_date <= c.e
    where t.amount_cents < 0 and t.counterparty_iban in (select iban from accounts where role = 'savings' and iban is not null)
    group by c.idx`)))) moved.set(idx, Number(cents));
  return cycles.map((_c, i) => moved.get(i) ?? 0);
}

/** One category's spend in each period (debits less refunds, floored at 0, plus the cash noted in it): two statements per chunk. */
export async function categorySpendMany(db: Db, cycles: Cycle[], categoryKey: string): Promise<number[]> {
  if (!cycles.length) return [];
  const spent = new Map<number, number>();
  const add = (idx: number, cents: number) => spent.set(idx, (spent.get(idx) ?? 0) + Number(cents));
  for (const [idx, cents] of await perChunk(cycles, async (cs, o) => rowsOf<[number, number]>(await db.values(sql`${periods(cs, o)}
    select c.idx, max(0, -coalesce(sum(t.amount_cents), 0))
    from c join transactions t on t.booking_date >= c.s and t.booking_date <= c.e join categories k on k.id = t.category_id and k.key = ${categoryKey}
    where k.kind <> 'variable' or t.commitment_id is null
    group by c.idx`)))) add(idx, cents);
  for (const [idx, cents] of await perChunk(cycles, async (cs, o) => rowsOf<[number, number]>(await db.values(sql`${periods(cs, o)}
    select c.idx, coalesce(sum(l.amount_cents), 0)
    from c join cash_log l on l.spent_at >= c.u0 and l.spent_at < c.u1 join categories k on k.id = l.category_id and k.key = ${categoryKey}
    group by c.idx`)))) add(idx, cents);
  return cycles.map((_c, i) => spent.get(i) ?? 0);
}
