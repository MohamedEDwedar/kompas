import { monthlyOn } from '@/lib/dateMath';
import type { Cycle } from './cycle';
import { fourWeeklyOccurrences } from './income';

export interface BudgetInput {
  incomeCents: number;
  fixedDueCents: number;
  provisionsCents: number;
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
export interface CommitmentRow { id: number; label: string; amountCents: number; cadence: 'monthly' | 'quarterly' | 'yearly'; dueDay: number | null; dueMonth: number | null; categoryKey: string }
export interface CycleInputs {
  cycle: Cycle;
  incomes: IncomeRow[];
  commitments: CommitmentRow[];
  paidCommitmentIds: number[]; // commitments matched by a debit in the cycle
  receivedIncomeCents: number; // credits with income_source_id in the cycle
  provisionsMonthlyCents: number;
  savingsTargetCents: number;
  variableSpentCents: number; // |debits| of variable categories not linked to a commitment
  cashCents: number;
  pendingPurchasesCents: number;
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
function monthsIn(cycle: Cycle): [number, number][] {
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
const inCycle = (d: string, c: Cycle) => d >= c.start && d <= c.end;

// The date a commitment falls due in this cycle, or null. A quarterly `dueMonth` is any month of its series;
// a yearly one counts in full in the cycle that holds its due date (provisions do the spreading, §11.2).
export function dueDate(c: CommitmentRow, cycle: Cycle): string | null {
  for (const [y, m] of monthsIn(cycle)) {
    const monthOk = c.cadence === 'monthly' || (c.cadence === 'yearly' && c.dueMonth === m) || (c.cadence === 'quarterly' && c.dueMonth != null && (((m - c.dueMonth) % 3) + 3) % 3 === 0);
    if (!monthOk) continue;
    const d = occurrence(y, m, c.dueDay);
    if (inCycle(d, cycle)) return d;
  }
  return null;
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

export function cycleQuantities(i: CycleInputs): CycleQuantities {
  const due = i.commitments.flatMap((c) => {
    const d = dueDate(c, i.cycle);
    return d ? [{ c, d }] : [];
  });
  const fixedDueCents = due.reduce((a, x) => a + x.c.amountCents, 0);
  const paid = new Set(i.paidCommitmentIds);
  const remaining = due
    .filter((x) => !paid.has(x.c.id))
    .sort((a, b) => a.d.localeCompare(b.d))
    .map((x) => ({ id: x.c.id, label: x.c.label, amountCents: x.c.amountCents, dueDate: x.d, categoryKey: x.c.categoryKey }));
  const fixedRemainingCents = remaining.reduce((a, r) => a + r.amountCents, 0);
  const incomeExpectedCents = i.incomes.reduce((a, r) => a + incomeDue(r, i.cycle), 0);
  const variableSpentCents = i.variableSpentCents + i.cashCents + i.pendingPurchasesCents;
  const instalmentsDueCents = i.instalments.reduce((a, x) => a + x.amountCents, 0);
  const { safeCents, perDayCents } = safeToSpend({ incomeCents: incomeExpectedCents, fixedDueCents, instalmentsDueCents, provisionsCents: i.provisionsMonthlyCents, savingsCents: i.savingsTargetCents, variableSpentCents, cycle: i.cycle });
  return {
    incomeExpectedCents,
    incomeReceivedCents: i.receivedIncomeCents,
    fixedDueCents,
    fixedPaidCents: fixedDueCents - fixedRemainingCents,
    fixedRemainingCents,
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
