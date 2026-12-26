import { daysBetween, monthlyOn } from '@/lib/dateMath';
import type { Cycle } from './cycle';
import { fourWeeklyOccurrences } from './income';
import { debitPays } from './paidWindow';

export interface BudgetInput {
  incomeCents: number;
  fixedDueCents: number; // CycleQuantities.fixedForLeftCents: a quarterly or yearly cost with a reserve is in provisionsCents instead
  provisionsCents: number; // set aside each period: the reserve of quarterly and yearly fixed costs, legacy provisions included
  savingsCents: number;
  variableSpentCents: number;
  instalmentsDueCents?: number; // pay-later instalments falling due in the cycle (default 0)
  cycle: Cycle;
}
export interface SafeToSpend { safeCents: number; perDayCents: number; perDayEuros: number }
export type PaceStatus = 'fine' | 'tight' | 'over';

// docs/DECISIONS.md ruling C (2026-09-18): rent due on the payday belongs to the ending cycle — Phase 3, not here.
export function safeToSpend(i: BudgetInput): SafeToSpend {
  const safeCents = i.incomeCents - i.fixedDueCents - (i.instalmentsDueCents ?? 0) - i.provisionsCents - i.savingsCents - i.variableSpentCents;
  const perDayCents = i.cycle.left > 0 ? Math.round(Math.max(0, safeCents) / i.cycle.left) : Math.max(0, safeCents);
  return { safeCents, perDayCents, perDayEuros: Math.floor(perDayCents / 100) };
}

export function elapsedFraction(c: Cycle): number {
  return c.elapsed / c.days;
}

export function paceStatus(spentCents: number, limitCents: number, c: Cycle): PaceStatus {
  if (limitCents <= 0) return spentCents > 0 ? 'over' : 'fine';
  if (spentCents > limitCents) return 'over';
  return spentCents / limitCents > elapsedFraction(c) + 0.05 ? 'tight' : 'fine';
}

// ---- Phase 3: the §11.2 quantities of one cycle -------------------------------------------------------
export type Cadence = 'monthly' | 'quarterly' | 'yearly' | 'once' | 'fourweekly';
export interface IncomeRow { id: number; amountCents: number; cadence: Cadence; anchorDate?: string | null; dayOfMonth: number | null; month: number | null; isPrimary: boolean }
export interface CommitmentRow {
  id: number; label: string; amountCents: number; cadence: 'monthly' | 'quarterly' | 'yearly'; dueDay: number | null; dueMonth: number | null; categoryKey: string;
  // C6: a fixed cost may be a contract
  startDate?: string | null; endDate?: string | null; noticeDays?: number | null;
  reserveCents?: number | null; // the owner's own monthly reserve of a quarterly or yearly cost
  reserveSince?: string | null; // the day from which its reserve is set aside; null: longer than its bill needs (unreservedOf)
  certain?: boolean;
  estimate?: boolean; // a yearly cost no bank payment can be matched to: set aside for, never a bill due
  matchable?: boolean; // the bank can link a debit to it: it has a bank's merchant key (not a typed, converted or seeded cost, nor a partner's line)
}
export interface CycleInputs {
  cycle: Cycle;
  incomes: IncomeRow[];
  commitments: CommitmentRow[];
  paidCommitmentIds: number[]; // commitments matched by a debit in the cycle, and a partner's lines that the settle-ups pay, once for each bill they pay
  debitDays?: ReadonlyMap<number, readonly string[]>; // the booking days of each cost's linked debits that can pay a bill of the cycle (paidBills); not given: a debit in the cycle pays
  receivedIncomeCents: number; // credits with income_source_id in the cycle
  provisionsMonthlyCents: number;
  savingsTargetCents: number;
  variableSpentCents: number; // |debits| of variable categories not linked to a commitment
  cashCents: number;
  pendingWishesCents: number;
  instalments: { label: string; date: string; amountCents: number }[]; // pay-later instalments due inside the cycle (engine/outstanding.ts)
  liabilitiesCents: number;
  balanceNowCents: number | null;
}
export interface CycleQuantities {
  incomeExpectedCents: number;
  incomeReceivedCents: number;
  fixedDueCents: number;
  fixedPaidCents: number;
  fixedRemainingCents: number;
  fixedForLeftCents: number; // what Left to spend takes off in full: the sum of fixedForLeft
  fixedForLeft: { id: number; label: string; amountCents: number }[]; // the monthly costs due, and of the quarterly and yearly ones what no reserve covers, by due date
  unreservedCents: number; // of fixedForLeftCents: what bills due in this period need beside their reserves (unreservedOf)
  reserveCents: number; // of the quarterly and yearly fixed costs
  setAsideCents: number; // reserveCents and provisionsMonthlyCents
  remaining: { id: number; label: string; amountCents: number; dueDate: string; categoryKey: string }[]; // unpaid, by due date
  provisionsMonthlyCents: number;
  savingsTargetCents: number;
  variableSpentCents: number;
  instalmentsDueCents: number;
  instalments: { label: string; date: string; amountCents: number }[];
  liabilitiesCents: number;
  safeCents: number;
  perDayCents: number;
  daysLeft: number;
}

const occurrence = (y: number, m: number, day: number | null) => monthlyOn(y, m, day ?? 1);
function monthsIn(cycle: Pick<Cycle, 'start' | 'end'>): [number, number][] {
  const out: [number, number][] = [];
  let [y, m] = cycle.start.split('-').map(Number);
  const [ye, me] = cycle.end.split('-').map(Number);
  while (y < ye || (y === ye && m <= me)) {
    out.push([y, m]);
    m = m === 12 ? 1 : m + 1;
    if (m === 1) y++;
  }
  return out;
}
const inCycle = (d: string, c: Pick<Cycle, 'start' | 'end'>) => d >= c.start && d <= c.end;

/** A contract runs from its start date to its end date, both inclusive; a cost outside it is not predicted. */
export function inContract(c: Pick<CommitmentRow, 'startDate' | 'endDate'>, day: string): boolean {
  return (!c.startDate || day >= c.startDate) && (!c.endDate || day <= c.endDate);
}

const MONTHS = { monthly: 1, quarterly: 3, yearly: 12 } as const;

/** What a quarterly or yearly fixed cost sets aside each period: the owner's figure, else its amount spread over its months. A monthly cost sets nothing aside, nor does a contract that does not touch `cycle`. */
export function reserveOf(c: Pick<CommitmentRow, 'cadence' | 'amountCents' | 'reserveCents' | 'startDate' | 'endDate'>, cycle?: Pick<Cycle, 'start' | 'end'>): number {
  if (c.cadence === 'monthly') return 0;
  if (cycle && ((c.endDate && c.endDate < cycle.start) || (c.startDate && c.startDate > cycle.end))) return 0;
  return c.reserveCents ?? Math.round(c.amountCents / MONTHS[c.cadence]);
}

/** The fixed costs of one month, a quarterly or yearly one spread over its months: what the Buffer is measured by. An estimate is no bill known from the bank and is left out (C6, P-14). */
export function monthlyFixedCents(commitments: readonly Pick<CommitmentRow, 'amountCents' | 'cadence' | 'estimate'>[]): number {
  return Math.round(commitments.reduce((a, c) => a + (c.estimate ? 0 : c.amountCents / MONTHS[c.cadence]), 0));
}

/**
 * The periods a reserve has been set aside in, this one included, when that began on `since`; `most` at most. The earlier periods are counted on the payday
 * itself: one that began up to three days early with its salary (engine/cycle.ts) and in those days with `since` counts one period too many.
 */
function periodsSince(since: string, cycle: Cycle, most: number): number {
  const [y, m, d] = cycle.nextPayday.split('-').map(Number);
  let n = 1;
  while (n < most && since < (n === 1 ? cycle.start : monthlyOn(y, m - n, d))) n++;
  return n;
}

/**
 * What a quarterly or yearly bill due in `cycle` needs beside its reserves, because it was not set aside for long enough: its amount less the reserves since it
 * came into the plan, its contract began or the app was updated to set aside at all. Of those at most a whole interval counts, all of it without a day in
 * `reserveSince`: then only an amount typed below the share leaves something, every year again. The share itself has covered the bill, whatever its rounding.
 */
function unreservedOf(c: CommitmentRow, cycle: Cycle): number {
  const interval = MONTHS[c.cadence];
  const n = c.reserveSince ? periodsSince(c.startDate && c.startDate > c.reserveSince ? c.startDate : c.reserveSince, cycle, interval) : interval;
  const reserve = reserveOf(c, cycle);
  return n === interval && reserve >= Math.round(c.amountCents / interval) ? 0 : Math.max(0, c.amountCents - reserve * n);
}

/** Whether a fixed cost has a due day in month `m`. A quarterly `dueMonth` is any month of its series. */
export function fallsIn(c: Pick<CommitmentRow, 'cadence' | 'dueMonth'>, m: number): boolean {
  return c.cadence === 'monthly' || (c.cadence === 'yearly' && c.dueMonth === m) || (c.cadence === 'quarterly' && c.dueMonth != null && (((m - c.dueMonth) % 3) + 3) % 3 === 0);
}

// For a debit in a period that holds no due date: it paid the bill of the nominal due date nearest to the period (the
// contract left aside). True when the contract covers that date, so the bill counts in its own period or was covered by
// its reserves. False without a month.
function paidCoveredBill(c: CommitmentRow, cycle: Cycle): boolean {
  let nearest: string | null = null;
  let best = Infinity;
  let [y, m] = cycle.start.split('-').map(Number);
  y--;
  for (let n = 0; n < 27; n++) { // a year before the period to a year after it
    if (fallsIn(c, m)) {
      const d = occurrence(y, m, c.dueDay);
      const away = d < cycle.start ? daysBetween(d, cycle.start) : daysBetween(cycle.end, d);
      if (away < best) { nearest = d; best = away; }
    }
    m = m === 12 ? 1 : m + 1;
    if (m === 1) y++;
  }
  return nearest !== null && inContract(c, nearest);
}

type Dated = Pick<CommitmentRow, 'cadence' | 'dueDay' | 'dueMonth'> & Partial<CommitmentRow>;

/**
 * The days a commitment falls due in this cycle, inside its contract, in order. A yearly or quarterly one falls due in full here; Left to spend spreads it
 * through reserveOf instead. A cycle that began with a salary up to three days early can be longer than a month and hold two bills of a monthly one.
 */
export function dueDates(c: Dated, cycle: Pick<Cycle, 'start' | 'end'>): string[] {
  return monthsIn(cycle).filter(([, m]) => fallsIn(c, m)).map(([y, m]) => occurrence(y, m, c.dueDay)).filter((d) => inCycle(d, cycle) && inContract(c, d));
}
/**
 * Those that the period's own money pays, for Left to spend: all but the ones before the payday itself, when the salary came early. Such a bill was in the period before until
 * the salary came, and its money is still on the account (K-9). Without another one it counts after all: then this is the only period that has it. A payday at the end of the
 * month makes a period with two as well, where the one before had none (K-13): there both are its own.
 */
export function ownDueDates(days: readonly string[], cycle: Pick<Cycle, 'start' | 'payday'>): string[] {
  const own = days.filter((d) => d >= (cycle.payday ?? cycle.start));
  return days.slice(0, Math.max(own.length, 1));
}
/** The first of them, or null. */
export const dueDate = (c: Dated, cycle: Pick<Cycle, 'start' | 'end'>): string | null => dueDates(c, cycle)[0] ?? null;

// The due day a debit pays: the one it lies near (paidWindow.ts), its contract left aside; null when it is near none.
function dayPaidBy(c: Dated, debit: string): string | null {
  const [y, m] = debit.split('-').map(Number);
  for (const n of [m, m - 1, m + 1]) {
    if (!fallsIn(c, ((n + 11) % 12) + 1)) continue;
    const day = occurrence(y, n, c.dueDay);
    if (debitPays(debit, day, c.cadence)) return day;
  }
  return null;
}

/**
 * What paid the bills of a cost in this cycle, by due day, its contract left aside: which of its linked debits (`days`). That is one near the due day, also just
 * before or after the cycle: the rent of payday often goes off the day before. One of the cycle that is near no due day at all pays the first bill that is open.
 */
function paidBills(c: Dated, cycle: Pick<Cycle, 'start' | 'end'>, days: readonly string[]): { due: string; by: string | null }[] {
  const bills = dueDates({ ...c, startDate: null, endDate: null }, cycle).map((due) => ({ due, by: null as string | null }));
  const stray: string[] = [];
  for (const d of [...days].sort()) {
    const pays = dayPaidBy(c, d), bill = bills.find((b) => b.due === pays);
    if (bill) bill.by = d;
    else if (!pays && inCycle(d, cycle)) stray.push(d);
  }
  const last = bills[bills.length - 1];
  for (const d of stray) {
    const open = bills.find((b) => b.by === null);
    if (open) open.by = d;
    else if (last && d > last.by!) last.by = d;
  }
  return bills;
}

/** The debit that paid the last bill of this cycle; null while one is to be paid. A cost that falls due on no day of the cycle was paid by its last debit in it. */
export function payingDebit(c: Dated, cycle: Pick<Cycle, 'start' | 'end'>, days: readonly string[]): string | null {
  const bills = paidBills(c, cycle, days);
  if (bills.some((b) => b.by === null)) return null;
  return bills.length ? bills[bills.length - 1].by : days.reduce<string | null>((a, d) => (inCycle(d, cycle) && (!a || d > a) ? d : a), null);
}

function incomeDue(i: IncomeRow, cycle: Cycle): number {
  if (i.cadence === 'once' || i.cadence === 'quarterly') return 0; // once-off incomes are matched, not expected
  if (i.cadence === 'fourweekly') return i.anchorDate ? fourWeeklyOccurrences(i.anchorDate, cycle.start, cycle.end) * i.amountCents : 0;
  for (const [y, m] of monthsIn(cycle)) {
    if (i.cadence === 'yearly' && i.month !== m) continue;
    if (inCycle(occurrence(y, m, i.dayOfMonth), cycle)) return i.amountCents;
  }
  return 0;
}

/** Of the incomes of this cycle what an ordinary one does not have: one of once a year, and the second of two that come every four weeks (Clarity C7, C-70). */
export const extraIncomeCents = (incomes: readonly IncomeRow[], cycle: Cycle): number =>
  incomes.reduce((sum, i) => sum + (i.cadence === 'yearly' ? incomeDue(i, cycle) : i.cadence === 'fourweekly' ? Math.max(0, incomeDue(i, cycle) - i.amountCents) : 0), 0);

/**
 * What the incomes bring from `from` to `to`, both inclusive: every payday in the range, where `incomeDue` stops at the
 * first of a cycle. Otherwise its rules: no day of the month is the 1st, a yearly income without a month gives nothing.
 */
export function incomeBetween(incomes: readonly IncomeRow[], from: string, to: string): number {
  const range = { start: from, end: to };
  return incomes.reduce((sum, i) => {
    if (i.cadence === 'once' || i.cadence === 'quarterly') return sum;
    if (i.cadence === 'fourweekly') return i.anchorDate ? sum + fourWeeklyOccurrences(i.anchorDate, from, to) * i.amountCents : sum;
    const paydays = monthsIn(range).filter(([y, m]) => (i.cadence !== 'yearly' || i.month === m) && inCycle(occurrence(y, m, i.dayOfMonth), range));
    return sum + paydays.length * i.amountCents;
  }, 0);
}

export function cycleQuantities(i: CycleInputs): CycleQuantities {
  const paid = new Set(i.paidCommitmentIds);
  // The due days of a cost in the cycle whose bill is paid.
  const paidDays = (c: CommitmentRow, days: string[]) => (c.id < 0 || !i.debitDays ? days.slice(0, i.paidCommitmentIds.filter((id) => id === c.id).length)
    : paidBills(c, i.cycle, i.debitDays.get(c.id) ?? []).flatMap((b) => (b.by ? [b.due] : [])));
  const due = i.commitments.flatMap((c) => {
    if (c.estimate) return [];
    // A debit that came outside the contract dates still counts as due: it is linked, so it is not variable spend either.
    // A quarterly or yearly one that sets nothing aside, debited in a period without its due date, counts there only when
    // no bill its contract covers explains the debit (`d` is then the period's start).
    const own = dueDates(c, i.cycle);
    if (own.length) {
      const settled = paidDays(c, own);
      return own.map((d) => ({ c, d, paid: settled.includes(d) }));
    }
    const d = paid.has(c.id)
      ? dueDate({ ...c, startDate: null, endDate: null }, i.cycle) ?? (c.cadence !== 'monthly' && reserveOf(c, i.cycle) === 0 && !paidCoveredBill(c, i.cycle) ? i.cycle.start : null)
      : null;
    return d ? [{ c, d, paid: true }] : [];
  }).sort((a, b) => a.d.localeCompare(b.d));
  const fixedDueCents = due.reduce((a, x) => a + x.c.amountCents, 0);
  // Left to spend takes a quarterly or yearly cost as its reserve. One that sets nothing aside this period (its contract
  // is over, or the owner typed 0) counts in full instead, else it would be in no term at all. A bill also counts, in its own
  // period, for what its reserves do not cover, in its first year or with less typed than its share: else Left to spend offers money that a known bill needs.
  let unreservedCents = 0;
  // A monthly bill can fall due twice. Both are to be paid, so everything else counts both; here only those that this period's money pays (ownDueDates).
  const fixedForLeft = due.filter((x) => ownDueDates(due.flatMap((y) => (y.c === x.c ? [y.d] : [])), i.cycle).includes(x.d)).flatMap(({ c }) => {
    if (c.cadence === 'monthly' || reserveOf(c, i.cycle) === 0) return [{ id: c.id, label: c.label, amountCents: c.amountCents }];
    const amountCents = unreservedOf(c, i.cycle);
    unreservedCents += amountCents;
    return amountCents > 0 ? [{ id: c.id, label: c.label, amountCents }] : [];
  });
  const fixedForLeftCents = fixedForLeft.reduce((a, r) => a + r.amountCents, 0);
  const reserveCents = i.commitments.reduce((a, c) => a + reserveOf(c, i.cycle), 0);
  const setAsideCents = reserveCents + i.provisionsMonthlyCents;
  const remaining = due
    .filter((x) => !x.paid)
    .map((x) => ({ id: x.c.id, label: x.c.label, amountCents: x.c.amountCents, dueDate: x.d, categoryKey: x.c.categoryKey }));
  const fixedRemainingCents = remaining.reduce((a, r) => a + r.amountCents, 0);
  const incomeExpectedCents = i.incomes.reduce((a, r) => a + incomeDue(r, i.cycle), 0);
  const variableSpentCents = i.variableSpentCents + i.cashCents + i.pendingWishesCents;
  const instalmentsDueCents = i.instalments.reduce((a, x) => a + x.amountCents, 0);
  const { safeCents, perDayCents } = safeToSpend({ incomeCents: incomeExpectedCents, fixedDueCents: fixedForLeftCents, instalmentsDueCents, provisionsCents: setAsideCents, savingsCents: i.savingsTargetCents, variableSpentCents, cycle: i.cycle });
  return {
    incomeExpectedCents,
    incomeReceivedCents: i.receivedIncomeCents,
    fixedDueCents,
    fixedPaidCents: fixedDueCents - fixedRemainingCents,
    fixedRemainingCents,
    fixedForLeftCents,
    fixedForLeft,
    unreservedCents,
    reserveCents,
    setAsideCents,
    remaining,
    provisionsMonthlyCents: i.provisionsMonthlyCents,
    savingsTargetCents: i.savingsTargetCents,
    variableSpentCents,
    instalmentsDueCents,
    instalments: i.instalments,
    liabilitiesCents: i.liabilitiesCents,
    safeCents,
    perDayCents: safeCents > 0 ? perDayCents : 0,
    daysLeft: Math.max(0, i.cycle.left),
  };
}

// §11.4: the balance at the cycle's end if the remaining fixed costs are paid and the allowance is spent.
export function projection(q: CycleQuantities, balanceNowCents: number): { endBalanceCents: number } {
  return { endBalanceCents: balanceNowCents - q.fixedRemainingCents - q.perDayCents * q.daysLeft };
}

// §11.4: a remaining fixed cost is at risk when the balance, minus the ones due before it and the allowance to
// the cycle's end, cannot cover it.
// ponytail: the allowance is taken to the cycle's end rather than to each due date; refine if it flags too early.
export function commitmentRisks(q: CycleQuantities, balanceNowCents: number): { id: number; shortCents: number }[] {
  const out: { id: number; shortCents: number }[] = [];
  let before = 0;
  for (const r of q.remaining) {
    const available = balanceNowCents - before - q.perDayCents * q.daysLeft;
    if (available < r.amountCents) out.push({ id: r.id, shortCents: r.amountCents - available });
    before += r.amountCents;
  }
  return out;
}
