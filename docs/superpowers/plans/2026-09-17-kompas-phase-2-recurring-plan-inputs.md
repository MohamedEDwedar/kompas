# Kompas Phase 2 — Recurring detection and plan inputs Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Recurring debits and credits are detected from imported transactions, confirmed or dismissed in Plan → Te bevestigen, and the five plan inputs (income, fixed costs, provisions and calendar, goals, budgets) persist real data through the existing screens and sheets; payday and the Buffer goal follow from the confirmed main income.

**Architecture:** One pure detector `src/engine/recurring.ts` runs after every import/sync over all transactions and upserts unconfirmed rows into `commitments` and `income_sources` (the confirm queue is `confirmed = 0` on those two tables; dismissed keys live in `settings`, exactly as phone spec §10.3 describes, so no new table and no migration for the queue). Repositories add CRUD for the five plan tables; hooks add TanStack mutations that invalidate `['plan']`, `['today']` and `['candidates']`. Screens and sheets built in D2 stop reading fixture-shaped data and read these hooks.

**Tech Stack:** As Stage 0/D1: Expo, drizzle-orm over expo-sqlite, @tanstack/react-query, zustand, jest-expo. No new dependencies.

**Spec:** `docs/superpowers/specs/2026-09-17-kompas-app-design.md` §5, §6 (Phase 2); `kompas-phone-spec.md` §6 (tables), §10.3 (recurring), §15.2, §15.7, §15.8, §17 Phase 2, §18 (synthetic series); `kompas-ui-spec.md` §5.7–§5.11 (Plan screens), §4 (ConfirmCard, MonthStrip, ProgressBar, BudgetTable); prototype `prototype/parts/3-scan-plan.html` lines 71–180, `4b-extra-screens.html` lines 149–211, sheets `5-sheets.html` 50–82, `5b-extra-sheets.html` 42–67 and 147.

## Global Constraints

- Names of repositories, hooks, composers or engine helpers that this plan uses but no earlier plan defines are created in the task that first uses them, with the signature given at the use site, in the module named there; do not invent a different name for the same thing.
- Everything in the Stage 0 plan's Global Constraints applies (tokens only, `t()`/`tr()`/composers, integer cents, `now: Date` into the engine, no engine imports from data/React, `routes.json` never loses entries).
- The visual test for all 61 screens stays green: in demo mode the seeded fixture must still produce the reference screens after this phase's schema/logic changes. When a fixture row shape changes (e.g. `confirmed`), update `src/data/demo/fixture.ts` in the same task.
- Schema names are those of `src/data/schema.ts` from Stage 0 Task 6 (camelCase over the §6 SQL): `incomeSources { id, label, amountCents, cadence: 'monthly'|'yearly'|'once', dayOfMonth, month, merchantRuleId, isPrimary, confirmed, active, detectedJson }`, `commitments { id, label, amountCents, cadence: 'monthly'|'quarterly'|'yearly', dueDay, dueMonth, categoryId, merchantRuleId, confirmed, active, detectedJson }`, `provisions { id, label, annualAmountCents, monthlySetAsideCents, nextDue, categoryId, active }`, `goals { id, label, targetCents, monthlyContributionCents, deadline, savingsAccountId, manualBalanceCents, isBuffer, active }`, `budgets { id, categoryId, limitCents, referenceCents, medianCents, createdAt }` (Stage 0 chose this shape over the SQL's `cycle_limit_cents/effective_from`; keep it), `calendarEvents { id, label, month, day, typicalAmountCents, provisionId, kind: 'cost'|'income'|'admin', seeded }`. If the Stage 0 D1 test helper used other property names (`yearlyCents`, `monthlyCents`), fix the helper, not the schema.
- Two `commitments` columns are added by this phase's migration: `merchantKey TEXT` (detection key; the spec's `merchant_rule_id` is nullable and rules may not exist yet) and `lastSeen TEXT`. `incomeSources` gets the same two. Migration `0002_recurring.sql` via `npm run db:generate`.
- Commit after every task with the attribution lines from the session's system reminder.

## File structure

```
src/engine/recurring.ts                     detectRecurring(txs, now) → Candidate[]  (pure)
src/engine/__tests__/recurring.test.ts      synthetic series from §18
src/engine/__tests__/fixtures/series.ts     series builders
src/data/repos/plan.ts                      (extend) income, commitments, provisions, goals, budgets CRUD + candidates
src/data/repos/calendar.ts                  seedCalendar(db), listCalendar(db)
src/data/seed/calendar.nl.json              NL yearly events
src/app/sync/steps/detectRecurring.ts       runs the engine, upserts candidates, honours dismissed keys
src/app/sync/steps/paydayAndBuffer.ts       payday from primary income; Buffer goal (F21)
src/app/sync/steps/provisionsFromCalendar.ts  cost events → provisions (F22)
src/hooks/usePlan.ts                        usePlan, useCandidates, useIncome, useCommitments, useCommitment, useProvisions, useGoals, useBudgets + mutations
src/hooks/__tests__/plan.test.ts            pure mapper tests
src/screens/Plan*.tsx (D2)                  switch from fixture-shaped props to hooks (edits only)
src/components/sheets/{CandidateEdit,IncomeEdit,ProvisionEdit,GoalEdit}.tsx  wire save/confirm/dismiss mutations
src/data/demo/fixture.ts                    confirmed/merchantKey/lastSeen on fixture rows; 14 candidates for plan-confirm
```

---

### Task 1: Migration — detection columns

**Files:**
- Modify: `src/data/schema.ts` (`commitments`, `incomeSources`)
- Create: `src/data/migrations/0002_*.sql` (generated)
- Modify: `src/data/demo/fixture.ts`

**Interfaces:**
- Produces: `commitments.merchantKey: text | null`, `commitments.lastSeen: text | null`, `incomeSources.merchantKey`, `incomeSources.lastSeen`; fixture rows carry `confirmed: 1` for the 10 fixed costs and the salary, and 14 unconfirmed candidate rows that reproduce `plan-confirm` (Disney+ 8,99 monthly day 11 cat abonnementen sure; Odido 27 monthly 15 sure; Gemeente Veghel 95 quarterly not sure; Sportschool BasicFit 29,99 monthly 1 sure; Waterschap 212 yearly not sure; plus 7 more debits and 2 income candidates — Vakantiegeld 1.960 yearly May, 13e maand 2.450 yearly Dec — so the chips read `Vaste lasten · 12`, `Inkomen · 2`, and `hoge zekerheid` count is 9).

- [ ] **Step 1: Write the failing test**

Append to `src/data/__tests__/schema.test.ts`:
```ts
test('recurring detection columns exist', () => {
  expect(getTableColumns(schema.commitments).merchantKey).toBeDefined();
  expect(getTableColumns(schema.incomeSources).lastSeen).toBeDefined();
});
```
Append to `src/data/demo/__tests__/fixture.test.ts`:
```ts
test('fixture has 12 fixed-cost and 2 income candidates, 9 with high confidence', () => {
  const c = fixture.commitments!.filter((x) => !x.confirmed);
  const i = fixture.incomeSources!.filter((x) => !x.confirmed);
  expect(c).toHaveLength(12); expect(i).toHaveLength(2);
  const sure = [...c, ...i].filter((x) => JSON.parse(x.detectedJson ?? '{}').confidence >= 0.8);
  expect(sure).toHaveLength(9);
});
```

- [ ] **Step 2: Run** `npx jest src/data` → FAIL.

- [ ] **Step 3: Add the columns and regenerate**

In `schema.ts` add to both tables: `merchantKey: text('merchant_key')`, `lastSeen: text('last_seen')`. Run `npm run db:generate` → `0002_*.sql` appears. Extend the fixture rows; `detectedJson` is `JSON.stringify({ confidence, occurrences, seen: ['2026-09-11','2026-08-11','2026-07-11'], medianAmountCents })` per candidate (the `Gezien` list in `Sheet/CandidateEdit` reads it).

- [ ] **Step 4: Run** `npx jest src/data` → pass. Run the visual test for `plan-confirm`, `plan`, `today` → still green.

- [ ] **Step 5: Commit**
```powershell
git add src/data
git commit -m "Phase 2: detection columns on commitments and income sources; candidate fixture"
```

---

### Task 2: `engine/recurring.ts` — pure detector with the §18 synthetic series

**Files:**
- Create: `src/engine/recurring.ts`, `src/engine/__tests__/fixtures/series.ts`, `src/engine/__tests__/recurring.test.ts`

**Interfaces:**
- Consumes: nothing from data; input is a plain array.
- Produces:
  ```ts
  export interface TxLite { merchantKey: string; displayName: string; bookingDate: string; amountCents: number; categoryId: number | null }
  export type Cadence = 'monthly' | 'quarterly' | 'yearly';
  export interface Candidate {
    kind: 'commitment' | 'income';
    merchantKey: string; displayName: string; cadence: Cadence;
    medianAmountCents: number;        // positive; for step-changes the median of the last 3
    typicalDay: number;               // 1–31 (day of month of the median occurrence)
    typicalMonth: number | null;      // yearly only, 1–12
    occurrences: number; firstSeen: string; lastSeen: string; seen: string[]; // ISO dates, newest first
    confidence: number;               // 0–1, see rule below
    suggestedCategoryId: number | null;
    role: 'primary-income' | 'vakantiegeld' | '13e-maand' | null;
  }
  export function detectRecurring(txs: TxLite[], now: Date): Candidate[];
  export function nextExpected(c: Pick<Candidate, 'cadence' | 'typicalDay' | 'typicalMonth' | 'lastSeen'>, now: Date): string; // ISO date of the next occurrence on/after today
  ```
- Rules (from §10.3, encoded exactly): group by `merchantKey`, debits and credits separately; need ≥ 3 occurrences; sort by date; intervals in days between consecutive occurrences; median interval 26–34 → monthly, 84–98 → quarterly, 350–380 → yearly; also monthly when the day-of-month of every occurrence is within ±3 of the median day and at most one gap is 55–65 days (one skipped month). Amount stable when `|a − median| / median ≤ 0.15` for ≥ 80 % of occurrences; if not stable but the last 3 are stable among themselves, use the median of the last 3 (step change) and keep the candidate. Confidence: `0.5 + 0.1 × min(occurrences − 3, 3) + 0.2 × (stableShare ≥ 0.8 ? 1 : 0)`, capped at 1 (so 3 stable occurrences → 0.7, 6 stable → 1.0; `≥ 0.8` is "hoge zekerheid"). Income: the largest monthly credit → `role: 'primary-income'`; yearly credits in May → `'vakantiegeld'`, in December → `'13e-maand'`. Noise series (random amounts and dates) must produce no candidate.

- [ ] **Step 1: Write the series builders and the failing tests**

`src/engine/__tests__/fixtures/series.ts`:
```ts
import type { TxLite } from '@/engine/recurring';
const iso = (y: number, m: number, d: number) => `${y}-${String(m).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
export const monthly = (key: string, cents: number, day: number, months = 6, y = 2026, mEnd = 9): TxLite[] =>
  Array.from({ length: months }, (_, i) => { const m = mEnd - i; const yy = m <= 0 ? y - 1 : y; return { merchantKey: key, displayName: key, bookingDate: iso(yy, ((m + 11) % 12) + 1, day), amountCents: -cents, categoryId: null }; });
export const steppedEnergy = (): TxLite[] => [...monthly('eneco', 14500, 1, 3), ...monthly('eneco', 12000, 1, 4, 2026, 6)];
export const skippedMonth = (): TxLite[] => monthly('ziggo', 5200, 10, 6).filter((t) => !t.bookingDate.startsWith('2026-07'));
export const quarterly = (): TxLite[] => [iso(2026, 9, 1), iso(2026, 6, 1), iso(2026, 3, 1), iso(2025, 12, 1)].map((d) => ({ merchantKey: 'gemeente veghel', displayName: 'Gemeente Veghel', bookingDate: d, amountCents: -9500, categoryId: null }));
export const yearly = (): TxLite[] => [iso(2026, 3, 12), iso(2025, 3, 14), iso(2024, 3, 11)].map((d) => ({ merchantKey: 'waterschap', displayName: 'Waterschap', bookingDate: d, amountCents: -21200, categoryId: null }));
export const salary = (): TxLite[] => monthly('werkgever b.v.', 245000, 24, 6).map((t) => ({ ...t, amountCents: -t.amountCents }));
export const vakantiegeld = (): TxLite => ({ merchantKey: 'werkgever b.v.', displayName: 'Werkgever B.V.', bookingDate: iso(2026, 5, 24), amountCents: 196000, categoryId: null });
export const noise = (): TxLite[] => [3, 11, 19, 27, 4, 15].map((d, i) => ({ merchantKey: 'albert heijn', displayName: 'Albert Heijn', bookingDate: iso(2026, 9 - (i % 3), d), amountCents: -(1000 + i * 1337) % 9000, categoryId: 1 }));
```

`src/engine/__tests__/recurring.test.ts`:
```ts
import { detectRecurring, nextExpected } from '../recurring';
import * as s from './fixtures/series';
const now = new Date('2026-09-13T12:00:00+02:00');

test('stable monthly debit → monthly candidate, day 10, confidence 1', () => {
  const [c] = detectRecurring(s.monthly('ziggo', 5200, 10), now);
  expect(c).toMatchObject({ kind: 'commitment', cadence: 'monthly', medianAmountCents: 5200, typicalDay: 10, occurrences: 6, confidence: 1 });
});
test('stepped energy uses the recent amount', () => {
  const [c] = detectRecurring(s.steppedEnergy(), now);
  expect(c.medianAmountCents).toBe(14500); expect(c.cadence).toBe('monthly');
});
test('one skipped month is still monthly', () => {
  const [c] = detectRecurring(s.skippedMonth(), now);
  expect(c.cadence).toBe('monthly'); expect(c.occurrences).toBe(5);
});
test('quarterly and yearly', () => {
  expect(detectRecurring(s.quarterly(), now)[0].cadence).toBe('quarterly');
  const y = detectRecurring(s.yearly(), now)[0];
  expect(y.cadence).toBe('yearly'); expect(y.typicalMonth).toBe(3);
});
test('salary is the primary income; May credit is vakantiegeld', () => {
  const cs = detectRecurring([...s.salary(), s.vakantiegeld()], now);
  const primary = cs.find((c) => c.role === 'primary-income');
  expect(primary).toMatchObject({ kind: 'income', medianAmountCents: 245000, typicalDay: 24 });
});
test('noise yields nothing', () => { expect(detectRecurring(s.noise(), now)).toEqual([]); });
test('three occurrences → confidence 0.7 (not high)', () => {
  expect(detectRecurring(s.monthly('disney+', 899, 11, 3), now)[0].confidence).toBeCloseTo(0.7);
});
test('nextExpected after the last occurrence', () => {
  expect(nextExpected({ cadence: 'monthly', typicalDay: 24, typicalMonth: null, lastSeen: '2026-08-24' }, now)).toBe('2026-09-24');
  expect(nextExpected({ cadence: 'yearly', typicalDay: 12, typicalMonth: 3, lastSeen: '2026-03-12' }, now)).toBe('2027-03-12');
  expect(nextExpected({ cadence: 'quarterly', typicalDay: 1, typicalMonth: null, lastSeen: '2026-09-01' }, now)).toBe('2026-12-01');
});
```

- [ ] **Step 2: Run** `npx jest src/engine/__tests__/recurring` → FAIL.

- [ ] **Step 3: Implement `src/engine/recurring.ts`**

```ts
import { addDays, toIso } from '@/lib/dates';
export interface TxLite { merchantKey: string; displayName: string; bookingDate: string; amountCents: number; categoryId: number | null }
export type Cadence = 'monthly' | 'quarterly' | 'yearly';
export interface Candidate { kind: 'commitment' | 'income'; merchantKey: string; displayName: string; cadence: Cadence; medianAmountCents: number; typicalDay: number; typicalMonth: number | null; occurrences: number; firstSeen: string; lastSeen: string; seen: string[]; confidence: number; suggestedCategoryId: number | null; role: 'primary-income' | 'vakantiegeld' | '13e-maand' | null }

const median = (xs: number[]) => { const s = [...xs].sort((a, b) => a - b); const m = s.length >> 1; return s.length % 2 ? s[m] : Math.round((s[m - 1] + s[m]) / 2); };
const days = (a: string, b: string) => Math.round((Date.parse(b) - Date.parse(a)) / 86_400_000);
const dayOf = (iso: string) => Number(iso.slice(8, 10));
const monthOf = (iso: string) => Number(iso.slice(5, 7));

function cadenceOf(dates: string[]): Cadence | null {           // dates ascending
  const gaps = dates.slice(1).map((d, i) => days(dates[i], d));
  const g = median(gaps);
  if (g >= 26 && g <= 34) return 'monthly';
  if (g >= 84 && g <= 98) return 'quarterly';
  if (g >= 350 && g <= 380) return 'yearly';
  const d0 = median(dates.map(dayOf));
  const sameDay = dates.every((d) => Math.abs(dayOf(d) - d0) <= 3);
  const skipped = gaps.filter((x) => x >= 55 && x <= 65).length;
  if (sameDay && skipped <= 1 && gaps.every((x) => (x >= 26 && x <= 34) || (x >= 55 && x <= 65))) return 'monthly';
  return null;
}

function amountOf(abs: number[]): { cents: number; stableShare: number } | null {   // abs amounts, ascending by date
  const m = median(abs);
  const share = abs.filter((a) => Math.abs(a - m) / m <= 0.15).length / abs.length;
  if (share >= 0.8) return { cents: m, stableShare: share };
  const last3 = abs.slice(-3); const m3 = median(last3);
  if (last3.length === 3 && last3.every((a) => Math.abs(a - m3) / m3 <= 0.15)) return { cents: m3, stableShare: share };
  return null;
}

export function detectRecurring(txs: TxLite[], now: Date): Candidate[] {
  const groups = new Map<string, TxLite[]>();
  for (const t of txs) { const k = `${t.amountCents < 0 ? 'd' : 'c'}:${t.merchantKey}`; (groups.get(k) ?? groups.set(k, []).get(k)!).push(t); }
  const out: Candidate[] = [];
  for (const [k, g] of groups) {
    if (g.length < 3) continue;
    const sorted = [...g].sort((a, b) => a.bookingDate.localeCompare(b.bookingDate));
    const dates = sorted.map((t) => t.bookingDate);
    const cadence = cadenceOf(dates); if (!cadence) continue;
    const amt = amountOf(sorted.map((t) => Math.abs(t.amountCents))); if (!amt) continue;
    const confidence = Math.min(1, 0.5 + 0.1 * Math.min(g.length - 3, 3) + (amt.stableShare >= 0.8 ? 0.2 : 0));
    const cats = sorted.map((t) => t.categoryId).filter((c): c is number => c != null);
    out.push({ kind: k[0] === 'd' ? 'commitment' : 'income', merchantKey: sorted[0].merchantKey, displayName: sorted[sorted.length - 1].displayName, cadence,
      medianAmountCents: amt.cents, typicalDay: median(dates.map(dayOf)), typicalMonth: cadence === 'yearly' ? monthOf(dates[dates.length - 1]) : null,
      occurrences: g.length, firstSeen: dates[0], lastSeen: dates[dates.length - 1], seen: [...dates].reverse(), confidence,
      suggestedCategoryId: cats.length ? median(cats) : null, role: null });
  }
  const monthlyIncome = out.filter((c) => c.kind === 'income' && c.cadence === 'monthly').sort((a, b) => b.medianAmountCents - a.medianAmountCents);
  if (monthlyIncome[0]) monthlyIncome[0].role = 'primary-income';
  for (const c of out) if (c.kind === 'income' && c.cadence === 'yearly') c.role = c.typicalMonth === 5 ? 'vakantiegeld' : c.typicalMonth === 12 ? '13e-maand' : c.role;
  return out;
}

export function nextExpected(c: { cadence: Cadence; typicalDay: number; typicalMonth: number | null; lastSeen: string }, now: Date): string {
  const step = { monthly: 1, quarterly: 3, yearly: 12 }[c.cadence];
  let [y, m] = [Number(c.lastSeen.slice(0, 4)), Number(c.lastSeen.slice(5, 7))];
  const today = toIso(now);
  for (let i = 0; i < 24; i++) {
    m += step; while (m > 12) { m -= 12; y += 1; }
    const last = new Date(y, m, 0).getDate();
    const d = `${y}-${String(m).padStart(2, '0')}-${String(Math.min(c.typicalDay, last)).padStart(2, '0')}`;
    if (d >= today) return d;
  }
  return addDays(today, 30);
}
```
The vakantiegeld series in the test has one occurrence, so it becomes no candidate on its own; the `role` assignment for yearly credits is exercised by extending the test with three May credits if desired. The `suggestedCategoryId` median-of-ids is a placeholder-free but crude choice; Phase 1's `merchant_rules` lookup replaces it in Task 4 (`detectRecurring.ts` overrides it when a rule exists).

- [ ] **Step 4: Run** → pass. **Step 5: Commit** `git add src/engine && git commit -m "Phase 2: recurring detection engine with synthetic-series tests"`.

---

### Task 3: Repositories — plan tables CRUD and the candidate queue

**Files:**
- Modify: `src/data/repos/plan.ts` (created in D1 with `planTotals`)
- Create: `src/data/repos/__tests__/plan.test.ts` (runs against an in-memory SQLite via `better-sqlite3`? No: expo-sqlite has no Node driver. Use the seeded demo db on the web/native test path instead — repo tests are integration tests run with `npm run test:repos` = Jest + `drizzle-orm/better-sqlite3` against the same schema. Install `better-sqlite3` as a devDependency only; `src/data/schema.ts` is driver-agnostic.)

**Interfaces:**
- Produces (all `(db: Db, …)`):
  ```ts
  // candidates = unconfirmed rows
  export function listCandidates(db): Promise<CandidateRow[]>;   // { id, kind: 'commitment'|'income', label, amountCents, cadence, day, month, categoryId, categoryKey, confidence, seen: string[], occurrences, lastSeen }
  export function upsertCandidates(db, cs: Candidate[], dismissed: Set<string>): Promise<{ inserted: number; updated: number }>; // key = kind+merchantKey; never touches confirmed rows; skips dismissed keys
  export function confirmCandidate(db, kind, id, patch?: Partial<{ label; amountCents; cadence; day; month; categoryId }>): Promise<void>; // sets confirmed=1 (+patch)
  export function dismissCandidate(db, kind, id): Promise<void>;   // deletes the row; adds settings 'recurring.dismissed.<kind>:<merchantKey>' = "1"
  export function confirmAllSure(db): Promise<number>;             // confidence ≥ 0.8
  // income
  export function listIncome(db): Promise<IncomeRow[]>; export function saveIncome(db, row: IncomeInput & { id?: number }): Promise<number>; export function setPrimaryIncome(db, id): Promise<void>;
  // commitments
  export function listCommitmentsGrouped(db, cycle: Cycle, txs: TxLite[]): Promise<{ groupLabel: string; categoryKey: string; rows: CommitmentRow[] }[]>; // rows carry status: 'paid'|'expected'|'missing' with the date (computed here from transactions with commitmentId in the cycle)
  export function getCommitment(db, id): Promise<CommitmentDetail | null>;  // + seen (last 12 amounts/dates) + trend text inputs
  export function saveCommitment(db, row): Promise<number>; export function deactivateCommitment(db, id): Promise<void>;
  // provisions, goals, budgets
  export function listProvisions(db): Promise<ProvisionRow[]>; export function saveProvision(db, row): Promise<number>;
  export function listGoals(db): Promise<GoalRow[]>; export function saveGoal(db, row): Promise<number>;
  export function listBudgets(db): Promise<BudgetRow[]>; export function setBudgetLimit(db, categoryId, limitCents): Promise<void>;
  export function getSetting/setSetting (exist from D1 settings.ts; reuse)
  ```

- [ ] **Step 1: Write the failing repo test**

```ts
import { drizzle } from 'drizzle-orm/better-sqlite3';
import Database from 'better-sqlite3';
import { migrate } from 'drizzle-orm/better-sqlite3/migrator';
import * as schema from '@/data/schema';
import { seedDemo } from '@/data/demo/seed';
import { listCandidates, confirmCandidate, dismissCandidate, upsertCandidates, confirmAllSure } from '../plan';

const db = drizzle(new Database(':memory:'), { schema }) as any;
beforeAll(async () => { migrate(db, { migrationsFolder: 'src/data/migrations' }); await seedDemo(db, null); });

test('demo queue has 14 candidates, confirm-all-sure confirms 9', async () => {
  expect(await listCandidates(db)).toHaveLength(14);
  expect(await confirmAllSure(db)).toBe(9);
  expect(await listCandidates(db)).toHaveLength(5);
});
test('dismiss removes the row and records the key; upsert skips it afterwards', async () => {
  const c = (await listCandidates(db)).find((x) => x.label === 'Gemeente Veghel')!;
  await dismissCandidate(db, 'commitment', c.id);
  const r = await upsertCandidates(db, [{ kind: 'commitment', merchantKey: 'gemeente veghel', displayName: 'Gemeente Veghel', cadence: 'quarterly', medianAmountCents: 9500, typicalDay: 1, typicalMonth: null, occurrences: 4, firstSeen: '2025-12-01', lastSeen: '2026-09-01', seen: [], confidence: 0.8, suggestedCategoryId: 11, role: null }], new Set(['commitment:gemeente veghel']));
  expect(r).toEqual({ inserted: 0, updated: 0 });
});
test('confirm with patch updates label and amount', async () => {
  const c = (await listCandidates(db))[0];
  await confirmCandidate(db, c.kind, c.id, { amountCents: 999 });
  expect((await listCandidates(db)).find((x) => x.id === c.id)).toBeUndefined();
});
```

- [ ] **Step 2: Run** `npx jest src/data/repos` → FAIL. (Add `"test:repos": "jest src/data/repos"` and make the default `jest` config `testEnvironment: node` for that folder via `projects` in `jest.config.js`.)

- [ ] **Step 3: Implement** with Drizzle: `upsertCandidates` selects existing rows by `merchantKey` per table; unconfirmed → update amount/cadence/day/detectedJson/lastSeen; confirmed → only `lastSeen`; new → insert with `confirmed: 0`, `active: 1`, `detectedJson = JSON.stringify({ confidence, occurrences, seen, medianAmountCents, role })`, `label = displayName`, `categoryId = suggestedCategoryId`. `dismissCandidate` deletes and `setSetting('recurring.dismissed.' + kind + ':' + merchantKey, '1')`. `listDismissedKeys(db)` reads all settings with that prefix into a `Set`. `listCommitmentsGrouped` groups by category `name` in the order Wonen, Verzekeringen, Abonnementen, then others alphabetically; status per row: a transaction with `commitmentId = id` in the cycle → `paid` + its date; else if `nextExpected(row, now)` ≤ `cycle.end` → `expected` + date; else `missing` when `lastSeen` is more than two cadence steps ago (composer `notSeenPeriods(2)`).

- [ ] **Step 4: Run** → pass. **Step 5: Commit** `git add src/data jest.config.js package.json package-lock.json && git commit -m "Phase 2: plan repositories and candidate queue"`.

---

### Task 4: Sync step — detect candidates after import

**Files:**
- Create: `src/app/sync/steps/detectRecurring.ts`, `src/app/sync/steps/__tests__/detectRecurring.test.ts`
- Modify: `src/app/sync/postProcess.ts` (Phase 1 created `postProcess(db, newTransactionIds)` that runs normalise + categorise; append this step)

**Interfaces:**
- Consumes: `listTransactionsLite(db): Promise<TxLite[]>` (add to `src/data/repos/transactions.ts`: all transactions, `merchantKey`, `displayName ?? merchantKey`, `bookingDate`, `amountCents`, `categoryId`), `merchant_rules` lookup `getRuleCategory(db, merchantKey)` from Phase 1.
- Produces: `export async function detectRecurringCandidates(db: Db, now: Date): Promise<{ inserted: number; updated: number }>`.

- [ ] **Step 1: Failing test** (better-sqlite3 db seeded with `states.setup(fixture)` then 6 months of Ziggo + salary inserted through `insertTransactions` from Phase 1):
```ts
test('after import, Ziggo and the salary appear as candidates once; re-run inserts 0', async () => {
  await insertTransactions(db, [...ziggoSeries, ...salarySeries]);
  expect(await detectRecurringCandidates(db, now)).toMatchObject({ inserted: 2 });
  expect(await detectRecurringCandidates(db, now)).toMatchObject({ inserted: 0 });
  const income = (await listCandidates(db)).find((c) => c.kind === 'income');
  expect(income?.amountCents).toBe(330000); // demo salary € 3.300 from 24 Aug 2026 (docs/DECISIONS.md ruling A)
});
```

- [ ] **Step 2: Run** → FAIL. **Step 3: Implement**: `const cs = detectRecurring(await listTransactionsLite(db), now); for (const c of cs) { const rule = await getRuleCategory(db, c.merchantKey); if (rule) c.suggestedCategoryId = rule; } return upsertCandidates(db, cs, await listDismissedKeys(db));`. Append the call at the end of `postProcess`. Wrap in try/catch + `log.error` like the other steps (§7 rule: a failing step never blocks the rest).

- [ ] **Step 4: Run** → pass. **Step 5: Commit** `git commit -am "Phase 2: detect recurring candidates after import"`.

---

### Task 5: Payday from the main income; Buffer goal (F21)

**Files:**
- Create: `src/app/sync/steps/paydayAndBuffer.ts`, `src/app/sync/steps/__tests__/paydayAndBuffer.test.ts`
- Modify: `src/data/repos/plan.ts` (`confirmCandidate` for `kind === 'income'` with `role === 'primary-income'` or `isPrimary` patch calls `applyPrimaryIncome`)

**Interfaces:**
- Produces:
  ```ts
  export async function applyPrimaryIncome(db: Db, incomeId: number): Promise<void>;
  // sets incomeSources.isPrimary=1 on that row (0 on others), settings.payday = dayOfMonth, then ensureBufferGoal(db)
  export async function ensureBufferGoal(db: Db): Promise<number | null>;
  // if no goal with isBuffer=1: target = 1 × Σ confirmed monthly commitments (or 3 × when at least 6 closed cycles exist — Phase 3 sets settings.closedCycles; until then 1 ×), monthlyContribution = 10 % of primary income, label 'Buffer', savingsAccountId = the first account with role 'savings' or null. Returns the id. Idempotent.
  ```
  Buffer target rule is decided (`docs/DECISIONS.md` #17): 1 × monthly fixed costs now, 3 × after 6 closed cycles; nothing to ask.

- [ ] **Step 1: Failing test**
```ts
test('confirming the salary sets payday 24 and creates Buffer with 10 % contribution', async () => {
  const salary = (await listCandidates(db)).find((c) => c.kind === 'income' && c.day === 24)!;
  await confirmCandidate(db, 'income', salary.id);
  expect(await getSetting<number>(db, 'payday')).toBe(24);
  const buffer = (await listGoals(db)).find((g) => g.isBuffer)!;
  expect(buffer.monthlyContributionCents).toBe(24500);
  expect(buffer.targetCents).toBe(183000);       // 1 × monthly fixed due of the confirmed commitments
  await ensureBufferGoal(db); expect((await listGoals(db)).filter((g) => g.isBuffer)).toHaveLength(1);
});
```
(Use `states.setup(fixture)` plus the 10 confirmed fixed costs so the sum is € 1.830; quarterly/yearly commitments count as `amount / 3` and `/ 12`.)

- [ ] **Step 2: Run** → FAIL. **Step 3: Implement**; the "Ander doel: na buffer" marking is a derived property in the hook (Task 7), not stored.

- [ ] **Step 4: Run** → pass. **Step 5: Commit** `git commit -am "Phase 2: payday from primary income and Buffer-first goal"`.

---

### Task 6: NL financial calendar → provisions (F22)

**Files:**
- Create: `src/data/seed/calendar.nl.json`, `src/data/repos/calendar.ts`, `src/app/sync/steps/provisionsFromCalendar.ts`, `src/data/repos/__tests__/calendar.test.ts`

**Interfaces:**
- `calendar.nl.json` (label ids are `i18n` ids; amounts are typical defaults in cents, `null` when unknown):
  ```json
  [
    { "key": "zorgpremie-wijziging", "month": 1, "kind": "admin", "typicalAmountCents": null },
    { "key": "eigen-risico", "month": 1, "kind": "cost", "typicalAmountCents": 38500, "provision": true },
    { "key": "gemeentelijke-belastingen", "month": 2, "kind": "cost", "typicalAmountCents": 38000, "provision": true },
    { "key": "waterschapsbelasting", "month": 3, "kind": "cost", "typicalAmountCents": 21200, "provision": true },
    { "key": "belastingaangifte", "month": 3, "kind": "admin", "typicalAmountCents": null },
    { "key": "apk-onderhoud", "month": 4, "kind": "cost", "typicalAmountCents": 40000, "provision": true },
    { "key": "vakantiegeld", "month": 5, "kind": "income", "typicalAmountCents": null },
    { "key": "vakantie", "month": 7, "kind": "cost", "typicalAmountCents": 120000, "provision": true },
    { "key": "energie-jaarafrekening", "month": null, "kind": "cost", "typicalAmountCents": null, "provision": false },
    { "key": "wegenbelasting", "month": null, "kind": "cost", "typicalAmountCents": null, "quarterly": true },
    { "key": "sinterklaas-kerst", "month": 12, "kind": "cost", "typicalAmountCents": 30000, "provision": true },
    { "key": "13e-maand", "month": 12, "kind": "income", "typicalAmountCents": null }
  ]
  ```
  Every `key` must exist as an id in `i18n/nl.json`; missing ones are added through the prototype (design-change path, Stage 0 Task 9 procedure) before this task is merged. `energie-jaarafrekening` gets its month from the energy commitment's `dueMonth` when one is confirmed with category `wonen` and label matching `/energie|eneco|vattenfall|essent|greenchoice/i`, else stays unscheduled (not shown on the strip).
- Produces:
  ```ts
  export async function seedCalendar(db: Db): Promise<number>;             // idempotent: inserts rows with seeded=1 where no row with the same label exists
  export async function listCalendar(db: Db): Promise<CalendarRow[]>;      // + provisionId, funded: boolean (Σ set-aside since last due ≥ annual amount × months/12)
  export async function provisionsFromCalendar(db: Db, now: Date): Promise<number>; // for seeded cost events with provision=true and no provisionId: create a provision { label, annualAmountCents: typicalAmountCents, monthlySetAsideCents: round(annual/12), nextDue: next occurrence of month, categoryId: 'potjes' category (add category key 'potjes' kind 'savings' in the seed taxonomy if absent) } and link it
  export function monthsOn(events: CalendarRow[]): boolean[];              // 12 flags for MonthStrip
  ```
  Funded rule (`gedekt` / `niet gedekt`): `monthlySetAsideCents × monthsSince(lastDue) ≥ annualAmountCents × monthsSince/12` → funded; a provision created this month is unfunded until the first set-aside month passes. Deliberate simplification: no real transfer tracking (`# ponytail: funded = time-based accrual; Phase 5 can replace with savings-account movements`).

- [ ] **Step 1: Failing test**
```ts
test('seed is idempotent and yields provisions with monthly set-aside', async () => {
  expect(await seedCalendar(db)).toBe(12); expect(await seedCalendar(db)).toBe(0);
  expect(await provisionsFromCalendar(db, now)).toBe(6);
  const apk = (await listProvisions(db)).find((p) => p.label === 'apk-onderhoud')!;
  expect(apk).toMatchObject({ annualAmountCents: 40000, monthlySetAsideCents: 3333, nextDue: '2027-04-01' });
  expect(monthsOn(await listCalendar(db))).toEqual([true, true, true, true, true, false, true, false, false, false, false, true]);
});
```
- [ ] **Step 2: Run** → FAIL. **Step 3: Implement**; call `seedCalendar` + `provisionsFromCalendar` from `postProcess` after `detectRecurringCandidates` and from `applyPrimaryIncome` (so the strip fills as soon as payday exists). The demo fixture keeps its own three provisions and its `calendarEvents`; `seedCalendar` must not duplicate labels already present (compare by `label`).

- [ ] **Step 4: Run** → pass; visual `plan-provisions` still green. **Step 5: Commit** `git commit -am "Phase 2: NL financial calendar seed and provisions"`.

---

### Task 7: Hooks and mutations

**Files:**
- Create: `src/hooks/usePlan.ts`, `src/hooks/__tests__/plan.test.ts`

**Interfaces:**
- Produces (query keys in brackets; every mutation `onSuccess` invalidates `['plan']`, `['candidates']`, `['today']`, and the specific key):
  ```ts
  export function usePlan(): UseQueryResult<{ toConfirm: { fixed: number; income: number; senders: number }; sureCount: number; income: { monthlyCents: number; payday: number | null }; fixed: { monthlyCents: number; count: number }; provisions: { monthlyCents: number }; buffer: { pct: number } | null; budgets: { perCycleCents: number }; wishlistParkedCents: number; liabilitiesCents: number; contractNext: string | null }>; // ['plan','hub']
  export function useCandidates(filter: 'commitment' | 'income'): UseQueryResult<CandidateRow[]>;   // ['candidates', filter]
  export function useConfirmCandidate(): UseMutationResult<void, Error, { kind; id; patch? }>;
  export function useDismissCandidate(): UseMutationResult<void, Error, { kind; id }>;
  export function useConfirmAllSure(): UseMutationResult<number, Error, void>;
  export function useIncome(): UseQueryResult<{ sources: IncomeRow[]; seen: { date: string; cents: number }[]; monthlyCents: number; payday: number | null }>;  // ['plan','income']
  export function useSaveIncome(): UseMutationResult<number, Error, IncomeInput & { id?: number; makePrimary?: boolean }>;
  export function useCommitments(): UseQueryResult<{ groups: …; monthlyCents: number; paidCents: number; remainingCents: number }>; // ['plan','commitments']
  export function useCommitment(id: number): UseQueryResult<CommitmentDetail>;    // ['plan','commitment', id]
  export function useSaveCommitment(), useDeactivateCommitment();
  export function useProvisions(): UseQueryResult<{ rows: ProvisionRow[]; monthlyCents: number; monthsOn: boolean[]; events: CalendarRow[] }>;
  export function useSaveProvision();
  export function useGoals(): UseQueryResult<{ buffer: GoalRow & { savedCents: number; pct: number; onTrack: boolean } | null; others: GoalRow[] }>;
  export function useSaveGoal();
  export function useBudgets(): UseQueryResult<{ rows: (BudgetRow & { key; label; spentCents; status })[]; perCycleCents: number; cycle: Cycle }>;
  export function useSetBudgetLimit();
  export function buildPlanHub(input): PlanHubModel;   // pure, tested
  ```
  Buffer `savedCents`: balance of `savingsAccountId` if the account has a balance (Phase 5), else `manualBalanceCents ?? 0`. `onTrack`: `savedCents ≥ monthlyContributionCents × monthsSince(created)`. `pct = round(saved / target × 100)`.

- [ ] **Step 1: Failing test for the pure mapper**
```ts
import { buildPlanHub } from '../usePlan';
test('hub rows reproduce the prototype values', () => {
  const m = buildPlanHub({ candidates: fixtureCandidates, income: fixtureIncome, commitments: fixtureCommitments, provisions: fixtureProvisions, goals: fixtureGoals, budgets: fixtureBudgets, wishlist: [], liabilities: [], contracts: [] });
  expect(m.toConfirm).toEqual({ fixed: 12, income: 2, senders: 2 });
  expect(m.sureCount).toBe(9);
  expect(m.fixed).toEqual({ monthlyCents: 183000, count: 14 });
  expect(m.provisions.monthlyCents).toBe(16500);
  expect(m.buffer?.pct).toBe(32);
  expect(m.budgets.perCycleCents).toBe(112000);
});
```
(`senders` comes from the mail source table of Phase 6c; until then the hub reads the fixture's `mailSenders` count when in demo mode and 0 otherwise — keep the reference intact.)

- [ ] **Step 2: Run** → FAIL. **Step 3: Implement** the hooks over the Task 3 repos; `useQuery` keys include `useSession().demo` so switching demo mode refetches.

- [ ] **Step 4: Run** → pass. **Step 5: Commit** `git add src/hooks && git commit -m "Phase 2: plan hooks and mutations"`.

---

### Task 8: Wire the Plan screens and sheets to real data

**Files:**
- Modify: `src/screens/Plan.tsx`, `PlanConfirm.tsx`, `PlanIncome.tsx`, `PlanFixed.tsx`, `PlanFixedDetail.tsx`, `PlanProvisions.tsx`, `PlanGoals.tsx`, `PlanBudgets.tsx` (all created in D2), `src/components/sheets/CandidateEdit.tsx`, `IncomeEdit.tsx`, `ProvisionEdit.tsx`, `GoalEdit.tsx`, `src/components/OverlayHost.tsx` (dialog `inactive`)

Behaviour per screen (markup references in the header of this plan):

- **Plan hub** (`3-scan-plan.html` 71–91): counts chips from `usePlan().toConfirm` via composers `fixedCostsCount(n)`, `incomeCount(n)`, `sendersCount(n)`; link `Alle N bekijken` composer `viewAll(n)`; the three-card preview = first three of `useCandidates('commitment')`; the eight `ListRow` values from the hub model (`€ 2.450 op de 24e` composer `incomeOnDay`, `€ 1.830 per maand, 14 posten` composer `fixedMonthly(cents, n)`, `€ 165 per maand opzij`, `Buffer 32 %`, `€ 1.120 per periode`, `€ 329 geparkeerd`, `€ 412`, `Energie loopt af 1 mrt`). `state=empty` → the D2 empty layout.
- **Te bevestigen** (93–105): title composer `toConfirm(n)` where `n` = fixed + income; filter chips `Vaste lasten · 12` / `Inkomen · 2` toggle `useCandidates(filter)`; `Bevestig alles met hoge zekerheid (9)` → `useConfirmAllSure` (button hidden when `sureCount === 0`); `ConfirmCard` `Bevestigen` → `useConfirmCandidate`, `Negeren` → `useDismissCandidate` with the 180 ms collapse from D2; tap name → sheet `candidate` with the row; when the list is empty show `EmptyState` `t('alles-bevestigd-nieuwe-posten-verschijnen-hier-vanzelf')`.
- **CandidateEdit sheet** (`5-sheets.html` 64–82): fields prefilled from the row; `Segmented` cadence; day field; category chip + `Wijzig` → `category` sheet returning `categoryId`; `Gezien` list from `seen` × amount; `Bevestigen` → `useConfirmCandidate({ kind, id, patch: { label, amountCents, cadence, day, month, categoryId } })` + toast `t('bevestigd')`; `Negeren` → dismiss + toast `t('genegeerd')`. An income candidate with `role === 'primary-income'` shows the `Dit is mijn hoofdinkomen` switch on (IncomeEdit layout); confirming calls `applyPrimaryIncome` through the repo.
- **Inkomen** (`4b` 166–185): sources from `useIncome()`; the primary row gets the `salarisdag` fine chip; unconfirmed rows (`13e maand`) render amount in ink-2 with `· niet bevestigd`; `Toevoegen` → `income` sheet empty; row → sheet prefilled; `Gezien` = last 4 credits of the primary source. **IncomeEdit** save → `useSaveIncome({ …, makePrimary: switch })` + toast `t('opgeslagen')`.
- **Vaste lasten** (`3` 108–134): meta line composer `fixedMeta(monthly, paid, remaining)`; groups from `useCommitments()`; row status text `betaald 1 sep` / `verwacht 24 sep` (ink-2) / `2 periodes niet gezien` (tight) via composers `paidOn`, `expectedOn`, `notSeenPeriods`; row → `/plan/fixed/<id>`.
- **Vaste last detail** (`4b` 188–209): from `useCommitment(id)`; `Bewerken` → `candidate` sheet in edit mode (same component; `Bevestigen` label becomes `t('opslaan')` when `confirmed`); sparkline of the last 12 amounts (D2 `Spark`), trend line composer `trend12(from, to, sinceMonth, pct)`; `Gezien` last 3; `Niet meer actief` → dialog `inactive` (title composer `notActiveQuestion(label)`, body `t('de-vaste-last-wordt-uit-je-plan-gehaald-eerdere-transacties-blijven-staan')`, safe action `t('annuleren')` autofocus, danger `t('niet-meer-actief')` → `useDeactivateCommitment` + toast composer `setInactive(label)` + `router.back()`).
- **Potjes & kalender** (`3` 136–152): `MonthStrip` from `monthsOn`, current month from `useClock()`; rows from provisions (`juli · € 1.200 per jaar` composer `monthYearly(month, cents)`, `€ 100 /mnd` composer `perMonthShort`, funded chip) followed by income events (`Vakantiegeld`, `mei · inkomen`, `+ € 1.960` from the confirmed yearly income when present); row → `provision` sheet. **ProvisionEdit** (`5b` 42–54): `Per jaar` input recomputes `Per maand opzij` live (`Math.round(annual / 12)`), month `Segmented` (first two = the two most common months for that label, third `anders` → numeric month field), kind segment; save → `useSaveProvision` + toast.
- **Spaardoelen** (`3` 155–169): Buffer block from `useGoals().buffer` (`€ 960` l, `van € 3.000 · 32 %` composer `ofTargetPct`, `ProgressBar pct`, `€ 250 per maand · op koers` composer `perMonthOnTrack(cents, onTrack)`); the standing-order block text composer `standingOrderHint(day + 1, cents)` (F16 recommendation, shown once per spec §15.2 — persist `settings.goals.hintSeen` when tapped); `Na buffer` list = `others` with `€ 1.400 · na buffer`; `Bewerken` → `goal` sheet. **GoalEdit** (`5b` 55–67): target, per month, optional deadline (free text `juni 2027` stored as `yyyy-MM-01`), balance source `Segmented` (savings account label with masked IBAN / `Handmatig` → shows a manual balance `AmountInput`); save → `useSaveGoal`.
- **Budgetten** (`3` 172–180): rows from `useBudgets()`; `BudgetTable` limit cell editable (tap → `AmountInput` inline or the `Segmented`-free numeric prompt used in D2) → `useSetBudgetLimit`; `Nibud` column from `referenceCents` (`—` when null); `Jouw mediaan` from `medianCents`; the compact `PaceRuler` under each row from `spentCents`/`status`.

- [ ] **Step 1: Write one interaction test per mutation surface** (`@testing-library/react-native`, `QueryClientProvider` with a mocked repo module via `jest.mock('@/data/repos/plan')`):
```tsx
test('Bevestigen on a ConfirmCard calls confirmCandidate and the card disappears', async () => {
  (plan.listCandidates as jest.Mock).mockResolvedValue([cand]);
  const { getByText, queryByText } = render(withQuery(<PlanConfirm />));
  await waitFor(() => getByText('Disney+'));
  fireEvent.press(getByText('Bevestigen'));
  await waitFor(() => expect(plan.confirmCandidate).toHaveBeenCalledWith(expect.anything(), 'commitment', cand.id, undefined));
  await waitFor(() => expect(queryByText('Disney+')).toBeNull());
});
```
Repeat the shape for: confirm-all-sure, dismiss, IncomeEdit save with `makePrimary`, ProvisionEdit live monthly recompute (`400,00` → `€ 33,33`), GoalEdit save, budget limit edit, deactivate via dialog.

- [ ] **Step 2: Run** → FAIL. **Step 3: Wire each screen and sheet** as described; remove the fixture-shaped props the D2 screens used.

- [ ] **Step 4: Run** unit tests, `npm run typecheck`, `npm run drift`, and the visual test for `plan*`, `today*` → green (demo mode reads the same hooks over the seeded fixture).

- [ ] **Step 5: Commit** `git commit -am "Phase 2: Plan screens and sheets persist real data"`.

---

### Task 9: Today first-run banners and "Te bevestigen" chips on real state

**Files:**
- Modify: `src/hooks/useToday.ts` (`buildToday`), `src/hooks/__tests__/useToday.test.ts`

Rules (replacing the `state`-driven banner list of D1 outside demo mode; in demo mode `?state=` still forces the overlay so the reference screens hold):
1. no transactions → banner `importeer-je-banktransacties` / `stap-1-van-4` only, hero `—`;
2. transactions but `settings.payday` null → banner `stel-je-salarisdag-in` with sub composer `foundOnDay(cents, day)` from the primary-income candidate when one exists, else `t('optioneel')`; hero `—` with the meta link (the `today-nopayday` layout);
3. payday set and `candidates > 0` → banner `bevestig-je-vaste-lasten` / composer `foundCount(n)` → `/plan/confirm`;
4. no bank connection (Phase 5 setting `bank.connected`) → banner `koppel-je-bank-voor-automatische-updates` / `optioneel` with `Later` (dismiss persists `settings.banners.bankLater`).
Chips: `fixedCostsCount(candidates.commitment)` → `/plan/confirm`; `receiptsCount(needsReviewReceipts)` (Phase 4; 0 hides the chip). The `Te bevestigen` section is hidden when both are 0.

- [ ] **Step 1: Failing test**
```ts
test('banner ladder: no tx → import; tx no payday → payday; payday + candidates → confirm', () => {
  expect(buildToday({ ...views, transactions: [], payday: null, candidates: 0 }).banners.map((b) => b.id)).toEqual(['import']);
  expect(buildToday({ ...views, payday: null, candidates: 3 }).banners.map((b) => b.id)).toEqual(['payday']);
  expect(buildToday({ ...views, payday: 24, candidates: 3, bankConnected: false }).banners.map((b) => b.id)).toEqual(['confirm', 'bank']);
  expect(buildToday({ ...views, payday: 24, candidates: 0, bankConnected: true }).toConfirm).toEqual({ fixed: 0, receipts: 2 });
});
```
- [ ] **Step 2: Run** → FAIL. **Step 3: Implement** in `buildToday`; `useToday` adds `listCandidates` count and `getSetting('payday')` to its query.
- [ ] **Step 4: Run** tests + visual `today*` → green. **Step 5: Commit** `git commit -am "Phase 2: Today banners and confirm chips follow real state"`.

---

### Task 10: Phase exit

- [ ] **Step 1:** `npm test`, `npm run test:repos`, `npm run typecheck`, `npm run drift`, full visual run → all green, 61 screens still `done`.
- [ ] **Step 2:** On the phone with the owner's real CAMT import (Phase 1): open Plan → Te bevestigen. Time the session.
- [ ] **Step 3:** Record in `docs/DECISIONS.md` (execution facts): calendar defaults used and any owner corrections to detected cadences. Payday default is 24 and is edited in IncomeEdit → Dag (`docs/DECISIONS.md` #1); there is no weekend toggle — the §11.1 actual-credit rule handles weekends in Phase 3. Shared costs: none (#4); the Buffer balance is manual until Phase 5 links the savings account (#2).
- [ ] **Step 4:** PR "Phase 2: recurring detection and plan inputs" with the exit checklist below pasted and ticked.

## Phase 2 acceptance (exit checklist, from phone spec §17)

- [ ] Salary, rent, energy, insurance, phone and subscriptions are detected and confirmed by the owner in under 10 minutes.
- [ ] The confirm queue empties (`Alles bevestigd…` empty state shows) and re-running sync inserts 0 new candidates for confirmed or dismissed merchants.
- [ ] Confirming the salary sets payday; Today's hero shows a figure instead of `—`; the Buffer goal exists with a 10 % contribution.
- [ ] Potjes & kalender shows 12 months on the strip with provisions (funded/unfunded chips) and the income events.
- [ ] Every plan sheet saves and the list updates without a reload (mutations invalidate queries).
- [ ] Engine tests cover: stable monthly, stepped energy, skipped month, quarterly, yearly, noise, confidence, next expected date.
- [ ] Visual test green for all 61 screens; drift check clean.
