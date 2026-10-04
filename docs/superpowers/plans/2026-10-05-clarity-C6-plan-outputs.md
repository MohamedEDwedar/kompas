# Clarity C6: Plan outputs Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Left to spend counts the instalments due, a Due list shows every payment in date order as certain or likely with what is left after each, provisions and calendar events become quarterly or yearly fixed costs with a due month, goals and buffer become Savings with Health under it, and Today shows "Coming up".

**Architecture:** The engine (`engine/budget.ts`) gains the spec's terms: income − monthly fixed costs due − instalments due − set aside (savings contributions plus the reserve of quarterly and yearly fixed costs) − spent so far. Fixed costs learn their contract dates (an ended or not-yet-started cost is not predicted) and a reserve; instalments come from a small pure module. A pure `engine/due.ts` builds the Due list from the same inputs `loadCycleInputs` already reads. One SQL data migration converts provisions and cost calendar events into fixed costs. Screens are prototype first and reuse C5's Explain registry.

**Tech Stack:** Expo SDK 57 / React Native 0.86, expo-router, drizzle + expo-sqlite (better-sqlite3 in Jest), TanStack Query, TypeScript, Jest + Testing Library, Playwright visual suite (design-sync).

**Spec:** `docs/superpowers/specs/2026-10-05-clarity-design.md` section 5 (Left to spend, Due list, Explain sheet, Merges) and section 1 (Plan, Today). Auto-record decisions 6 and 7 (`docs/superpowers/specs/2026-10-04-auto-record-design.md`) for fixed costs with contracts and derived Outstanding.

## Prerequisites (checked in Task 0)
- C0 merged (auto-record rows, delete tombstones `recurring.dismissed.<kind>:<merchantKey>`, `markEdited`, goBack, health backfill).
- C1 merged: a fixed cost carries optional contract fields; Outstanding is derived and has instalments.
- C2 and C3 merged (the Plan hub frames and routes).
- **C5 merged**: `src/engine/explain.ts`, `src/components/ExplainSheet.tsx`, `src/hooks/useExplain.ts` with `EXPLAIN_BUILDERS`, `src/components/sheets/Explain.tsx`. Plan order is merge order, so C5 comes first.
- C4 (Agenda) may or may not have landed; this plan works either way (Task 9).

## Rulings
- **Ruling: Left to spend is `income − monthly fixed costs due − instalments due − set aside − spent so far`, where set aside = savings contributions + the monthly reserve of quarterly and yearly fixed costs.** A quarterly or yearly fixed cost no longer counts in full in the period that holds its due date; its reserve counts in every period instead (this is what provisions did, now on the fixed cost itself). Paid or not, an instalment due in the period counts, like a fixed cost (its debit is in category `openstaand` and is not variable spend). — Why: the spec's formula, and it makes Left to spend smooth over the year. — Cost if wrong: one line in `cycleQuantities`.
- **Ruling: `fixedDueCents`, `fixedPaidCents`, `fixedRemainingCents` and `remaining` keep their meaning** (every cadence, in the period that holds the due date). The Fixed screen, Today's fixed card, the closed-period summaries and the health ratios read them; only Left to spend reads the new `fixedForLeftCents` (monthly cadence only). — Why: no closed period's stored summary changes. — Cost if wrong: health history re-based.
- **Ruling: reserve is a column.** `commitments.reserve_cents` (nullable): the owner's own monthly set-aside. Effective reserve = `reserve_cents` ?? `round(amount / 3)` (quarterly) or `round(amount / 12)` (yearly); a monthly cost has none; a cost whose contract ended before the period starts, or begins after it, has none. A shared cost's explicit reserve is scaled by `share ÷ full amount`. — Why: the spec says the provision's set-aside moves into the fixed cost's monthly reserve, and a set-aside different from amount ÷ 12 must survive. — Cost if wrong: drop the column and always derive.
- **Ruling: all active provisions migrate as yearly fixed costs.** The interval of a provision is its year (it stores an annual amount), so the cadence is `yearly`, due month and day from `next_due` (else its calendar event's month, else January, day 1), category as the provision's (Sparen becomes Overig, a savings category is wrong for a bill), reserve = its stored monthly set-aside, `detected_json = {"origin":"provision"}`, `merchant_key = 'provision:<id>'` (so a delete is remembered by the C0 tombstone). A provision whose label equals an active quarterly or yearly fixed cost only gives that cost its reserve. The provisions stay in the table with `active = 0` (backups of the old shape restore, and the legacy input `provisionsMonthlyCents` still counts any that are active again, so a restored old backup loses nothing). Owner-made calendar cost events (`seeded = 0`, no provision, an amount) become fixed costs the same way; every cost calendar event row is then deleted. Calendar events of kind `income` and `admin` stay (Vakantiegeld and 13e maand on the month strip). — Why: spec section 5 Merges. — Cost if wrong: a follow-up migration.
- **Ruling: the seeded Dutch yearly costs become fixed costs.** `seedCalendar` seeds only `income` and `admin` events; `yearlyCostsFromCalendar` replaces `provisionsFromCalendar` and records each seeded cost event (`config`: label, month, typical amount, a `categoryKey` added to `calendar.nl.json`) as a yearly fixed cost with `merchant_key = 'calendar:<slug>'`, unless one with that label exists or its tombstone is set. — Why: new installs keep the suggestions; a deleted one is not brought back. — Cost if wrong: new installs start without them.
- **Ruling: "certain" and "likely".** A fixed cost is **certain** when it has a start or end date (a contract), or the owner made or edited it (`detected_json` is null, `manual` or `edited`; the same test as `listConfirmedKeys`), else **likely** (read from history, or converted from a provision or calendar estimate). An instalment is **certain** when it comes from a purchase's schedule, **likely** when it is the bank-derived instalment repeating on its due day. A contract notice date is certain. — Why: the spec's definition, with the data there is. — Cost if wrong: a flag column.
- **Ruling: the Due list starts today and ends 60 days on.** Unpaid occurrences from today (an occurrence in the current period with a linked debit is paid and left out); an unpaid cost whose day already passed is not listed (C10 raises "did not come through"). **Left after** each = balance now − all due so far − Left to spend per day × days until that date; it is `null` (not shown) when no in-budget account has a balance. — Why: the same arithmetic as `commitmentRisks`, per date instead of to the period's end. — Cost if wrong: one formula.
- **Ruling: instalments.** A source with a purchase schedule that reaches the window uses the schedule (certain). Otherwise the bank-derived instalment repeats on its due day while a balance remains (capped by the balance; an unknown balance repeats; a balance of 0 stops). Closed periods read no instalments (their stored summaries do not carry them). `ponytail:` the last instalment of a plan paid early in a period drops out of that period's figure once the balance is 0. — Cost if wrong: the cap rule.
- **Ruling: engine field names stay.** `provisionsCents`, `provisionsMonthlyCents` keep their names inside the engine and now mean "set aside for yearly costs (legacy provisions included)". No screen shows the word. — Why: a rename touches ~25 files for no behaviour. — Cost if wrong: one rename commit.
- **Ruling: the demo's Left to spend changes.** The demo Klarna instalment of € 103,00 on 5 Sep falls in the demo period, so the hero goes from € 412,30 (€ 37 a day) to € 309,30 (€ 28 a day, 30 930 ÷ 11 = 2 812 cents). The prototype changes at the source and every reference image that shows the figure is regenerated and reviewed. — Why: the prototype must show the new rule and its numbers must reconcile. — Cost if wrong: revert the demo literal.
- **Ruling: Coming up** is built from the Due list; C4's Agenda items enter through `mergeComingUp(due, other, n)` (its `other` argument), which C4 wires. Until then "All" opens `/plan/due`; C4 changes `COMING_UP_ALL`. — Why: C6 must not depend on C4. — Cost if wrong: one constant.
- **Ruling: routes and ids.** `/plan/due` (frame `plan-due`), `/plan/savings` (frame `plan-savings`), fixed costs keep `/plan/fixed` with a filter `?filter=yearly` and the existing detail. Redirects: `/plan/goals` and `/plan/provisions` (to `/plan/savings` and `/plan/fixed?filter=yearly`) and `/money/health` or `/insights/health` (whichever exists) to `/plan/savings`. C3's route table is the authority for the Plan prefix.
- **Ruling: Health explains itself through numbers, not a sum.** `ExplainModel.total` becomes optional; the Health sheet lists the amounts each ratio is made of, each with its percentage as the line's note.

## Global Constraints
- Every UI task is prototype first, then design-sync, then the app (AGENTS.md section 5). Never edit `theme/`, `i18n/` or `design/` by hand.
- Three languages; new English text in the prototype, NL and AR at the anchors in `prototype/parts/10-extra-i18n.html`; no composed sentence with a value unless it has a RULES entry (this plan keeps amounts and labels in separate nodes).
- No hex literals outside `theme/` and `design/`; no inline user-facing text; format through `src/lib/money.ts` and `src/lib/dates.ts`.
- No implementation word on a screen: provision, commitment, liability, candidate, cycle. Say Fixed cost, Outstanding, Set aside, Period.
- `src/engine/cycle.ts` and `src/engine/budget.ts` import nothing (transitively) from `src/data`, `src/integrations`, react or zustand (`engine/__tests__/boundary.test.ts`).
- Drizzle migration: `npx drizzle-kit generate --name clarity_c6_reserve`, hand-edit the data part, add it to `src/data/migrations/migrations.js`, `npx jest --clearCache`, verify with `npx drizzle-kit generate --name verify_noop` (no new file).
- Performance (AGENTS.md section 7): `loadCycleInputs` stays at four statements; every new query is indexed; lists virtualised; new query roots registered in `src/hooks/queryKeys.ts`.
- Security: never log receipt raw text, tokens or mail bodies.
- Commit messages end with `Co-Authored-By: Claude Sonnet 5.5 <noreply@anthropic.com>`.
- Gates (last task): `npx tsc --noEmit`, `node tools/design-sync/check-drift.mjs`, the routes check, `npm test -- --ci`, the visual suite on a static export, an emulator pass on `kompas-p8`.

## Review Focus
1. **An instalment with an unknown balance, a balance of 0, or a finished schedule:** an unknown balance repeats, 0 stops, a finished schedule falls back to the derived instalment only while a balance remains. Pinned in Task 2.
2. **A contract ending inside the period, on the period's first or last day, or not yet started:** the end date is inclusive; a cost after it is never predicted and its reserve stops. Pinned in Task 1 and Task 6.
3. **A shared yearly cost with an owner-set reserve:** the reserve follows your share, not the full amount. Pinned in Task 4.
4. **A restored old backup (active provisions) and the migration run twice:** nothing is lost, nothing doubles. Pinned in Task 3.
5. **No bank balance, no payday, a negative Left to spend:** "left after" is absent (not NaN), a calendar-month period is used, per day is 0 and the sheet still lists every term. Pinned in Task 6, Task 7 and Task 8.
6. **A yearly cost due in the current period:** counted once (its reserve), not also as a fixed cost due. Pinned in Task 1.
7. **A fixed cost due today and already paid, and one due today and unpaid:** the first is not listed, the second is. Pinned in Task 6.

---

## File Structure
- Modify `src/engine/budget.ts`, `src/engine/occurrence.ts`; create `src/engine/instalments.ts`, `src/engine/due.ts`.
- Modify `src/data/schema.ts` (`commitments.reserveCents`), create the migration `src/data/migrations/00NN_clarity_c6_reserve.sql` and register it.
- Modify `src/data/repos/engineInputs.ts`, `cycleBatch.ts`, `plan.ts`, `today.ts`, `calendar.ts`, `planWrite.ts`, `liabilities.ts`, `provisions.ts`; create `src/data/repos/reserve.ts`; modify `src/sharing/yourShare.ts`; modify `src/data/seed/calendar.nl.json`.
- Modify `src/services/alerts/context.ts`, `src/integrations/llm/tools/read.ts`, `src/services/reset.ts`.
- Create `src/hooks/useDue.ts`; modify `src/hooks/useToday.ts`, `src/hooks/useExplain.ts`, `src/hooks/usePlan.ts`, `src/hooks/useFixed.ts`, `src/hooks/useFixedDetail.ts`, `src/hooks/queryKeys.ts`; modify `src/engine/explain.ts`, `src/components/ExplainSheet.tsx`.
- Create `src/screens/PlanDue.tsx`, `src/screens/PlanSavings.tsx`, `src/components/ComingUp.tsx`, `src/components/DueRow.tsx`; modify `src/screens/Today.tsx`, `PlanFixed.tsx`, `PlanFixedDetail.tsx`, `Plan.tsx`; delete `PlanProvisions.tsx`, `PlanGoals.tsx` (its content moves), `InsightsHealth.tsx`, `ProvisionEdit.tsx`, `useProvisions.ts`.
- Create `src/data/demo/due.ts` (or extend `demo/liabilities.ts`); modify `prototype/parts/*.html`, `tools/design-sync/tests/routes.json`.

---

### Task 0: Preflight (what C1, C2, C3 and C5 left)

**Files:**
- Read only.

**Interfaces:**
- Consumes: the repo after C0 to C3 and C5.
- Produces: the real column names C1 chose and the real route prefixes, recorded for Tasks 1 to 13.

- [ ] **Step 1: Confirm the prerequisites**

Run:
```bash
test -f src/engine/explain.ts && test -f src/components/ExplainSheet.tsx && grep -n "EXPLAIN_BUILDERS" src/hooks/useExplain.ts | head -2
grep -n "reserve_cents\|reserveCents" src/data/schema.ts | head -2
grep -n "export const commitments" -A40 src/data/schema.ts | grep -n "end_date\|start_date\|notice_days\|kind\|notes\|provider"
grep -n "export const liabilities" -A22 src/data/schema.ts | grep -n "current_balance_cents\|instalment_cents\|due_day\|balance"
ls "app/(tabs)"; ls "app/(tabs)/plan"
node -e "const r=require('./tools/design-sync/tests/routes.json');console.log(Object.entries(r.screens).filter(([k])=>/plan|today|money/.test(k)).map(([k,v])=>k+' '+v.route).join('\n'))"
```
Expected: the three C5 files exist; `reserve_cents` is absent (this plan adds it); the commitments table shows the contract columns C1 added.
Stop if `src/engine/explain.ts` is missing (C5 has not merged).

- [ ] **Step 2: Record the names**

This plan assumes C1 mirrored the old `contracts` columns onto `commitments` as `kind`, `start_date`, `end_date`, `notice_days`, `notes` (Drizzle: `kind`, `startDate`, `endDate`, `noticeDays`, `notes`), and that an unknown Outstanding balance is `liabilities.current_balance_cents IS NULL`. If C1 used other names, make the single substitution in these places only: the `select` in Task 4 (`engineInputs.ts`, `cycleBatch.ts`), `RESERVE_SQL` (Task 4), the migration's `end_date` use (Task 3 has none), `instalmentSourcesOf` (Task 4), and `CommitmentInput` (Task 5). Everything else uses the engine's `CommitmentRow` fields (`startDate`, `endDate`, `noticeDays`) which Task 1 defines.

- [ ] **Step 3: Nothing to commit.** Continue to Task 1.

---

### Task 1: Contract-aware occurrences and the reserve of quarterly and yearly costs

**Files:**
- Modify: `src/engine/budget.ts` (`CommitmentRow` line ~29, `dueDate` ~72-83, `cycleQuantities` ~100-135, `BudgetInput`/`safeToSpend` ~5-21), `src/engine/occurrence.ts`
- Test: `src/engine/__tests__/budgetReserve.test.ts`

**Interfaces:**
- Consumes: existing `CommitmentRow`, `CycleInputs`, `Cycle`.
- Produces:
```ts
// budget.ts
export interface CommitmentRow { /* existing fields */ startDate?: string | null; endDate?: string | null; noticeDays?: number | null; reserveCents?: number | null; certain?: boolean }
export function inContract(c: Pick<CommitmentRow, 'startDate' | 'endDate'>, day: string): boolean; // both ends inclusive
export function reserveOf(c: CommitmentRow, cycle?: Pick<Cycle, 'start' | 'end'>): number;          // monthly reserve; 0 for monthly or outside the contract in `cycle`
export interface BudgetInput { /* existing */ instalmentsDueCents?: number }
// CycleQuantities gains: fixedForLeftCents: number; reserveCents: number; setAsideCents: number; (instalments arrive in Task 2)
```

- [ ] **Step 1: Write the failing test**

```ts
// src/engine/__tests__/budgetReserve.test.ts
import { cycleFor } from '../cycle';
import { cycleQuantities, dueDate, inContract, reserveOf, safeToSpend, type CommitmentRow, type CycleInputs } from '../budget';
import { occurrenceFrom } from '../occurrence';
import { inputs as demo, monthly } from '@/test-utils/cycleInputs';

const cycle = cycleFor(24, new Date('2027-03-13T12:00:00+01:00')); // 24 Feb – 23 Mar 2027
const yearly = (o: Partial<CommitmentRow> = {}): CommitmentRow => ({ id: 20, label: 'Waterschap', amountCents: 24000, cadence: 'yearly', dueDay: 12, dueMonth: 3, categoryKey: 'wonen', ...o });
const base = (commitments: CommitmentRow[], extra: Partial<CycleInputs> = {}): CycleInputs => ({
  cycle, incomes: [{ id: 1, amountCents: 300000, cadence: 'monthly', dayOfMonth: 24, month: null, isPrimary: true }], commitments, paidCommitmentIds: [],
  receivedIncomeCents: 300000, provisionsMonthlyCents: 0, savingsTargetCents: 0, variableSpentCents: 0, cashCents: 0, pendingPurchasesCents: 0, liabilitiesCents: 0, balanceNowCents: null, ...extra,
});

test('reserve: nothing for a monthly cost, a twelfth or a third derived, the owner\'s own figure wins', () => {
  expect(reserveOf(monthly(1, 'Huur', 100000, 1))).toBe(0);
  expect(reserveOf(yearly())).toBe(2000);
  expect(reserveOf(yearly({ cadence: 'quarterly', amountCents: 9000, dueMonth: 3 }))).toBe(3000);
  expect(reserveOf(yearly({ reserveCents: 2500 }))).toBe(2500);
});

test('a yearly cost due this period counts once: its reserve, not also as a fixed cost due', () => {
  const q = cycleQuantities(base([monthly(1, 'Huur', 100000, 1), yearly()]));
  expect(q.fixedDueCents).toBe(124000);       // the Fixed screen still sees what falls due in the period
  expect(q.fixedForLeftCents).toBe(100000);   // Left to spend only the monthly ones
  expect(q.reserveCents).toBe(2000);
  expect(q.setAsideCents).toBe(2000);
  expect(q.safeCents).toBe(300000 - 100000 - 2000);
});

test('a yearly cost not due this period still sets its reserve aside', () => {
  const q = cycleQuantities(base([yearly({ dueMonth: 9 })]));
  expect(q.fixedDueCents).toBe(0);
  expect(q.safeCents).toBe(300000 - 2000);
});

test('legacy provisions still count and add to the reserve', () => {
  const q = cycleQuantities(base([yearly()], { provisionsMonthlyCents: 5000 }));
  expect(q.setAsideCents).toBe(7000);
});

test('a contract is inclusive at both ends', () => {
  const c = { startDate: '2027-02-01', endDate: '2027-03-12' };
  expect([inContract(c, '2027-01-31'), inContract(c, '2027-02-01'), inContract(c, '2027-03-12'), inContract(c, '2027-03-13')]).toEqual([false, true, true, false]);
  expect(inContract({}, '2099-01-01')).toBe(true);
});

test('a cost is not predicted after its end date nor before its start; its reserve stops with it', () => {
  const ends = monthly(2, 'Netflix', 1200, 6);
  const demoCycle = demo.cycle; // 24 Aug – 23 Sep 2026
  expect(dueDate({ ...ends, endDate: '2026-08-31' }, demoCycle)).toBeNull();      // 6 Sep is after the end
  expect(dueDate({ ...ends, endDate: '2026-09-06' }, demoCycle)).toBe('2026-09-06'); // the end day itself counts
  expect(dueDate({ ...ends, startDate: '2026-10-01' }, demoCycle)).toBeNull();
  expect(occurrenceFrom({ ...ends, endDate: '2026-09-30' }, '2026-09-07', 1)).toBeNull();
  expect(occurrenceFrom({ ...ends, startDate: '2026-10-01' }, '2026-09-07', 1)).toBe('2026-10-06');
  expect(reserveOf(yearly({ endDate: '2027-02-01' }), cycle)).toBe(0);            // ended before the period
  expect(reserveOf(yearly({ endDate: '2027-03-01' }), cycle)).toBe(2000);         // ends inside it
  expect(reserveOf(yearly({ startDate: '2027-04-01' }), cycle)).toBe(0);          // not started
});

test('instalments are an optional term of Left to spend', () => {
  const r = safeToSpend({ incomeCents: 330000, fixedDueCents: 183000, provisionsCents: 16500, savingsCents: 25000, variableSpentCents: 64270, instalmentsDueCents: 10300, cycle: demo.cycle });
  expect(r.safeCents).toBe(30930);
  expect(r.perDayCents).toBe(2812);
  expect(safeToSpend({ incomeCents: 330000, fixedDueCents: 183000, provisionsCents: 16500, savingsCents: 25000, variableSpentCents: 64270, cycle: demo.cycle }).safeCents).toBe(41230);
});
```
(`demo.cycle` is the 24 Aug–23 Sep 2026 cycle with `left` 11 when `cycleFor(24, 13 Sep)`; 30930 ÷ 11 = 2811.8, so 2 812.)

- [ ] **Step 2: Run it to see it fail**

Run: `npx jest src/engine/__tests__/budgetReserve.test.ts`
Expected: FAIL ("reserveOf is not a function").

- [ ] **Step 3: Implement**

`budget.ts`:

```ts
// BudgetInput and safeToSpend
export interface BudgetInput {
  incomeCents: number;
  fixedDueCents: number;        // monthly fixed costs due in the period (a yearly or quarterly one is in provisionsCents)
  provisionsCents: number;      // set aside for yearly costs (the reserve of quarterly and yearly fixed costs, legacy provisions included)
  savingsCents: number;
  instalmentsDueCents?: number; // pay-later and instalment plans due in the period
  variableSpentCents: number;
  cycle: Cycle;
}
export function safeToSpend(i: BudgetInput): SafeToSpend {
  const safeCents = i.incomeCents - i.fixedDueCents - (i.instalmentsDueCents ?? 0) - i.provisionsCents - i.savingsCents - i.variableSpentCents;
  // (perDay lines unchanged)
}
```

`CommitmentRow` gets the five optional fields (comment: "C6: a fixed cost may be a contract"). Add:

```ts
/** A contract runs from its start date to its end date, both inclusive; a cost outside it is not predicted. */
export function inContract(c: Pick<CommitmentRow, 'startDate' | 'endDate'>, day: string): boolean {
  return (!c.startDate || day >= c.startDate) && (!c.endDate || day <= c.endDate);
}
const MONTHS = { monthly: 1, quarterly: 3, yearly: 12 } as const;
/** What a quarterly or yearly fixed cost sets aside each period: the owner's figure, else its amount spread over its months. A monthly cost sets nothing aside. */
export function reserveOf(c: CommitmentRow, cycle?: Pick<Cycle, 'start' | 'end'>): number {
  if (c.cadence === 'monthly') return 0;
  if (cycle && ((c.endDate && c.endDate < cycle.start) || (c.startDate && c.startDate > cycle.end))) return 0;
  return c.reserveCents ?? Math.round(c.amountCents / MONTHS[c.cadence]);
}
```
`dueDate`: in the loop `if (inCycle(d, cycle) && inContract(c, d)) return d;`.

`cycleQuantities`: after `fixedDueCents`:
```ts
  const fixedForLeftCents = due.filter((x) => x.c.cadence === 'monthly').reduce((a, x) => a + x.c.amountCents, 0);
  const reserveCents = i.commitments.reduce((a, c) => a + reserveOf(c, i.cycle), 0);
  const setAsideCents = reserveCents + i.provisionsMonthlyCents;
  …
  const { safeCents, perDayCents } = safeToSpend({ incomeCents: incomeExpectedCents, fixedDueCents: fixedForLeftCents, provisionsCents: setAsideCents, savingsCents: i.savingsTargetCents, variableSpentCents, cycle: i.cycle });
```
and the returned object gains `fixedForLeftCents`, `reserveCents`, `setAsideCents`; `CycleQuantities` gets the three number fields. `provisionsMonthlyCents` stays as passthrough.

`occurrence.ts`:

```ts
import { monthlyOn } from '@/lib/dateMath';
import { inContract, type CommitmentRow } from './budget';

export function occurrenceFrom(c: CommitmentRow, from: string, dir: 1 | -1): string | null {
  let [y, m] = from.split('-').map(Number);
  for (let n = 0; n < 14; n++) {
    const monthOk = /* unchanged */;
    if (monthOk) {
      const d = monthlyOn(y, m, c.dueDay ?? 1);
      if (dir === 1 ? d >= from : d <= from) {
        if (inContract(c, d)) return d;
        // past the end going forward, or before the start going back: there is no later (earlier) one
        if (dir === 1 ? !!c.endDate && d > c.endDate : !!c.startDate && d < c.startDate) return null;
      }
    }
    /* month step unchanged */
  }
  return null;
}
```
Note `budget.ts` does not import `occurrence.ts`, so there is no cycle and the boundary test still holds.

- [ ] **Step 4: Run it and the existing engine suites**

Run: `npx jest src/engine/__tests__/budgetReserve.test.ts src/engine/__tests__/budget.test.ts src/engine/__tests__/boundary.test.ts src/engine/__tests__/cycleClose.test.ts`
Expected: PASS (the old tests use monthly commitments only, so their numbers are unchanged).

- [ ] **Step 5: Commit**

```bash
git add src/engine
git commit -m "feat(plan): contract-aware occurrences and the reserve of quarterly and yearly fixed costs

Co-Authored-By: Claude Sonnet 5.5 <noreply@anthropic.com>"
```

---

### Task 2: Instalments due in Left to spend

**Files:**
- Create: `src/engine/instalments.ts`
- Modify: `src/engine/budget.ts` (`CycleInputs`, `CycleQuantities`, `cycleQuantities`), `src/test-utils/cycleInputs.ts`
- Test: `src/engine/__tests__/instalments.test.ts`

**Interfaces:**
- Consumes: Task 1.
- Produces:
```ts
// instalments.ts
export interface InstalmentSource { id: number; label: string; balanceCents: number | null; instalmentCents: number | null; dueDay: number | null; schedule: { due: string; amountCents: number }[] }
export interface DueInstalment { sourceId: number; label: string; date: string; amountCents: number; certain: boolean }
export function instalmentsBetween(sources: readonly InstalmentSource[], from: string, to: string): DueInstalment[];
// budget.ts
// CycleInputs gains `instalmentSources?: InstalmentSource[]` (absent = none)
// CycleQuantities gains `instalmentsDueCents: number; instalments: DueInstalment[]`
```

- [ ] **Step 1: Write the failing test**

```ts
// src/engine/__tests__/instalments.test.ts
import { instalmentsBetween, type InstalmentSource } from '../instalments';
import { cycleQuantities } from '../budget';
import { inputs } from '@/test-utils/cycleInputs';

const klarna = (o: Partial<InstalmentSource> = {}): InstalmentSource => ({ id: 1, label: 'Klarna', balanceCents: 20600, instalmentCents: 10300, dueDay: 5, schedule: [], ...o });
const plan = [{ due: '2026-09-05', amountCents: 10300 }, { due: '2026-10-05', amountCents: 10300 }, { due: '2026-11-05', amountCents: 10300 }];

test('a purchase schedule gives certain instalments inside the window', () => {
  const r = instalmentsBetween([klarna({ schedule: plan })], '2026-08-24', '2026-09-23');
  expect(r).toEqual([{ sourceId: 1, label: 'Klarna', date: '2026-09-05', amountCents: 10300, certain: true }]);
});

test('a schedule that no longer reaches the window gives way to the bank-derived instalment, capped by what is still owed', () => {
  const r = instalmentsBetween([klarna({ schedule: [{ due: '2026-07-05', amountCents: 10300 }], balanceCents: 20000 })], '2026-09-01', '2026-12-31');
  expect(r.map((x) => [x.date, x.amountCents, x.certain])).toEqual([['2026-09-05', 10300, false], ['2026-10-05', 9700, false]]);
});

test('an unknown balance repeats the instalment; a balance of 0 or no instalment gives none', () => {
  expect(instalmentsBetween([klarna({ balanceCents: null })], '2026-09-01', '2026-11-30').map((x) => x.amountCents)).toEqual([10300, 10300, 10300]);
  expect(instalmentsBetween([klarna({ balanceCents: 0 })], '2026-09-01', '2026-11-30')).toEqual([]);
  expect(instalmentsBetween([klarna({ instalmentCents: null })], '2026-09-01', '2026-11-30')).toEqual([]);
  expect(instalmentsBetween([klarna({ dueDay: null })], '2026-09-01', '2026-11-30')).toEqual([]);
});

test('only the entries from the window\'s first day on are used when a schedule reaches it', () => {
  const r = instalmentsBetween([klarna({ schedule: plan })], '2026-09-10', '2026-12-31');
  expect(r.map((x) => x.date)).toEqual(['2026-10-05', '2026-11-05']);
});

test('several sources come back in date order; a day-31 due day clamps to the month end', () => {
  const r = instalmentsBetween([klarna({ id: 1, dueDay: 31, balanceCents: null }), klarna({ id: 2, label: 'Riverty', dueDay: 2, balanceCents: null, instalmentCents: 500 })], '2026-09-01', '2026-09-30');
  expect(r.map((x) => [x.label, x.date])).toEqual([['Riverty', '2026-09-02'], ['Klarna', '2026-09-30']]);
});

test('Left to spend subtracts the instalments due in the period, paid or not (the demo: 412,30 becomes 309,30)', () => {
  const withKlarna = { ...inputs, instalmentSources: [klarna({ schedule: plan })] };
  const q = cycleQuantities(withKlarna);
  expect(q.instalmentsDueCents).toBe(10300);
  expect(q.instalments.map((x) => x.date)).toEqual(['2026-09-05']);
  expect(q.safeCents).toBe(330000 - 173100 - 16500 - 25000 - 64270 - 10300); // 40 830
  expect(cycleQuantities(inputs).instalmentsDueCents).toBe(0);
});
```

- [ ] **Step 2: Run it to see it fail**

Run: `npx jest src/engine/__tests__/instalments.test.ts`
Expected: FAIL, "Cannot find module '../instalments'".

- [ ] **Step 3: Implement**

```ts
// src/engine/instalments.ts
import { monthlyOn } from '@/lib/dateMath';

// Outstanding (pay-later and instalment plans) in Left to spend and the Due list. Pure. A source is one provider's plan:
// the instalments its purchases schedule, and the one the bank debits repeat on a due day.
export interface InstalmentSource { id: number; label: string; balanceCents: number | null; instalmentCents: number | null; dueDay: number | null; schedule: { due: string; amountCents: number }[] }
export interface DueInstalment { sourceId: number; label: string; date: string; amountCents: number; certain: boolean }

/**
 * The instalments falling due from `from` to `to` (inclusive). A source whose purchases schedule reaches `from` uses its schedule
 * (certain). Otherwise the instalment the bank debits showed repeats on its due day while something is still owed: capped by the
 * balance, repeating when the balance is unknown, stopping at 0 (likely).
 * ponytail: a plan whose last instalment was paid early in a period drops out of that period's figure once the balance is 0.
 */
export function instalmentsBetween(sources: readonly InstalmentSource[], from: string, to: string): DueInstalment[] {
  const out: DueInstalment[] = [];
  for (const s of sources) {
    if (s.schedule.some((x) => x.due >= from)) {
      for (const x of s.schedule) if (x.due >= from && x.due <= to && x.amountCents > 0) out.push({ sourceId: s.id, label: s.label, date: x.due, amountCents: x.amountCents, certain: true });
      continue;
    }
    if (!s.instalmentCents || s.dueDay == null || s.balanceCents === 0) continue;
    let left = s.balanceCents;
    let [y, m] = from.split('-').map(Number);
    for (let n = 0; n < 14; n++) {
      const date = monthlyOn(y, m, s.dueDay);
      if (date > to) break;
      if (date >= from) {
        const amount = left == null ? s.instalmentCents : Math.min(s.instalmentCents, left);
        if (amount <= 0) break;
        out.push({ sourceId: s.id, label: s.label, date, amountCents: amount, certain: false });
        if (left != null) left -= amount;
      }
      m += 1;
      if (m === 13) { m = 1; y += 1; }
    }
  }
  return out.sort((a, b) => a.date.localeCompare(b.date) || a.label.localeCompare(b.label));
}
```

`budget.ts`: `import { instalmentsBetween, type DueInstalment, type InstalmentSource } from './instalments';` In `CycleInputs` add `instalmentSources?: InstalmentSource[];`; in `CycleQuantities` add `instalmentsDueCents: number; instalments: DueInstalment[];`; in `cycleQuantities`:

```ts
  const instalments = instalmentsBetween(i.instalmentSources ?? [], i.cycle.start, i.cycle.end);
  const instalmentsDueCents = instalments.reduce((a, x) => a + x.amountCents, 0);
  // … safeToSpend({ …, instalmentsDueCents, … }) and the two fields in the returned object
```
`src/test-utils/cycleInputs.ts`: no change needed (the field is optional).

- [ ] **Step 4: Run it and the engine suites**

Run: `npx jest src/engine`
Expected: PASS, including `boundary.test.ts` (`instalments.ts` imports only `lib/dateMath`).

- [ ] **Step 5: Commit**

```bash
git add src/engine src/test-utils
git commit -m "feat(plan): instalments due count in Left to spend

Co-Authored-By: Claude Sonnet 5.5 <noreply@anthropic.com>"
```

---

### Task 3: The migration: reserve column, provisions and calendar costs into fixed costs

**Files:**
- Modify: `src/data/schema.ts` (`commitments`, add `reserveCents`)
- Create: `src/data/migrations/00NN_clarity_c6_reserve.sql` (generated name; `NN` = the next index), `src/data/migrations/meta/*` (generated)
- Modify: `src/data/migrations/migrations.js`
- Test: `src/data/__tests__/clarityC6Migration.test.ts`

**Interfaces:**
- Consumes: tables `provisions`, `calendar_events`, `commitments`, `categories`.
- Produces: column `commitments.reserve_cents integer` (Drizzle `reserveCents`); the data statements below. Idempotent: running the data part twice changes nothing the second time.

- [ ] **Step 1: Add the column and generate**

In `schema.ts` `commitments` add after `provider`:
```ts
  // C6: the owner's own monthly set-aside for a quarterly or yearly cost (null: its amount spread over its months, engine/budget.ts reserveOf).
  reserveCents: integer('reserve_cents'),
```
Run: `npx drizzle-kit generate --name clarity_c6_reserve`
Expected: one new `src/data/migrations/00NN_clarity_c6_reserve.sql` containing `ALTER TABLE commitments ADD reserve_cents integer;`, a new snapshot and a journal entry. Register it in `src/data/migrations/migrations.js` (import `m00NN`, add to the exported object, as the file's other entries) and run `npx jest --clearCache`.

- [ ] **Step 2: Write the failing test**

```ts
// src/data/__tests__/clarityC6Migration.test.ts
import { eq } from 'drizzle-orm';
import { makeTestDb } from './testDb';
import migrations from '../migrations/migrations';
import { seedTaxonomy } from '../seed';
import { calendarEvents, categories, commitments, provisions } from '../schema';

// The data part of clarity_c6_reserve, run on rows of the old shape. makeTestDb already applied the migration to empty tables;
// the statements are idempotent, so re-running them on populated tables is the same as migrating a phone that had data.
const entry = migrations.journal.entries.find((e) => e.tag.endsWith('clarity_c6_reserve'))!;
const sqlText = (migrations.migrations as Record<string, string>)[`m${String(entry.idx).padStart(4, '0')}`];
const dataStatements = sqlText.split('--> statement-breakpoint').map((s) => s.trim()).filter((s) => s && !/^ALTER TABLE/i.test(s));
const migrate = (raw: { exec: (s: string) => void }) => dataStatements.forEach((s) => raw.exec(s));

async function setup() {
  const { db, raw } = makeTestDb();
  await seedTaxonomy(db);
  const cat = Object.fromEntries((await db.select({ id: categories.id, key: categories.key }).from(categories)).map((c) => [c.key, c.id]));
  return { db, raw, cat };
}

test('each active provision becomes a yearly fixed cost with its set-aside as the reserve; Sparen becomes Overig', async () => {
  const { db, raw, cat } = await setup();
  const [p] = await db.insert(provisions).values({ label: 'APK & onderhoud', annualAmountCents: 40000, monthlySetAsideCents: 3500, nextDue: '2027-04-01', categoryId: cat.sparen, active: 1, kind: 'kosten' }).returning({ id: provisions.id });
  await db.insert(provisions).values({ label: 'Oud potje', annualAmountCents: 1200, monthlySetAsideCents: 100, categoryId: cat.vakantie, active: 0, kind: 'kosten' });
  migrate(raw);
  const rows = await db.select().from(commitments);
  expect(rows).toHaveLength(1);
  expect(rows[0]).toMatchObject({ label: 'APK & onderhoud', amountCents: 40000, cadence: 'yearly', dueDay: 1, dueMonth: 4, categoryId: cat.overig, confirmed: 1, active: 1, reserveCents: 3500, merchantKey: `provision:${p.id}` });
  expect(JSON.parse(rows[0].detectedJson!)).toEqual({ origin: 'provision' });
  expect((await db.select().from(provisions).where(eq(provisions.active, 1)))).toEqual([]);
});

test('a provision with no next date takes its calendar event\'s month, else January', async () => {
  const { db, raw, cat } = await setup();
  const [p] = await db.insert(provisions).values({ label: 'Vakantie', annualAmountCents: 120000, monthlySetAsideCents: 10000, nextDue: null, categoryId: cat.vakantie, active: 1, kind: 'kosten' }).returning({ id: provisions.id });
  await db.insert(calendarEvents).values({ label: 'Vakantie', month: 7, kind: 'cost', typicalAmountCents: 120000, provisionId: p.id, seeded: 1 });
  await db.insert(provisions).values({ label: 'Zonder datum', annualAmountCents: 6000, monthlySetAsideCents: 500, categoryId: cat.overig, active: 1, kind: 'kosten' });
  migrate(raw);
  const by = Object.fromEntries((await db.select().from(commitments)).map((c) => [c.label, c]));
  expect(by.Vakantie).toMatchObject({ dueMonth: 7, dueDay: 1 });
  expect(by['Zonder datum']).toMatchObject({ dueMonth: 1, dueDay: 1 });
});

test('a provision named like an existing yearly cost only gives that cost its reserve; a monthly cost of the same name is not it', async () => {
  const { db, raw, cat } = await setup();
  await db.insert(commitments).values([
    { label: 'Waterschap', amountCents: 24000, cadence: 'yearly', dueDay: 12, dueMonth: 3, categoryId: cat.wonen, confirmed: 1, active: 1 },
    { label: 'Eigen risico', amountCents: 3000, cadence: 'monthly', dueDay: 1, categoryId: cat.gezondheid, confirmed: 1, active: 1 },
  ]);
  await db.insert(provisions).values([
    { label: 'waterschap', annualAmountCents: 24000, monthlySetAsideCents: 2500, categoryId: cat.wonen, active: 1, kind: 'kosten' },
    { label: 'Eigen risico', annualAmountCents: 38500, monthlySetAsideCents: 3200, nextDue: '2027-01-01', categoryId: cat.gezondheid, active: 1, kind: 'kosten' },
  ]);
  migrate(raw);
  const rows = await db.select().from(commitments);
  expect(rows.map((r) => [r.label, r.cadence, r.reserveCents])).toEqual([['Waterschap', 'yearly', 2500], ['Eigen risico', 'monthly', null], ['Eigen risico', 'yearly', 3200]]);
});

test('owner-made calendar cost events become fixed costs; seeded and income events do not; every cost event row goes', async () => {
  const { db, raw } = await setup();
  await db.insert(calendarEvents).values([
    { label: 'Contributie', month: 9, day: 15, kind: 'cost', typicalAmountCents: 9000, seeded: 0 },
    { label: 'Gemeentelijke belastingen', month: 2, kind: 'cost', typicalAmountCents: 38000, seeded: 1 },
    { label: 'Vakantiegeld', month: 5, kind: 'income', typicalAmountCents: null, seeded: 1 },
    { label: 'Belastingaangifte', month: 3, kind: 'admin', typicalAmountCents: null, seeded: 1 },
  ]);
  migrate(raw);
  expect((await db.select().from(commitments)).map((c) => [c.label, c.cadence, c.dueMonth, c.dueDay, c.amountCents])).toEqual([['Contributie', 'yearly', 9, 15, 9000]]);
  expect((await db.select().from(calendarEvents)).map((e) => e.label).sort()).toEqual(['Belastingaangifte', 'Vakantiegeld']);
});

test('running it twice changes nothing the second time', async () => {
  const { db, raw, cat } = await setup();
  await db.insert(provisions).values({ label: 'APK', annualAmountCents: 40000, monthlySetAsideCents: 3500, nextDue: '2027-04-01', categoryId: cat.vakantie, active: 1, kind: 'kosten' });
  migrate(raw);
  const once = await db.select().from(commitments);
  migrate(raw);
  expect(await db.select().from(commitments)).toEqual(once);
});
```
(the `provisions` insert in the last test uses `cat.vakantie`; if the executor's taxonomy lacks a key used above, use any `cat.*` that exists. `commitments`' `eigen risico` rows come back in insertion order.)

- [ ] **Step 3: Run it to see it fail**

Run: `npx jest src/data/__tests__/clarityC6Migration.test.ts`
Expected: FAIL (the data statements are not in the migration yet: first test expects one commitment, finds none).

- [ ] **Step 4: Hand-edit the data part**

Append to `src/data/migrations/00NN_clarity_c6_reserve.sql` after the generated `ALTER TABLE`, each statement separated by `--> statement-breakpoint`:

```sql
UPDATE `commitments` SET `reserve_cents` = (SELECT p.`monthly_set_aside_cents` FROM `provisions` p WHERE p.`active` = 1 AND lower(p.`label`) = lower(`commitments`.`label`) LIMIT 1)
WHERE `cadence` <> 'monthly' AND `active` = 1 AND `reserve_cents` IS NULL AND EXISTS (SELECT 1 FROM `provisions` p WHERE p.`active` = 1 AND lower(p.`label`) = lower(`commitments`.`label`));--> statement-breakpoint
INSERT INTO `commitments` (`label`, `amount_cents`, `cadence`, `due_day`, `due_month`, `category_id`, `confirmed`, `active`, `detected_json`, `merchant_key`, `show_in_fixed`, `reserve_cents`)
SELECT p.`label`, p.`annual_amount_cents`, 'yearly',
  CASE WHEN p.`next_due` IS NOT NULL THEN CAST(substr(p.`next_due`, 9, 2) AS integer) ELSE 1 END,
  coalesce(CASE WHEN p.`next_due` IS NOT NULL THEN CAST(substr(p.`next_due`, 6, 2) AS integer) END, (SELECT e.`month` FROM `calendar_events` e WHERE e.`provision_id` = p.`id` LIMIT 1), 1),
  CASE WHEN p.`category_id` = (SELECT `id` FROM `categories` WHERE `key` = 'sparen') THEN (SELECT `id` FROM `categories` WHERE `key` = 'overig') ELSE p.`category_id` END,
  1, 1, '{"origin":"provision"}', 'provision:' || p.`id`, 1, p.`monthly_set_aside_cents`
FROM `provisions` p
WHERE p.`active` = 1 AND NOT EXISTS (SELECT 1 FROM `commitments` c WHERE c.`cadence` <> 'monthly' AND lower(c.`label`) = lower(p.`label`));--> statement-breakpoint
INSERT INTO `commitments` (`label`, `amount_cents`, `cadence`, `due_day`, `due_month`, `category_id`, `confirmed`, `active`, `detected_json`, `merchant_key`, `show_in_fixed`)
SELECT e.`label`, e.`typical_amount_cents`, 'yearly', coalesce(e.`day`, 1), e.`month`, (SELECT `id` FROM `categories` WHERE `key` = 'overig'), 1, 1, '{"origin":"calendar"}', 'calendar:' || e.`id`, 1
FROM `calendar_events` e
WHERE e.`kind` = 'cost' AND e.`seeded` = 0 AND e.`provision_id` IS NULL AND e.`typical_amount_cents` IS NOT NULL
  AND NOT EXISTS (SELECT 1 FROM `commitments` c WHERE c.`cadence` <> 'monthly' AND lower(c.`label`) = lower(e.`label`));--> statement-breakpoint
UPDATE `provisions` SET `active` = 0 WHERE `active` = 1;--> statement-breakpoint
DELETE FROM `calendar_events` WHERE `kind` = 'cost';
```
Idempotence: the second run finds no active provisions and no cost events, so every statement is a no-op.

- [ ] **Step 5: Run it, clear the cache, verify the schema**

Run: `npx jest --clearCache && npx jest src/data/__tests__/clarityC6Migration.test.ts src/data/__tests__/schema.test.ts && npx drizzle-kit generate --name verify_noop`
Expected: PASS; the last command reports "No schema changes" and creates no file.

- [ ] **Step 6: Commit**

```bash
git add src/data/schema.ts src/data/migrations src/data/__tests__/clarityC6Migration.test.ts
git commit -m "feat(plan): provisions and cost calendar events become fixed costs with a reserve

Co-Authored-By: Claude Sonnet 5.5 <noreply@anthropic.com>"
```

---

### Task 4: The readers feed the engine: contract fields, reserve, instalments, shares

**Files:**
- Modify: `src/data/repos/engineInputs.ts` (`loadCycleInputs`, `loadPlanInputs`), `src/data/repos/cycleBatch.ts` (`loadCycleInputsMany`), `src/data/repos/liabilities.ts` (add `instalmentSourcesOf`), `src/sharing/yourShare.ts` (`applyShares`), `src/data/repos/plan.ts` (`planTotals`), `src/data/repos/today.ts` (`todayCounts`), `src/test-utils/cycleInputs.ts` (no change), `src/integrations/llm/tools/read.ts` (`get_cycle` fields)
- Create: `src/data/repos/reserve.ts`
- Modify (expectations): `src/hooks/__tests__/realEmpty.test.ts:123`, `src/hooks/__tests__/analyticsReal.test.ts:40,175`
- Test: `src/data/repos/__tests__/engineInputsC6.test.ts`

**Interfaces:**
- Consumes: Tasks 1 to 3; `certainOf` is defined in Task 6 (`engine/due.ts`); to keep this task self-contained it is written here first in `src/engine/due.ts` as the file's only export, and Task 6 extends the file.
- Produces:
```ts
// src/engine/due.ts (first export)
export function certainOf(detectedJson: string | null, c: { startDate?: string | null; endDate?: string | null }): boolean;
// src/data/repos/liabilities.ts
export function instalmentSourcesOf(rows: [number, string, number | null, number | null, number | null, string | null][]): InstalmentSource[];
// src/data/repos/reserve.ts
export const RESERVE_SQL: SQL; // monthly reserve of quarterly and yearly fixed costs, in cents (a scalar subquery)
// loadCycleInputs / loadCycleInputsMany: commitments carry startDate, endDate, noticeDays, reserveCents, certain; loadCycleInputs adds instalmentSources.
```

- [ ] **Step 1: Write the failing test**

```ts
// src/data/repos/__tests__/engineInputsC6.test.ts
import { makeTestDb } from '@/data/__tests__/testDb';
import { seedTaxonomy } from '@/data/seed';
import { accounts, categories, commitments, incomeSources, liabilities, liabilityPurchases, provisions } from '@/data/schema';
import { cycleFor } from '@/engine/cycle';
import { cycleQuantities, reserveOf } from '@/engine/budget';
import { loadCycleInputs } from '../engineInputs';
import { loadCycleInputsMany } from '../cycleBatch';
import { planTotals } from '../plan';
import { certainOf } from '@/engine/due';
import { sql } from 'drizzle-orm';

const cycle = cycleFor(24, new Date('2026-09-13T12:00:00+02:00'));

async function setup() {
  const { db, raw } = makeTestDb();
  await seedTaxonomy(db);
  const cat = Object.fromEntries((await db.select({ id: categories.id, key: categories.key }).from(categories)).map((c) => [c.key, c.id]));
  await db.insert(accounts).values({ provider: 'camt', iban: 'NL00TEST0000000001', name: 'R', balanceCents: 181240, createdAt: 't' });
  await db.insert(incomeSources).values({ label: 'Salaris', amountCents: 330000, cadence: 'monthly', dayOfMonth: 24, isPrimary: 1, confirmed: 1, active: 1 });
  return { db, raw, cat };
}

test('certain: the owner\'s own row, a contract, an edited row; likely: read from history or converted', () => {
  expect(certainOf(null, {})).toBe(true);
  expect(certainOf('{"manual":true}', {})).toBe(true);
  expect(certainOf('{"edited":true,"seen":3}', {})).toBe(true);
  expect(certainOf('{"seen":6,"lastSeen":"2026-09-01"}', {})).toBe(false);
  expect(certainOf('{"origin":"provision"}', {})).toBe(false);
  expect(certainOf('{"seen":6}', { endDate: '2027-01-01' })).toBe(true);
  expect(certainOf('{"seen":6}', { startDate: '2026-01-01' })).toBe(true);
});

test('loadCycleInputs hands the engine each fixed cost\'s contract, reserve and certainty, and the instalment sources', async () => {
  const { db, cat } = await setup();
  await db.insert(commitments).values([
    { label: 'Waterschap', amountCents: 24000, cadence: 'yearly', dueDay: 12, dueMonth: 3, categoryId: cat.wonen, confirmed: 1, active: 1, reserveCents: 2500, detectedJson: '{"origin":"provision"}' },
    { label: 'Netflix', amountCents: 1200, cadence: 'monthly', dueDay: 6, categoryId: cat.abonnementen, confirmed: 1, active: 1, endDate: '2026-12-31', noticeDays: 30 },
  ]);
  const [{ id: kl }] = await db.insert(liabilities).values({ label: 'Klarna', provider: 'klarna', openingBalanceCents: 30900, currentBalanceCents: 20600, instalmentCents: 10300, dueDay: 5, updatedAt: 't' }).returning({ id: liabilities.id });
  await db.insert(liabilityPurchases).values({ liabilityId: kl, merchant: 'Zalando', amountCents: 30900, plan: 'in_3', firstDue: '2026-09-05', instalments: 3, remainingCents: 20600, source: 'mail', scheduleJson: JSON.stringify([{ due: '2026-09-05', amountCents: 10300 }, { due: '2026-10-05', amountCents: 10300 }, { due: '2026-11-05', amountCents: 10300 }]), createdAt: 't' });
  const i = await loadCycleInputs(db, cycle);
  const by = Object.fromEntries(i.commitments.map((c) => [c.label, c]));
  expect(by.Waterschap).toMatchObject({ reserveCents: 2500, certain: false, endDate: null });
  expect(by.Netflix).toMatchObject({ endDate: '2026-12-31', noticeDays: 30, certain: true });
  expect(i.instalmentSources).toEqual([{ id: kl, label: 'Klarna', balanceCents: 20600, instalmentCents: 10300, dueDay: 5, schedule: [{ due: '2026-09-05', amountCents: 10300 }, { due: '2026-10-05', amountCents: 10300 }, { due: '2026-11-05', amountCents: 10300 }] }]);
  const q = cycleQuantities(i);
  expect(q.instalmentsDueCents).toBe(10300);
  expect(q.setAsideCents).toBe(2500);
});

test('the batch reader (closed periods) agrees on contracts and reserve and reads no instalments', async () => {
  const { db, cat } = await setup();
  await db.insert(commitments).values({ label: 'Waterschap', amountCents: 24000, cadence: 'yearly', dueDay: 12, dueMonth: 3, categoryId: cat.wonen, confirmed: 1, active: 1, endDate: '2026-08-01' });
  const [many] = await loadCycleInputsMany(db, [cycle]);
  const one = await loadCycleInputs(db, cycle);
  expect(many.commitments).toEqual(one.commitments);
  expect(many.instalmentSources ?? []).toEqual([]);
  expect(reserveOf(many.commitments[0], cycle)).toBe(0); // ended before the period
});

test('a shared yearly cost with an owner-set reserve sets aside only your share, in a period that does not hold its due date too', async () => {
  const { db, cat, raw } = await setup();
  const [{ id }] = await db.insert(commitments).values({ label: 'Verzekering', amountCents: 24000, cadence: 'yearly', dueDay: 12, dueMonth: 3, categoryId: cat.verzekeringen, confirmed: 1, active: 1, reserveCents: 2000 }).returning({ id: commitments.id });
  raw.exec(`insert into share_household (id, my_member_id, created_at) values (1, 'me', 't')`);
  raw.exec(`insert into share_members (id, name, color, joined_at) values ('me', 'Ik', '#000', '2026-01-01T00:00:00.000Z'), ('sara', 'Sara', '#111', '2026-01-01T00:00:00.000Z')`);
  raw.exec(`insert into share_splits (kind, attached_id, label, amount_cents, payer_id, mode, since, cadence, due_day, due_month, category_key, share_id) values ('commitment', ${id}, 'Verzekering', 24000, 'me', 'equal', '2026-01-01', 'yearly', 12, 3, 'verzekeringen', 'sh1')`);
  const i = await loadCycleInputs(db, cycle);
  const c = i.commitments.find((x) => x.id === id)!;
  expect(c.amountCents).toBe(12000);
  expect(c.reserveCents).toBe(1000); // 2000 × 12000 ÷ 24000
});

test('the Plan hub and Today\'s counts include the reserve in what is set aside, equal to the engine\'s', async () => {
  const { db, cat } = await setup();
  await db.insert(commitments).values([
    { label: 'Waterschap', amountCents: 24000, cadence: 'yearly', dueDay: 12, dueMonth: 3, categoryId: cat.wonen, confirmed: 1, active: 1 },
    { label: 'Gemeente', amountCents: 9000, cadence: 'quarterly', dueDay: 1, dueMonth: 3, categoryId: cat.wonen, confirmed: 1, active: 1, reserveCents: 2500 },
    { label: 'Eind', amountCents: 12000, cadence: 'yearly', dueDay: 1, dueMonth: 1, categoryId: cat.wonen, confirmed: 1, active: 1, endDate: '2020-01-01' },
    { label: 'Maand', amountCents: 100, cadence: 'monthly', dueDay: 1, categoryId: cat.wonen, confirmed: 1, active: 1 },
  ]);
  await db.insert(provisions).values({ label: 'Oud', annualAmountCents: 1200, monthlySetAsideCents: 100, categoryId: cat.overig, active: 1 });
  const engine = cycleQuantities(await loadCycleInputs(db, cycle));
  expect(engine.setAsideCents).toBe(2000 + 2500 + 100);
  expect((await planTotals(db)).provisionsMonthlyCents).toBe(2000 + 2500 + 100);
});
```
(The share tables' exact NOT NULL columns come from `src/data/schema.ts` `shareHousehold` and `shareMembers`; add any missing required column to the raw inserts. The `Eind` row's end date is long past, so neither the engine nor `RESERVE_SQL` counts it. `planTotals` uses `date('now')` for that, so the test stays valid on any real date after 2020.)

- [ ] **Step 2: Run it to see it fail**

Run: `npx jest src/data/repos/__tests__/engineInputsC6.test.ts`
Expected: FAIL, "Cannot find module '@/engine/due'".

- [ ] **Step 3: Implement `certainOf`, the SQL fragment, the mapper**

```ts
// src/engine/due.ts (first export; Task 6 extends the file)
/**
 * A fixed cost is certain when it has a contract (a start or end date) or the owner made or edited it, else likely (read from
 * history, converted from an estimate). The owner's-own test is the one `listConfirmedKeys` uses for a detected row.
 */
export function certainOf(detectedJson: string | null, c: { startDate?: string | null; endDate?: string | null }): boolean {
  if (c.startDate || c.endDate) return true;
  try {
    const d = JSON.parse(detectedJson ?? 'null') as { edited?: boolean; manual?: boolean } | null;
    return !d || !!d.edited || !!d.manual;
  } catch {
    return true;
  }
}
```

```ts
// src/data/repos/reserve.ts
import { sql } from 'drizzle-orm';

// The monthly reserve of the confirmed, active quarterly and yearly fixed costs as one scalar subquery (Plan hub, Today's counts).
// The same rule as engine/budget.ts reserveOf (the owner's figure, else a third or a twelfth; none after the end date), at today.
export const RESERVE_SQL = sql`coalesce((select sum(case cadence when 'monthly' then 0 else coalesce(reserve_cents, cast(round(amount_cents / case cadence when 'quarterly' then 3.0 else 12.0 end) as integer)) end)
  from commitments where confirmed = 1 and active = 1 and (end_date is null or end_date >= date('now')) and (start_date is null or start_date <= date('now'))), 0)`;
```

`liabilities.ts` add:
```ts
import type { InstalmentSource } from '@/engine/instalments';
/** The rows `select l.id, l.label, l.current_balance_cents, l.instalment_cents, l.due_day, (group_concat of the purchases' schedule_json with '|')` as the engine's sources. A null balance is unknown (C1). */
export function instalmentSourcesOf(rows: [number, string, number | null, number | null, number | null, string | null][]): InstalmentSource[] {
  return rows.map(([id, label, balance, instalment, dueDay, schedules]) => ({
    id, label, balanceCents: balance == null ? null : Number(balance), instalmentCents: instalment == null ? null : Number(instalment), dueDay: dueDay == null ? null : Number(dueDay),
    schedule: (schedules ?? '').split('|').filter(Boolean).flatMap((j) => { try { return JSON.parse(j) as { due: string; amountCents: number }[]; } catch { return []; } }),
  }));
}
```
(`engine` imports into a repo are allowed: repos already import `@/engine/*`.)

- [ ] **Step 4: Wire the readers**

`engineInputs.ts` `loadCycleInputs`:

1. extend the `fixed` select: `c.start_date, c.end_date, c.notice_days, c.reserve_cents, c.detected_json` after `k.key` (before the `exists(...)`), update the tuple type, and map:
```ts
  const [id, label, amountCents, cadence, dueDay, dueMonth, key, startDate, endDate, noticeDays, reserveCents, detected] = row; // paid flag is the last column
  → { id, label, amountCents, cadence, dueDay, dueMonth, categoryKey: key, startDate, endDate, noticeDays, reserveCents, certain: certainOf(detected, { startDate, endDate }) }
```
(`paidCommitmentIds` reads the last column as before: index change only.)
2. add the instalment statement, in the same `Promise.all` position as the other reads (four statements in all):
```ts
  const liab = await db.values<[number, string, number | null, number | null, number | null, string | null]>(sql`select l.id, l.label, l.current_balance_cents, l.instalment_cents, l.due_day,
    (select group_concat(p.schedule_json, '|') from liability_purchases p where p.liability_id = l.id and p.schedule_json is not null)
    from liabilities l where l.active = 1`);
```
and return `instalmentSources: instalmentSourcesOf(liab)` in the `CycleInputs`.

`cycleBatch.ts` `loadCycleInputsMany`: the same five extra columns in its `fixed` select and mapping (a shared `commitmentOf(row)` helper exported from `engineInputs.ts` and used by both avoids two copies), `instalmentSources: []` with the comment "closed periods' summaries do not carry instalments".

`yourShare.ts` `applyShares` changes in two places.

1. A quarterly or yearly split is in force in every period inside its window, not only the one holding its due date (so its reserve follows your share all year). Replace the line `if (cycle && (due == null || due < line.since || (end != null && due >= end))) continue;` by:
```ts
    // A quarterly or yearly cost sets its reserve aside in every period its split is in force, not only in the one holding its due date.
    const spread = !!cycle && due == null && line.cadence !== 'monthly' && line.since <= cycle.end && (end == null || cycle.start < end);
    if (cycle && !spread && (due == null || due < line.since || (end != null && due >= end))) continue;
    const at = due ?? (cycle ? cycle.end : '');
```
and use `at` instead of `due!` in the two `presentOn(m, due!)` calls; `labelled.push({ …, due: due || null })` and `synthetic.push({ …, due: due ?? '' })` stay (a spread row has no due date, so the engine sets its reserve aside and never lists it as due).
2. Where a split replaces the amount, scale an owner-set reserve with it:
```ts
    if (source) out.set(source.id, { ...source, amountCents: mine, ...(source.reserveCents != null && source.amountCents > 0 ? { reserveCents: Math.round((source.reserveCents * mine) / source.amountCents) } : {}) });
```
Run `npx jest src/sharing` and change only the expectations that asserted a yearly split is absent in a period without its due date (they now see the share amount, with no due date).
`plan.ts planTotals`: `provisionsMonthlyCents: Number(sums?.[0] ?? 0) + reserve` where the single statement gains a fourth scalar `${RESERVE_SQL}`; `today.ts todayCounts` likewise adds `${RESERVE_SQL}` to its `provisionsCents` scalar (`(select coalesce(sum(monthly_set_aside_cents), 0) from provisions where active = 1) + ${RESERVE_SQL}`).
`loadPlanInputs`: `fixedDueCents: q.fixedForLeftCents + q.instalmentsDueCents, provisionsCents: q.setAsideCents` (comment: "the proposal's gap is Left to spend's terms").
`read.ts` `get_cycle`: add `instalments_due_cents: q.instalmentsDueCents, set_aside_cents: q.setAsideCents` to the envelope next to `provisions_cents`.

- [ ] **Step 5: Update the tests whose meaning changed**

- `src/hooks/__tests__/realEmpty.test.ts` ("Today's hero counts only confirmed fixed costs…"): the yearly Waterschap (24 000, March) now sets 2 000 aside every period. Rename the test "…and a yearly one as its reserve" and change the expectation to `expect(m.explain).toMatchObject({ incomeCents: 300000, fixedCents: 100000, provisionsCents: 2000, freeCents: 198000 }); expect(m.fixed.next).toMatchObject({ label: 'Huur' });` (the Today model change is Task 9; until then this test is red and is left for Task 9's Step 5. To keep this task green, tag it `test.skip` here with the reason "re-enabled in Task 9" and un-skip it there).
- `analyticsReal.test.ts` first test (line 40, `fixedDueAndPaid`): unchanged (it asserts `dueCents/paidCents`, which keep their meaning). Second test (line 175 "the Plan hub fixed-cost total"): unchanged (`buildPlanHub` sums commitments as before).

- [ ] **Step 6: Run the suites**

Run: `npx jest src/data/repos/__tests__/engineInputsC6.test.ts src/engine src/data/repos src/hooks/__tests__/analyticsReal.test.ts src/sharing`
Expected: PASS.

- [ ] **Step 7: Perf proof**

In `src/hooks/__tests__/hooks.perf.test.ts` the existing cases for `loadCycleInputs` and Today must still pass with the budgets there (screen query ≤ 10 ms and ≤ 15 statements). Add a case: `loadCycleInputs` on the perf seed is at most 4 statements and 10 ms. Run it as in C5 Task 3 Step 5.

- [ ] **Step 8: Commit**

```bash
git add src
git commit -m "feat(plan): the readers give the engine contracts, reserves and instalment sources

Co-Authored-By: Claude Sonnet 5.5 <noreply@anthropic.com>"
```

---

### Task 5: Writes, the seeded yearly costs, alerts and the assistant's tools

**Files:**
- Modify: `src/data/repos/planWrite.ts` (`CommitmentInput`, `saveCommitment`, `setPrimaryIncome`), `src/data/repos/calendar.ts`, `src/data/seed/calendar.nl.json`, `src/services/alerts/context.ts`, `src/integrations/llm/tools/read.ts` (`get_upcoming`, `get_calendar`), `src/services/reset.ts`
- Modify (tests): `src/data/repos/__tests__/calendar.test.ts`
- Test: `src/data/repos/__tests__/planWriteC6.test.ts`

**Interfaces:**
- Consumes: Tasks 1 and 3; `deleteCommitment(db, id, { remember? })` and its tombstone `recurring.dismissed.commitment:<merchantKey>` (C0).
- Produces:
```ts
// planWrite.ts
export interface CommitmentInput { /* existing + C1 fields */ reserveCents?: number | null }
// calendar.ts
export async function seedCalendar(db: Db): Promise<number>;          // income and admin events only
export async function yearlyCostsFromCalendar(db: Db): Promise<number>; // new fixed costs recorded
```

- [ ] **Step 1: Write the failing tests**

```ts
// src/data/repos/__tests__/planWriteC6.test.ts
import { eq } from 'drizzle-orm';
import { makeTestDb } from '@/data/__tests__/testDb';
import { seedTaxonomy } from '@/data/seed';
import { categories, commitments, settings } from '@/data/schema';
import { deleteCommitment, saveCommitment } from '../planWrite';
import { seedCalendar, yearlyCostsFromCalendar } from '../calendar';

async function setup() {
  const { db } = makeTestDb();
  await seedTaxonomy(db);
  const cat = Object.fromEntries((await db.select({ id: categories.id, key: categories.key }).from(categories)).map((c) => [c.key, c.id]));
  return { db, cat };
}

test('saveCommitment keeps an owner-set reserve and clears it when asked', async () => {
  const { db, cat } = await setup();
  const id = await saveCommitment(db, { label: 'Waterschap', amountCents: 24000, cadence: 'yearly', dueDay: 12, dueMonth: 3, categoryId: cat.wonen, reserveCents: 2500 });
  expect((await db.select().from(commitments).where(eq(commitments.id, id)))[0].reserveCents).toBe(2500);
  await saveCommitment(db, { id, label: 'Waterschap', amountCents: 24000, cadence: 'yearly', dueDay: 12, dueMonth: 3, categoryId: cat.wonen, reserveCents: null });
  expect((await db.select().from(commitments).where(eq(commitments.id, id)))[0].reserveCents).toBeNull();
  await saveCommitment(db, { id, label: 'Waterschap', amountCents: 24000, cadence: 'yearly', dueDay: 12, dueMonth: 3, categoryId: cat.wonen });
  expect((await db.select().from(commitments).where(eq(commitments.id, id)))[0].reserveCents).toBeNull(); // omitted leaves what is there; here there was nothing
});

test('seedCalendar seeds only income and admin events; the seeded yearly costs become fixed costs once', async () => {
  const { db } = await setup();
  expect(await seedCalendar(db)).toBe(4);
  expect(await seedCalendar(db)).toBe(0);
  expect(await yearlyCostsFromCalendar(db)).toBe(6);
  expect(await yearlyCostsFromCalendar(db)).toBe(0);
  const rows = await db.select().from(commitments);
  expect(rows.map((r) => [r.label, r.cadence, r.dueMonth, r.dueDay, r.amountCents]).sort()).toEqual([
    ['APK & onderhoud', 'yearly', 4, 1, 40000], ['Eigen risico', 'yearly', 1, 1, 38500], ['Gemeentelijke belastingen', 'yearly', 2, 1, 38000],
    ['Sinterklaas & kerst', 'yearly', 12, 1, 30000], ['Vakantie', 'yearly', 7, 1, 120000], ['Waterschapsbelasting', 'yearly', 3, 1, 21200],
  ]);
  expect(rows.every((r) => r.confirmed === 1 && r.active === 1 && r.merchantKey?.startsWith('calendar:'))).toBe(true);
});

test('one the owner already has (any name case) is not made again, and a deleted one is not brought back', async () => {
  const { db, cat } = await setup();
  await saveCommitment(db, { label: 'vakantie', amountCents: 100000, cadence: 'yearly', dueDay: 1, dueMonth: 7, categoryId: cat.vakantie });
  expect(await yearlyCostsFromCalendar(db)).toBe(5);
  const [apk] = await db.select().from(commitments).where(eq(commitments.label, 'APK & onderhoud'));
  await deleteCommitment(db, apk.id); // remembered (C0 tombstone, keyed by merchant_key)
  expect((await db.select().from(settings)).some((s) => s.key === 'recurring.dismissed.commitment:calendar:apk-onderhoud')).toBe(true);
  expect(await yearlyCostsFromCalendar(db)).toBe(0);
  expect((await db.select().from(commitments).where(eq(commitments.label, 'APK & onderhoud')))).toEqual([]);
});
```

`calendar.test.ts` (existing): change the first test to `expect(await seedCalendar(db)).toBe(4)`; second call 0; replace the `provisionsFromCalendar` assertions by `yearlyCostsFromCalendar` returning 6 then 0 and drop the potje assertions; the second existing test (`seedCalendar` after an owner event) expects `3` (seven minus the owner's... recompute: 4 income/admin events minus an existing label = 3). Run and adjust only these counts.

- [ ] **Step 2: Run them to see them fail**

Run: `npx jest src/data/repos/__tests__/planWriteC6.test.ts src/data/repos/__tests__/calendar.test.ts`
Expected: FAIL (`yearlyCostsFromCalendar` missing).

- [ ] **Step 3: Implement**

`calendar.nl.json`: add `"categoryKey"` to the six cost events: Eigen risico `gezondheid`, Gemeentelijke belastingen `belastingen`, Waterschapsbelasting `belastingen`, APK & onderhoud `vervoer`, Vakantie `vakantie`, Sinterklaas & kerst `cadeaus` (keys exist in `CATEGORY_KEY`). `SeedEvent` gets `categoryKey?: string`.

```ts
// calendar.ts
export async function seedCalendar(db: Db): Promise<number> {
  const have = new Set((await db.select({ label: calendarEvents.label }).from(calendarEvents)).map((r) => r.label));
  // Cost events are fixed costs now (yearlyCostsFromCalendar); the calendar keeps the incomes and reminders.
  const missing = EVENTS.filter((e) => e.kind !== 'cost' && !have.has(e.label));
  if (missing.length) await db.insert(calendarEvents).values(missing.map((e) => ({ label: e.label, month: e.month, kind: e.kind, typicalAmountCents: e.typicalAmountCents, seeded: 1 })));
  return missing.length;
}

const slug = (s: string) => s.toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');

/**
 * C6: each seeded Dutch yearly cost is recorded as a yearly fixed cost (reserve derived: a twelfth), unless the owner has a fixed cost of
 * that name already or deleted it (the tombstone `recurring.dismissed.commitment:calendar:<slug>`, written by deleteCommitment from the
 * row's merchant_key). Returns the number recorded.
 */
export async function yearlyCostsFromCalendar(db: Db): Promise<number> {
  const have = new Set((await db.select({ label: commitments.label }).from(commitments).where(eq(commitments.active, 1))).map((r) => r.label.toLowerCase()));
  const dismissed = new Set((await db.select({ key: settings.key }).from(settings).where(like(settings.key, 'recurring.dismissed.commitment:calendar:%'))).map((r) => r.key.slice('recurring.dismissed.commitment:'.length)));
  const fallback = await categoryIdByKey(db, CATEGORY_KEY.other);
  let made = 0;
  for (const e of EVENTS.filter((x) => x.kind === 'cost' && x.provision && x.typicalAmountCents)) {
    const key = `calendar:${slug(e.label)}`;
    if (have.has(e.label.toLowerCase()) || dismissed.has(key)) continue;
    const categoryId = (e.categoryKey ? await categoryIdByKey(db, e.categoryKey) : null) ?? fallback;
    if (categoryId == null) continue;
    await db.insert(commitments).values({ label: e.label, amountCents: e.typicalAmountCents!, cadence: 'yearly', dueDay: 1, dueMonth: e.month, categoryId, confirmed: 1, active: 1, detectedJson: JSON.stringify({ origin: 'calendar' }), merchantKey: key, showInFixed: 1 });
    made++;
  }
  return made;
}
```
Imports: `commitments`, `settings` from schema, `like` from drizzle. Delete `provisionsFromCalendar` and `nextOccurrence`/`nextFirstOfMonth` import if unused. In `planWrite.ts` `setPrimaryIncome` replace `await provisionsFromCalendar(db, getClock()())` by `await yearlyCostsFromCalendar(db)` and fix the import. `CommitmentInput` gets `reserveCents?: number | null`; `saveCommitment`'s `values` gets `...('reserveCents' in input ? { reserveCents: input.reserveCents ?? null } : {})`.

`services/alerts/context.ts`: replace the provisions/calendar block (lines ~114-122) by yearly and quarterly fixed costs due within 30 days:
```ts
  // Yearly and quarterly fixed costs due in the next 30 days that no debit has paid yet (the old calendar reminder).
  const calendar = inputs.commitments.filter((c) => c.cadence !== 'monthly').flatMap((c) => {
    const date = occurrenceFrom(c, today, 1);
    if (!date || daysBetween(today, date) > 30) return [];
    return [{ id: c.id, label: c.label, date, amountCents: c.amountCents, funded: false }];
  });
```
(`inputs` is the `CycleInputs` already loaded at the top of that function; drop the `calendarEvents`, `provisions` imports; the rule `calendar_upcoming` stays and its `route` becomes `/plan/due`.) Update `services/alerts/__tests__` that build a `calendar` context only if they read a removed field (the context shape is unchanged).

`read.ts` `get_upcoming`: replace the three loops by `loadDue`:
```ts
    const { items, balanceNowCents } = await loadDue(ctx.db, ctx.now, days);
    const out = items.filter((x) => x.amountCents != null).map((x) => ({ date: x.date, label: x.label, amount_cents: x.amountCents!, kind: x.kind === 'instalment' ? 'instalment' : 'commitment', certainty: x.certainty }));
    const total = out.reduce((s, x) => s + x.amount_cents, 0);
    return envelope(ctx, 0, { items: out, balance_after_cents: balanceNowCents == null ? null : balanceNowCents - total });
```
(`loadDue` is Task 7; this edit is made in Task 7 Step 5 to keep this task buildable: leave `get_upcoming` as it is here but replace its `listProvisions` and `listCalendarEvents` loops by nothing: provisions are inactive and cost events are gone, so both loops now return nothing; delete them and their imports in Task 7.)
`get_calendar`: build the cost rows from fixed costs: after the `events` computation add `const costs = (await listCommitmentDetails(ctx.db)).filter((c) => c.cadence !== 'monthly' && c.dueMonth != null && ahead.includes(c.dueMonth)).map((c) => ({ label: c.label, month: c.dueMonth!, day: c.dueDay, kind: 'cost' as const, amount_cents: c.amountCents }));` and return `events: [...costs, ...events.map(…)]` sorted by `ahead.indexOf(month)`.
`reset.ts`: keep `delete from provisions` and `delete from calendar_events where seeded = 0`; they still apply.

- [ ] **Step 4: Run the suites**

Run: `npx jest src/data/repos/__tests__/planWriteC6.test.ts src/data/repos/__tests__/calendar.test.ts src/data/repos/__tests__/planWrite.test.ts src/services/alerts src/integrations/llm`
Expected: PASS. Fix only counts and fixtures that named the removed potjes.

- [ ] **Step 5: Commit**

```bash
git add src
git commit -m "feat(plan): seeded yearly costs are fixed costs; alerts and assistant read fixed costs, not potjes

Co-Authored-By: Claude Sonnet 5.5 <noreply@anthropic.com>"
```

---

### Task 6: The Due list (pure)

**Files:**
- Modify: `src/engine/due.ts` (extends Task 4's file)
- Test: `src/engine/__tests__/due.test.ts`

**Interfaces:**
- Consumes: `CommitmentRow`, `occurrenceFrom`, `instalmentsBetween`, `noticeDeadline` (`engine/contracts.ts`), `daysBetween`, `addDays`.
- Produces:
```ts
export const DUE_HORIZON_DAYS = 60;
export interface DueItem { id: string; kind: 'fixed' | 'instalment' | 'notice'; refId: number; label: string; date: string; amountCents: number | null; certainty: 'certain' | 'likely'; leftAfterCents: number | null; short: boolean }
export interface DueInput { today: string; days: number; cycleEnd: string; commitments: readonly CommitmentRow[]; paidCommitmentIds: readonly number[]; instalmentSources: readonly InstalmentSource[]; balanceNowCents: number | null; perDayCents: number }
export function dueList(i: DueInput): DueItem[];
export interface ComingUpItem { id: string; kind: 'payment' | 'notice' | 'appointment' | 'todo'; title: string; date: string; amountCents: number | null; certainty?: 'certain' | 'likely'; route: string }
export const COMING_UP_ALL = '/plan/due';
export function mergeComingUp(due: readonly DueItem[], other: readonly ComingUpItem[], n?: number): ComingUpItem[];
```

- [ ] **Step 1: Write the failing test**

```ts
// src/engine/__tests__/due.test.ts
import { dueList, mergeComingUp, DUE_HORIZON_DAYS, type DueInput } from '../due';
import { monthly } from '@/test-utils/cycleInputs';

const base = (o: Partial<DueInput> = {}): DueInput => ({
  today: '2026-09-13', days: DUE_HORIZON_DAYS, cycleEnd: '2026-09-23', commitments: [], paidCommitmentIds: [], instalmentSources: [], balanceNowCents: 181240, perDayCents: 1000, ...o,
});
const huur = { ...monthly(1, 'Huur', 100000, 24), certain: true };
const gym = { ...monthly(2, 'Sport', 2900, 1), endDate: '2026-10-15', noticeDays: 30, certain: true };
const netflix = { ...monthly(3, 'Netflix', 1200, 6), certain: false };

test('payments in date order, certain or likely, contract end dates respected, a notice date with no amount', () => {
  const r = dueList(base({ commitments: [huur, gym, netflix] }));
  expect(r.map((x) => [x.date, x.kind, x.label, x.amountCents, x.certainty])).toEqual([
    ['2026-09-15', 'notice', 'Sport', null, 'certain'],       // last day to cancel: 15 Oct − 30 days
    ['2026-09-24', 'fixed', 'Huur', 100000, 'certain'],
    ['2026-10-01', 'fixed', 'Sport', 2900, 'certain'],
    ['2026-10-06', 'fixed', 'Netflix', 1200, 'likely'],
    ['2026-10-24', 'fixed', 'Huur', 100000, 'certain'],
    ['2026-11-06', 'fixed', 'Netflix', 1200, 'likely'],        // Sport's 1 Nov is after its end date: not predicted
  ]);
});

test('what is left after each: the balance less every payment so far and the daily allowance until then; short when it goes below 0', () => {
  const r = dueList(base({ commitments: [huur, gym, netflix] })).filter((x) => x.kind === 'fixed');
  expect(r.map((x) => x.leftAfterCents)).toEqual([70240, 60340, 54140, -63860, -78060]);
  expect(r.map((x) => x.short)).toEqual([false, false, false, true, true]);
});

test('no balance known: no left after, never NaN; no allowance when Left to spend is 0', () => {
  expect(dueList(base({ commitments: [huur], balanceNowCents: null })).every((x) => x.leftAfterCents === null && !x.short)).toBe(true);
  expect(dueList(base({ commitments: [huur], perDayCents: 0 }))[0].leftAfterCents).toBe(81240);
});

test('paid in this period: left out; due today and unpaid: listed; due today and paid: not', () => {
  const odido = { ...monthly(4, 'Odido', 2700, 15), certain: true };
  const unpaid = dueList(base({ commitments: [odido] }));
  expect(unpaid.map((x) => x.date)).toEqual(['2026-09-15', '2026-10-15']); // 15 Nov is past the 60-day horizon (12 Nov)
  const paid = dueList(base({ commitments: [odido], paidCommitmentIds: [4] }));
  expect(paid.map((x) => x.date)).toEqual(['2026-10-15']);
  const today = { ...monthly(5, 'Vandaag', 500, 13), certain: true };
  expect(dueList(base({ commitments: [today] }))[0].date).toBe('2026-09-13');
  expect(dueList(base({ commitments: [today], paidCommitmentIds: [5] })).some((x) => x.date === '2026-09-13')).toBe(false);
});

test('instalments are listed with their certainty and count in what is left after', () => {
  const r = dueList(base({ instalmentSources: [{ id: 9, label: 'Klarna', balanceCents: 20600, instalmentCents: 10300, dueDay: 5, schedule: [{ due: '2026-10-05', amountCents: 10300 }, { due: '2026-11-05', amountCents: 10300 }] }] }));
  expect(r.map((x) => [x.date, x.kind, x.certainty, x.amountCents])).toEqual([['2026-10-05', 'instalment', 'certain', 10300], ['2026-11-05', 'instalment', 'certain', 10300]]);
  expect(r[0].leftAfterCents).toBe(181240 - 10300 - 22000);
});

test('a yearly cost appears on its due date even though its reserve is already set aside', () => {
  const y = { id: 8, label: 'Waterschap', amountCents: 24000, cadence: 'yearly' as const, dueDay: 12, dueMonth: 10, categoryKey: 'wonen', certain: false };
  const r = dueList(base({ commitments: [y] }));
  expect(r.map((x) => [x.date, x.certainty])).toEqual([['2026-10-12', 'likely']]);
});

test('Coming up: the next three payments, an agenda item enters in date order', () => {
  const due = dueList(base({ commitments: [huur, netflix] }));
  const other = [{ id: 'task:1', kind: 'appointment' as const, title: 'Tandarts', date: '2026-09-16', amountCents: null, route: '/agenda' }];
  expect(mergeComingUp(due, other).map((x) => [x.date, x.title])).toEqual([['2026-09-16', 'Tandarts'], ['2026-09-24', 'Huur'], ['2026-10-06', 'Netflix']]);
  expect(mergeComingUp(due, [], 1)).toHaveLength(1);
  expect(mergeComingUp([], [])).toEqual([]);
});
```

- [ ] **Step 2: Run it to see it fail**

Run: `npx jest src/engine/__tests__/due.test.ts`
Expected: FAIL ("dueList is not a function").

- [ ] **Step 3: Implement**

Append to `src/engine/due.ts`:

```ts
import { addDays, daysBetween } from '@/lib/dateMath';
import type { CommitmentRow } from './budget';
import { noticeDeadline } from './contracts';
import { instalmentsBetween, type InstalmentSource } from './instalments';
import { occurrenceFrom } from './occurrence';

// Plan → Due (spec section 5): every payment in date order, certain or likely, with what is left after each. Pure.
export const DUE_HORIZON_DAYS = 60;
export interface DueItem { id: string; kind: 'fixed' | 'instalment' | 'notice'; refId: number; label: string; date: string; amountCents: number | null; certainty: 'certain' | 'likely'; leftAfterCents: number | null; short: boolean }
export interface DueInput { today: string; days: number; cycleEnd: string; commitments: readonly CommitmentRow[]; paidCommitmentIds: readonly number[]; instalmentSources: readonly InstalmentSource[]; balanceNowCents: number | null; perDayCents: number }

const ORDER = { fixed: 0, instalment: 1, notice: 2 } as const;

/**
 * From today to `days` on. An occurrence in the current period that a debit has paid is left out; an unpaid one whose day passed is not
 * listed (C10 asks "did not come through"). Left after = the balance less the payments so far and the daily allowance until the date.
 */
export function dueList(i: DueInput): DueItem[] {
  const until = addDays(i.today, i.days);
  const paid = new Set(i.paidCommitmentIds);
  const raw: Omit<DueItem, 'leftAfterCents' | 'short'>[] = [];
  for (const c of i.commitments) {
    for (let d = occurrenceFrom(c, i.today, 1); d && d <= until; d = occurrenceFrom(c, addDays(d, 1), 1)) {
      if (paid.has(c.id) && d <= i.cycleEnd) continue;
      raw.push({ id: `fixed:${c.id}:${d}`, kind: 'fixed', refId: c.id, label: c.label, date: d, amountCents: c.amountCents, certainty: c.certain === false ? 'likely' : 'certain' });
    }
    if (c.endDate && c.noticeDays != null) {
      const deadline = noticeDeadline(c.endDate, c.noticeDays);
      if (deadline >= i.today && deadline <= until) raw.push({ id: `notice:${c.id}:${deadline}`, kind: 'notice', refId: c.id, label: c.label, date: deadline, amountCents: null, certainty: 'certain' });
    }
  }
  for (const x of instalmentsBetween(i.instalmentSources, i.today, until)) {
    raw.push({ id: `instalment:${x.sourceId}:${x.date}`, kind: 'instalment', refId: x.sourceId, label: x.label, date: x.date, amountCents: x.amountCents, certainty: x.certain ? 'certain' : 'likely' });
  }
  raw.sort((a, b) => a.date.localeCompare(b.date) || ORDER[a.kind] - ORDER[b.kind] || a.label.localeCompare(b.label));
  let running = 0;
  return raw.map((r) => {
    if (r.amountCents == null || i.balanceNowCents == null) return { ...r, leftAfterCents: null, short: false };
    running += r.amountCents;
    const leftAfterCents = i.balanceNowCents - running - i.perDayCents * Math.max(0, daysBetween(i.today, r.date));
    return { ...r, leftAfterCents, short: leftAfterCents < 0 };
  });
}

export interface ComingUpItem { id: string; kind: 'payment' | 'notice' | 'appointment' | 'todo'; title: string; date: string; amountCents: number | null; certainty?: 'certain' | 'likely'; route: string }
/** Where Today's Coming up "All" goes; C4 (Agenda) changes it to the Agenda. */
export const COMING_UP_ALL = '/plan/due';

/** The next `n` things: payments from the Due list and, once C4 passes them in, appointments and to-dos, in date order. */
export function mergeComingUp(due: readonly DueItem[], other: readonly ComingUpItem[], n = 3): ComingUpItem[] {
  const pay = due.map((d): ComingUpItem => ({ id: d.id, kind: d.kind === 'notice' ? 'notice' : 'payment', title: d.label, date: d.date, amountCents: d.amountCents, certainty: d.certainty, route: COMING_UP_ALL }));
  return [...pay, ...other].sort((a, b) => a.date.localeCompare(b.date)).slice(0, n);
}
```
`due.ts` imports `engine/contracts.ts` (`noticeDeadline`), which imports only `lib/dateMath`: boundary unaffected (`budget.ts` does not import `due.ts`).

- [ ] **Step 4: Run it and the engine suites**

Run: `npx jest src/engine`
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add src/engine
git commit -m "feat(plan): the Due list engine (certain or likely, contract ends respected, left after each)

Co-Authored-By: Claude Sonnet 5.5 <noreply@anthropic.com>"
```

---

### Task 7: Load the Due list, the hook and its model

**Files:**
- Create: `src/data/repos/due.ts`, `src/hooks/useDue.ts`
- Modify: `src/hooks/queryKeys.ts`, `src/integrations/llm/tools/read.ts` (`get_upcoming`)
- Test: `src/data/repos/__tests__/due.test.ts`, `src/hooks/__tests__/useDue.test.ts`

**Interfaces:**
- Consumes: Tasks 4 and 6; `currentCycle`, `loadCycleInputs`, `cycleQuantities`.
- Produces:
```ts
// repos/due.ts
export async function loadDue(db: Db, now: Date, days?: number): Promise<{ items: DueItem[]; cycle: Cycle; q: CycleQuantities; balanceNowCents: number | null }>;
// hooks/useDue.ts
export interface DueRowModel { id: string; kind: 'fixed' | 'instalment' | 'notice'; title: string; dateLabel: string; amountText: string | null; certainty: 'certain' | 'likely'; certaintyLabel: string; leftAfterText: string | null; short: boolean; route: string }
export interface DueModel { rows: DueRowModel[]; totalCents: number; periodDueCents: number; hasBalance: boolean }
export function buildDue(i: { items: DueItem[]; cycleEnd: string; lang: Lang; hasBalance: boolean }): DueModel;
export function useDue(): { data: DueModel | undefined };
```

- [ ] **Step 1: Write the failing tests**

```ts
// src/data/repos/__tests__/due.test.ts
import { makeTestDb } from '@/data/__tests__/testDb';
import { seedTaxonomy } from '@/data/seed';
import { accounts, categories, commitments, incomeSources, settings, transactions } from '@/data/schema';
import { loadDue } from '../due';

const NOW = new Date('2026-09-13T12:00:00+02:00');

test('the Due list from the database: unpaid fixed costs in date order, a paid one left out, the balance and Left to spend behind the figures', async () => {
  const { db } = makeTestDb();
  await seedTaxonomy(db);
  const cat = Object.fromEntries((await db.select({ id: categories.id, key: categories.key }).from(categories)).map((c) => [c.key, c.id]));
  await db.insert(settings).values({ key: 'payday', value: '24', updatedAt: 't' });
  const [{ id: acc }] = await db.insert(accounts).values({ provider: 'camt', iban: 'NL00TEST0000000001', name: 'R', balanceCents: 181240, createdAt: 't' }).returning({ id: accounts.id });
  await db.insert(incomeSources).values({ label: 'Salaris', amountCents: 300000, cadence: 'monthly', dayOfMonth: 24, isPrimary: 1, confirmed: 1, active: 1 });
  const [{ id: huur }, { id: odido }] = await db.insert(commitments).values([
    { label: 'Huur', amountCents: 100000, cadence: 'monthly', dueDay: 24, categoryId: cat.wonen, confirmed: 1, active: 1 },
    { label: 'Odido', amountCents: 2700, cadence: 'monthly', dueDay: 15, categoryId: cat.abonnementen, confirmed: 1, active: 1, detectedJson: '{"seen":6}' },
  ]).returning({ id: commitments.id });
  await db.insert(transactions).values({ accountId: acc, bookingDate: '2026-09-10', amountCents: -2700, descriptionRaw: 'o', merchantKey: 'name:odido', commitmentId: odido, source: 'camt', dedupeHash: 'x', createdAt: 't' });
  const { items, balanceNowCents, q } = await loadDue(db, NOW);
  expect(balanceNowCents).toBe(181240);
  expect(items.map((x) => [x.date, x.label, x.certainty])).toEqual([['2026-09-24', 'Huur', 'certain'], ['2026-10-15', 'Odido', 'likely'], ['2026-10-24', 'Huur', 'certain']]);
  expect(items[0].leftAfterCents).toBe(181240 - 100000 - q.perDayCents * 11);
  expect(huur).toBeGreaterThan(0);
});

test('no payday and no balance: a calendar-month period, nothing breaks', async () => {
  const { db } = makeTestDb();
  await seedTaxonomy(db);
  const r = await loadDue(db, NOW);
  expect(r.items).toEqual([]);
  expect(r.cycle.source).toBe('calendar');
  expect(r.balanceNowCents).toBeNull();
});
```

```ts
// src/hooks/__tests__/useDue.test.ts
import { buildDue } from '../useDue';
import { dueList } from '@/engine/due';
import { monthly } from '@/test-utils/cycleInputs';

const items = dueList({ today: '2026-09-13', days: 60, cycleEnd: '2026-09-23', commitments: [{ ...monthly(1, 'Huur', 100000, 24), certain: true }, { ...monthly(3, 'Netflix', 1200, 6), certain: false }], paidCommitmentIds: [], instalmentSources: [], balanceNowCents: 181240, perDayCents: 1000 });

test('rows carry the certainty word, the date, the amount and what is left after; totals split this period from the rest', () => {
  const m = buildDue({ items, cycleEnd: '2026-09-23', lang: 'en', hasBalance: true });
  expect(m.rows[0]).toMatchObject({ title: 'Huur', certainty: 'certain', certaintyLabel: 'Certain', short: false });
  expect(m.rows[0].amountText).toContain('1,000');
  expect(m.rows[0].leftAfterText).toContain('702');
  expect(m.rows[1]).toMatchObject({ title: 'Netflix', certaintyLabel: 'Likely' });
  expect(m.periodDueCents).toBe(100000);          // only Huur falls inside this period
  expect(m.totalCents).toBe(100000 + 1200 + 100000 + 1200);
});

test('without a balance there is no left-after text; a notice has no amount', () => {
  const m = buildDue({ items: dueList({ today: '2026-09-13', days: 60, cycleEnd: '2026-09-23', commitments: [{ ...monthly(2, 'Sport', 2900, 1), endDate: '2026-10-15', noticeDays: 30, certain: true }], paidCommitmentIds: [], instalmentSources: [], balanceNowCents: null, perDayCents: 0 }), cycleEnd: '2026-09-23', lang: 'en', hasBalance: false });
  expect(m.rows[0]).toMatchObject({ kind: 'notice', amountText: null, leftAfterText: null });
  expect(m.hasBalance).toBe(false);
});
```

- [ ] **Step 2: Run them to see them fail**

Run: `npx jest src/data/repos/__tests__/due.test.ts src/hooks/__tests__/useDue.test.ts`
Expected: FAIL (modules missing).

- [ ] **Step 3: Implement**

```ts
// src/data/repos/due.ts
import type { Db } from '../db';
import { currentCycle, loadCycleInputs } from './engineInputs';
import { cycleQuantities, type CycleQuantities } from '@/engine/budget';
import type { Cycle } from '@/engine/cycle';
import { DUE_HORIZON_DAYS, dueList, type DueItem } from '@/engine/due';
import { amsterdamDay } from '@/lib/dates';

/** Plan → Due and Today's Coming up: the engine's Due list over the period's inputs (four statements). */
export async function loadDue(db: Db, now: Date, days = DUE_HORIZON_DAYS): Promise<{ items: DueItem[]; cycle: Cycle; q: CycleQuantities; balanceNowCents: number | null }> {
  const { cycle } = await currentCycle(db, now);
  const inputs = await loadCycleInputs(db, cycle);
  const q = cycleQuantities(inputs);
  const items = dueList({ today: amsterdamDay(now), days, cycleEnd: cycle.end, commitments: inputs.commitments, paidCommitmentIds: inputs.paidCommitmentIds, instalmentSources: inputs.instalmentSources ?? [], balanceNowCents: inputs.balanceNowCents, perDayCents: q.perDayCents });
  return { items, cycle, q, balanceNowCents: inputs.balanceNowCents };
}
```

```ts
// src/hooks/useDue.ts
import { useQuery } from '@tanstack/react-query';
import { getDb } from '@/data/db';
import { loadDue } from '@/data/repos/due';
import type { DueItem } from '@/engine/due';
import { t, trStored } from '@/i18n';
import { formatDay } from '@/lib/dates';
import { formatCents } from '@/lib/money';
import { useClock } from '@/lib/clock';
import { useSession, type Lang } from '@/state/session';
import { qk } from './queryKeys';
import { FORMATTED } from '@/lib/queryMeta';
import { demoDue } from '@/data/demo/due';

export interface DueRowModel { id: string; kind: DueItem['kind']; title: string; dateLabel: string; amountText: string | null; certainty: 'certain' | 'likely'; certaintyLabel: string; leftAfterText: string | null; short: boolean; route: string }
export interface DueModel { rows: DueRowModel[]; totalCents: number; periodDueCents: number; hasBalance: boolean }

const routeOf = (d: DueItem) => (d.kind === 'instalment' ? '/plan/outstanding' : `/plan/fixed/${d.refId}`);

export function buildDue(i: { items: DueItem[]; cycleEnd: string; lang: Lang; hasBalance: boolean }): DueModel {
  const rows = i.items.map((d): DueRowModel => ({
    id: d.id, kind: d.kind, title: trStored(d.label, i.lang), dateLabel: formatDay(d.date, i.lang),
    amountText: d.amountCents == null ? null : formatCents(d.amountCents, { lang: i.lang }),
    certainty: d.certainty, certaintyLabel: t(d.certainty, i.lang),
    leftAfterText: d.leftAfterCents == null ? null : formatCents(d.leftAfterCents, { lang: i.lang }),
    short: d.short, route: routeOf(d),
  }));
  return {
    rows,
    totalCents: i.items.reduce((a, d) => a + (d.amountCents ?? 0), 0),
    periodDueCents: i.items.filter((d) => d.date <= i.cycleEnd).reduce((a, d) => a + (d.amountCents ?? 0), 0),
    hasBalance: i.hasBalance,
  };
}

export function useDue() {
  const now = useClock();
  const lang = useSession((s) => s.lang);
  const demo = useSession((s) => s.demo);
  const state = useSession((s) => s.state);
  return useQuery({
    queryKey: [qk.due, demo, state, lang], meta: FORMATTED,
    queryFn: async (): Promise<DueModel> => {
      if (demo) return demoDue(lang);
      const { items, cycle, balanceNowCents } = await loadDue(getDb(), now);
      return buildDue({ items, cycleEnd: cycle.end, lang, hasBalance: balanceNowCents != null });
    },
  });
}
```
(`t('certain')` and `t('likely')` are ids of the English "Certain" and "Likely" the prototype step adds; the test expects the English words.) `demoDue(lang)` is created in Task 9 with the demo constants (Task 9 creates it as a typed empty model so this task compiles; Task 11 fills it).
`queryKeys.ts` add `due: ['plan', 'transactions', 'accounts', 'settings', 'sharing'],`; `today` already reads those.
`read.ts` `get_upcoming`: replace the body as in the snippet of Task 5 Step 3 (`loadDue`), delete the unused `listProvisions`, `listCalendarEvents` (still used by `get_calendar`: keep `listCalendarEvents`), `occurrenceFrom`, `loadCycleInputs` imports only if no other tool in the file uses them (the compiler tells).

- [ ] **Step 4: Run the suites**

Run: `npx jest src/data/repos/__tests__/due.test.ts src/hooks/__tests__/useDue.test.ts src/hooks/__tests__/queryKeys.test.ts src/integrations/llm`
Expected: PASS.

- [ ] **Step 5: Perf proof**

`hooks.perf.test.ts`: `loadDue(db, NOW)` on the perf seed, at most 6 statements (the four of `loadCycleInputs` plus `currentCycle`'s two) and 15 ms. Run as in Task 4 Step 7.

- [ ] **Step 6: Commit**

```bash
git add src
git commit -m "feat(plan): load the Due list; the hook and its model

Co-Authored-By: Claude Sonnet 5.5 <noreply@anthropic.com>"
```

---

### Task 8: Explain: Left to spend, Due, Outstanding, Health

**Files:**
- Modify: `src/engine/explain.ts` (`total` optional), `src/components/ExplainSheet.tsx`, `src/hooks/useExplain.ts`
- Test: `src/hooks/__tests__/useExplainPlan.test.ts`, `src/components/__tests__/ExplainSheet.test.tsx` (add a case)

**Interfaces:**
- Consumes: `EXPLAIN_BUILDERS`, `ExplainBuilder` (C5), `loadCycleInputs`, `cycleQuantities`, `loadDue`, `listLiabilities`, `listGoals`, `savingsMoved`, `categoryActuals`, `closeCycle`, `healthOfSummary`.
- Produces: registry kinds `left` (replaces C5's adapter), `due`, `outstanding`, `health`; `ExplainModel.total?` optional.

- [ ] **Step 1: Write the failing tests**

```ts
// src/hooks/__tests__/useExplainPlan.test.ts
import { makeTestDb } from '@/data/__tests__/testDb';
import { seedTaxonomy } from '@/data/seed';
import { accounts, categories, commitments, goals, incomeSources, liabilities, liabilityPurchases, settings } from '@/data/schema';
import { sumOfLines } from '@/engine/explain';
import { EXPLAIN_BUILDERS } from '../useExplain';
import type { Db } from '@/data/db';

let mockDb: Db;
jest.mock('@/data/db', () => ({ getDb: () => mockDb }));
const NOW = new Date('2026-09-13T12:00:00+02:00');
const o = { sel: { kind: 'cycle' as const, offset: 0 }, now: NOW, lang: 'en' as const, props: {} };

async function seed() {
  const { db } = makeTestDb();
  mockDb = db;
  await seedTaxonomy(db);
  const cat = Object.fromEntries((await db.select({ id: categories.id, key: categories.key }).from(categories)).map((c) => [c.key, c.id]));
  await db.insert(settings).values({ key: 'payday', value: '24', updatedAt: 't' });
  await db.insert(accounts).values({ provider: 'camt', iban: 'NL00TEST0000000001', name: 'R', balanceCents: 181240, createdAt: 't' });
  await db.insert(incomeSources).values({ label: 'Salaris', amountCents: 330000, cadence: 'monthly', dayOfMonth: 24, isPrimary: 1, confirmed: 1, active: 1 });
  await db.insert(commitments).values([
    { label: 'Huur', amountCents: 115000, cadence: 'monthly', dueDay: 24, categoryId: cat.wonen, confirmed: 1, active: 1 },
    { label: 'Waterschap', amountCents: 24000, cadence: 'yearly', dueDay: 12, dueMonth: 3, categoryId: cat.wonen, confirmed: 1, active: 1 },
    { label: 'Odido', amountCents: 2700, cadence: 'monthly', dueDay: 20, categoryId: cat.abonnementen, confirmed: 1, active: 1 },
  ]);
  await db.insert(goals).values({ label: 'Buffer', targetCents: 300000, monthlyContributionCents: 25000, isBuffer: 1, active: 1 });
  const [{ id: kl }] = await db.insert(liabilities).values({ label: 'Klarna', provider: 'klarna', openingBalanceCents: 30900, currentBalanceCents: 20600, instalmentCents: 10300, dueDay: 5, updatedAt: 't' }).returning({ id: liabilities.id });
  await db.insert(liabilityPurchases).values({ liabilityId: kl, merchant: 'Zalando', amountCents: 30900, plan: 'in_3', firstDue: '2026-09-05', instalments: 3, remainingCents: 20600, source: 'mail', scheduleJson: JSON.stringify([{ due: '2026-09-05', amountCents: 10300 }, { due: '2026-10-05', amountCents: 10300 }]), createdAt: 't' });
}

test('Left to spend: every term of the spec with its parts and links, and the lines add up to the figure', async () => {
  await seed();
  const m = (await EXPLAIN_BUILDERS.left(o))!;
  expect(m.lines.map((l) => [l.id, l.sign])).toEqual([['income', '+'], ['fixed', '−'], ['instalments', '−'], ['savings', '−'], ['yearly', '−'], ['variable', '−']]);
  expect(m.lines.find((l) => l.id === 'instalments')).toMatchObject({ cents: 10300, parts: [{ label: 'Klarna', cents: 10300 }], link: { route: '/plan/outstanding' } });
  expect(m.lines.find((l) => l.id === 'yearly')).toMatchObject({ cents: 2000, parts: [{ label: 'Waterschap', cents: 2000 }] });
  expect(m.lines.find((l) => l.id === 'fixed')!.parts!.map((p) => [p.label, p.cents])).toEqual([['Huur', 115000], ['Odido', 2700]]);
  expect(sumOfLines(m.lines)).toBe(m.total!.cents);
  expect(m.total!.cents).toBe(330000 - 117700 - 10300 - 25000 - 2000);
  expect(m.foot!.cents).toBe(Math.round(m.total!.cents / 11));
});

test('a negative Left to spend still lists every term; per day is 0', async () => {
  await seed();
  mockDb.$client?.exec?.(`insert into cash_log (spent_at, amount_cents, category_id, source) values ('2026-09-10T10:00:00.000Z', 900000, 1, 'manual')`);
  const m = (await EXPLAIN_BUILDERS.left(o))!;
  expect(m.total!.cents).toBeLessThan(0);
  expect(m.foot!.cents).toBe(0);
  expect(m.lines).toHaveLength(6);
});

test('Due: what is still to pay before the period ends, fixed costs and instalments with their parts', async () => {
  await seed();
  const m = (await EXPLAIN_BUILDERS.due(o))!;
  expect(m.lines.map((l) => l.id)).toEqual(['fixed', 'instalments']);
  // from today (13 Sep) to the period's end (23 Sep): Odido on the 20th; the rent (24th) and Klarna (5 Oct) are in the next period
  expect(m.lines[0]).toMatchObject({ cents: 2700 });
  expect(m.lines[0].parts!.map((p) => p.cents)).toEqual([2700]);
  expect(m.lines[1]).toMatchObject({ cents: 0, parts: [] });
  expect(m.total!.cents).toBe(2700);
});

test('Outstanding: each provider with what is still owed and its next instalments', async () => {
  await seed();
  const m = (await EXPLAIN_BUILDERS.outstanding(o))!;
  expect(m.lines[0]).toMatchObject({ label: 'Klarna', cents: 20600 });
  expect(m.total!.cents).toBe(20600);
});

test('Health lists the amounts each ratio is made of and has no total', async () => {
  await seed();
  const m = (await EXPLAIN_BUILDERS.health(o))!;
  expect(m.total).toBeUndefined();
  expect(m.lines.map((l) => l.id)).toEqual(['savings-rate', 'buffer', 'fixed-ratio', 'discretionary']);
});
```
(For the negative case the raw insert may use any existing category id; if `mockDb.$client` is not exposed use `makeTestDb()`'s returned `raw` stored alongside `mockDb` in `seed()` and call `raw.exec` on it.)

Add to `ExplainSheet.test.tsx`:
```tsx
test('a model without a total shows its lines and no total row', () => {
  const { queryByText } = render(<ExplainSheet model={{ title: 'How is this calculated?', lines: [{ id: 'a', label: 'Income received', cents: 100000, sign: '' }] }} onLink={jest.fn()} onClose={jest.fn()} />);
  expect(queryByText('Income received')).toBeTruthy();
  expect(queryByText('Kept')).toBeNull();
});
```

- [ ] **Step 2: Run them to see them fail**

Run: `npx jest src/hooks/__tests__/useExplainPlan.test.ts src/components/__tests__/ExplainSheet.test.tsx`
Expected: FAIL (`EXPLAIN_BUILDERS.due` undefined; the sheet requires `total`).

- [ ] **Step 3: Implement**

`explain.ts`: `total?: { label: string; cents: number }`. `ExplainSheet.tsx`: render the total row only `model.total &&` and the foot independently.

`useExplain.ts`, replace the C5 `left` adapter and add three builders (shown in full):

```ts
import { cycleQuantities, dueDate, reserveOf } from '@/engine/budget';
import { loadCycleInputs, currentCycle, categoryActuals, savingsMoved } from '@/data/repos/engineInputs';
import { loadDue } from '@/data/repos/due';
import { listGoals } from '@/data/repos/goals';
import { listLiabilities } from '@/data/repos/liabilities';
import { closeCycle } from '@/engine/cycleClose';
import { healthOfSummary } from '@/engine/health';
import { listClosedCycles } from '@/data/repos/cycles';
import { perDayDays } from '@/i18n/compose';
import { formatDay } from '@/lib/dates';

const left: ExplainBuilder = async ({ now, lang }) => {
  const db = getDb();
  const { cycle } = await currentCycle(db, now);
  const inputs = await loadCycleInputs(db, cycle);
  const q = cycleQuantities(inputs);
  const monthly = inputs.commitments.filter((c) => c.cadence === 'monthly' && dueDate(c, cycle) != null);
  const yearly = inputs.commitments.filter((c) => reserveOf(c, cycle) > 0);
  const goals = (await listGoals(db)).filter((g) => g.monthlyContributionCents > 0);
  return {
    title: t('how-is-this-calculated', lang),
    period: cycleRange(rawDayMonth(cycle.start), rawDayMonth(cycle.end), lang),
    lines: [
      { id: 'income', label: t('income-this-period', lang), cents: q.incomeExpectedCents, sign: '+', link: { route: '/plan/income' } },
      { id: 'fixed', label: t('fixed-costs', lang), cents: q.fixedForLeftCents, sign: '−', link: { route: '/plan/fixed' }, parts: monthly.map((c) => ({ label: trStored(c.label, lang), cents: c.amountCents, link: { route: `/plan/fixed/${c.id}` } })) },
      { id: 'instalments', label: t('instalments-due', lang), cents: q.instalmentsDueCents, sign: '−', link: { route: '/plan/outstanding' }, parts: q.instalments.map((x) => ({ label: trStored(x.label, lang), cents: x.amountCents, link: { route: '/plan/outstanding' } })) },
      { id: 'savings', label: t('savings', lang), cents: q.savingsTargetCents, sign: '−', link: { route: '/plan/savings' }, parts: goals.map((g) => ({ label: trStored(g.label, lang), cents: g.monthlyContributionCents, link: { route: '/plan/savings' } })) },
      { id: 'yearly', label: t('yearly-costs', lang), cents: q.setAsideCents, sign: '−', link: { route: '/plan/fixed?filter=yearly' }, parts: yearly.map((c) => ({ label: trStored(c.label, lang), cents: reserveOf(c, cycle), link: { route: `/plan/fixed/${c.id}` } })) },
      { id: 'variable', label: t('spent-so-far', lang), cents: q.variableSpentCents, sign: '−', link: { route: '/money' } },
    ],
    total: { label: t('left-to-spend', lang), cents: q.safeCents },
    foot: { label: perDayDays(q.daysLeft, lang), cents: q.perDayCents },
  };
};

const due: ExplainBuilder = async ({ now, lang }) => {
  const { items, cycle } = await loadDue(getDb(), now);
  const inPeriod = items.filter((d) => d.date <= cycle.end && d.amountCents != null);
  const part = (d: (typeof items)[number]) => ({ label: `${trStored(d.label, lang)} · ${formatDay(d.date, lang)}`, cents: d.amountCents!, link: { route: d.kind === 'instalment' ? '/plan/outstanding' : `/plan/fixed/${d.refId}` } });
  const fixed = inPeriod.filter((d) => d.kind === 'fixed');
  const inst = inPeriod.filter((d) => d.kind === 'instalment');
  const sum = (xs: typeof fixed) => xs.reduce((a, d) => a + d.amountCents!, 0);
  return {
    title: t('how-is-this-calculated', lang), period: cycleRange(rawDayMonth(cycle.start), rawDayMonth(cycle.end), lang),
    lines: [
      { id: 'fixed', label: t('fixed-costs', lang), cents: sum(fixed), sign: '+', link: { route: '/plan/fixed' }, parts: fixed.map(part) },
      { id: 'instalments', label: t('instalments-due', lang), cents: sum(inst), sign: '+', link: { route: '/plan/outstanding' }, parts: inst.map(part) },
    ],
    total: { label: t('due-this-period', lang), cents: sum(fixed) + sum(inst) },
  };
};

const outstanding: ExplainBuilder = async ({ now, lang }) => {
  const db = getDb();
  const rows = (await listLiabilities(db, now)).filter((l) => l.currentBalanceCents > 0);
  return {
    title: t('how-is-this-calculated', lang),
    lines: rows.map((l) => ({ id: `l${l.id}`, label: trStored(l.label, lang), cents: l.currentBalanceCents, sign: '+' as const, link: { route: '/plan/outstanding' }, ...(l.nextDue && { parts: [{ label: formatDay(l.nextDue.date, lang), cents: l.nextDue.cents }] }) })),
    total: { label: t('outstanding', lang), cents: rows.reduce((a, l) => a + l.currentBalanceCents, 0) },
  };
};

const health: ExplainBuilder = async ({ now, lang }) => {
  const db = getDb();
  const { cycle } = await currentCycle(db, now);
  const [q, actuals, moved, goals, closed] = await Promise.all([loadCycleInputs(db, cycle).then(cycleQuantities), categoryActuals(db, cycle), savingsMoved(db, cycle), listGoals(db), listClosedCycles(db, 6)]);
  const summary = closeCycle(q, cycle, actuals, moved);
  const buffer = goals.find((g) => g.isBuffer);
  const row = healthOfSummary(buffer ? buffer.savedCents : goals.reduce((a, g) => a + g.savedCents, 0), closed.flatMap((c) => (c.summary ? [c.summary.variable.spentCents] : [])), summary);
  const pct = (bps: number) => tr(`${Math.round(bps / 100)} %`, lang);
  const discretionary = summary.variable.byCategory.filter((c) => DISCRETIONARY.has(c.key)).reduce((a, c) => a + c.spentCents, 0);
  return {
    title: t('how-is-this-calculated', lang), period: cycleRange(rawDayMonth(cycle.start), rawDayMonth(cycle.end), lang),
    lines: [
      { id: 'savings-rate', label: t('moved-to-savings', lang), cents: summary.savings.movedCents, sign: '', note: `${t('savings-rate', lang)} ${pct(row.savingsRateBps)} · ${t('income-received', lang)}`, link: { route: '/plan/savings' } },
      { id: 'buffer', label: t('buffer-2', lang), cents: buffer ? buffer.savedCents : 0, sign: '', note: `${(row.bufferMonthsX100 / 100).toLocaleString(lang === 'ar' ? 'ar' : lang)} ${t('months-of-fixed-costs', lang)}`, link: { route: '/plan/savings' } },
      { id: 'fixed-ratio', label: t('fixed-costs', lang), cents: summary.fixed.dueCents, sign: '', note: `${pct(row.fixedRatioBps)} · ${t('income-received', lang)}`, link: { route: '/plan/fixed' } },
      { id: 'discretionary', label: t('discretionary', lang), cents: discretionary, sign: '', note: `${pct(row.discretionaryRatioBps)} · ${t('income-received', lang)}`, link: { route: '/money' } },
    ],
  };
};
```
(imports: `tr`, `trStored`, `t` from `@/i18n`, `cycleRange`, `rawDayMonth`, `DISCRETIONARY` from `@/engine/categorySets`, `categoryActuals`/`savingsMoved` from `engineInputs`. The strings `months-of-fixed-costs`, `income-received`, `moved-to-savings` come from the prototype step; if "months of fixed costs" is already a dictionary entry the Health card uses (`months of fixed costs your buffer covers`), reuse its id.) Register: `export const EXPLAIN_BUILDERS = { in, out, spent, kept, left, due, outstanding, health }` (replacing C5's `left`).

- [ ] **Step 4: Run the suites**

Run: `npx jest src/hooks/__tests__/useExplainPlan.test.ts src/components/__tests__/ExplainSheet.test.tsx src/hooks/__tests__/useExplain.test.ts`
Expected: PASS. (A C5 test that expected the old `left` rows is rewritten to the six terms above.)

- [ ] **Step 5: Commit**

```bash
git add src
git commit -m "feat(plan): Explain sheets for Left to spend, Due, Outstanding and Health

Co-Authored-By: Claude Sonnet 5.5 <noreply@anthropic.com>"
```

---

### Task 9: Today: the new Left to spend and Coming up

**Files:**
- Modify: `src/hooks/useToday.ts` (`TodayInput`, `buildToday`, `loadToday`), `src/data/demo/liabilities.ts` (add `DEMO_INSTALMENTS_CENTS`), create `src/data/demo/due.ts`, modify `src/hooks/__tests__/views.ts`/`fixtureViews` consumers, `src/data/demo/fixture.ts`, `src/data/demo/states.ts` (the figure literals)
- Modify (tests): `src/hooks/__tests__/useToday.test.ts`, `src/screens/__tests__/Today.test.tsx`, `src/hooks/__tests__/realEmpty.test.ts` (un-skip Task 4's skip)
- Test: `src/hooks/__tests__/todayC6.test.ts`

**Interfaces:**
- Consumes: Tasks 4, 6, 7; `mergeComingUp`, `COMING_UP_ALL`, `dueList`.
- Produces:
```ts
// TodayInput gains
  leftTerms?: { fixedCents: number; instalmentsCents: number; setAsideCents: number } | null; // real data: the engine's terms
  instalmentsCents?: number;                                                                   // demo: the literal
  comingUp?: ComingUpItem[];
// TodayModel.explain gains `instalmentsCents`; TodayModel gains
  comingUp: { rows: { id: string; title: string; dateLabel: string; amountText: string | null; certainty: 'certain' | 'likely' | null; route: string }[]; allRoute: string };
// src/data/demo/liabilities.ts
export const DEMO_INSTALMENTS_CENTS = 10300;
```

- [ ] **Step 1: Write the failing test**

```ts
// src/hooks/__tests__/todayC6.test.ts
import { buildToday, type TodayInput } from '../useToday';
import { fixture } from '@/data/demo/fixture';
import { DEMO_NOW } from '@/lib/clock';
import { fixtureViews } from './views';
import { dueList } from '@/engine/due';
import { mergeComingUp } from '@/engine/due';
import { monthly } from '@/test-utils/cycleInputs';

const base = (): TodayInput => ({ ...fixtureViews(fixture), now: DEMO_NOW, lang: 'en', dailyCents: [], balanceSeries: [], liabilityParts: [] });

test('the demo hero counts the instalment: 412,30 becomes 309,30 and 37 a day becomes 28', () => {
  const m = buildToday({ ...base(), instalmentsCents: 10300 });
  expect(m.hero).toMatchObject({ safeCents: 30930, perDayEuros: 28 });
  expect(m.explain).toEqual({ incomeCents: 330000, fixedCents: 183000, instalmentsCents: 10300, provisionsCents: 16500, savingsCents: 25000, variableCents: 64270, freeCents: 30930, perDayCents: 2812, days: 11 });
});

test('real data takes the engine\'s terms: monthly costs only, instalments, set aside', () => {
  const m = buildToday({ ...base(), leftTerms: { fixedCents: 100000, instalmentsCents: 5000, setAsideCents: 2000 }, incomeCents: 300000, savingsCents: 0, variableSpentCents: 0 });
  expect(m.explain).toMatchObject({ fixedCents: 100000, instalmentsCents: 5000, provisionsCents: 2000, freeCents: 193000 });
});

test('Coming up: the next three payments with a date and an amount; All opens the Due list', () => {
  const due = dueList({ today: '2026-09-13', days: 60, cycleEnd: '2026-09-23', commitments: [{ ...monthly(1, 'Huur', 100000, 24), certain: true }, { ...monthly(3, 'Netflix', 1200, 6), certain: false }], paidCommitmentIds: [], instalmentSources: [], balanceNowCents: 181240, perDayCents: 1000 });
  const m = buildToday({ ...base(), comingUp: mergeComingUp(due, []) });
  expect(m.comingUp.rows.map((r) => r.title)).toEqual(['Huur', 'Netflix', 'Huur']);
  expect(m.comingUp.rows[0]).toMatchObject({ certainty: 'certain' });
  expect(m.comingUp.rows[0].amountText).toContain('1,000');
  expect(m.comingUp.allRoute).toBe('/plan/due');
});

test('nothing coming up is an empty list, and no payday has no Coming up', () => {
  expect(buildToday(base()).comingUp.rows).toEqual([]);
  expect(buildToday({ ...base(), payday: null, cycle: null, state: 'nopayday' }).comingUp.rows).toEqual([]);
});
```

- [ ] **Step 2: Run it to see it fail**

Run: `npx jest src/hooks/__tests__/todayC6.test.ts`
Expected: FAIL (`comingUp` undefined; hero still 41230).

- [ ] **Step 3: Implement**

`useToday.ts`:
- `TodayInput` gets the three optional fields above; `TodayModel.explain` gets `instalmentsCents: number`; `TodayModel` gets `comingUp`.
- In `buildToday`, replace the `safeToSpend` call and the `explain` object:
```ts
    const terms = input.leftTerms ?? { fixedCents: input.fixed.dueCents + input.fixed.paidCents, instalmentsCents: input.instalmentsCents ?? 0, setAsideCents: input.provisionsCents };
    const { safeCents, perDayCents, perDayEuros } = safeToSpend({
      incomeCents: input.incomeCents, fixedDueCents: terms.fixedCents, provisionsCents: terms.setAsideCents, savingsCents: input.savingsCents,
      instalmentsDueCents: terms.instalmentsCents, variableSpentCents, cycle,
    });
    hero = { safeCents, perDayEuros, negative: safeCents < 0 };
    explain = { incomeCents: input.incomeCents, fixedCents: terms.fixedCents, instalmentsCents: terms.instalmentsCents, provisionsCents: terms.setAsideCents, savingsCents: input.savingsCents, variableCents: variableSpentCents, freeCents: safeCents, perDayCents, days: cycle.left };
```
- Add the Coming up model (module scope):
```ts
const comingUpOf = (items: ComingUpItem[] | undefined, lang: Lang, enabled: boolean): TodayModel['comingUp'] => ({
  allRoute: COMING_UP_ALL,
  rows: enabled ? (items ?? []).map((x) => ({ id: x.id, title: trStored(x.title, lang), dateLabel: formatDay(x.date, lang), amountText: x.amountCents == null ? null : formatCents(x.amountCents, { lang }), certainty: x.certainty ?? null, route: x.route })) : [],
});
```
and in the returned model `comingUp: comingUpOf(input.comingUp, lang, !!cycle && !setup)`.
- `loadToday`: for real data, `leftTerms: q ? { fixedCents: q.fixedForLeftCents, instalmentsCents: q.instalmentsDueCents, setAsideCents: q.setAsideCents } : null`, and `comingUp: !demo && inputs && q ? mergeComingUp(dueList({ today: amsterdamDay(now), days: DUE_HORIZON_DAYS, cycleEnd: cycle!.end, commitments: inputs.commitments, paidCommitmentIds: inputs.paidCommitmentIds, instalmentSources: inputs.instalmentSources ?? [], balanceNowCents: inputs.balanceNowCents, perDayCents: q.perDayCents }), [], 3) : demo ? DEMO_COMING_UP : []`, `instalmentsCents: demo ? DEMO_INSTALMENTS_CENTS : undefined`. No extra statement: the inputs are already loaded.
- `src/data/demo/liabilities.ts`: `export const DEMO_INSTALMENTS_CENTS = 10300; // the Klarna instalment of 5 Sep (instalment 1 of 3, Zalando) inside the demo period`.
- `src/data/demo/due.ts`:
```ts
import type { ComingUpItem } from '@/engine/due';
import type { DueModel } from '@/hooks/useDue';
import type { Lang } from '@/state/session';

// The prototype's Coming up frame, verbatim: Odido 15 Sep € 27, Ziggo 20 Sep € 52, Huur 24 Sep € 1.150.
export const DEMO_COMING_UP: ComingUpItem[] = [
  { id: 'demo:odido', kind: 'payment', title: 'Odido', date: '2026-09-15', amountCents: 2700, certainty: 'likely', route: '/plan/due' },
  { id: 'demo:ziggo', kind: 'payment', title: 'Ziggo', date: '2026-09-20', amountCents: 5200, certainty: 'likely', route: '/plan/due' },
  { id: 'demo:huur', kind: 'payment', title: 'Huur', date: '2026-09-24', amountCents: 115000, certainty: 'certain', route: '/plan/due' },
];
// Task 11 fills the rows the Due frame shows; until then the demo has none.
export function demoDue(_lang: Lang): DueModel { return { rows: [], totalCents: 0, periodDueCents: 0, hasBalance: false }; }
```
`demoDue` is completed in Task 11 Step 3 (it needs the formatted strings the screen shows); here it returns the typed empty model so the file compiles.
- Literals: `src/data/demo/fixture.ts` and `src/data/demo/states.ts` carry `41230` (three places): the hero figure for the data state becomes `30930` and its per-day `2812`; in `states.ts` apply the same instalment to each state that states a free amount, keeping the negative state negative (its figure is `-8410` today; it becomes `-18710`, 8 410 + 10 300). `grep -rn "41230\|3748\|-8410" src/data/demo src/hooks/__tests__ src/screens/__tests__` lists every literal.

- [ ] **Step 4: Update the existing tests**

`useToday.test.ts` first test: `hero.safeCents` 30930; `explain` as in the new test; `m.categories`, rulers unchanged. `Today.test.tsx` model fixture `explain: { …, instalmentsCents: 0 }` keeps the screen test valid (it asserts rendering, not arithmetic). `realEmpty.test.ts`: un-skip the test Task 4 skipped and use `expect(m.explain).toMatchObject({ incomeCents: 300000, fixedCents: 100000, provisionsCents: 2000, freeCents: 198000 })`. Add `comingUp` to any hand-built `TodayModel` in screen tests (`comingUp: { rows: [], allRoute: '/plan/due' }`).

- [ ] **Step 5: Run the suites**

Run: `npx jest src/hooks/__tests__/todayC6.test.ts src/hooks/__tests__/useToday.test.ts src/hooks/__tests__/realEmpty.test.ts src/hooks/__tests__/todayOpenPurchases.test.ts src/screens/__tests__/Today.test.tsx src/hooks/__tests__/useWhatIf.test.ts src/engine/__tests__/demo.test.ts`
Expected: PASS. A failing demo test that pins `41230` is updated to `30930` (the ruling).

- [ ] **Step 6: Commit**

```bash
git add src
git commit -m "feat(plan): Today's Left to spend counts instalments; Coming up from the Due list

Co-Authored-By: Claude Sonnet 5.5 <noreply@anthropic.com>"
```

---

### Task 10: Prototype first: Due, Savings, Coming up, fixed-cost reserve, the new numbers

**Files:**
- Modify: `prototype/parts/3-scan-plan.html` (Plan frames, `s-plan-fixed*`, `s-plan-provisions`, `s-plan-goals`), `prototype/parts/4-insights-settings.html` (`s-insights-health`), `prototype/parts/2-shell.html` (Today frame), `prototype/parts/5-sheets.html` (`sh-explain*`), `prototype/parts/7-js.html` (`SCREENS`, the hero and Today data), `prototype/parts/5b-extra-sheets.html` (remove `sh-provision`), strings in `prototype/parts/10-extra-i18n.html`, `tools/design-sync/tests/routes.json`
- Generated (never by hand): `design/`, `i18n/`, `theme/`

**Interfaces:**
- Consumes: Task 0's ids (this plan: `plan-fixed`, `plan-fixed-detail`, `plan-goals`, `plan-provisions`, `insights-health`, `today`, `plan-liabilities`).
- Produces: screens `plan-due`, `plan-savings`; the Today `ComingUp` block; sheets `sh-explain-left`, `sh-explain-due`, `sh-explain-outstanding`, `sh-explain-health` (the generic `sh-explain` of C5 keeps the Money kinds); removed: `plan-provisions`, `plan-goals`, `insights-health`, `sh-provision`. Components: `Screen/PlanDue`, `Screen/PlanSavings`, `ComingUp`, `DueRow`.

- [ ] **Step 1: The Today frame**

In the Today frame (the frame C2 gave Today) add, below the hero and the "spent so far" line and above the budgets, the Coming up block:
```html
<div class="section-header"><span class="t-section">Coming up</span><a href="#" onclick="go('plan-due');return false">All</a></div>
<div class="list card" data-component="ComingUp">
  <button class="row" style="min-height:56px" onclick="go('plan-due')"><span class="t-body">Odido</span><span class="t-meta ink-2">15 Sep · Likely</span><span class="t-amount">€ 27,00</span></button>
  <button class="row" style="min-height:56px" onclick="go('plan-due')"><span class="t-body">Ziggo</span><span class="t-meta ink-2">20 Sep · Likely</span><span class="t-amount">€ 52,00</span></button>
  <button class="row" style="min-height:56px" onclick="go('plan-due')"><span class="t-body">Huur</span><span class="t-meta ink-2">24 Sep · Certain</span><span class="t-amount">€ 1.150,00</span></button>
</div>
```
Then change the hero. Run `grep -n "412,30\|37,48\|€ 37\|41230" prototype/parts/*.html` and apply the ruling in every place the prototype states Left to spend or its per-day figure for the data state: hero **€ 309,30**, **€ 28** per day (the same 11 days). The explain sheet frame lists: Income this period € 3.300,00; − Fixed costs € 1.830,00; − Instalments due € 103,00; − Savings € 250,00; − Yearly costs € 165,00; − Spent so far € 642,70; total Left to spend € 309,30; foot "Per day, 11 days" € 28,12. States that state a free amount keep their meaning with the instalment taken off (negative state: − € 187,10).

- [ ] **Step 2: Plan → Due frame**

New `s-plan-due` (`data-tab` of Plan, `data-component="Screen/PlanDue"`):
```html
<section class="screen" id="s-plan-due" data-tab="plan" data-component="Screen/PlanDue">
  <header class="screen-header"><button class="back" onclick="back()">Plan</button></header>
  <div class="t-title">Due</div>
  <button class="card" style="padding:14px 16px;text-align:left;width:100%" onclick="openSheet('sh-explain-due')">
    <div class="kv"><span>Due this period</span><span class="t-amount">€ 79,00</span></div>
    <div class="kv t-meta ink-2"><span>Left to spend</span><span class="money">€ 309,30</span></div>
  </button>
  <div class="list card" data-component="DueRow-list">
    <!-- six DueRow: title, date, certainty chip, amount, "Left after € x", short rows tint with the over status -->
  </div>
</section>
```
Each `DueRow` is `<div class="row"><div><div class="t-body">Huur</div><div class="t-meta ink-2">24 Sep</div></div><span class="chip sm">Certain</span><div style="text-align:end"><span class="t-amount">€ 1.150,00</span><div class="t-meta ink-2">Left after € 654,40</div></div></div>`. Frame rows (demo), in date order: "Cancel by" Sport (notice, 15 Sep, no amount, certain); Odido 15 Sep € 27,00 likely, left after € 1.729,16; Ziggo 20 Sep € 52,00 likely, left after € 1.536,56; Huur 24 Sep € 1.150,00 certain, left after € 274,08; Zorgverzekering 28 Sep € 142,00 certain, left after € 19,60; Klarna 5 Oct € 103,00 certain (instalment 2 of 3), short; Netflix 6 Oct € 12,00 likely, short. A short row (`chip status over`) shows "Not enough" in place of the left-after text. The figures come from the demo balance € 1.812,40 and the allowance € 28,12 a day (`left after = balance − payments so far − 28,12 × days`); Task 11 Step 3 repeats them in `demoDue`.

- [ ] **Step 3: Plan → Savings frame (goals, buffer and health in one)**

Edit the goals frame into `s-plan-savings` (`data-component="Screen/PlanSavings"`, title "Savings"): the Buffer card first (as today's `LiabilityCard`-style card in `s-plan-goals`), then the goals list (target, saved), then `section-header` "Health" with the four `HealthBlock`s of `s-insights-health` and a `link` "How is this calculated?" opening `sh-explain-health`. Remove `s-plan-goals` and `s-insights-health`; the Plan hub row "Provisions & calendar" and the Today/Insights links to health now point at `plan-savings`.

- [ ] **Step 4: Fixed costs: yearly filter, due month, reserve**

In `s-plan-fixed` add a filter chip row `All · With an end date · Yearly and quarterly` (C1 added "With an end date"; add the third). In `s-plan-fixed-detail` for a yearly cost (Waterschap) add two rows under the cadence: `Due month` (March) and `Set aside each period` (€ 20,00, with an Edit affordance, and the meta line "A twelfth of the amount unless you change it"). Replace the `s-plan-provisions` frame and `sh-provision`: delete both (their content now lives here). A yearly row in the fixed list shows its cadence meta "yearly, 12 March · € 20 set aside".

- [ ] **Step 5: The four explain frames**

Add `sh-explain-left`, `sh-explain-due`, `sh-explain-outstanding`, `sh-explain-health` to `5-sheets.html` (`data-component="Sheet/Explain"`), each built like C5's `sh-explain` (title "How is this calculated?", the period under it, `.kv` lines with a sign, sub-rows for parts at `t-meta ink-2` indented, total, foot), with the demo figures from Steps 1 to 3 (Due: Fixed costs € 79,00 with Odido, Ziggo; Instalments due € 0,00; total Due this period € 79,00; Outstanding: Klarna € 206,00 with "5 Oct € 103,00", total € 206,00; Health: Moved to savings € 250,00 "Savings rate 8 %", Buffer € 1.200,00 "0,4 months of fixed costs", Fixed costs € 1.830,00 "55 %", Discretionary € 612,00 "19 %", no total).

- [ ] **Step 6: Strings**

Check each key first (`grep -c "'<key>':" prototype/parts/10-extra-i18n.html prototype/parts/8-ar.html prototype/parts/9-i18n.html`); add only the missing ones above the anchors:

| English | Dutch | Arabic |
|---|---|---|
| Due | Te betalen | مستحق الدفع |
| Due this period | Te betalen deze periode | مستحق في هذه الفترة |
| Certain | Zeker | مؤكد |
| Likely | Waarschijnlijk | محتمل |
| Left after | Over daarna | المتبقي بعد الدفع |
| Not enough | Te weinig | غير كافٍ |
| Cancel by | Opzeggen vóór | الإلغاء قبل |
| Coming up | Binnenkort | قادم |
| Nothing due soon | Niets te betalen binnenkort | لا شيء مستحق قريبًا |
| Instalments due | Termijnen te betalen | أقساط مستحقة |
| Yearly costs | Jaarlijkse kosten | تكاليف سنوية |
| Spent so far | Tot nu toe uitgegeven | المنفق حتى الآن |
| Savings | Sparen | الادخار |
| Goals | Doelen | أهداف |
| Yearly and quarterly | Jaarlijks en per kwartaal | سنوية وربع سنوية |
| Due month | Vervalmaand | شهر الاستحقاق |
| Set aside each period | Per periode opzij | المخصص لكل فترة |
| A twelfth of the amount unless you change it | Een twaalfde van het bedrag, tenzij je het aanpast | جزء من اثني عشر من المبلغ ما لم تغيّره |
| Moved to savings | Naar sparen verplaatst | تم تحويله إلى الادخار |
| Income received | Ontvangen inkomen | الدخل المستلم |
| months of fixed costs | maanden vaste lasten | أشهر من التكاليف الثابتة |

("Left to spend", "Outstanding", "Health", "Buffer", "Fixed costs", "Income this period", "How is this calculated?", "Savings rate", "Discretionary" exist; skip.) The sentence "Left to spend after all of it" is written as two nodes (label and amount), so it needs no rule: use the label "Left to spend" and put "after all of it" away; the frame line reads `Left to spend €309,30` with the label from the dictionary. Keep Task 10 Step 2's sub-line as that two-node pair.

- [ ] **Step 7: Build, regenerate, check ids**

Run:
```bash
python prototype/build.py
node tools/design-sync/extract.mjs && node tools/design-sync/gen-theme.mjs && node tools/design-sync/gen-strings.mjs
node -e "const s=require('./i18n/en.json');for(const k of ['due','due-this-period','certain','likely','left-after','not-enough','cancel-by','coming-up','nothing-due-soon','instalments-due','yearly-costs','spent-so-far','savings','goals','yearly-and-quarterly','due-month','set-aside-each-period','moved-to-savings','income-received','months-of-fixed-costs','left-to-spend','outstanding'])console.log(k, s[k]===undefined?'MISSING':'ok')"
```
Expected: every key `ok`. A numeric-suffixed id (`due-2`) means the English collided: print the real id with `Object.keys(s).filter(k=>k.startsWith('due'))` and use it in Tasks 7, 8, 11, 12.

- [ ] **Step 8: routes.json**

Add `plan-due` (`/plan/due`) and `plan-savings` (`/plan/savings`) as `planned`; add `sh-explain-left`, `sh-explain-due`, `sh-explain-outstanding`, `sh-explain-health` (`/?sheet=sh-explain-...`) as `planned`; delete `plan-provisions`, `plan-goals`, `insights-health` (or the Money-group id C2 gave it) and `sh-provision`, their prototype markup, `SCREENS` rows, and their `design/reference/*` images. The `?sheet=sh-explain-<kind>` routes map to `{ kind }` in `app/_layout.tsx`'s visual-gate sheet opener (the same two lines C5 added for `sh-explain-left`).

- [ ] **Step 9: Check drift and commit**

Run: `node tools/design-sync/check-drift.mjs`
Expected: exit 0.

```bash
git add prototype tools/design-sync design i18n theme
git commit -m "design(plan): Due, Savings (goals, buffer, health), Coming up, yearly cost reserve, instalments in Left to spend

Co-Authored-By: Claude Sonnet 5.5 <noreply@anthropic.com>"
```

---

### Task 11: The app: Due screen and Today's Coming up

**Files:**
- Create: `src/screens/PlanDue.tsx`, `src/components/DueRow.tsx`, `src/components/ComingUp.tsx`, `app/(tabs)/plan/due.tsx`
- Modify: `src/screens/Today.tsx`, `src/data/demo/due.ts` (`demoDue`), `src/hooks/usePlan.ts` (Plan hub rows), `src/state/overlay.ts` (nothing new: `explain` is C5's)
- Test: `src/screens/__tests__/PlanDue.test.tsx`, `src/components/__tests__/ComingUp.test.tsx`

**Interfaces:**
- Consumes: `useDue`, `DueModel`, `useToday().comingUp`, `openSheet('explain', { kind })`.
- Produces: `DueRow(props: DueRowModel)`, `ComingUp({ rows, allRoute, onOpen, onAll })`, route `/plan/due`.

- [ ] **Step 1: Write the failing tests**

```tsx
// src/screens/__tests__/PlanDue.test.tsx
import { fireEvent, render } from '@testing-library/react-native';
import { PlanDue } from '../PlanDue';
import { useDue, type DueModel } from '@/hooks/useDue';
import { useSession } from '@/state/session';
import { useOverlay } from '@/state/overlay';

const push = jest.fn();
jest.mock('expo-router', () => ({ useRouter: () => ({ push, back: jest.fn() }) }));
jest.mock('@/hooks/useDue', () => ({ useDue: jest.fn() }));
const mock = useDue as unknown as jest.Mock;
const row = (o: Partial<DueModel['rows'][number]>) => ({ id: 'a', kind: 'fixed' as const, title: 'Huur', dateLabel: '24 Sep', amountText: '€ 1,150.00', certainty: 'certain' as const, certaintyLabel: 'Certain', leftAfterText: '€ 654.40', short: false, route: '/plan/fixed/1', ...o });
beforeEach(() => { useSession.setState({ lang: 'en', demo: false }); push.mockClear(); });

test('every payment with its date, certainty, amount and what is left after it; a short one says so', () => {
  mock.mockReturnValue({ data: { rows: [row({}), row({ id: 'b', title: 'Netflix', certainty: 'likely', certaintyLabel: 'Likely', leftAfterText: '-€ 12.00', short: true })], totalCents: 116200, periodDueCents: 115000, hasBalance: true } });
  const { getByText, getAllByText } = render(<PlanDue />);
  expect(getByText('Huur')).toBeTruthy();
  expect(getByText('Certain')).toBeTruthy();
  expect(getByText('Likely')).toBeTruthy();
  expect(getAllByText(/Left after/).length).toBe(1); // the short row says Not enough instead
  expect(getByText('Not enough')).toBeTruthy();
  fireEvent.press(getByText('Huur'));
  expect(push).toHaveBeenCalledWith('/plan/fixed/1');
});

test('without a balance no left-after is shown; a notice has no amount', () => {
  mock.mockReturnValue({ data: { rows: [row({ kind: 'notice', title: 'Sport', amountText: null, leftAfterText: null })], totalCents: 0, periodDueCents: 0, hasBalance: false } });
  const { queryByText, getByText } = render(<PlanDue />);
  expect(queryByText(/Left after/)).toBeNull();
  expect(getByText('Cancel by')).toBeTruthy();
});

test('the total opens its explanation; an empty list is a calm line, not a blank page', () => {
  mock.mockReturnValue({ data: { rows: [row({})], totalCents: 115000, periodDueCents: 115000, hasBalance: true } });
  const { getByText } = render(<PlanDue />);
  fireEvent.press(getByText('Due this period'));
  expect(useOverlay.getState().sheet).toMatchObject({ id: 'explain', props: { kind: 'due' } });
  mock.mockReturnValue({ data: { rows: [], totalCents: 0, periodDueCents: 0, hasBalance: true } });
  expect(render(<PlanDue />).getByText('Nothing due soon')).toBeTruthy();
});
```

```tsx
// src/components/__tests__/ComingUp.test.tsx
import { fireEvent, render } from '@testing-library/react-native';
import { ComingUp } from '../ComingUp';

const rows = [{ id: 'a', title: 'Huur', dateLabel: '24 Sep', amountText: '€ 1,150.00', certainty: 'certain' as const, route: '/plan/due' }, { id: 'b', title: 'Tandarts', dateLabel: '16 Sep', amountText: null, certainty: null, route: '/agenda' }];

test('the next items, a payment with its amount, All opens the list; nothing coming up hides the block', () => {
  const onOpen = jest.fn(), onAll = jest.fn();
  const { getByText, queryByText, rerender } = render(<ComingUp rows={rows} onOpen={onOpen} onAll={onAll} />);
  expect(getByText('Huur')).toBeTruthy();
  fireEvent.press(getByText('Tandarts'));
  expect(onOpen).toHaveBeenCalledWith('/agenda');
  fireEvent.press(getByText('All'));
  expect(onAll).toHaveBeenCalled();
  rerender(<ComingUp rows={[]} onOpen={onOpen} onAll={onAll} />);
  expect(queryByText('Coming up')).toBeNull();
});
```

- [ ] **Step 2: Run them to see them fail**

Run: `npx jest src/screens/__tests__/PlanDue.test.tsx src/components/__tests__/ComingUp.test.tsx`
Expected: FAIL (modules missing).

- [ ] **Step 3: Implement**

`DueRow` (frame `DueRow`): a `Press` row, `minHeight: 64`, title (`Txt weight 500`, `storeName`-isolated in Arabic by `trStored` already), the date as a meta `Txt` and, for a notice, a separate meta `Txt` before it with `t('cancel-by')` alone ("Cancel by", then the date: two nodes, no composed sentence), a plain `Chip sm` with the certainty word (status colours mean budget status only, so never `fine`), amount `LtrText amount` (absent for a notice), and under it `Txt meta ink-2` `${t('left-after')} ${leftAfterText}` when present; when `short` the left-after line is replaced by a `Chip status="over" sm` with `t('not-enough')`. `PlanDue`:

```tsx
export function PlanDue() {
  const router = useRouter();
  const lang = useSession((s) => s.lang);
  const openSheet = useOverlay((s) => s.openSheet);
  const { data } = useDue();
  const { color, space } = useTheme();
  if (!data) return null;
  return (
    <View testID="screen-plan-due" style={{ flex: 1, backgroundColor: color.paper }}>
      <ScreenHeader back={{ label: t('plan', lang), onPress: () => goBack(router) }} />
      <ScrollView contentContainerStyle={{ paddingHorizontal: space.screen, paddingBottom: 24 }}>
        <Txt style="title" textStyle={{ marginTop: 4 }}>{t('due', lang)}</Txt>
        <Press onPress={() => openSheet('explain', { kind: 'due' })} style={{ width: '100%' }}>
          <Card padded={false} style={{ padding: 16, marginTop: 12 }}>
            <KvRow k={t('due-this-period', lang)} v={<MoneyText cents={data.periodDueCents} size="m" color={color.ink} />} />
          </Card>
        </Press>
        {data.rows.length === 0 ? <Txt style="meta" color={color['ink-2']} textStyle={{ marginTop: 16 }}>{t('nothing-due-soon', lang)}</Txt> : (
          <List card>{data.rows.map((r) => <DueRow key={r.id} {...r} onPress={() => router.push(r.route as never)} />)}</List>
        )}
      </ScrollView>
    </View>
  );
}
```
(`goBack` is C0's helper from `src/navigation`; import as other pushed screens do. `DueRow` takes `onPress`.) `ComingUp({ rows, onOpen, onAll })` renders `SectionHeader title={t('coming-up')} link={{ label: t('all'), onPress: onAll }}` and a `List card` of `ListRow`-style rows (title, `${dateLabel}` plus the certainty word when present, amount at the end), returning `null` for no rows. `Today.tsx`: render `<ComingUp rows={model.comingUp.rows} onOpen={(r) => router.push(r as never)} onAll={() => router.push(model.comingUp.allRoute as never)} />` below the hero block and above the budgets, not in the setup or no-payday states (the model already empties it there). The Today hero's `onPress` opens `openSheet('explain', { kind: 'left' })` (C5 did). Route file `app/(tabs)/plan/due.tsx`: `import { PlanDue } from '@/screens/PlanDue'; export default function Screen() { return <PlanDue />; }`. `usePlan.ts`'s hub rows: remove the `provisions` row, add `{ key: 'due', label: t('due', i.lang), icon: 'calendar', route: '/plan/due', value: <the next payment's date and amount, or ''> }` (value from `useDue` is not available in the hub builder; use the hub's existing `counts`-style input: add `nextDue: { title, dateLabel, amountText } | null` to `buildPlanHub`'s input, filled in `usePlan`'s query from `loadDue(db, now, 14)`'s first fixed or instalment item), and rename the goals row to `savings` with route `/plan/savings`. Update `src/hooks/__tests__/plan.test.ts`'s expected row keys accordingly (read its current expectations first).
Finish `demoDue(lang)` with the Task 10 Step 2 rows: seven `DueRowModel`s built by the same `buildDue` from hand-written `DueItem`s whose `leftAfterCents` are the demo values (Sport notice null, Odido 172916, Ziggo 153656, Huur 27408, Zorgverzekering 1960, Klarna −28024, Netflix −32036; the last two are short), `periodDueCents: 7900`, `totalCents: 148600`, `hasBalance: true`.

- [ ] **Step 4: Run the suites**

Run: `npx jest src/screens/__tests__/PlanDue.test.tsx src/components/__tests__/ComingUp.test.tsx src/screens/__tests__/Today.test.tsx src/screens/__tests__/Plan.test.tsx src/hooks/__tests__/plan.test.ts`
Expected: PASS.

- [ ] **Step 5: routes.json and commit**

Set `plan-due`, `sh-explain-left`, `sh-explain-due`, `sh-explain-outstanding`, `sh-explain-health` to `done` (the sheets work through the C5 host); `plan-savings` stays `planned` until Task 12.

```bash
git add src app tools/design-sync/tests/routes.json
git commit -m "feat(plan): the Due screen and Today's Coming up

Co-Authored-By: Claude Sonnet 5.5 <noreply@anthropic.com>"
```

---

### Task 12: The app: Savings (goals, buffer, health), fixed-cost reserve, removals and redirects

**Files:**
- Create: `src/screens/PlanSavings.tsx`, `app/(tabs)/plan/savings.tsx`
- Modify: `src/screens/PlanFixed.tsx`, `src/screens/PlanFixedDetail.tsx`, `src/hooks/useFixed.ts`, `src/hooks/useFixedDetail.ts`, `src/components/sheets/CandidateEdit.tsx` (the fixed-cost edit sheet; C1 may have renamed it), `src/screens/Plan.tsx`, `app/(tabs)/plan/goals.tsx`, `app/(tabs)/plan/provisions.tsx`, the health route, `src/navigation/features.ts`, `src/state/overlay.ts` (drop `'provision'`), `src/components/sheets/index.ts`
- Delete: `src/screens/PlanGoals.tsx` (content moves), `src/screens/PlanProvisions.tsx`, `src/screens/InsightsHealth.tsx`, `src/components/sheets/ProvisionEdit.tsx`, `src/hooks/useProvisions.ts`, their tests
- Test: `src/screens/__tests__/PlanSavings.test.tsx`, `src/screens/__tests__/PlanFixedC6.test.tsx`

**Interfaces:**
- Consumes: `useGoals`, `useHealth`, `useFixed`, `useFixedDetail`, `saveCommitment` with `reserveCents`, `openSheet('explain', { kind: 'health' })`.
- Produces: route `/plan/savings`; `/plan/fixed?filter=yearly`; the redirects of the ruling.

- [ ] **Step 1: Write the failing tests**

```tsx
// src/screens/__tests__/PlanSavings.test.tsx
import { fireEvent, render } from '@testing-library/react-native';
import { PlanSavings } from '../PlanSavings';
import { useGoals } from '@/hooks/useGoals';
import { useHealth } from '@/hooks/useHealth';
import { useSession } from '@/state/session';
import { useOverlay } from '@/state/overlay';

jest.mock('expo-router', () => ({ useRouter: () => ({ push: jest.fn(), back: jest.fn() }) }));
jest.mock('@/hooks/useGoals', () => ({ useGoals: jest.fn() }));
jest.mock('@/hooks/useHealth', () => ({ useHealth: jest.fn() }));
beforeEach(() => useSession.setState({ lang: 'en', demo: false }));

const goals = { buffer: { label: 'Buffer', valueText: '€ 1,200', meta: 'of € 3,000 · 40 %', pct: 40, note: '€ 250 per month, on track', edit: undefined }, afterBuffer: [{ id: 2, label: 'New laptop', sub: '€ 1,400', valueCents: 0 }] };
const health = [{ value: '8 %', label: 'Savings rate', meaning: 'share of income that went to savings', tone: 'up', glyph: 'up', series: [2, 8], colorKey: 'inkomen' }];

test('the buffer first, the goals, then health, all on one Savings screen', () => {
  (useGoals as jest.Mock).mockReturnValue({ data: goals });
  (useHealth as jest.Mock).mockReturnValue({ data: health });
  const { getByText, getAllByText } = render(<PlanSavings />);
  expect(getAllByText('Savings').length).toBeGreaterThan(0);
  expect(getByText('Buffer')).toBeTruthy();
  expect(getByText('New laptop')).toBeTruthy();
  expect(getByText('Health')).toBeTruthy();
  expect(getByText('Savings rate')).toBeTruthy();
  fireEvent.press(getByText('How is this calculated?'));
  expect(useOverlay.getState().sheet).toMatchObject({ id: 'explain', props: { kind: 'health' } });
});

test('no closed period yet: no health section, the rest still shows', () => {
  (useGoals as jest.Mock).mockReturnValue({ data: goals });
  (useHealth as jest.Mock).mockReturnValue({ data: [] });
  const { queryByText, getByText } = render(<PlanSavings />);
  expect(queryByText('Health')).toBeNull();
  expect(getByText('Buffer')).toBeTruthy();
});
```

```tsx
// src/screens/__tests__/PlanFixedC6.test.tsx
import { fireEvent, render } from '@testing-library/react-native';
import { PlanFixed } from '../PlanFixed';
import { useFixed } from '@/hooks/useFixed';
import { useSession } from '@/state/session';

jest.mock('expo-router', () => ({ useRouter: () => ({ push: jest.fn(), back: jest.fn() }), useLocalSearchParams: () => ({}) }));
jest.mock('@/hooks/useFixed', () => ({ useFixed: jest.fn() }));
beforeEach(() => useSession.setState({ lang: 'en', demo: false }));

test('a Yearly and quarterly filter shows only the costs that are not monthly, with their due month and set-aside', () => {
  (useFixed as jest.Mock).mockReturnValue({ data: { rows: [
    { id: 1, label: 'Huur', cadence: 'monthly', cadenceLabel: 'monthly, 24th', amountText: '€ 1,150.00', categoryKey: 'wonen', paid: true },
    { id: 2, label: 'Waterschap', cadence: 'yearly', cadenceLabel: 'yearly, 12 March · € 20.00 set aside', amountText: '€ 240.00', categoryKey: 'wonen', paid: false },
  ], summary: {}, groups: [] } });
  const { getByText, queryByText } = render(<PlanFixed />);
  fireEvent.press(getByText('Yearly and quarterly'));
  expect(queryByText('Huur')).toBeNull();
  expect(getByText('Waterschap')).toBeTruthy();
  expect(getByText(/set aside/)).toBeTruthy();
});
```
(Both tests mirror the models' real shapes: before writing the second, read `FixedModel` in `src/hooks/useFixed.ts` and make the mock objects match it, keeping the assertions. The PlanFixed screen already takes its rows from the hook; the filter is local state.)

- [ ] **Step 2: Run them to see them fail**

Run: `npx jest src/screens/__tests__/PlanSavings.test.tsx src/screens/__tests__/PlanFixedC6.test.tsx`
Expected: FAIL.

- [ ] **Step 3: Implement the Savings screen**

`PlanSavings.tsx` is `PlanGoals` plus the Health section: keep `PlanGoals`' body (the Buffer card with its `StatusCard`/progress, `afterBuffer` rows, the standing-order card and the shared-with note, each exactly as there, because their frames are unchanged), set the title to `t('savings')`, and after the goals list add:

```tsx
{health && health.length > 0 && (
  <>
    <SectionHeader title={t('health', lang)} link={{ label: t('how-is-this-calculated', lang), onPress: () => openSheet('explain', { kind: 'health' }) }} />
    {health.map((c) => (
      <HealthBlock key={c.label} value={c.value} glyph={c.glyph} tone={c.tone} title={c.label} meaning={c.meaning} points={c.series} color={categoryColor(c.colorKey)} />
    ))}
  </>
)}
```
with `const { data: health } = useHealth();` and `const openSheet = useOverlay((s) => s.openSheet);`. Move `PlanGoals.test.tsx`'s cases into `PlanSavings.test.tsx` (same assertions, the new import) and delete `PlanGoals.tsx` and its test.

- [ ] **Step 4: Fixed costs**

`useFixed.ts`: each row model gains `cadence: 'monthly' | 'quarterly' | 'yearly'` and, for a non-monthly row, `cadenceLabel` composed as "yearly, 12 March" plus the set-aside via the existing composer `setAsideMonthly(formatCents(reserveOf(row)))` (it exists: "€ 20 per month set aside"; reuse it as the second node, not a new sentence). `PlanFixed.tsx`: the filter chip row (`All`, C1's `With an end date`, `Yearly and quarterly`) is local `useState<'all' | 'end' | 'yearly'>`; read the initial value from `useLocalSearchParams<{ filter?: string }>()` (`filter=yearly` from the redirect and the Explain link). `PlanFixedDetail.tsx` / `useFixedDetail.ts`: for a non-monthly row add two `KvRow`s, `t('due-month')` (the month name via `formatMonth` in `src/lib/dates.ts`) and `t('set-aside-each-period')` with `MoneyText`, whose `onPress` opens the fixed cost's edit sheet. The edit sheet gets one more field for non-monthly cadences, "Set aside each period" (`AmountInput`, empty = derived; the helper line `t('a-twelfth-of-the-amount-unless-you-change-it')`), saved through `saveCommitment({ …, reserveCents })` (`null` when empty). Test in the existing `PlanFixedDetail.test.tsx` style: a yearly row shows the two rows; saving an amount calls `saveCommitment` with `reserveCents: 2500` (spy via the repo mock the file already uses).

- [ ] **Step 5: Removals and redirects**

```tsx
// app/(tabs)/plan/goals.tsx
import { Redirect } from 'expo-router';
export default function Screen() { return <Redirect href="/plan/savings" />; }
// app/(tabs)/plan/provisions.tsx
import { Redirect } from 'expo-router';
export default function Screen() { return <Redirect href="/plan/fixed?filter=yearly" />; }
```
and the health route (`app/(tabs)/insights/health.tsx`, or its Money-group path from Task 0) the same with `/plan/savings`. Delete `PlanProvisions.tsx`, `InsightsHealth.tsx`, `ProvisionEdit.tsx`, `useProvisions.ts` and their tests; remove `'provision'` from `SheetId`/`SHEET_IDS` in `overlay.ts` and from `sheets/index.ts`; remove the `provisions` feature and `qk.provisions` (its `QUERY_READS` row) once `grep -rn "qk.provisions\|useProvisions" src app` is empty; the files `src/data/repos/provisions.ts` keeps `listCalendarEvents` (the month strip's remaining events and `get_calendar`) and drops `listProvisions` if nothing reads it (`grep -rn "listProvisions" src`). Then `grep -rn "provision" src app --include=*.ts --include=*.tsx | grep -v "schema.ts\|migrations\|reset.ts\|data/demo\|provisionsCents\|provisionsMonthlyCents\|calendar.ts\|clarityC6"` must show only comments; remove any user-visible `t('provisions')` use (the dictionary entries stay until the prototype drops them: `grep -c "'Provisions" prototype/parts/*.html` and delete the now-unused keys in the same prototype pass if the drift check allows).

- [ ] **Step 6: Run the suites**

Run: `npx jest src/screens src/hooks src/components src/navigation src/data`
Expected: PASS. Fix imports of deleted files; update `src/navigation/__tests__` route lists if they enumerate the removed routes.

- [ ] **Step 7: routes.json and commit**

Set `plan-savings` to `done`.

```bash
git add src app tools/design-sync/tests/routes.json
git commit -m "feat(plan): Savings (goals, buffer, health), yearly costs on the fixed cost; provisions screens removed with redirects

Co-Authored-By: Claude Sonnet 5.5 <noreply@anthropic.com>"
```

---

### Task 13: Visual references, back-nav and drift

**Files:**
- Modify: `tools/design-sync/tests/back-nav.spec.ts`, `design/reference/**` (generated by the capture, committed)

- [ ] **Step 1: Extend the back-nav spec**

Add `/plan/due` and `/plan/savings` ("opens from Plan and Back returns to Plan"; `/plan/due` also "from Today's All and Back returns to Today"), and the three redirects: `/plan/goals` lands on `/plan/savings`, `/plan/provisions` lands on `/plan/fixed?filter=yearly`, the health route lands on `/plan/savings`.

- [ ] **Step 2: Capture the references on a static export (en, nl, ar)**

Run in one terminal `npm run visual:static`; in another:
```bash
KOMPAS_APP_URL=http://localhost:8090 npx playwright test -c tools/design-sync/playwright.config.ts --update-snapshots -g "today|plan-due|plan-savings|plan-fixed|sh-explain|plan$"
KOMPAS_APP_URL=http://localhost:8090 npx playwright test -c tools/design-sync/playwright.config.ts -g "today|plan-due|plan-savings|plan-fixed|sh-explain|back-nav"
```
Expected: the second run passes with no pixel difference. Review the regenerated Today images: the hero reads € 309,30 and € 28 a day in every state that shows a figure, Coming up shows three rows, nothing overlaps in Arabic.

- [ ] **Step 3: Drift**

Run: `node tools/design-sync/check-drift.mjs`
Expected: exit 0.

- [ ] **Step 4: Commit**

```bash
git add tools/design-sync design/reference
git commit -m "test(plan): visual references for Today, Due, Savings and the Explain sheets; back-nav for the new routes

Co-Authored-By: Claude Sonnet 5.5 <noreply@anthropic.com>"
```

---

### Task 14: Gates

- [ ] **Step 1:** `npx tsc --noEmit` — Expected: no errors.
- [ ] **Step 2:** `node tools/design-sync/check-drift.mjs` and the routes check — Expected: exit 0; every routes.json entry is `done`.
- [ ] **Step 3:** `npx jest --clearCache && npm test -- --ci` — Expected: all suites pass, perf suites included.
- [ ] **Step 4:** the visual suite on a static export, whole suite — Expected: all references pass in en, nl and ar.
- [ ] **Step 5:** `npx drizzle-kit generate --name verify_noop` — Expected: no new file.
- [ ] **Step 6: Emulator pass on `kompas-p8`.** Install a debug build over a copy of a real phone's data (a backup restored in) and check: the migration ran once and Left to spend on Today equals Money's In − Out arithmetic plus the explain sheet's lines (open the sheet: every line has parts and its link opens the right screen); the yearly costs that were potjes show under Fixed costs → Yearly and quarterly with a due month and their reserve; a pay-later instalment due this period is in the Instalments line and Left to spend dropped by it; the Due list shows certain and likely rows in date order, a contract with an end date stops appearing after it, and "Left after" falls with each payment and shows "Not enough" where it would go below 0; with no bank balance the left-after text is absent; Today's Coming up shows the next three and All opens the Due list; Savings shows the Buffer, the goals and Health, and its "How is this calculated?" opens the Health sheet; the old goals and provisions links (from a pinned notification route or a deep link) land on the new screens; in Arabic everything mirrors and amounts keep their order. Note any tap that takes more than 100 ms to show.
- [ ] **Step 7:** commit any fix the gates forced with its test, then hand the branch back.

---

## Self-review (run while writing)
- **Spec coverage:** left to spend including instalments due (Tasks 1, 2, 4, 9); the Due list marked certain or likely, contract end dates respected, "left after each" (Tasks 6, 7, 11); migration of provisions and calendar events into fixed costs with a quarterly or yearly cadence and a due month (Tasks 3, 5, 12); goals and buffer as Savings (Task 12, no data change: the buffer is the goal flagged `is_buffer`); health under Savings (Task 12, Explain `health` in Task 8); Today's Coming up (Tasks 6, 9, 11); the shared Explain sheet used for Left to spend, Due totals, Outstanding and Health (Task 8; the component is C5's).
- **Placeholders:** none; the places that depend on C1's column names are enumerated in Task 0 Step 2 with the one substitution point each.
- **Type consistency:** `CommitmentRow` (`startDate`, `endDate`, `noticeDays`, `reserveCents`, `certain`), `InstalmentSource`, `DueInstalment`, `DueItem`, `DueInput`, `ComingUpItem`, `CycleQuantities` (`fixedForLeftCents`, `reserveCents`, `setAsideCents`, `instalmentsDueCents`, `instalments`), `DueModel`/`DueRowModel` and `TodayModel.explain.instalmentsCents` are defined once and used with the same names in Tasks 1 to 12.
- **Review Focus:** items 1 to 7 map to tests in Tasks 1 (contract ends, once-not-twice), 2 (instalment edge cases), 3 (restore and idempotence), 4 (shared reserve), 6 (paid and today), 7 and 8 (no balance, no payday, negative).
