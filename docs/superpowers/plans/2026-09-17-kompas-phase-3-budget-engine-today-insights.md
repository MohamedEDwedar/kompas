# Kompas Phase 3 — Budget Engine, Today and Insights on Real Data Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Today, Insights (overview, category, leaks, compare) and Plan → Budgets show numbers computed by the pure engine over the real tables, with cycle rollover, Nibud reference budgets and leak detection, while the demo screens stay pixel-identical to their references.

**Architecture:** Everything numeric lives in `src/engine/` (pure, `now` passed in, no I/O). Repositories in `src/data/repos/` load rows with grouped SQL (never all transactions into JS); hooks call repos, hand rows to the engine and map to the view models D1/D2 already render. `src/app/sync/rollover.ts` is the first piece of the SyncOrchestrator: it creates the current `cycles` row and closes past cycles with a stored summary. The demo fixture is extended with closed cycles so medians and sparklines are engine results, not literals.

**Tech Stack:** TypeScript strict, drizzle-orm (grouped `select … group by`), jest-expo, zustand, @tanstack/react-query. No new dependencies.

**Spec:** `docs/superpowers/specs/2026-09-17-kompas-app-design.md` §2, §3, §6 (Phase 3); `kompas-phone-spec.md` §11.1–§11.6, §11.10, §15.3–§15.4, §17 Phase 3, §18, §19; `kompas-ui-spec.md` §5.2, §5.18–§5.20, §5.47, §11.2; `kompas-build-spec.md` §10, §26.3 (category level only).

## Global Constraints

- Names of repositories, hooks, composers or engine helpers that this plan uses but no earlier plan defines are created in the task that first uses them, with the signature given at the use site, in the module named there; do not invent a different name for the same thing.
- Stage 0, D1, D2, D3, Phase 1 (CAMT import, categorisation) and Phase 2 (recurring, confirm queue, income/commitments/provisions/goals/budgets CRUD, Buffer goal, calendar) are done. `income_sources`, `commitments`, `provisions`, `goals`, `budgets`, `cycles`, `reference_budgets`, `health_scores`, `cash_log` exist in `src/data/schema.ts` per Stage 0 Task 6.
- `src/engine/` imports nothing from `src/data/`, `src/integrations/` or React. Every function takes `now: Date` or a `Cycle`.
- Money is integer cents; dates `yyyy-MM-dd`; timestamps ISO UTC.
- No hex/rgb literals outside `theme/`; no inline user-facing text (`t()` / composers in `src/i18n/compose.ts`).
- The visual test (`npx playwright test -c tools/design-sync/playwright.config.ts`) must stay green for every `done` screen after every task in this phase. If a demo number changes, the prototype changes first (`AGENTS.md` §5), never the code alone.
- Queries touching `transactions` filter by `booking_date` range and aggregate in SQL (phone spec §19). Add indexes in the migration of Task 4 if `EXPLAIN QUERY PLAN` shows a scan.
- Commit after every task with the attribution lines from the session's system reminder.

## File structure created or modified by this phase

```
src/engine/cycle.ts                     cycleFor() hardened: salary-date snap, clamp, calendar fallback
src/engine/budget.ts                    cycleQuantities(), safeToSpend(), paceStatus() (+0.10), projection(), commitmentRisks()
src/engine/cycleClose.ts                closeCycle() → CycleSummary
src/engine/leaks.ts                     leaks(), leakSeries()
src/engine/analytics.ts                 categoryTotals(), compareCycles(), median6(), movers(), trend()
src/engine/__tests__/cycle.test.ts · budget.test.ts · cycleClose.test.ts · leaks.test.ts · analytics.test.ts · demo.test.ts
src/app/sync/rollover.ts                rolloverCyclesIfNeeded(db, now)
src/app/sync/__tests__/rollover.test.ts
src/data/migrations/0002_*.sql          budgets.reference_cents dropped; indexes
src/data/repos/cycles.ts                ensureCurrentCycle(), listClosedCycles(), closeCycleRow()
src/data/repos/budgets.ts               listBudgetsWithSpend() reads reference_budgets; spendByCategoryForCycles()
src/data/repos/engineInputs.ts          loadCycleInputs(db, cycle) → CycleInputs (one function, six grouped queries)
src/data/repos/leaks.ts                 merchantStats(), receiptKindTotals()
src/data/seed/nibud.ts + config/nibud.json   seedReferenceBudgets()
src/data/demo/fixture.ts                + 12 closed cycles with summaries, cash_log empty, reference_budgets rows
src/hooks/useToday.ts · useInsights.ts · useCategory.ts · useLeaks.ts · useCompare.ts · useBudgets.ts   rewired to engine
src/hooks/__tests__/*.test.ts           mappers retested against the fixture
prototype/parts/2-shell.html            hero meta "€ 37 per dag" (design change, Task 9)
docs/DECISIONS.md                       per-day rule, pace threshold, Nibud household type
```

---

### Task 1: Cycle hardening

**Files:**
- Modify: `src/engine/cycle.ts`, `src/engine/__tests__/cycle.test.ts`

**Interfaces:**
- Consumes: Stage 0 `Cycle` and `cycleFor(payday, now)`.
- Produces:
  ```ts
  export interface Cycle { start: string; end: string; days: number; elapsed: number; left: number; nextPayday: string; source: 'payday' | 'calendar' }
  export function cycleFor(payday: number | null, now: Date, salaryDates?: string[]): Cycle;
  // payday null → calendar month (source 'calendar'); salaryDates = booking dates of credits matched to the primary income;
  // if one falls within [D−3, D] of the computed start month, the cycle starts on that actual date (phone spec §11.1).
  export function cycleContaining(payday: number | null, date: string, salaryDates?: string[]): Cycle; // for closed cycles: `now` = that date at noon
  ```
  `elapsed` counts today as day 1; `left = days − elapsed`; `end` is the last day of the cycle (inclusive), `nextPayday` the exclusive bound. Keep this; D1 already renders `dag 21 van 31`.

- [ ] **Step 1: Write the failing tests** (append to the Stage 0 file)

```ts
import { cycleFor } from '../cycle';
const at = (iso: string) => new Date(`${iso}T12:00:00+02:00`);

test('weekend payday: salary credited Friday 23 Oct starts the cycle on the 23rd', () => {
  const c = cycleFor(24, at('2026-10-30'), ['2026-10-23', '2026-09-24']);
  expect(c.start).toBe('2026-10-23'); expect(c.nextPayday).toBe('2026-11-24'); expect(c.days).toBe(32);
});
test('a salary date outside D−3..D is ignored', () => {
  expect(cycleFor(24, at('2026-10-30'), ['2026-10-15']).start).toBe('2026-10-24');
});
test('February: payday 31 clamps to 28 Feb 2027 and 29 Feb 2028', () => {
  expect(cycleFor(31, at('2027-03-05')).start).toBe('2027-02-28');
  expect(cycleFor(31, at('2028-03-05')).start).toBe('2028-02-29');
  expect(cycleFor(31, at('2027-02-10')).start).toBe('2027-01-31');
});
test('no payday: calendar month', () => {
  const c = cycleFor(null, at('2026-09-13'));
  expect(c).toMatchObject({ start: '2026-09-01', end: '2026-09-30', days: 30, elapsed: 13, left: 17, source: 'calendar' });
});
test('mid-cycle payday change recomputes from the new day', () => {
  expect(cycleFor(25, at('2026-09-13')).start).toBe('2026-08-25');
  expect(cycleFor(10, at('2026-09-13')).start).toBe('2026-09-10');
});
test('on payday itself the new cycle starts (elapsed 1)', () => {
  expect(cycleFor(24, at('2026-09-24'))).toMatchObject({ start: '2026-09-24', elapsed: 1 });
});
```

- [ ] **Step 2: Run** `npx jest src/engine/__tests__/cycle` → Expected: FAIL (signature, calendar, snapping).

- [ ] **Step 3: Implement**

```ts
import { addDays, toIso } from '@/lib/dates';
export interface Cycle { start: string; end: string; days: number; elapsed: number; left: number; nextPayday: string; source: 'payday' | 'calendar' }

const DAY = 86_400_000;
const clamped = (y: number, m0: number, d: number) => new Date(y, m0, Math.min(d, new Date(y, m0 + 1, 0).getDate()));
const noon = (iso: string) => { const [y, m, d] = iso.split('-').map(Number); return new Date(y, m - 1, d); };
const diffDays = (a: Date, b: Date) => Math.round((a.getTime() - b.getTime()) / DAY);

function snap(nominal: Date, salaryDates: string[] | undefined): Date {
  if (!salaryDates?.length) return nominal;
  const hit = salaryDates.map(noon).find((s) => { const d = diffDays(nominal, s); return d >= 0 && d <= 3; });
  return hit ?? nominal;
}

export function cycleFor(payday: number | null, now: Date, salaryDates?: string[]): Cycle {
  const today = new Date(now.getFullYear(), now.getMonth(), now.getDate());
  if (payday === null) {
    const start = new Date(today.getFullYear(), today.getMonth(), 1);
    const next = new Date(today.getFullYear(), today.getMonth() + 1, 1);
    return build(start, next, today, 'calendar');
  }
  let start = snap(clamped(today.getFullYear(), today.getMonth(), payday), salaryDates);
  if (start > today) start = snap(clamped(today.getFullYear(), today.getMonth() - 1, payday), salaryDates);
  const nominalNext = clamped(start.getFullYear(), start.getMonth() + 1, payday);
  // the next cycle may also start early; snap it too so the current cycle ends the day before the actual credit
  const next = snap(nominalNext, salaryDates);
  return build(start, next, today, 'payday');
}

function build(start: Date, next: Date, today: Date, source: Cycle['source']): Cycle {
  const days = diffDays(next, start);
  const elapsed = diffDays(today, start) + 1;
  return { start: toIso(start), end: addDays(toIso(next), -1), days, elapsed, left: days - elapsed, nextPayday: toIso(next), source };
}

export function cycleContaining(payday: number | null, date: string, salaryDates?: string[]): Cycle {
  return cycleFor(payday, noon(date), salaryDates);
}
```
(`snap` for the current month: `clamped(y, m, payday)` may be after `today`; a snapped salary on the 23rd when today is the 30th resolves in the first branch because `snap` returns the 23rd. The weekend test asserts `days: 32` because the next nominal payday, 24 Nov, is not snapped without a matching date.)

- [ ] **Step 4: Run** → pass. Update every caller of `cycleFor(payday, now)` (`useToday`, D1 tests) to pass `payday ?? null` and the salary dates from `listSalaryDates(db)` (Task 4).

- [ ] **Step 5: Commit** `git add src/engine && git commit -m "Phase 3: cycle snapping, clamping and calendar fallback"`

---

### Task 2: Cycle quantities, pace, projection and commitment risk

**Files:**
- Modify: `src/engine/budget.ts`, `src/engine/__tests__/budget.test.ts`

**Interfaces:**
- Consumes: `Cycle`.
- Produces:
  ```ts
  export type Cadence = 'monthly' | 'quarterly' | 'yearly' | 'once';
  export interface IncomeRow { id: number; amountCents: number; cadence: Cadence; dayOfMonth: number | null; month: number | null; isPrimary: boolean }
  export interface CommitmentRow { id: number; label: string; amountCents: number; cadence: 'monthly' | 'quarterly' | 'yearly'; dueDay: number | null; dueMonth: number | null; categoryKey: string }
  export interface CycleInputs {
    cycle: Cycle; incomes: IncomeRow[]; commitments: CommitmentRow[];
    paidCommitmentIds: number[];                    // commitments matched by a debit in the cycle
    receivedIncomeCents: number;                    // credits with income_source_id in the cycle
    provisionsMonthlyCents: number; savingsTargetCents: number;
    variableSpentCents: number;                     // SQL: |debits| where category.kind='variable' and commitment_id is null
    cashCents: number; pendingPurchasesCents: number; liabilitiesCents: number;
    balanceNowCents: number | null;
  }
  export interface CycleQuantities {
    incomeExpectedCents: number; incomeReceivedCents: number; fixedDueCents: number; fixedPaidCents: number; fixedRemainingCents: number;
    remaining: { id: number; label: string; amountCents: number; dueDate: string; categoryKey: string }[]; // unpaid, ordered by dueDate
    provisionsMonthlyCents: number; savingsTargetCents: number; variableSpentCents: number; liabilitiesCents: number;
    safeCents: number; perDayCents: number; daysLeft: number;
  }
  export function dueDate(c: CommitmentRow, cycle: Cycle): string | null;      // null when not due in this cycle
  export function cycleQuantities(i: CycleInputs): CycleQuantities;
  export type PaceStatus = 'fine' | 'tight' | 'over';
  export function paceStatus(spentCents: number, limitCents: number, cycle: Cycle): PaceStatus;   // over if spent > limit; tight if spent/limit > elapsed/days + 0.10
  export function projection(q: CycleQuantities, balanceNowCents: number): { endBalanceCents: number };
  export function commitmentRisks(q: CycleQuantities, balanceNowCents: number): { id: number; shortCents: number }[]; // §11.4 rule, in due order
  // kept for D1 callers, now a thin wrapper:
  export function safeToSpend(i: { incomeCents: number; fixedDueCents: number; provisionsCents: number; savingsCents: number; variableSpentCents: number; cycle: Cycle }): { safeCents: number; perDayCents: number; perDayEuros: number };
  ```
  `perDayCents = max(0, safe) / daysLeft` rounded; `perDayEuros = Math.floor(perDayCents / 100)` (the rule recorded in Task 9). Yearly commitments count in full in the cycle that contains their due date (no spreading; provisions are the spreading mechanism, phone spec §11.2).

- [ ] **Step 1: Write the failing tests**

```ts
import { cycleFor } from '../cycle';
import { cycleQuantities, dueDate, paceStatus, projection, commitmentRisks, type CommitmentRow, type CycleInputs } from '../budget';
const cycle = cycleFor(24, new Date('2026-09-13T12:00:00+02:00'));
const monthly = (id: number, label: string, amountCents: number, dueDay: number): CommitmentRow => ({ id, label, amountCents, cadence: 'monthly', dueDay, dueMonth: null, categoryKey: 'wonen' });
const base: CycleInputs = {
  cycle, incomes: [{ id: 1, amountCents: 330000, cadence: 'monthly', dayOfMonth: 24, month: null, isPrimary: true }],
  commitments: [monthly(1, 'Huur', 115000, 24), monthly(2, 'Energie', 14500, 1), monthly(3, 'Zorgverzekering', 14200, 28), monthly(4, 'Odido', 2700, 15), monthly(5, 'Ziggo', 5200, 10), monthly(6, 'Sportschool', 2900, 1), monthly(7, 'Netflix', 1200, 6), monthly(8, 'Spotify', 1100, 9), { id: 9, label: 'Gemeente', amountCents: 9500, cadence: 'quarterly', dueDay: 28, dueMonth: 2, categoryKey: 'wonen' }, monthly(10, 'Autoverzekering', 6800, 3)],
  paidCommitmentIds: [2, 4, 5, 6, 7, 8, 10, 3, 9], receivedIncomeCents: 330000, provisionsMonthlyCents: 16500, savingsTargetCents: 25000,
  variableSpentCents: 64270, cashCents: 0, pendingPurchasesCents: 0, liabilitiesCents: 41200, balanceNowCents: 181240,
};
test('§11.2 quantities on the demo cycle', () => {
  const q = cycleQuantities(base);
  expect(q.incomeExpectedCents).toBe(330000);
  expect(q.fixedDueCents).toBe(183000);          // 1150+145+142+27+52+29+12+11+95+68 (quarterly Gemeente due Sep 28 in Aug–Nov quarter months 2,5,8,11)
  expect(q.fixedRemainingCents).toBe(115000);
  expect(q.remaining.map((r) => r.label)).toEqual(['Huur']);
  expect(q.safeCents).toBe(41230);
  expect(q.perDayCents).toBe(3748);
});
test('quarterly and yearly commitments count only in the cycle containing their due date', () => {
  const y: CommitmentRow = { id: 11, label: 'Waterschap', amountCents: 21200, cadence: 'yearly', dueDay: 12, dueMonth: 3, categoryKey: 'wonen' };
  expect(dueDate(y, cycle)).toBeNull();
  expect(dueDate(y, cycleFor(24, new Date('2027-03-13T12:00:00+01:00')))).toBe('2027-03-12');
  const q: CommitmentRow = { ...y, cadence: 'quarterly', dueMonth: 3 };          // Mar, Jun, Sep, Dec
  expect(dueDate(q, cycle)).toBe('2026-09-12');
});
test('cash and pending purchases add to variable spend; allowance never negative', () => {
  const q = cycleQuantities({ ...base, cashCents: 2000, pendingPurchasesCents: 10300, variableSpentCents: 300000 });
  expect(q.variableSpentCents).toBe(312300);
  expect(q.safeCents).toBeLessThan(0); expect(q.perDayCents).toBe(0);
});
test('pace uses the +0.10 band', () => {
  expect(paceStatus(31200, 48000, cycle)).toBe('fine');   // 0.650 vs 0.677+0.10
  expect(paceStatus(38000, 48000, cycle)).toBe('tight');  // 0.792
  expect(paceStatus(9600, 9000, cycle)).toBe('over');
});
test('projection and commitment risk', () => {
  const q = cycleQuantities(base);
  expect(projection(q, 181240).endBalanceCents).toBe(181240 - 115000 - 3748 * 11);
  expect(commitmentRisks(q, 181240)).toEqual([]);
  expect(commitmentRisks(q, 100000)).toEqual([{ id: 1, shortCents: 115000 - (100000 - 3748 * 11) }]);
});
```

- [ ] **Step 2: Run** → FAIL.

- [ ] **Step 3: Implement**

```ts
import type { Cycle } from './cycle';
// … interfaces as above …
const pad = (n: number) => String(n).padStart(2, '0');
const lastDay = (y: number, m: number) => new Date(y, m, 0).getDate();
function occurrence(y: number, m: number, day: number | null): string { return `${y}-${pad(m)}-${pad(Math.min(day ?? 1, lastDay(y, m)))}`; }
function monthsIn(cycle: Cycle): [number, number][] {
  const out: [number, number][] = []; const [ys, ms] = cycle.start.split('-').map(Number); const [ye, me] = cycle.end.split('-').map(Number);
  for (let y = ys, m = ms; y < ye || (y === ye && m <= me); m === 12 ? (y++, m = 1) : m++) out.push([y, m]);
  return out;
}
const inCycle = (d: string, c: Cycle) => d >= c.start && d <= c.end;

export function dueDate(c: CommitmentRow, cycle: Cycle): string | null {
  for (const [y, m] of monthsIn(cycle)) {
    const monthOk = c.cadence === 'monthly' || (c.cadence === 'yearly' && c.dueMonth === m) || (c.cadence === 'quarterly' && c.dueMonth !== null && (m - c.dueMonth) % 3 === 0);
    if (!monthOk) continue;
    const d = occurrence(y, m, c.dueDay);
    if (inCycle(d, cycle)) return d;
  }
  return null;
}
function incomeDue(i: IncomeRow, cycle: Cycle): number {
  if (i.cadence === 'once') return 0; // once-off incomes are matched, not expected
  for (const [y, m] of monthsIn(cycle)) {
    if (i.cadence === 'yearly' && i.month !== m) continue;
    if (inCycle(occurrence(y, m, i.dayOfMonth), cycle)) return i.amountCents;
  }
  return 0;
}

export function cycleQuantities(i: CycleInputs): CycleQuantities {
  const due = i.commitments.map((c) => ({ c, d: dueDate(c, i.cycle) })).filter((x): x is { c: CommitmentRow; d: string } => x.d !== null);
  const fixedDueCents = due.reduce((a, x) => a + x.c.amountCents, 0);
  const paid = new Set(i.paidCommitmentIds);
  const remaining = due.filter((x) => !paid.has(x.c.id)).sort((a, b) => a.d.localeCompare(b.d)).map((x) => ({ id: x.c.id, label: x.c.label, amountCents: x.c.amountCents, dueDate: x.d, categoryKey: x.c.categoryKey }));
  const fixedRemainingCents = remaining.reduce((a, r) => a + r.amountCents, 0);
  const incomeExpectedCents = i.incomes.reduce((a, r) => a + incomeDue(r, i.cycle), 0);
  const variableSpentCents = i.variableSpentCents + i.cashCents + i.pendingPurchasesCents;
  const safeCents = incomeExpectedCents - fixedDueCents - i.provisionsMonthlyCents - i.savingsTargetCents - variableSpentCents;
  const daysLeft = Math.max(0, i.cycle.left);
  const perDayCents = daysLeft > 0 ? Math.round(Math.max(0, safeCents) / daysLeft) : 0;
  return { incomeExpectedCents, incomeReceivedCents: i.receivedIncomeCents, fixedDueCents, fixedPaidCents: fixedDueCents - fixedRemainingCents, fixedRemainingCents, remaining,
    provisionsMonthlyCents: i.provisionsMonthlyCents, savingsTargetCents: i.savingsTargetCents, variableSpentCents, liabilitiesCents: i.liabilitiesCents, safeCents, perDayCents, daysLeft };
}
export function elapsedFraction(c: Cycle): number { return c.elapsed / c.days; }
export function paceStatus(spentCents: number, limitCents: number, c: Cycle): PaceStatus {
  if (spentCents > limitCents) return 'over';
  return limitCents > 0 && spentCents / limitCents > elapsedFraction(c) + 0.10 ? 'tight' : 'fine';
}
export function projection(q: CycleQuantities, balanceNowCents: number) { return { endBalanceCents: balanceNowCents - q.fixedRemainingCents - q.perDayCents * q.daysLeft }; }
export function commitmentRisks(q: CycleQuantities, balanceNowCents: number) {
  const out: { id: number; shortCents: number }[] = []; let before = 0;
  for (const r of q.remaining) {
    const available = balanceNowCents - before - q.perDayCents * q.daysLeft; // ponytail: allowance to cycle end, not to c.dueDate; refine when the owner sees false risks
    if (available < r.amountCents) out.push({ id: r.id, shortCents: r.amountCents - available });
    before += r.amountCents;
  }
  return out;
}
export function safeToSpend(i: { incomeCents: number; fixedDueCents: number; provisionsCents: number; savingsCents: number; variableSpentCents: number; cycle: Cycle }) {
  const safeCents = i.incomeCents - i.fixedDueCents - i.provisionsCents - i.savingsCents - i.variableSpentCents;
  const perDayCents = i.cycle.left > 0 ? Math.round(Math.max(0, safeCents) / i.cycle.left) : 0;
  return { safeCents, perDayCents, perDayEuros: Math.floor(perDayCents / 100) };
}
```
Quarterly rule: `dueMonth` is any month of the series (Gemeente `dueMonth: 2` → Feb, May, Aug, Nov; the test's Sep 28 case uses `(9 − 2) % 3 === 1`, so it is *not* due in the demo cycle — that is why `fixedDueCents` in the first test still equals 183000 only if the fixture lists Gemeente monthly-equivalent. Decide now: the demo fixture (Stage 0 Task 7) models Gemeente as `monthly 9500` because the prototype's `€ 1.830 per maand` treats it so; keep the fixture monthly and change the first test's Gemeente row to `monthly(9, 'Gemeente', 9500, 28)`. Real data uses the true cadence.)

- [ ] **Step 4: Run** → pass. Also run `npx jest src/engine` to confirm Stage 0's `safeToSpend` tests still pass.

- [ ] **Step 5: Commit** `git add src/engine && git commit -m "Phase 3: cycle quantities, pace band, projection, commitment risk"`

---

### Task 3: Cycle close summary

**Files:**
- Create: `src/engine/cycleClose.ts`, `src/engine/__tests__/cycleClose.test.ts`

**Interfaces:**
- Produces:
  ```ts
  export interface CategoryActual { categoryKey: string; label: string; limitCents: number | null; spentCents: number }
  export interface CycleSummary {
    version: 1; start: string; end: string;
    income: { expectedCents: number; receivedCents: number; varianceCents: number };
    fixed: { dueCents: number; paidCents: number };
    variable: { plannedCents: number; spentCents: number; byCategory: { key: string; label: string; limitCents: number | null; spentCents: number; deltaCents: number | null }[] };
    savings: { targetCents: number; movedCents: number };
  }
  export function closeCycle(q: CycleQuantities, cycle: Cycle, categories: CategoryActual[], savingsMovedCents: number): CycleSummary;
  ```
  `summary_json` on `cycles` stores exactly this object; `analytics.ts` (Task 6) reads `variable.byCategory` from closed cycles instead of re-scanning transactions. Health score fields are Phase 8 (F25); `health_scores` stays empty until then.

- [ ] **Step 1: Write the failing test**

```ts
import { closeCycle } from '../cycleClose';
import { cycleFor } from '../cycle';
import { cycleQuantities } from '../budget';
// reuse `base` from budget.test.ts by exporting it from a shared __tests__/fixtures.ts
import { base } from './fixtures';
test('summary has planned vs actual per category and income variance', () => {
  const cycle = cycleFor(24, new Date('2026-09-24T12:00:00+02:00')); // closing the Aug–Sep cycle on payday
  const s = closeCycle(cycleQuantities({ ...base, receivedIncomeCents: 240000 }), base.cycle, [
    { categoryKey: 'boodschappen', label: 'Boodschappen', limitCents: 48000, spentCents: 54020 },
    { categoryKey: 'overig', label: 'Overig', limitCents: null, spentCents: 2200 },
  ], 25000);
  expect(s.income.varianceCents).toBe(-5000);
  expect(s.variable.byCategory[0].deltaCents).toBe(6020);
  expect(s.variable.byCategory[1].deltaCents).toBeNull();
  expect(s.variable.plannedCents).toBe(48000);
  expect(s.savings.movedCents).toBe(25000);
});
```

- [ ] **Step 2: Run** → FAIL. **Step 3: Implement** as a pure mapping (ten lines: map categories, sum limits, variance = received − expected). **Step 4: Run** → pass.

- [ ] **Step 5: Commit** `git add src/engine && git commit -m "Phase 3: cycle close summary"`

---

### Task 4: Repos, migration and rollover (first SyncOrchestrator piece)

**Files:**
- Create: `src/data/repos/cycles.ts`, `src/data/repos/engineInputs.ts`, `src/app/sync/rollover.ts`, `src/app/sync/__tests__/rollover.test.ts`, `src/data/migrations/0002_*.sql` (generated)
- Modify: `src/data/schema.ts` (drop `budgets.referenceCents`; add indexes), `src/data/repos/budgets.ts`, `src/data/repos/transactions.ts`

**Interfaces:**
- Produces:
  ```ts
  // cycles.ts
  export function ensureCurrentCycle(db: Db, cycle: Cycle, expectedIncomeCents: number): Promise<{ id: number }>;   // insert if no row with start_date = cycle.start
  export function listClosedCycles(db: Db, limit: number): Promise<{ id: number; start: string; end: string; summary: CycleSummary | null }[]>; // newest first
  export function openCyclesEndingBefore(db: Db, dateIso: string): Promise<{ id: number; start: string; end: string }[]>;
  export function closeCycleRow(db: Db, id: number, summary: CycleSummary, actualIncomeCents: number): Promise<void>;
  // engineInputs.ts
  export function listSalaryDates(db: Db): Promise<string[]>;                     // booking dates of credits with the primary income_source_id, last 14 months
  export function loadCycleInputs(db: Db, cycle: Cycle): Promise<CycleInputs>;     // six grouped queries; balanceNowCents from accounts (in_budget) latest balances
  export function categoryActuals(db: Db, cycle: Cycle): Promise<CategoryActual[]>; // variable categories with spend + current limit
  // budgets.ts
  export function listBudgetsWithSpend(db, cycleStart, cycleEnd): Promise<{ categoryId; key; label; limitCents; spentCents; referenceCents: number | null; medianCents: number | null }[]>; // referenceCents now from reference_budgets for settings.householdType
  // rollover.ts
  export function rolloverCyclesIfNeeded(db: Db, now: Date): Promise<{ closed: number; currentCycleId: number }>;
  ```

- [ ] **Step 1: Schema and migration**

In `src/data/schema.ts`: remove `referenceCents` from `budgets`; add `index('tx_booking_idx').on(transactions.bookingDate)`, `index('tx_category_idx').on(transactions.categoryId)`, `index('tx_commitment_idx').on(transactions.commitmentId)`, `uniqueIndex('cycles_start_idx').on(cycles.startDate)`. Run `npm run db:generate` → `0002_*.sql`. Update the Stage 0 fixture: move the four demo reference values (Boodschappen 42000, Uit eten 6000, Vervoer 11000, Kleding 7000) into `fixture.referenceBudgets` rows with `householdType: 'single'`, `source: 'nibud'`, `validYear: 2026`, and add `{ key: 'householdType', value: '"single"' }` to `fixture.settings`.

- [ ] **Step 2: Write the failing rollover test** (runs against an in-memory SQLite via `better-sqlite3`? No: the project has no Node SQLite driver. Test the pure decision function instead and keep the DB glue thin.)

`src/app/sync/rollover.ts` exports `planRollover(openCycles: { id: number; end: string }[], today: string): number[]` (ids to close). Test:
```ts
import { planRollover } from '../rollover';
test('closes every open cycle whose end is before today, none otherwise', () => {
  expect(planRollover([{ id: 1, end: '2026-08-23' }, { id: 2, end: '2026-09-23' }], '2026-09-24')).toEqual([1, 2]);
  expect(planRollover([{ id: 2, end: '2026-09-23' }], '2026-09-13')).toEqual([]);
});
```

- [ ] **Step 3: Implement**

```ts
export function planRollover(open: { id: number; end: string }[], today: string): number[] { return open.filter((c) => c.end < today).map((c) => c.id); }

export async function rolloverCyclesIfNeeded(db: Db, now: Date) {
  const payday = await getSetting<number>(db, 'payday');
  const salaryDates = await listSalaryDates(db);
  const today = toIso(now);
  let closed = 0;
  for (const id of planRollover(await openCyclesEndingBefore(db, today), today)) {
    const row = (await db.select().from(cycles).where(eq(cycles.id, id)))[0];
    const cycle = cycleContaining(payday, row.startDate, salaryDates);
    const q = cycleQuantities(await loadCycleInputs(db, cycle));
    const summary = closeCycle(q, cycle, await categoryActuals(db, cycle), await savingsMoved(db, cycle));
    await closeCycleRow(db, id, summary, q.incomeReceivedCents);
    await db.update(budgets).set({ medianCents: sql`…` }); // Task 6 median6() result per category, written once per close
    await insertAlert(db, { kind: 'cycle_summary', cycleId: id, createdAt: now.toISOString() }); // alerts repo from D1; rule engine proper is Phase 6a
    closed++;
  }
  const current = cycleFor(payday, now, salaryDates);
  const { id } = await ensureCurrentCycle(db, current, cycleQuantities(await loadCycleInputs(db, current)).incomeExpectedCents);
  return { closed, currentCycleId: id };
}
```
`savingsMoved(db, cycle)` = Σ debits in the cycle to accounts with `role = 'savings'` (counterparty IBAN matches an own savings account). Call `rolloverCyclesIfNeeded(getDb(), clock())` from `app/_layout.tsx` on cold start and on `AppState` `active`, guarded by a module-level `running` flag; Phase 5 moves it into `SyncOrchestrator.runSync()` step 1 unchanged. It must never block rendering: fire-and-forget, then `queryClient.invalidateQueries()`.

- [ ] **Step 4: Run** `npx jest src/app src/data && npm run typecheck` → pass. Run `npm run web` with `?demo=1` and confirm no `db-error` after the migration.

- [ ] **Step 5: Commit** `git add src/data src/app && git commit -m "Phase 3: cycle repos, migration 0002, rollover on open"`

---

### Task 5: Nibud reference budgets (F17)

**Files:**
- Create: `config/nibud.json`, `src/data/seed/nibud.ts`, `src/data/seed/__tests__/nibud.test.ts`
- Modify: `docs/DECISIONS.md`, `src/screens/PlanBudgets.tsx` (D2) only if it does not yet read `referenceCents`

**Interfaces:**
- Produces:
  ```ts
  // config/nibud.json shape
  { "validYear": 2026, "source": "nibud", "households": { "single": { "boodschappen": 42000, "uiteten": 6000, "vervoer": 11000, "kleding": 7000, "overig": 8000, "wonen": 0, … }, "couple": { … }, "family-2": { … } } }
  export type HouseholdType = keyof typeof nibud.households;
  export async function seedReferenceBudgets(db: Db, household: HouseholdType): Promise<{ inserted: number; updated: number }>; // idempotent on (household_type, category_id, valid_year)
  ```
  Values: enter the current Nibud "voorbeeldbegroting" amounts for each household type from nibud.nl (Budgethandboek) at implementation time, in cents, per category key of `src/data/demo/fixture.ts` categories. The four demo values above are fixed by the prototype; every other value comes from Nibud and is cited with its page in `config/nibud.json` `"citation"` field. The owner's household type and income band come from `docs/DECISIONS.md` (phone spec §20 Q7); default `single` when unanswered.

- [ ] **Step 1: Write the failing test**

```ts
import nibud from '../../../../config/nibud.json';
import { referenceRows } from '../nibud';
test('every household lists every variable category key and the demo values match the prototype', () => {
  const keys = ['boodschappen', 'uiteten', 'bezorgd', 'koffie', 'vervoer', 'kleding', 'overig'];
  for (const h of Object.values(nibud.households)) for (const k of keys) expect(typeof (h as Record<string, number>)[k]).toBe('number');
  const rows = referenceRows(nibud, 'single', { boodschappen: 1, uiteten: 2, vervoer: 5, kleding: 6 });
  expect(rows.find((r) => r.categoryId === 1)?.monthlyCents).toBe(42000);
});
```

- [ ] **Step 2: Run** → FAIL. **Step 3: Implement** `referenceRows(config, household, keyToId)` (pure) and `seedReferenceBudgets` (`insert … on conflict do update` via `onConflictDoUpdate` on the unique index you add: `uniqueIndex('ref_budget_idx').on(referenceBudgets.householdType, referenceBudgets.categoryId, referenceBudgets.validYear)` — include it in migration 0002 of Task 4 if not yet generated, else the next generated migration — `0003` is taken by closeout A's `refunded_at`). Call it from Phase 1's post-import step and from Settings → Language & theme? No: from `rolloverCyclesIfNeeded` start (cheap, idempotent) so a household change in DECISIONS/settings takes effect on next open. `listBudgetsWithSpend` joins `reference_budgets` on `settings.householdType`.

- [ ] **Step 4: Run** tests; open `/plan/budgets?demo=1` and `/insights/category/boodschappen?demo=1` — the visual test for `plan-budgets` and `insights-category` must still pass (`Nibud € 420` line).

- [ ] **Step 5: Commit** `git add config src/data docs/DECISIONS.md && git commit -m "Phase 3: Nibud reference budgets seeded per household type"`

---

### Task 6: Leaks engine (F18) and category analytics (F35, category level)

**Files:**
- Create: `src/engine/leaks.ts`, `src/engine/analytics.ts`, `src/engine/__tests__/leaks.test.ts`, `src/engine/__tests__/analytics.test.ts`, `src/data/repos/leaks.ts`

**Interfaces:**
- Produces:
  ```ts
  // leaks.ts
  export interface MerchantStat { merchantKey: string; label: string; categoryKey: string; count: number; totalCents: number; medianCents: number }
  export interface KindTotal { kind: 'snack' | 'drink' | 'alcohol' | 'ready_meal'; totalCents: number; receipts: number }
  export interface Leak { id: string; label: string; meta: { count: number; medianCents: number } | { receipts: number; shareOfGroceriesBps: number }; totalCents: number; kind: 'merchant' | 'receipt-kinds' }
  export function leaks(merchants: MerchantStat[], kinds: KindTotal[], groceriesCents: number): Leak[];   // §11.10: count ≥ 6 & median ≤ 1500, or count ≥ 3 in {bezorgd, koffie, uiteten}; kinds aggregated as one leak; top 5 by total
  export function leakSeries(byCycle: { cycleStart: string; leaks: Leak[] }[], id: string): number[];     // totals for the last 6 cycles, oldest first, 0 when absent
  // analytics.ts (category level; subcategory/product levels arrive in Phase 4)
  export interface CycleCategoryTotals { start: string; end: string; byKey: Record<string, number> }     // from cycles.summary_json.variable.byCategory, plus the open cycle from live spend
  export function median6(history: CycleCategoryTotals[], key: string): number | null;                  // median of up to the last 6 closed cycles; null if < 2
  export function compareCycles(a: CycleCategoryTotals, b: CycleCategoryTotals): { key: string; aCents: number; bCents: number; deltaCents: number }[];
  export function movers(current: CycleCategoryTotals, previous: CycleCategoryTotals, limit?: number): { up: { key: string; deltaCents: number }[]; down: { key: string; deltaCents: number }[] };
  export function trend(series: number[]): 'rising' | 'stable' | 'falling';   // least-squares slope over the last 6; ±10 % of mean per cycle band
  export function sparkline(history: CycleCategoryTotals[], key: string, n?: number): number[];         // last n (12) totals, oldest first
  export function variableTotal(c: CycleCategoryTotals, variableKeys: string[]): number;
  ```

- [ ] **Step 1: Write the failing tests**

```ts
import { leaks, leakSeries } from '../leaks';
const m = (merchantKey: string, categoryKey: string, count: number, totalCents: number, medianCents: number) => ({ merchantKey, label: merchantKey, categoryKey, count, totalCents, medianCents });
test('coffee 9× at € 4,20 is a leak; a single € 168 AH visit is not; delivery 3× is a leak', () => {
  const out = leaks([m('coffee company', 'koffie', 9, 3800, 420), m('albert heijn', 'boodschappen', 1, 16820, 16820), m('thuisbezorgd', 'bezorgd', 3, 4400, 1450), m('parkeren', 'vervoer', 8, 3600, 450)],
    [{ kind: 'snack', totalCents: 4000, receipts: 3 }, { kind: 'drink', totalCents: 3100, receipts: 3 }], 54020);
  expect(out.map((l) => l.id)).toEqual(['receipt-kinds', 'thuisbezorgd', 'coffee company', 'parkeren']);
  expect(out[0]).toMatchObject({ totalCents: 7100, meta: { receipts: 3, shareOfGroceriesBps: 1314 } });
});
test('top 5 only, ordered by total', () => {
  const many = Array.from({ length: 8 }, (_, i) => m(`m${i}`, 'overig', 6, 1000 * (i + 1), 150));
  expect(leaks(many, [], 0)).toHaveLength(5); expect(leaks(many, [], 0)[0].id).toBe('m7');
});
test('leakSeries fills missing cycles with 0, oldest first', () => {
  const s = leakSeries([{ cycleStart: '2026-07-24', leaks: [{ id: 'x', label: 'x', totalCents: 500, kind: 'merchant', meta: { count: 6, medianCents: 80 } }] }, { cycleStart: '2026-08-24', leaks: [] }], 'x');
  expect(s).toEqual([500, 0]);
});
```
```ts
import { median6, movers, trend, compareCycles } from '../analytics';
const cyc = (start: string, byKey: Record<string, number>) => ({ start, end: start, byKey });
const hist = [48000, 50000, 54000, 52000, 56000, 60000, 48010].map((v, i) => cyc(`2026-0${i + 1}-24`, { boodschappen: v, uiteten: 9000 + i * 100 }));
test('median of the last 6 closed cycles, null below 2', () => {
  expect(median6(hist, 'boodschappen')).toBe(53000);   // last 6: 50000,54000,52000,56000,60000,48010 → sorted 48010,50000,52000,54000,56000,60000 → (52000+54000)/2
  expect(median6(hist.slice(0, 1), 'boodschappen')).toBeNull();
});
test('movers up and down vs previous', () => {
  const r = movers(cyc('b', { snacks: 5840, alcohol: 2210, klaar: 2900 }), cyc('a', { snacks: 3740, alcohol: 3710, klaar: 1700 }));
  expect(r.up.map((x) => x.key)).toEqual(['snacks', 'klaar']); expect(r.down[0]).toEqual({ key: 'alcohol', deltaCents: -1500 });
});
test('trend', () => {
  expect(trend([10, 12, 14, 16, 18, 20])).toBe('rising'); expect(trend([20, 20, 21, 19, 20, 20])).toBe('stable'); expect(trend([30, 26, 24, 20, 18, 15])).toBe('falling');
});
test('compare lists every key present in either cycle', () => {
  expect(compareCycles(cyc('a', { x: 1, y: 2 }), cyc('b', { y: 3, z: 4 })).map((r) => r.key).sort()).toEqual(['x', 'y', 'z']);
});
```

- [ ] **Step 2: Run** → FAIL. **Step 3: Implement** (each function ≤ 15 lines; `trend` = slope of least squares × 5 compared with ±10 % of the mean; `median6` uses `history.slice(-6)` of *closed* cycles, so callers pass closed cycles only).

`src/data/repos/leaks.ts`: `merchantStats(db, cycle)` = one grouped query over variable-category debits without `commitment_id` (`count(*)`, `sum(-amount_cents)`, median computed in JS from the per-merchant amount list — `group_concat(amount_cents)` keeps it one query); `receiptKindTotals(db, cycle)` = grouped `receipt_items.item_kind in ('snack','drink','alcohol','ready_meal')` joined to receipts in the cycle (empty until Phase 4 fills kinds; the demo fixture already has kinds).

- [ ] **Step 4: Run** → pass. **Step 5: Commit** `git add src/engine src/data && git commit -m "Phase 3: leaks engine and category-level analytics"`

---

### Task 7: Fixture — closed cycles, then rewire the hooks

**Files:**
- Modify: `src/data/demo/fixture.ts`, `src/data/demo/states.ts`, `src/hooks/useToday.ts`, `src/hooks/useInsights.ts`, `src/hooks/useCategory.ts`, `src/hooks/useLeaks.ts`, `src/hooks/useCompare.ts`, `src/hooks/useBudgets.ts`, their `__tests__`, `src/engine/__tests__/demo.test.ts`

**Interfaces:**
- Consumes: D1/D2 view models (`TodayModel`, `InsightsModel`, `CategoryModel`, `LeaksModel`, `CompareModel`, `PlanBudgetsModel`) and their pure `buildX(input)` mappers. Only the *inputs* change: each `buildX` now receives `CycleQuantities`, `CycleCategoryTotals[]`, `Leak[]` etc. instead of fixture-shaped rows.
- Produces: `fixture.cycles` = the open cycle (24 Aug–23 Sep 2026) plus 12 closed cycles (Sep 2025 → Aug 2026) each with a `summaryJson` whose `variable.byCategory` reproduces the prototype: Boodschappen series ending with median € 540 and `prev € 480,10`, Uit eten prev 55 (so this cycle is `+ € 41`), Kleding prev 36 (`+ € 60`), variable totals so that previous cycle = € 522 (this cycle € 642 = `+ € 120`), leaks series from `7-js.html` `LEAKS[*].pts` (scaled to cents), and the 12-point `HEALTH` series is *not* stored (Phase 8). `fixture.settings` loses `heroPerDayEuros`.

- [ ] **Step 1: Extend the demo assertion first** (fails until the hooks are rewired)

```ts
// src/engine/__tests__/demo.test.ts (replace the Stage 0 body)
import { fixture } from '@/data/demo/fixture';
import { fixtureInputs, fixtureHistory } from '@/data/demo/engineViews';   // pure: fixture → CycleInputs / CycleCategoryTotals[]
import { cycleFor } from '../cycle';
import { cycleQuantities, paceStatus } from '../budget';
import { median6, movers, variableTotal } from '../analytics';
const now = new Date('2026-09-13T12:00:00+02:00');
const cycle = cycleFor(24, now);
test('hero, per-day, pace and medians all come from the engine', () => {
  const q = cycleQuantities(fixtureInputs(fixture, cycle));
  expect(q.safeCents).toBe(41230); expect(q.perDayCents).toBe(3748); expect(Math.floor(q.perDayCents / 100)).toBe(37);
  expect(paceStatus(9600, 9000, cycle)).toBe('over');
  const hist = fixtureHistory(fixture);
  expect(median6(hist.filter((c) => c.end < cycle.start), 'boodschappen')).toBe(54000);
  const [current, previous] = hist.slice(-2).reverse();
  expect(variableTotal(current, ['boodschappen','uiteten','bezorgd','koffie','vervoer','kleding','overig']) - variableTotal(previous, [...])).toBe(12000);
  expect(movers(current, previous).up[0].key).toBe('kleding');
});
```
`src/data/demo/engineViews.ts` is the single fixture→engine adapter (also used by the hook tests instead of D1's ad-hoc `fixtureViews()` helpers; delete those).

- [ ] **Step 2: Add the closed cycles to the fixture** until Step 1 passes. Keep each summary small: `byCategory` for the 7 variable keys + `fixed`, `income`, `savings` blocks with plausible constant values (income 245000, fixed 183000, savings 25000).

- [ ] **Step 3: Rewire hooks** so that each `useX` does: `const cycle = cycleFor(payday, now, salaryDates)` → `loadCycleInputs` → `cycleQuantities` → `buildX(...)`. `useToday`: `hero.perDayEuros = Math.floor(q.perDayCents / 100)`; `fixed.next` from `q.remaining[0]` with `commitmentRisks` giving `status: 'over'` + `shortCents` (negative state) else `paceStatus`-independent `'fine'`; `toConfirm.fixed` = unconfirmed commitments count (Phase 2 repo). `useInsights`: headline `variableTotal(current) − variableTotal(previous)`, bar pairs from `listBudgetsWithSpend`, leaks preview `leaks(...)`.slice(0, 3), movers link. `useCategory`: 12-cycle `sparkline`, `median6`, reference from `reference_budgets`, shops = `merchantStats` filtered to the category. `useLeaks`: `leaks()` + `leakSeries()` sparklines. `useCompare`: `compareCycles` with the segmented choice (previous / same month last year when ≥ 13 closed cycles / median 6). `useBudgets`: three columns reference · median · limit.

- [ ] **Step 4: Rerun every hook test and the visual test** for `today*`, `insights*`, `plan-budgets`, `plan-proposal`: all green. The only expected visual diff is the hero meta line, handled in Task 9 — run Task 9 before declaring `today` green.

- [ ] **Step 5: Commit** `git add src && git commit -m "Phase 3: hooks read engine results; fixture carries 12 closed cycles"`

---

### Task 8: Mid-cycle leak alert and Today "Te bevestigen" from real counts

**Files:**
- Modify: `src/app/sync/rollover.ts` (rename file to `src/app/sync/onOpen.ts` exporting `runOnOpen(db, now)` that calls `rolloverCyclesIfNeeded` then `maybeLeakAlert`), `src/data/repos/alerts.ts`

- [ ] **Step 1: Test** `planLeakAlert(cycle, existingAlertKinds: string[]): boolean` → true only when `elapsed === Math.ceil(days / 2)` and no `leak_summary` alert exists for this cycle start.
- [ ] **Step 2: Implement** and insert an alert row `{ kind: 'leak_summary', title: composer leakSummaryTitle(totalCents), body: top leak line }` (the full rule set is Phase 6a; this one rule ships now because F18 says "mid-cycle inbox alert").
- [ ] **Step 3: Commit** `git add src/app src/data && git commit -m "Phase 3: mid-cycle leak alert"`

---

### Task 9: Nibud profile setting (decision #7) and the §11.1 actual-credit payday rule (decision #1)

**Files:**
- Modify (design-change path first): `prototype/parts/5b-extra-sheets.html` (new `Sheet/NibudProfile`), the part that holds `Screen/PlanBudgets` (the "Nibud" column header becomes a link that opens the sheet), `9-i18n.html`/`8-ar.html` (new strings), `kompas-ui-spec.md` §4 (component) and §5.20, then regenerated `design/`, `theme/`, `i18n/`
- Create: `src/components/sheets/NibudProfile.tsx`; settings keys `nibud.household` and `nibud.band` in `src/data/repos/settings.ts`
- Modify: `src/engine/cycle.ts` (`cycleFor(payday, now, credits?)`), `src/engine/__tests__/cycle.test.ts`, `src/hooks/useBudgets.ts`

- [ ] **Step 1: Prototype.** Add `Sheet/NibudProfile` (title `Nibud-profiel`; `Segmented` `Alleen` / `Samen` / `Gezin`; `Segmented` income bands `< € 2.000` / `€ 2.000–2.750` / `€ 2.750–3.500` / `> € 3.500`; sticky `Opslaan`) with EN and AR strings; make the "Nibud" label on `Screen/PlanBudgets` a link opening it. Rebuild, extract, capture `sh-nibud.png` and the `plan-budgets` references (three languages), gen-theme, gen-strings, drift check. Document in `kompas-ui-spec.md` §4 and §5.20.
- [ ] **Step 2: Setting + sheet.** `settings` keys `nibud.household: 'single' | 'couple' | 'family'` (default `single`) and `nibud.band: 'lt2000' | '2000-2750' | '2750-3500' | 'gt3500'` (default `2000-2750`). The sheet reads and writes them with a mutation that invalidates `['plan','budgets']` and `['insights']`. `referenceRows(db)` (Task 5) selects the Nibud row by both keys.
- [ ] **Step 3: Test** the `useBudgets` mapper: with `household = 'couple'` the reference for Boodschappen changes from the single amount to the couple amount in `config/nibud.json`.
- [ ] **Step 4: Actual-credit payday rule.** Extend `cycleFor(payday: number, now: Date, credits?: string[])`: when a primary-income credit date in `credits` lies within `D−3..D` of the candidate start, use that date as `start` (same rule for `nextPayday` when a credit already exists). Tests: 24 Sep 2026 is a Thursday → unchanged; a credit on Friday 22 Jan 2027 (24 Jan is a Sunday) → cycle starts 22 Jan; no credits → clamped `D` as in Stage 0. `useToday` passes the primary-income credit dates from `listTransactions({ incomeSourceId })`.
- [ ] **Step 5: Commit** `git add prototype kompas-ui-spec.md design theme i18n config src && git commit -m "Phase 3: Nibud profile setting and actual-credit payday rule"`.

---

### Task 10: Real-data acceptance

**Files:**
- Create: `docs/superpowers/phase-3-acceptance.md`

- [ ] **Step 1: Hand calculation on the owner's data** — on the phone (real DB, not demo) open Settings → Diagnostics and export the current-cycle figures (add a "Copy cycle figures" row that copies `cycleQuantities` as JSON; small, useful for Phase 5 support too). In the acceptance doc write the owner's confirmed income, the list of confirmed commitments due this cycle with amounts, provisions, savings target and the variable spend from a bank-app filter, compute safe-to-spend by hand, and paste both numbers. They must match to the cent; a mismatch is a bug in `loadCycleInputs` (usually a commitment matched twice or a `kind` mislabelled), never fixed by adjusting the engine to the app.
- [ ] **Step 2: Insights check** — Insights overview shows reference vs actual for the four Nibud categories and the top 5 leaks with sparklines from ≥ 2 closed cycles (import ≥ 3 months of CAMT in Phase 1 for this).
- [ ] **Step 3: Commit** the acceptance doc.

---

## Phase exit checklist

- `npm test` green: cycle (weekend, February, yearly, no payday, payday change), quantities, pace, projection, risk, close summary, leaks, analytics, rollover planner, Nibud config, demo assertion.
- `npm run drift` → `no drift`; full visual run green for all `done` screens including `today` after the Task 9 reference update.
- Today's safe-to-spend on the owner's real data matches the hand calculation in `docs/superpowers/phase-3-acceptance.md`.
- Insights shows Nibud reference beside actuals and the top 5 leaks; `cycles` has a closed row with `summary_json` after the first payday passes on the device.
- `docs/DECISIONS.md` records (execution facts): pace band +0.10, Nibud amounts entered and their source date, Gemeente cadence in the demo fixture. The per-day rule and the default profile are decisions #15 and #7, already recorded.
