# Kompas Phase 6a — Alerts, Local Notifications, Inbox, Contracts Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Every sync evaluates the phone spec's alert rules into the inbox, and a pure planner turns the schedulable ones into local notifications (capped at 56, quiet hours and mute applied) that fire with the app closed and deep-link back into the right screen; Settings → Meldingen and Plan → Contracten work on real data (F9, F24).

**Architecture:** `src/app/alerts/rules.ts` is pure: one function per rule kind takes an `AlertContext` (engine and repository results already computed by the SyncOrchestrator) and returns `AlertDraft`s. `evaluateAlerts()` dedupes drafts against open `alerts` rows and inserts. `src/app/notifications/plan.ts` is pure: it selects, times, filters (kind toggles, quiet hours, mute) and caps the candidates. `NotificationScheduler.reschedule()` is the thin side effect over a `platform/notifications` adapter: cancel every Kompas notification, schedule the plan, store ids. Notification copy comes from i18n composers. Contracts get a repo, a small deadline function in the engine and the `contract_expiring` rule.

**Tech Stack:** expo-notifications (date triggers, Android channels), expo-router deep links (`kompas://` scheme already in `app.json`), drizzle-orm, zustand, jest-expo.

**Spec:** `docs/superpowers/specs/2026-09-17-kompas-app-design.md` §5–§6; `kompas-phone-spec.md` §12 (rules table §12.2, scheduler §12.3, limits §12.4), §6 `alerts`/`contracts`, §11.3–§11.4 (pace, risk), §15.10 (F24), §18 (planner tests), §28.1 rules 1–2 (platform adapter, 56 cap); `kompas-ui-spec.md` §4 AlertRow/NotificationCard, §5.22 (Inbox), §5.30 (Notifications settings), §5.41 (Contracten), §5.42 (Quiet hours sheet), §5.48 (alert kinds), §10 (notification designs); prototype `4-insights-settings.html` lines 73–98 (inbox) and 256–284 (Meldingen), `4b-extra-screens.html` 238–255 (Contracten), `5b-extra-sheets.html` 94–118 (ContractEdit, QuietHours).

## Global Constraints

- Names of repositories, hooks, composers or engine helpers that this plan uses but no earlier plan defines are created in the task that first uses them, with the signature given at the use site, in the module named there; do not invent a different name for the same thing.
- Stage 0, D1–D3 and Phases 1–5 are done: screens `inbox`, `inbox-empty`, `settings-notifications`, `plan-contracts` and sheets `QuietHours`, `ContractEdit` exist on demo data with `done` status; this phase replaces their demo-only hooks with real ones and must keep `npx playwright test -c tools/design-sync/playwright.config.ts` green (demo mode still seeds the same fixture rows).
- `SyncOrchestrator.runSync()` (Phase 5) already calls `evaluateAlerts()` (step 5) and `NotificationScheduler.reschedule()` (step 6) as no-op stubs; this phase fills them in. It closes crossed cycles before step 5.
- No hex/rgb literals outside `theme/`; no inline user-facing text; composed strings live in `src/i18n/compose.ts`; new Dutch strings go through the prototype dictionaries first (AGENTS.md §3).
- Tone rules (§12.3): facts and the owner's own targets, no exclamation marks, no "again/still/only", no comparisons to others.
- `Platform.OS` checks only inside `src/platform/` (§28.1 rule 1). The planner never plans more than 56 notifications (§28.1 rule 2).
- Money integer cents, dates `yyyy-MM-dd`, timestamps ISO-8601 UTC; local wall-clock times (07:30, 19:00, 18:00, 08:00) are in the device time zone.
- Engine and rules import nothing from `src/data/`, `src/integrations/`, `src/platform/` or React; every date-dependent function takes `now: Date`.
- Commit after every task with the attribution lines from the session's system reminder.

## File structure created by this phase

```
src/app/alerts/types.ts                AlertKind, Severity, AlertDraft, AlertContext
src/app/alerts/rules.ts                one function per rule + ALL_RULES
src/app/alerts/copy.ts                 title/body/route per kind (i18n composers)
src/app/alerts/evaluate.ts             evaluateAlerts(db, ctx): dedupe + insert + payload
src/app/alerts/context.ts              buildAlertContext(db, now): repo + engine → AlertContext
src/app/alerts/__tests__/rules.test.ts · evaluate.test.ts · copy.test.ts
src/app/notifications/plan.ts          planNotifications(): pure selection, timing, quiet hours, mute, cap
src/app/notifications/Scheduler.ts     reschedule(db): cancel all + schedule plan + store ids
src/app/notifications/__tests__/plan.test.ts · scheduler.test.ts
src/platform/notifications.ts          adapter over expo-notifications (permissions, channels, schedule, cancel, taps)
src/platform/notifications.web.ts      no-op adapter for web
src/engine/contracts.ts                noticeDeadline(), contractAlertDates(), switchWindow()
src/engine/__tests__/contracts.test.ts
src/data/repos/contracts.ts            CRUD
src/data/repos/alerts.ts               (extend) listAlerts, openByDedupeKey, insert, acknowledge, setScheduled, clearScheduled
src/data/repos/settings.ts             (extend) typed notification settings
src/hooks/useInbox.ts · useContracts.ts · useNotificationSettings.ts   (replace demo-only versions)
src/i18n/compose.ts                    (extend) notification composers
app/_layout.tsx                        notification tap → router
app.json                               expo-notifications plugin, Android POST_NOTIFICATIONS
```

---

### Task 1: Alert types and context

**Files:**
- Create: `src/app/alerts/types.ts`, `src/app/alerts/context.ts`, `src/app/alerts/__tests__/context.test.ts`

**Interfaces:**
- Consumes: `cycleFor`, `safeToSpend`, `paceStatus` (Stage 0 engine), Phase 3 `projection()` / `commitmentRisk()` from `src/engine/budget.ts` (signature `commitmentRisk(i: { balanceCents: number; commitments: { id: number; label: string; amountCents: number; dueDate: string }[]; perDayCents: number; now: Date }): { id: number; shortCents: number; dueDate: string }[]`), Phase 3 `leaks()`, Phase 2 recurring candidates repo, Phase 4 receipts repo, Phase 5 bank sessions and `sync_runs` repo.
- Produces:
  ```ts
  export type Severity = 'info' | 'warn' | 'critical';
  export type AlertKind = 'daily_allowance' | 'commitment_due' | 'commitment_risk' | 'payday_save' | 'savings_not_moved' | 'income_missing' | 'pace_warn' | 'over_budget' | 'leak_summary' | 'new_recurring' | 'commitment_missing' | 'unusual_transaction' | 'large_transaction' | 'wish_decide' | 'weekly_review' | 'contract_expiring' | 'liability_due' | 'calendar_upcoming' | 'bank_session_expiring' | 'receipt_needs_review' | 'receipt_source_failing' | 'cycle_summary' | 'stale_data' | 'valid_until' | 'decide_after';
  export interface AlertDraft { kind: AlertKind; dedupeKey: string; severity: Severity; payload: Record<string, string | number | boolean | null>; scheduleAt: string | null; /* ISO local datetime, null = inbox only */ route: string | null }
  export interface AlertContext {
    now: Date; today: string; payday: number | null; cycle: Cycle | null;
    balanceCents: number | null; safeCents: number | null; perDayCents: number | null; perDayEuros: number | null; daysLeft: number;
    fixedRemainingCents: number; fixedCoveredToday: boolean;
    commitments: { id: number; label: string; amountCents: number; dueDate: string; paidThisCycle: boolean; riskShortCents: number | null }[];
    primaryIncome: { expectedDay: number; expectedCents: number; receivedThisCycle: boolean; receivedDate: string | null } | null;
    goal: { label: string; monthlyCents: number; accountId: number | null; transferredSincePaydayCents: number } | null;
    pace: { categoryKey: string; label: string; spentCents: number; limitCents: number; status: 'fine' | 'tight' | 'over' }[];
    leaks: { label: string; totalCents: number; count: number; medianCents: number }[];
    newCandidates: { id: number; label: string; amountCents: number; cadence: string; seen: number; lastDate: string }[];
    missingCommitments: { id: number; label: string; amountCents: number; expectedDate: string }[];
    newTransactions: { id: number; label: string; amountCents: number; merchantMedianCents: number | null; commitmentId: number | null }[];
    wishes: { id: number; label: string; amountCents: number; decideAfter: string; fits: boolean }[];
    contracts: { id: number; label: string; endDate: string | null; noticeDays: number; kind: string }[];
    liabilities: { id: number; label: string; nextInstalment: { date: string; amountCents: number } | null; projectedShort: boolean }[];
    calendar: { id: number; label: string; date: string; amountCents: number; funded: boolean }[];
    bankSessions: { id: number; provider: string; validUntil: string }[];
    receiptsNeedingReview: { id: number; merchant: string; totalCents: number; reason: string }[];
    failingSources: { source: string; consecutiveFailures: number }[];
    lastBankSyncAt: string | null;
    closedCycle: { start: string; end: string; incomeCents: number; spentCents: number; savedCents: number } | null;
    weeklyReview: { todo: number; minutes: number } | null;
  }
  export function buildAlertContext(db: Db, now: Date, extras: { newTransactionIds: number[]; closedCycleId: number | null }): Promise<AlertContext>;
  ```

- [ ] **Step 1: Write the failing test** (context on the demo fixture)

```ts
import { buildAlertContext } from '../context';
import { openDb } from '@/data/db';
import { seedDemo } from '@/data/demo/seed';
import { DEMO_NOW } from '@/lib/clock';

test('context from the demo fixture', async () => {
  const db = openDb('kompas-demo.db'); await seedDemo(db, null);
  const ctx = await buildAlertContext(db, DEMO_NOW, { newTransactionIds: [], closedCycleId: null });
  expect(ctx.cycle?.left).toBe(11);
  expect(ctx.commitments.find((c) => c.label.startsWith('Huur'))?.dueDate).toBe('2026-09-24');
  expect(ctx.contracts.find((c) => c.kind === 'energie')?.endDate).toBe('2027-03-01');
  expect(ctx.pace.find((p) => p.categoryKey === 'uiteten')?.status).toBe('over');
});
```
(Node tests open the demo database through the same `openDb`; if `expo-sqlite` cannot run under Jest on the CI machine, run this file with `better-sqlite3` via the `drizzle-orm/better-sqlite3` driver behind `src/data/testDb.ts`, created in Phase 1 for the CAMT tests. Use whatever Phase 1 established.)

- [ ] **Step 2: Run** → `npx jest src/app/alerts/__tests__/context` → FAIL.

- [ ] **Step 3: Implement `types.ts` as above and `context.ts`**

`buildAlertContext` calls the repos and engine already present: `getSetting('payday')`, `cycleFor`, `listAccounts` (balance sum of in-budget accounts, latest `balanceAsOf`), `fixedDueAndPaid`, `listCommitments` with next `dueDate` = the commitment's due day inside the current cycle (`clampedDate` from `src/engine/cycle.ts`), `commitmentRisk` for `riskShortCents`, `listBudgetsWithSpend` + `paceStatus` for `pace`, `leaks()` for `leaks`, `listCandidates({ status: 'new' })`, `listMissingCommitments(cycle)`, `getTransactions(newTransactionIds)` with `merchantMedianCents` from `merchantMedian(db, merchantKey)`, `listWishes({ open: true })` with `fits` from `purchaseCheck`, `listContracts({ active: true })`, `listLiabilities()` with `projectedShort` from `commitmentRisk`, `listCalendarEvents({ withinDays: 30 })` with `funded` = provision balance ≥ amount, `listBankSessions()`, `listReceipts({ status: 'needs_review' })`, `sourceFailures()` from `sync_runs` (three consecutive errors per source), `lastSuccessfulSync('bank')`, `getCycleSummary(closedCycleId)`, and `weeklyReview` = `{ todo: needsReview + candidates + wishes, minutes: 2 }` when `now` is a Sunday.

- [ ] **Step 4: Run, commit**

```powershell
git add src/app/alerts
git commit -m "6a: alert types and context builder"
```

---

### Task 2: Rules — one pure function per kind

**Files:**
- Create: `src/app/alerts/rules.ts`, `src/app/alerts/__tests__/rules.test.ts`

**Interfaces:**
- Produces:
  ```ts
  export type Rule = (ctx: AlertContext) => AlertDraft[];
  export const rules: Record<AlertKind, Rule>;   // every kind of §12.2 present, 'valid_until' and 'decide_after' are aliases folded into bank_session_expiring and wish_decide (they exist in the table as column names, not kinds; export them as no-op rules so the record is complete)
  export function runRules(ctx: AlertContext): AlertDraft[];   // concat of all rules, stable order
  export function at(dateIso: string, hhmm: string): string;   // '2026-09-14' + '07:30' → '2026-09-14T07:30:00' (local, no zone suffix)
  ```
- `dedupeKey` conventions (the planner and evaluate rely on them): `daily_allowance:<date>`, `commitment_due:<id>:<dueDate>`, `commitment_risk:<id>:<dueDate>`, `payday_save:<cycleStart>`, `savings_not_moved:<cycleStart>`, `income_missing:<cycleStart>`, `pace_warn:<key>:<cycleStart>`, `over_budget:<key>:<cycleStart>`, `leak_summary:<cycleStart>`, `new_recurring:<candidateId>`, `commitment_missing:<id>:<expectedDate>`, `unusual_transaction:<txId>`, `large_transaction:<txId>`, `wish_decide:<wishId>`, `weekly_review:<sundayDate>`, `contract_expiring:<id>:<date>`, `liability_due:<id>:<date>`, `calendar_upcoming:<id>:<date>`, `bank_session_expiring:<id>:<14|3|0>`, `receipt_needs_review:<receiptId>`, `receipt_source_failing:<source>`, `cycle_summary:<cycleStart>`, `stale_data:<lastSyncDate>`.

- [ ] **Step 1: Write the failing tests** (one `describe` per rule on a synthetic context; `base` is a helper returning an empty-ish `AlertContext` for 2026-09-13 with payday 24, cycle 24 Aug–23 Sep, perDayCents 2300)

```ts
import { rules, runRules, at } from '../rules';
import { base } from './fixtures';

test('daily_allowance: 7 mornings at 07:30 with the projected allowance', () => {
  const d = rules.daily_allowance(base({ perDayEuros: 23, safeCents: 41230 }));
  expect(d).toHaveLength(7);
  expect(d[0]).toMatchObject({ dedupeKey: 'daily_allowance:2026-09-14', scheduleAt: '2026-09-14T07:30:00', severity: 'info', route: '/' });
  expect(d[6].dedupeKey).toBe('daily_allowance:2026-09-20');
});
test('daily_allowance: none without a payday or below zero', () => {
  expect(rules.daily_allowance(base({ payday: null }))).toEqual([]);
  expect(rules.daily_allowance(base({ safeCents: -8410 }))).toEqual([]);
});
test('commitment_due: 19:00 two days before, only when due in ≤ 3 days and unpaid', () => {
  const d = rules.commitment_due(base({ commitments: [{ id: 1, label: 'Huur', amountCents: 115000, dueDate: '2026-09-15', paidThisCycle: false, riskShortCents: null }, { id: 2, label: 'Odido', amountCents: 2700, dueDate: '2026-09-20', paidThisCycle: false, riskShortCents: null }] }));
  expect(d).toEqual([expect.objectContaining({ dedupeKey: 'commitment_due:1:2026-09-15', scheduleAt: '2026-09-13T19:00:00', route: '/plan/fixed/1' })]);
});
test('commitment_risk: critical, scheduled now (app open) with the shortfall', () => {
  const d = rules.commitment_risk(base({ commitments: [{ id: 1, label: 'Huur', amountCents: 115000, dueDate: '2026-09-17', paidThisCycle: false, riskShortCents: 21000 }] }));
  expect(d[0]).toMatchObject({ severity: 'critical', payload: { shortCents: 21000, label: 'Huur', dueDate: '2026-09-17' } });
});
test('payday_save: 08:00 on payday when it is within 7 days', () => {
  const d = rules.payday_save(base({ goal: { label: 'Buffer', monthlyCents: 25000, accountId: 2, transferredSincePaydayCents: 0 }, cycle: { start: '2026-08-24', end: '2026-09-23', days: 31, elapsed: 21, left: 11, nextPayday: '2026-09-24' } }));
  expect(d).toEqual([]); // 11 days away
  const d2 = rules.payday_save(base({ now: new Date('2026-09-20T12:00:00+02:00'), today: '2026-09-20', goal: { label: 'Buffer', monthlyCents: 25000, accountId: 2, transferredSincePaydayCents: 0 } }));
  expect(d2[0]).toMatchObject({ scheduleAt: '2026-09-24T08:00:00', payload: { saveCents: 25000 } });
});
test('savings_not_moved: 3 days after payday with nothing transferred', () => {
  const ctx = base({ now: new Date('2026-08-27T12:00:00+02:00'), today: '2026-08-27', goal: { label: 'Buffer', monthlyCents: 25000, accountId: 2, transferredSincePaydayCents: 0 } });
  expect(rules.savings_not_moved(ctx)[0]?.dedupeKey).toBe('savings_not_moved:2026-08-24');
  expect(rules.savings_not_moved({ ...ctx, goal: { ...ctx.goal!, transferredSincePaydayCents: 25000 } })).toEqual([]);
});
test('income_missing: day 3 of the cycle without the primary credit', () => {
  const ctx = base({ now: new Date('2026-08-26T12:00:00+02:00'), today: '2026-08-26', primaryIncome: { expectedDay: 24, expectedCents: 245000, receivedThisCycle: false, receivedDate: null } });
  expect(rules.income_missing(ctx)[0]).toMatchObject({ severity: 'critical', dedupeKey: 'income_missing:2026-08-24' });
});
test('pace_warn and over_budget from pace status', () => {
  const ctx = base({ pace: [{ categoryKey: 'uiteten', label: 'Uit eten', spentCents: 9600, limitCents: 9000, status: 'over' }, { categoryKey: 'kleding', label: 'Kleding', spentCents: 12000, limitCents: 15000, status: 'tight' }] });
  expect(rules.over_budget(ctx)[0].dedupeKey).toBe('over_budget:uiteten:2026-08-24');
  expect(rules.pace_warn(ctx)[0].dedupeKey).toBe('pace_warn:kleding:2026-08-24');
});
test('leak_summary: mid-cycle when the top leak exceeds € 75', () => {
  expect(rules.leak_summary(base({ leaks: [{ label: 'Coffee Company', totalCents: 3800, count: 9, medianCents: 420 }] }))).toEqual([]);
  expect(rules.leak_summary(base({ leaks: [{ label: 'Thuisbezorgd', totalCents: 8200, count: 5, medianCents: 1640 }] }))[0].payload.label).toBe('Thuisbezorgd');
});
test('new_recurring and commitment_missing', () => {
  expect(rules.new_recurring(base({ newCandidates: [{ id: 9, label: 'Disney+', amountCents: 899, cadence: 'maandelijks', seen: 3, lastDate: '2026-09-11' }] }))[0]).toMatchObject({ dedupeKey: 'new_recurring:9', route: '/plan/confirm' });
  expect(rules.commitment_missing(base({ missingCommitments: [{ id: 5, label: 'Ziggo', amountCents: 5200, expectedDate: '2026-09-10' }] }))[0].dedupeKey).toBe('commitment_missing:5:2026-09-10');
});
test('unusual_transaction (> 2× median and > € 50) and large_transaction (> € 250, no commitment)', () => {
  const ctx = base({ newTransactions: [{ id: 1, label: 'Albert Heijn', amountCents: -12000, merchantMedianCents: 4500, commitmentId: null }, { id: 2, label: 'Garage', amountCents: -30000, merchantMedianCents: null, commitmentId: null }, { id: 3, label: 'Huur', amountCents: -115000, merchantMedianCents: 115000, commitmentId: 1 }] });
  expect(rules.unusual_transaction(ctx).map((d) => d.dedupeKey)).toEqual(['unusual_transaction:1']);
  expect(rules.large_transaction(ctx).map((d) => d.dedupeKey)).toEqual(['large_transaction:2']);
});
test('wish_decide at decide_after 18:00', () => {
  expect(rules.wish_decide(base({ wishes: [{ id: 1, label: 'Sneakers', amountCents: 8000, decideAfter: '2026-09-19', fits: true }] }))[0]).toMatchObject({ scheduleAt: '2026-09-19T18:00:00', route: '/plan/wishlist' });
});
test('weekly_review next Sunday 18:00', () => {
  expect(rules.weekly_review(base({}))[0]).toMatchObject({ dedupeKey: 'weekly_review:2026-09-13', scheduleAt: '2026-09-13T18:00:00', route: '/review' }); // 13 Sep 2026 is a Sunday
});
test('contract_expiring: 14 days before the notice deadline and on the deadline', () => {
  const d = rules.contract_expiring(base({ contracts: [{ id: 1, label: 'Energie · Eneco', endDate: '2027-03-01', noticeDays: 30, kind: 'energie' }] }));
  expect(d.map((x) => x.scheduleAt)).toEqual(['2027-01-16T09:00:00', '2027-01-30T09:00:00']);
});
test('liability_due, calendar_upcoming, bank_session_expiring', () => {
  expect(rules.liability_due(base({ liabilities: [{ id: 1, label: 'Klarna', nextInstalment: { date: '2026-09-15', amountCents: 3433 }, projectedShort: true }] }))[0]).toMatchObject({ severity: 'critical', scheduleAt: '2026-09-15T07:30:00' });
  expect(rules.calendar_upcoming(base({ calendar: [{ id: 1, label: 'APK', date: '2026-10-07', amountCents: 40000, funded: false }] }))[0].dedupeKey).toBe('calendar_upcoming:1:2026-10-07');
  const b = rules.bank_session_expiring(base({ bankSessions: [{ id: 1, provider: 'abnamro', validUntil: '2026-09-16' }] }));
  expect(b.map((x) => x.dedupeKey)).toEqual(['bank_session_expiring:1:3']); // 3 days away → the 3-day warning only
});
test('receipt_needs_review, receipt_source_failing, cycle_summary, stale_data', () => {
  expect(rules.receipt_needs_review(base({ receiptsNeedingReview: [{ id: 1, merchant: 'Lidl', totalCents: 3418, reason: 'sum' }] }))[0].route).toBe('/scan/review/1');
  expect(rules.receipt_source_failing(base({ failingSources: [{ source: 'lidl', consecutiveFailures: 3 }] }))[0].severity).toBe('warn');
  expect(rules.cycle_summary(base({ closedCycle: { start: '2026-07-24', end: '2026-08-23', incomeCents: 245000, spentCents: 230000, savedCents: 15000 } }))[0].dedupeKey).toBe('cycle_summary:2026-07-24');
  expect(rules.stale_data(base({ lastBankSyncAt: '2026-09-09T14:00:00.000Z' }))[0]).toMatchObject({ scheduleAt: '2026-09-14T09:00:00', dedupeKey: 'stale_data:2026-09-09' });
  expect(rules.stale_data(base({ lastBankSyncAt: '2026-09-12T14:00:00.000Z' }))).toEqual([]);
});
test('runRules concatenates in kind order and never throws on an empty context', () => {
  expect(runRules(base({}))).toEqual(expect.any(Array));
});
```

`__tests__/fixtures.ts` exports `base(overrides: Partial<AlertContext>): AlertContext` with sensible empties (arrays `[]`, `payday: 24`, cycle 24 Aug–23 Sep, `now` 2026-09-13T12:00+02:00, `today '2026-09-13'`, `safeCents 41230`, `perDayCents 2300`, `perDayEuros 23`, `daysLeft 11`, `fixedRemainingCents 115000`, `fixedCoveredToday true`, `balanceCents 205255`, everything else `null`).

- [ ] **Step 2: Run** → FAIL.

- [ ] **Step 3: Implement `rules.ts`**

```ts
import type { AlertContext, AlertDraft, AlertKind } from './types';
import { addDays } from '@/lib/dates';

export const at = (d: string, hhmm: string) => `${d}T${hhmm}:00`;
const daysBetween = (a: string, b: string) => Math.round((Date.parse(b) - Date.parse(a)) / 86_400_000);
const draft = (p: Partial<AlertDraft> & Pick<AlertDraft, 'kind' | 'dedupeKey'>): AlertDraft => ({ severity: 'info', payload: {}, scheduleAt: null, route: null, ...p });

export type Rule = (c: AlertContext) => AlertDraft[];

export const rules: Record<AlertKind, Rule> = {
  daily_allowance: (c) => {
    if (c.payday === null || c.safeCents === null || c.safeCents < 0 || c.perDayEuros === null) return [];
    return Array.from({ length: 7 }, (_, i) => addDays(c.today, i + 1)).filter((d) => d <= (c.cycle?.end ?? d)).map((d) => draft({
      kind: 'daily_allowance', dedupeKey: `daily_allowance:${d}`, scheduleAt: at(d, '07:30'), route: '/',
      payload: { perDayEuros: c.perDayEuros!, daysLeft: daysBetween(d, c.cycle!.nextPayday), fixedCovered: c.fixedCoveredToday },
    }));
  },
  commitment_due: (c) => c.commitments.filter((k) => !k.paidThisCycle && daysBetween(c.today, k.dueDate) >= 0 && daysBetween(c.today, k.dueDate) <= 3).map((k) => draft({
    kind: 'commitment_due', dedupeKey: `commitment_due:${k.id}:${k.dueDate}`, scheduleAt: at(addDays(k.dueDate, -2) < c.today ? c.today : addDays(k.dueDate, -2), '19:00'), route: `/plan/fixed/${k.id}`,
    payload: { label: k.label, amountCents: k.amountCents, dueDate: k.dueDate, balanceAfterCents: (c.balanceCents ?? 0) - c.fixedRemainingCents },
  })),
  commitment_risk: (c) => c.commitments.filter((k) => k.riskShortCents && k.riskShortCents > 0 && daysBetween(c.today, k.dueDate) <= 7).map((k) => draft({
    kind: 'commitment_risk', severity: 'critical', dedupeKey: `commitment_risk:${k.id}:${k.dueDate}`, scheduleAt: at(c.today, '07:30'), route: `/plan/fixed/${k.id}`,
    payload: { label: k.label, dueDate: k.dueDate, shortCents: k.riskShortCents! },
  })),
  payday_save: (c) => {
    if (!c.goal || !c.cycle) return [];
    const d = daysBetween(c.today, c.cycle.nextPayday);
    return d >= 0 && d <= 7 ? [draft({ kind: 'payday_save', dedupeKey: `payday_save:${c.cycle.nextPayday}`, scheduleAt: at(c.cycle.nextPayday, '08:00'), route: '/plan/goals', payload: { saveCents: c.goal.monthlyCents, goal: c.goal.label } })] : [];
  },
  savings_not_moved: (c) => (c.goal && c.cycle && daysBetween(c.cycle.start, c.today) >= 3 && c.goal.transferredSincePaydayCents < c.goal.monthlyCents)
    ? [draft({ kind: 'savings_not_moved', severity: 'warn', dedupeKey: `savings_not_moved:${c.cycle.start}`, route: '/plan/goals', payload: { saveCents: c.goal.monthlyCents, goal: c.goal.label, since: c.cycle.start } })] : [],
  income_missing: (c) => (c.primaryIncome && c.cycle && !c.primaryIncome.receivedThisCycle && daysBetween(c.cycle.start, c.today) >= 2)
    ? [draft({ kind: 'income_missing', severity: 'critical', dedupeKey: `income_missing:${c.cycle.start}`, route: '/plan/income', payload: { expectedCents: c.primaryIncome.expectedCents, expectedDay: c.primaryIncome.expectedDay } })] : [],
  pace_warn: (c) => c.pace.filter((p) => p.status === 'tight').map((p) => draft({ kind: 'pace_warn', severity: 'warn', dedupeKey: `pace_warn:${p.categoryKey}:${c.cycle?.start}`, route: `/insights/category/${p.categoryKey}`, payload: { label: p.label, spentCents: p.spentCents, limitCents: p.limitCents } })),
  over_budget: (c) => c.pace.filter((p) => p.status === 'over').map((p) => draft({ kind: 'over_budget', severity: 'warn', dedupeKey: `over_budget:${p.categoryKey}:${c.cycle?.start}`, route: `/insights/category/${p.categoryKey}`, payload: { label: p.label, spentCents: p.spentCents, limitCents: p.limitCents } })),
  leak_summary: (c) => {
    const top = c.leaks[0];
    return top && top.totalCents > 7500 && c.cycle && c.cycle.elapsed >= Math.floor(c.cycle.days / 2) ? [draft({ kind: 'leak_summary', dedupeKey: `leak_summary:${c.cycle.start}`, route: '/insights/leaks', payload: { label: top.label, totalCents: top.totalCents, count: top.count, medianCents: top.medianCents } })] : [];
  },
  new_recurring: (c) => c.newCandidates.map((k) => draft({ kind: 'new_recurring', dedupeKey: `new_recurring:${k.id}`, route: '/plan/confirm', payload: { label: k.label, amountCents: k.amountCents, seen: k.seen, lastDate: k.lastDate } })),
  commitment_missing: (c) => c.missingCommitments.map((k) => draft({ kind: 'commitment_missing', dedupeKey: `commitment_missing:${k.id}:${k.expectedDate}`, route: `/plan/fixed/${k.id}`, payload: { label: k.label, amountCents: k.amountCents, expectedDate: k.expectedDate } })),
  unusual_transaction: (c) => c.newTransactions.filter((t) => t.amountCents < -5000 && t.merchantMedianCents !== null && -t.amountCents > 2 * t.merchantMedianCents).map((t) => draft({ kind: 'unusual_transaction', dedupeKey: `unusual_transaction:${t.id}`, route: `/transactions/${t.id}`, payload: { label: t.label, amountCents: t.amountCents, medianCents: t.merchantMedianCents! } })),
  large_transaction: (c) => c.newTransactions.filter((t) => t.amountCents < -25000 && t.commitmentId === null).map((t) => draft({ kind: 'large_transaction', dedupeKey: `large_transaction:${t.id}`, route: `/transactions/${t.id}`, payload: { label: t.label, amountCents: t.amountCents } })),
  wish_decide: (c) => c.wishes.filter((w) => daysBetween(c.today, w.decideAfter) >= 0).map((w) => draft({ kind: 'wish_decide', dedupeKey: `wish_decide:${w.id}`, scheduleAt: at(w.decideAfter, '18:00'), route: '/plan/wishlist', payload: { label: w.label, amountCents: w.amountCents, fits: w.fits, perDayEuros: c.perDayEuros ?? 0 } })),
  weekly_review: (c) => {
    const dow = c.now.getDay(); const sunday = addDays(c.today, (7 - dow) % 7);
    return [draft({ kind: 'weekly_review', dedupeKey: `weekly_review:${sunday}`, scheduleAt: at(sunday, '18:00'), route: '/review', payload: { todo: c.weeklyReview?.todo ?? 0, minutes: c.weeklyReview?.minutes ?? 2 } })];
  },
  contract_expiring: (c) => c.contracts.flatMap((k) => {
    if (!k.endDate) return [];
    const deadline = addDays(k.endDate, -k.noticeDays);
    return [addDays(deadline, -14), deadline].filter((d) => d >= c.today).map((d) => draft({ kind: 'contract_expiring', severity: 'warn', dedupeKey: `contract_expiring:${k.id}:${d}`, scheduleAt: at(d, '09:00'), route: '/plan/contracts', payload: { label: k.label, endDate: k.endDate!, deadline, kind: k.kind } }));
  }),
  liability_due: (c) => c.liabilities.filter((l) => l.nextInstalment && l.projectedShort && daysBetween(c.today, l.nextInstalment.date) <= 3 && daysBetween(c.today, l.nextInstalment.date) >= 0).map((l) => draft({ kind: 'liability_due', severity: 'critical', dedupeKey: `liability_due:${l.id}:${l.nextInstalment!.date}`, scheduleAt: at(l.nextInstalment!.date, '07:30'), route: '/plan/outstanding', payload: { label: l.label, amountCents: l.nextInstalment!.amountCents, date: l.nextInstalment!.date } })),
  calendar_upcoming: (c) => c.calendar.filter((e) => !e.funded && daysBetween(c.today, e.date) <= 30 && daysBetween(c.today, e.date) >= 0).map((e) => draft({ kind: 'calendar_upcoming', dedupeKey: `calendar_upcoming:${e.id}:${e.date}`, route: '/plan/provisions', payload: { label: e.label, amountCents: e.amountCents, date: e.date } })),
  bank_session_expiring: (c) => c.bankSessions.flatMap((s) => {
    const d = daysBetween(c.today, s.validUntil);
    const step = d < 0 ? 0 : d <= 3 ? 3 : d <= 14 ? 14 : null;
    if (step === null) return [];
    return [draft({ kind: 'bank_session_expiring', severity: step === 14 ? 'warn' : 'critical', dedupeKey: `bank_session_expiring:${s.id}:${step}`, scheduleAt: at(c.today, '09:00'), route: `/settings/banks/${s.id}`, payload: { provider: s.provider, days: Math.max(d, 0), expired: d < 0 } })];
  }),
  receipt_needs_review: (c) => c.receiptsNeedingReview.map((r) => draft({ kind: 'receipt_needs_review', dedupeKey: `receipt_needs_review:${r.id}`, route: `/scan/review/${r.id}`, payload: { merchant: r.merchant, totalCents: r.totalCents, reason: r.reason } })),
  receipt_source_failing: (c) => c.failingSources.filter((s) => s.consecutiveFailures >= 3).map((s) => draft({ kind: 'receipt_source_failing', severity: 'warn', dedupeKey: `receipt_source_failing:${s.source}`, route: '/settings/receipts', payload: { source: s.source } })),
  cycle_summary: (c) => c.closedCycle ? [draft({ kind: 'cycle_summary', dedupeKey: `cycle_summary:${c.closedCycle.start}`, route: '/insights/compare', payload: { ...c.closedCycle } })] : [],
  stale_data: (c) => {
    if (!c.lastBankSyncAt) return [];
    const last = c.lastBankSyncAt.slice(0, 10);
    return daysBetween(last, c.today) > 3 ? [draft({ kind: 'stale_data', dedupeKey: `stale_data:${last}`, scheduleAt: at(addDays(c.today, 1), '09:00'), route: '/', payload: { days: daysBetween(last, c.today) } })] : [];
  },
  valid_until: () => [],   // column of bank_sessions, not a rule; kept so Record<AlertKind, Rule> is total
  decide_after: () => [],  // column of wishlist, same
};

export function runRules(c: AlertContext): AlertDraft[] {
  return (Object.keys(rules) as AlertKind[]).flatMap((k) => rules[k](c));
}
```

Check the `stale_data` test expectation: last sync 9 Sep, today 13 Sep → 4 days → nudge scheduled tomorrow 09:00 (§12.2 "one nudge"). Check `bank_session_expiring`: `validUntil` 16 Sep, today 13 Sep → 3 → `:3`. If a test's expectation disagrees with the spec table, the spec wins; adjust the test, not the rule.

- [ ] **Step 4: Run, commit**

Run: `npx jest src/app/alerts` → pass.
```powershell
git add src/app/alerts
git commit -m "6a: alert rules, one pure function per kind"
```

---

### Task 3: Copy — title, body, route per kind

**Files:**
- Create: `src/app/alerts/copy.ts`, `src/app/alerts/__tests__/copy.test.ts`
- Modify: `src/i18n/compose.ts` (add composers), prototype dictionaries only if a string is missing (design-change path, then regenerate)

**Interfaces:**
- Produces:
  ```ts
  export function alertCopy(kind: AlertKind, payload: AlertDraft['payload'], lang: Lang): { title: string; body: string; action: string | null };
  ```
  Copy follows `kompas-ui-spec.md` §10 exactly (the nine designs on the Meldingen screen are the reference), e.g. `daily_allowance` → title composer `allowanceToday(23)` = `€ 23 vandaag`, body `daysToPaydayCovered(11)` = `Nog 11 dagen tot salaris. Vaste lasten zijn gedekt.`; `commitment_due` → `commitmentOn('Huur', 115000, 'donderdag')` / `balanceAfterFixed(134000)`; `commitment_risk` → `commitmentAtRisk('Huur')` / `shortOn('donderdag', 21000)` + action `t('open')`; `payday_save` → `t('salaris-verwacht-vandaag')` / `setAsideFor(25000, 'Buffer')` + action `t('open-abn-amro')`; `wish_decide` → `wishDecideNow('Sneakers', 8000)` / `fitsNow(23)` or `t('niet-nu')` + `t('beslissen')`; `weekly_review` → `t('weekoverzicht-klaar')` / `reviewTodo(2, 4)` + `t('open')`; `contract_expiring` → `contractEndsOn(kindLabel, '1 mrt')` / `noticeUntilCompare('30 jan')`; `bank_session_expiring` → `bankExpiresIn(3)` or `t('bankkoppeling-verlopen')` / `t('vernieuw-je-toestemming-in-instellingen')` + `t('vernieuwen')`; `stale_data` → `notUpdatedDays(3)` / `t('open-de-app-om-je-transacties-op-te-halen')`; `liability_due` → `liabilityOn('Klarna', 3433, '5 okt')` / `balanceAfterFixedFits(121000)`. Weekday names come from `t('ma')…t('zo')` (verify ids exist in `i18n/nl.json`; the prototype uses `ma 12 sep`, so at least `ma` exists — add the other six through the prototype if missing).

- [ ] **Step 1: Write the failing test**

```ts
import { alertCopy } from '../copy';
test('§10 designs in Dutch and English', () => {
  expect(alertCopy('daily_allowance', { perDayEuros: 23, daysLeft: 11, fixedCovered: true }, 'nl')).toEqual({ title: '€ 23 vandaag', body: 'Nog 11 dagen tot salaris. Vaste lasten zijn gedekt.', action: null });
  expect(alertCopy('daily_allowance', { perDayEuros: 23, daysLeft: 11, fixedCovered: true }, 'en').body).toBe('11 days to payday. Fixed costs are covered.');
  expect(alertCopy('contract_expiring', { label: 'Energie · Eneco', kind: 'energie', endDate: '2027-03-01', deadline: '2027-01-30' }, 'nl')).toEqual({ title: 'Energiecontract loopt af op 1 mrt', body: 'Opzegtermijn tot 30 jan. Vergelijk aanbieders.', action: null });
  expect(alertCopy('bank_session_expiring', { provider: 'abnamro', days: 3, expired: false }, 'nl')).toEqual({ title: 'Bankkoppeling verloopt over 3 dagen', body: 'Vernieuw je toestemming in Instellingen.', action: 'Vernieuwen' });
});
test('no exclamation marks anywhere', () => {
  for (const lang of ['nl', 'en', 'ar'] as const) expect(JSON.stringify(alertCopy('commitment_risk', { label: 'Huur', dueDate: '2026-09-17', shortCents: 21000 }, lang))).not.toContain('!');
});
```

- [ ] **Step 2: Run** → FAIL. **Step 3:** implement `copy.ts` as a `switch (kind)` calling the composers; every composer is `tr(\`…\`)` of the Dutch sentence from §10. Run `node tools/design-sync/audit-strings.mjs` afterwards: any new Dutch sentence without a pattern is added to `prototype/parts/9-i18n.html` RULES (EN) and `8-ar.html` (AR), then `python prototype/build.py && node tools/design-sync/extract.mjs && node tools/design-sync/gen-strings.mjs && node tools/design-sync/check-drift.mjs`.

- [ ] **Step 4: Run, commit**

```powershell
git add src/app/alerts src/i18n prototype design i18n
git commit -m "6a: notification and inbox copy per kind"
```

---

### Task 4: evaluateAlerts — dedupe and insert; inbox repo

**Files:**
- Create: `src/app/alerts/evaluate.ts`, `src/app/alerts/__tests__/evaluate.test.ts`
- Modify: `src/data/repos/alerts.ts`

**Interfaces:**
- Produces:
  ```ts
  // repos/alerts.ts
  export function listAlerts(db): Promise<AlertRow[]>;            // newest first; AlertRow = alerts row + { title, body, route, tone } via alertCopy in the current lang
  export function openDedupeKeys(db): Promise<Set<string>>;       // acknowledged_at IS NULL
  export function insertAlerts(db, drafts: AlertDraft[], now: Date): Promise<number[]>;
  export function acknowledge(db, id: number, now: Date): Promise<void>;
  export function acknowledgeAll(db, now: Date): Promise<void>;
  export function unreadCount(db): Promise<number>;
  export function scheduledCandidates(db): Promise<{ id: number; kind: AlertKind; severity: Severity; scheduleAt: string; payload: AlertDraft['payload']; route: string | null }[]>; // scheduled_for not null, not acknowledged, scheduled_for >= now
  export function setNotificationIds(db, pairs: { id: number; notificationId: string | null }[]): Promise<void>;
  // evaluate.ts
  export function evaluateAlerts(db: Db, ctx: AlertContext): Promise<{ inserted: number }>;
  ```
  `alerts.payload_json` stores `{ ...payload, route }`; `scheduled_for` stores `scheduleAt`; `severity` the severity; `dedupe_key` the key. Old rows are kept; "one open alert per rule + subject" means: skip a draft whose `dedupeKey` is already open. Daily allowance rows for past dates are acknowledged automatically by `evaluateAlerts` (they are notifications, not inbox items: the inbox shows `daily_allowance` only for today, per the prototype's "€ 23 vandaag" row).

- [ ] **Step 1: Write the failing test**

```ts
import { evaluateAlerts } from '../evaluate';
import { listAlerts, openDedupeKeys } from '@/data/repos/alerts';
import { base } from './fixtures';
import { testDb } from '@/data/testDb';

test('inserts once per dedupe key, second evaluation inserts nothing', async () => {
  const db = await testDb();
  const ctx = base({ newCandidates: [{ id: 9, label: 'Disney+', amountCents: 899, cadence: 'maandelijks', seen: 3, lastDate: '2026-09-11' }] });
  expect((await evaluateAlerts(db, ctx)).inserted).toBeGreaterThan(0);
  const keys = await openDedupeKeys(db);
  expect(keys.has('new_recurring:9')).toBe(true);
  expect((await evaluateAlerts(db, ctx)).inserted).toBe(0);
});
test('acknowledged alerts are not re-inserted while the condition persists', async () => {
  const db = await testDb();
  const ctx = base({ pace: [{ categoryKey: 'uiteten', label: 'Uit eten', spentCents: 9600, limitCents: 9000, status: 'over' }] });
  await evaluateAlerts(db, ctx);
  const [row] = await listAlerts(db); await (await import('@/data/repos/alerts')).acknowledge(db, row.id, new Date());
  expect((await evaluateAlerts(db, ctx)).inserted).toBe(0); // dedupe key seen before (open or acknowledged) within the same cycle
});
```

- [ ] **Step 2: Run** → FAIL. **Step 3: Implement.** `evaluateAlerts`: `const drafts = runRules(ctx); const seen = await seenDedupeKeys(db)` (all keys, open or acknowledged — a re-fire of the same subject in a later cycle has a different key because the key carries the date/cycle start); insert the rest; then `acknowledge` every `daily_allowance` row whose date is before `ctx.today`. Log `inserted` with `log.info`.

- [ ] **Step 4: Wire into `SyncOrchestrator` step 5**: `await evaluateAlerts(db, await buildAlertContext(db, now, { newTransactionIds, closedCycleId }))` inside its own try/catch like every other step. Commit.

```powershell
git add src/app src/data/repos/alerts.ts
git commit -m "6a: evaluateAlerts with dedupe, wired into sync"
```

---

### Task 5: Notification settings (kinds, quiet hours, mute) in `settings`

**Files:**
- Modify: `src/hooks/useNotificationSettings.ts`, `src/screens/settings/Notifications.tsx` (D3), `src/components/sheets/QuietHours.tsx` (D3)
- Reuse (already shipped, closeout C — see docs/DECISIONS.md 2026-09-23): the split settings keys `notifications.kinds` (`Record<KindGroup, boolean>`), `notifications.quiet` (`{ from, to }`, 'HH:MM') and `notifications.mutedUntil` (ISO), and `muteFor24h(db, now)` in `src/data/repos/settings.ts`. The D3 screen and sheet already write these keys; do not add a second store or a second `muteFor24h`.
- Create: `src/app/notifications/settings.ts`, `src/app/notifications/__tests__/settings.test.ts`

**Interfaces:**
- Produces:
  ```ts
  export type KindGroup = 'daily' | 'fixed' | 'payday' | 'wishes' | 'contracts' | 'bank';
  export interface NotificationSettings { groups: Record<KindGroup, boolean>; quiet: { from: string; to: string }; mutedUntil: string | null }   // 'HH:MM'
  export const DEFAULT_NOTIFICATION_SETTINGS: NotificationSettings; // all true except contracts=false (prototype), quiet 22:00–07:00, mutedUntil null
  export function groupOf(kind: AlertKind): KindGroup | null;  // daily: daily_allowance, stale_data · fixed: commitment_due, commitment_risk, commitment_missing, liability_due · payday: payday_save, savings_not_moved, income_missing · wishes: wish_decide, weekly_review · contracts: contract_expiring · bank: bank_session_expiring · null for inbox-only kinds
  export function getNotificationSettings(db): Promise<NotificationSettings>;   // reads notifications.kinds / notifications.quiet / notifications.mutedUntil, defaults merged per key
  export function setNotificationSettings(db, patch: Partial<NotificationSettings>): Promise<void>;   // groups → notifications.kinds, quiet → notifications.quiet, mutedUntil → notifications.mutedUntil
  export { muteFor24h } from '@/data/repos/settings';  // re-export of the shipped one (returns mutedUntil ISO), not a new implementation
  ```

- [ ] **Step 1: Test** `groupOf` for every schedulable kind and `muteFor24h` → `mutedUntil` is `now + 24 h`. **Step 2:** run → FAIL. **Step 3:** implement over the existing keys; make the D3 screen's toggles call `setNotificationSettings` (optimistic via `useMutation` + invalidate `['notification-settings']`), the `Demp 24 uur` button call `muteFor24h` and toast composer `mutedUntil(time)` (`Gedempt tot morgen 14:02`), and the `QuietHours` sheet save `quiet`. Both trigger `NotificationScheduler.reschedule()` afterwards (Task 8). The `Stille uren` row value shows `quiet.from – quiet.to`.

- [ ] **Step 4:** `npx jest src/app/notifications` pass; visual test for `settings-notifications` still green (demo settings row seeded with the defaults). Commit.

```powershell
git add src/app/notifications src/data/repos/settings.ts src/hooks src/screens src/components/sheets
git commit -m "6a: notification settings persisted"
```

---

### Task 6: Pure planner — timing, quiet hours, mute, kind toggles, 56 cap

**Files:**
- Create: `src/app/notifications/plan.ts`, `src/app/notifications/__tests__/plan.test.ts`

**Interfaces:**
- Produces:
  ```ts
  export interface Candidate { id: number; kind: AlertKind; severity: Severity; scheduleAt: string; route: string | null; payload: AlertDraft['payload'] }
  export interface Planned { alertId: number; kind: AlertKind; severity: Severity; fireAt: Date; channel: 'kompas-info' | 'kompas-warn' | 'kompas-critical'; route: string | null; payload: AlertDraft['payload'] }
  export const CAP = 56;
  export const PRIORITY: AlertKind[]; // critical-first ordering per §28.1: commitment_risk, liability_due, bank_session_expiring(expired), income_missing, commitment_due, payday_save, wish_decide, weekly_review, daily_allowance, contract_expiring, bank_session_expiring, stale_data
  export function planNotifications(cands: Candidate[], o: { now: Date; settings: NotificationSettings }): Planned[];
  export function inQuietHours(d: Date, quiet: { from: string; to: string }): boolean;
  export function shiftOutOfQuiet(d: Date, quiet: { from: string; to: string }): Date;   // to the next quiet end
  ```
  Rules: drop candidates whose `fireAt <= now`; drop kinds whose group is off; drop non-critical when `mutedUntil > fireAt`; non-critical inside quiet hours are moved to quiet end (07:00) the same or next morning; critical ignores quiet hours (`commitment_risk`, `liability_due`, expired `bank_session_expiring`, `income_missing`); rolling kinds (`daily_allowance`, `stale_data`) only within 7 days, dated kinds any future date; sort by (severity critical first, then `PRIORITY` index, then `fireAt`), then truncate to `CAP`; at most one planned per alert id.

- [ ] **Step 1: Write the failing tests**

```ts
import { planNotifications, inQuietHours, shiftOutOfQuiet, CAP } from '../plan';
import { DEFAULT_NOTIFICATION_SETTINGS as S } from '../settings';
const now = new Date('2026-09-13T12:00:00+02:00');
const c = (id: number, kind: any, scheduleAt: string, severity: any = 'info'): any => ({ id, kind, severity, scheduleAt, route: '/', payload: {} });

test('quiet hours 22:00–07:00 wrap midnight', () => {
  expect(inQuietHours(new Date('2026-09-13T23:30:00'), S.quiet)).toBe(true);
  expect(inQuietHours(new Date('2026-09-14T06:59:00'), S.quiet)).toBe(true);
  expect(inQuietHours(new Date('2026-09-14T07:30:00'), S.quiet)).toBe(false);
  expect(shiftOutOfQuiet(new Date('2026-09-13T23:30:00'), S.quiet).toISOString()).toBe(new Date('2026-09-14T07:00:00').toISOString());
});
test('tomorrow 07:30 allowance is planned on the info channel', () => {
  const p = planNotifications([c(1, 'daily_allowance', '2026-09-14T07:30:00')], { now, settings: S });
  expect(p).toHaveLength(1); expect(p[0].channel).toBe('kompas-info'); expect(p[0].fireAt.getHours()).toBe(7);
});
test('past, disabled-group and muted candidates are dropped; critical survives mute and quiet hours', () => {
  const settings = { ...S, groups: { ...S.groups, contracts: false }, mutedUntil: '2026-09-14T12:00:00.000Z' };
  const p = planNotifications([
    c(1, 'daily_allowance', '2026-09-13T07:30:00'),                 // past
    c(2, 'contract_expiring', '2026-10-01T09:00:00', 'warn'),       // group off
    c(3, 'daily_allowance', '2026-09-14T07:30:00'),                 // muted
    c(4, 'commitment_risk', '2026-09-13T23:00:00', 'critical'),     // critical, quiet hours, muted → kept as is
  ], { now, settings });
  expect(p.map((x) => x.alertId)).toEqual([4]); expect(p[0].fireAt.getHours()).toBe(23); expect(p[0].channel).toBe('kompas-critical');
});
test('non-critical inside quiet hours moves to 07:00', () => {
  const p = planNotifications([c(1, 'wish_decide', '2026-09-13T22:30:00')], { now, settings: S });
  expect(p[0].fireAt.getHours()).toBe(7); expect(p[0].fireAt.getDate()).toBe(14);
});
test('rolling kinds beyond 7 days are dropped, dated kinds are kept', () => {
  const p = planNotifications([c(1, 'daily_allowance', '2026-09-25T07:30:00'), c(2, 'contract_expiring', '2027-01-16T09:00:00', 'warn')], { now, settings: { ...S, groups: { ...S.groups, contracts: true } } });
  expect(p.map((x) => x.alertId)).toEqual([2]);
});
test('a synthetic week of 90 candidates is capped at 56, critical first', () => {
  const cands = [...Array(80)].map((_, i) => c(i + 1, 'commitment_due', `2026-09-${14 + (i % 6)}T19:00:00`)).concat([...Array(10)].map((_, i) => c(100 + i, 'commitment_risk', '2026-09-14T07:30:00', 'critical')));
  const p = planNotifications(cands, { now, settings: S });
  expect(p).toHaveLength(CAP); expect(p.slice(0, 10).every((x) => x.severity === 'critical')).toBe(true);
});
```

- [ ] **Step 2: Run** → FAIL. **Step 3: Implement** with plain `Date` arithmetic (`shiftOutOfQuiet`: set hours/minutes to `quiet.to`, add a day if the result is not after `d`). Local wall-clock parsing: `new Date('YYYY-MM-DDTHH:MM:SS')` without a zone is local in JS; keep it that way on purpose and say so in a comment (`// ponytail: device-local times; DST shifts by an hour twice a year, acceptable for 07:30 nudges`).

- [ ] **Step 4:** pass, commit.

```powershell
git add src/app/notifications
git commit -m "6a: pure notification planner with quiet hours, mute and cap"
```

---

### Task 7: Platform adapter over expo-notifications

**Files:**
- Create: `src/platform/notifications.ts`, `src/platform/notifications.web.ts`
- Modify: `app.json`

**Interfaces:**
- Produces:
  ```ts
  export interface NotificationsAdapter {
    ensurePermission(): Promise<boolean>;
    ensureChannels(): Promise<void>;                     // Android: kompas-info (DEFAULT), kompas-warn (HIGH), kompas-critical (MAX, bypassDnd)
    cancelAllKompas(): Promise<void>;                    // cancel every scheduled notification whose content.data.app === 'kompas'
    schedule(p: Planned): Promise<string>;               // returns the platform identifier
    onTap(handler: (route: string) => void): () => void; // response listener + last response at cold start
  }
  export const notifications: NotificationsAdapter;
  ```

- [ ] **Step 1: `app.json`** — add `"expo-notifications"` to `plugins` (with `{ "icon": "./assets/notification-icon.png", "color": "#2557D6" }`: a 96 × 96 white-on-transparent mark exported from `brand/`), and `"android": { "permissions": ["POST_NOTIFICATIONS"] }`. Run `npx expo install expo-notifications expo-device`.

- [ ] **Step 2: Implement `src/platform/notifications.ts`** (Expo docs: `scheduleNotificationAsync({ content, trigger: { type: SchedulableTriggerInputTypes.DATE, date } })` returns the identifier; `getAllScheduledNotificationsAsync()`; `cancelScheduledNotificationAsync(id)`; `setNotificationChannelAsync(id, { name, importance })`; `requestPermissionsAsync()`; `addNotificationResponseReceivedListener` and `getLastNotificationResponseAsync` / `clearLastNotificationResponseAsync` for taps):

```ts
import * as Notifications from 'expo-notifications';
import { Platform } from 'react-native';
import type { Planned } from '@/app/notifications/plan';
import { alertCopy } from '@/app/alerts/copy';
import { useSession } from '@/state/session';

Notifications.setNotificationHandler({ handleNotification: async () => ({ shouldShowBanner: true, shouldShowList: true, shouldPlaySound: false, shouldSetBadge: false }) });

export const notifications = {
  async ensurePermission() {
    const cur = await Notifications.getPermissionsAsync();
    if (cur.granted) return true;
    return (await Notifications.requestPermissionsAsync()).granted;
  },
  async ensureChannels() {
    if (Platform.OS !== 'android') return;
    await Notifications.setNotificationChannelAsync('kompas-info', { name: 'Kompas', importance: Notifications.AndroidImportance.DEFAULT });
    await Notifications.setNotificationChannelAsync('kompas-warn', { name: 'Kompas – aandacht', importance: Notifications.AndroidImportance.HIGH });
    await Notifications.setNotificationChannelAsync('kompas-critical', { name: 'Kompas – dringend', importance: Notifications.AndroidImportance.MAX, bypassDnd: true });
  },
  async cancelAllKompas() {
    const all = await Notifications.getAllScheduledNotificationsAsync();
    await Promise.all(all.filter((n) => n.content.data?.app === 'kompas').map((n) => Notifications.cancelScheduledNotificationAsync(n.identifier)));
  },
  async schedule(p: Planned) {
    const { title, body } = alertCopy(p.kind, p.payload, useSession.getState().lang);
    return Notifications.scheduleNotificationAsync({
      content: { title, body, data: { app: 'kompas', alertId: p.alertId, route: p.route } },
      trigger: { type: Notifications.SchedulableTriggerInputTypes.DATE, date: p.fireAt, channelId: p.channel },
    });
  },
  onTap(handler: (route: string) => void) {
    Notifications.getLastNotificationResponseAsync().then((r) => { const route = r?.notification.request.content.data?.route; if (typeof route === 'string') { handler(route); Notifications.clearLastNotificationResponseAsync(); } });
    const sub = Notifications.addNotificationResponseReceivedListener((r) => { const route = r.notification.request.content.data?.route; if (typeof route === 'string') handler(route); });
    return () => sub.remove();
  },
};
```
Channel names are the only user-visible strings not from i18n; they are Android system strings set once — put the three names in the prototype dictionaries and read them with `t('kompas-aandacht')` etc. so the rule holds.

`src/platform/notifications.web.ts` exports the same shape with no-ops (`ensurePermission` → `false`, `schedule` → `'web'`, `onTap` → `() => {}`). Metro picks `.web.ts` on web.

- [ ] **Step 3: Deep link on tap** — in `app/_layout.tsx` inside `AppProviders`: `useEffect(() => notifications.onTap((route) => router.push(route as Href)), [])`. Acknowledge the alert on tap: `acknowledge(getDb(), alertId, new Date())` when `data.alertId` is present (extend the handler to receive `{ route, alertId }`).

- [ ] **Step 4:** `npm run typecheck`; commit.

```powershell
git add app.json assets src/platform app/_layout.tsx package.json package-lock.json
git commit -m "6a: expo-notifications adapter, channels, tap deep links"
```

---

### Task 8: NotificationScheduler.reschedule() — idempotent

**Files:**
- Create: `src/app/notifications/Scheduler.ts`, `src/app/notifications/__tests__/scheduler.test.ts`
- Modify: `src/app/sync/SyncOrchestrator.ts` (step 6 calls it), `src/hooks/useNotificationSettings.ts` (call after any settings change)

**Interfaces:**
- Produces:
  ```ts
  export const NotificationScheduler: { reschedule(db: Db, now?: Date, adapter?: NotificationsAdapter): Promise<{ planned: number; scheduled: number }> };
  ```
  Steps: `ensurePermission` (false → clear all `notification_id`s, return `{ planned, scheduled: 0 }` and log), `ensureChannels`, `cancelAllKompas`, `setNotificationIds(all → null)`, `planNotifications(await scheduledCandidates(db), { now, settings })`, `schedule` each, `setNotificationIds(pairs)`. Every alert row ends with at most one `notification_id`.

- [ ] **Step 1: Write the failing test with a fake adapter**

```ts
import { NotificationScheduler } from '../Scheduler';
import { testDb } from '@/data/testDb';
import { insertAlerts } from '@/data/repos/alerts';
const fake = () => { const store = new Map<string, any>(); let n = 0; return { store,
  ensurePermission: async () => true, ensureChannels: async () => {},
  cancelAllKompas: async () => { store.clear(); },
  schedule: async (p: any) => { const id = `n${++n}`; store.set(id, p); return id; },
  onTap: () => () => {} }; };
test('rescheduling twice leaves exactly one notification per event', async () => {
  const db = await testDb(); const a = fake(); const now = new Date('2026-09-13T12:00:00+02:00');
  await insertAlerts(db, [{ kind: 'daily_allowance', dedupeKey: 'daily_allowance:2026-09-14', severity: 'info', payload: { perDayEuros: 23, daysLeft: 10, fixedCovered: true }, scheduleAt: '2026-09-14T07:30:00', route: '/' }], now);
  await NotificationScheduler.reschedule(db, now, a); await NotificationScheduler.reschedule(db, now, a);
  expect(a.store.size).toBe(1);
  const [p] = [...a.store.values()]; expect(p.fireAt.getHours()).toBe(7); expect(p.fireAt.getMinutes()).toBe(30);
});
test('no permission → nothing scheduled, ids cleared, no throw', async () => {
  const db = await testDb(); const a = { ...fake(), ensurePermission: async () => false };
  await expect(NotificationScheduler.reschedule(db, new Date(), a)).resolves.toEqual({ planned: expect.any(Number), scheduled: 0 });
});
```

- [ ] **Step 2: Run** → FAIL. **Step 3: Implement** as described; default `adapter = notifications` from `src/platform/notifications`. Wire into `SyncOrchestrator` step 6 (own try/catch) and call it after every notification-settings mutation and after wish/contract/commitment edits (Tasks 9–10, Phase 6b) by invalidating a `['reschedule']` mutation — simplest: export `requestReschedule()` that debounces (300 ms) a call to `reschedule(getDb())`.

- [ ] **Step 4:** pass, commit.

```powershell
git add src/app/notifications src/app/sync/SyncOrchestrator.ts src/hooks
git commit -m "6a: idempotent NotificationScheduler wired into sync"
```

---

### Task 9: Inbox on real alerts — acknowledge, deep links, badge

**Files:**
- Modify: `src/hooks/useInbox.ts`, `src/screens/Inbox.tsx` (D1), `src/hooks/useToday.ts` (`inboxUnread` from `unreadCount`), `src/components/AlertRow.tsx` (long-press)

**Interfaces:**
- `useInbox()` returns `{ today: AlertRow[]; earlier: AlertRow[] }` grouped by `created_at` date === today; `useAcknowledge()` mutation invalidates `['inbox']` and `['today']`. Tone: `severity` → `default | warn | critical`; `read` = `acknowledged_at !== null`. Row press: `acknowledge` then `router.push(route)` when route is set, else just acknowledge. Long-press: `t('markeer-als-gelezen')` (UI spec §4 AlertRow) via the `Dialog`-less action sheet: a `Toast` with action is enough (`toast(t('gemarkeerd-als-gelezen'))`). Empty → existing empty state.
- Demo fixture: the seeded `alerts` rows already carry `kind`, `dedupe_key`, `payload_json` and `acknowledged_at` matching the prototype rows (added in Stage 0 Task 7; if Stage 0 seeded only `title/body`, extend the fixture rows now with `kind` + `payload_json` so `alertCopy` reproduces the same text — the visual test proves it).

- [ ] **Step 1:** Replace the demo-only hook; run `npx playwright test -c tools/design-sync/playwright.config.ts -g "inbox|today"` → green (copy from `alertCopy` must equal the fixture text in three languages; fix composers, not the fixture).
- [ ] **Step 2:** On the phone: sync, open Inbox, tap `new_recurring` → lands on `/plan/confirm`, row turns read. Commit.

```powershell
git add src/hooks src/screens src/components src/data/demo
git commit -m "6a: inbox on real alerts with acknowledge and deep links"
```

---

### Task 10: Contracts — engine dates, repo, screen, sheet, rule wiring (F24)

**Files:**
- Create: `src/engine/contracts.ts`, `src/engine/__tests__/contracts.test.ts`, `src/data/repos/contracts.ts`
- Modify: `src/hooks/useContracts.ts`, `src/screens/PlanContracts.tsx` (D2), `src/components/sheets/ContractEdit.tsx` (D2), `src/i18n/compose.ts`

**Interfaces:**
- Produces:
  ```ts
  // engine/contracts.ts
  export type ContractKind = 'energie' | 'zorg' | 'telefoon' | 'internet' | 'verzekering' | 'anders';
  export function noticeDeadline(endDate: string, noticeDays: number): string;               // endDate − noticeDays
  export function contractAlertDates(endDate: string, noticeDays: number): [string, string]; // [deadline − 14, deadline]
  export function healthInsuranceEnd(now: Date): string;      // always 31 Dec of the current year (§15.10)
  export function switchWindow(kind: ContractKind, now: Date): { from: string; to: string } | null; // zorg: 12 Nov – 31 Dec, else null
  export function contractStatus(c: { endDate: string | null; noticeDays: number }, now: Date): 'monthly' | 'ok' | 'expiring' | 'deadline_passed'; // expiring when today ≥ deadline − 60
  // repos/contracts.ts
  export function listContracts(db, f?: { active?: boolean }): Promise<ContractRow[]>;   // joined with commitments for label/amount/category key
  export function upsertContract(db, c: { id?: number; label: string; kind: ContractKind; provider: string; commitmentId: number | null; endDate: string | null; noticeDays: number; notes?: string }): Promise<number>;
  export function deactivateContract(db, id: number): Promise<void>;
  ```

- [ ] **Step 1: Write the failing engine test**

```ts
import { noticeDeadline, contractAlertDates, switchWindow, contractStatus, healthInsuranceEnd } from '../contracts';
test('Eneco: end 1 Mar 2027, 30 days notice → deadline 30 Jan, alerts 16 Jan and 30 Jan', () => {
  expect(noticeDeadline('2027-03-01', 30)).toBe('2027-01-30');
  expect(contractAlertDates('2027-03-01', 30)).toEqual(['2027-01-16', '2027-01-30']);
});
test('a contract 40 days before its notice deadline is "expiring"', () => {
  expect(contractStatus({ endDate: '2026-11-22', noticeDays: 30 }, new Date('2026-09-13T12:00:00+02:00'))).toBe('expiring'); // deadline 23 Oct, 40 days away
  expect(contractStatus({ endDate: null, noticeDays: 30 }, new Date())).toBe('monthly');
});
test('health insurance ends 31 Dec with a switch window 12 Nov–31 Dec', () => {
  expect(healthInsuranceEnd(new Date('2026-09-13'))).toBe('2026-12-31');
  expect(switchWindow('zorg', new Date('2026-09-13'))).toEqual({ from: '2026-11-12', to: '2026-12-31' });
  expect(switchWindow('energie', new Date('2026-09-13'))).toBeNull();
});
```

- [ ] **Step 2: Run** → FAIL. **Step 3: Implement** engine (pure, `addDays` from `@/lib/dates`) and repo. In `buildAlertContext` (Task 1), `contracts` comes from `listContracts({ active: true })`; `zorg` contracts with `endDate` null get `healthInsuranceEnd(now)`.

- [ ] **Step 4: Screen and sheet on real data.** `useContracts()` → rows: tile icon by kind (`energie` → `zap` / `potjes` colour, `zorg` & `verzekering` → `shield`, `telefoon` → `chat`, `internet` → `globe`), title `label` (`Energie · Eneco`), status chip `tight` composer `endsOn(formatDay(endDate))` when `contractStatus === 'expiring'`, second line composers: `perMonthNotice(amountCents, noticeDays)` (`€ 145 per maand · opzegtermijn 30 dagen`), `perMonthSwitch(amountCents, from, to)` for zorg, `perMonthEndsNotice(...)`, `perMonthMonthly(amountCents)` for `monthly`; header meta composer `contractsSummary(n, expiring)` (`5 contracten · 1 loopt binnenkort af`). `ContractEdit` sheet: kind chips (`t('energie')`, `t('zorg')`, `t('telefoon')`, `t('internet')`, `t('verzekering')`, `t('anders')`), provider field, end date field (`yyyy-MM-dd` typed; native `DateTimePicker` is not installed — a text field validated with a regex is enough, `ponytail:` note), notice days numeric field, linked fixed cost chip picker (from `listCommitments`), the info line composer `reminderLine(formatDay(deadline))` (`Melding 14 dagen vóór de opzegdeadline (30 jan) en op de dag zelf.`), save → `upsertContract` → invalidate `['contracts']` → `requestReschedule()` → toast `t('opgeslagen')`. `Contract toevoegen` opens the sheet empty.

- [ ] **Step 5:** `npx playwright test … -g "plan-contracts"` green; on the phone add a contract ending in 70 days with 30 days notice → after sync, Inbox has no row yet (alert dates are 26 and 40 days ahead) but `getAllScheduledNotificationsAsync` shows two `contract_expiring` entries (check via Settings → Diagnostics "Geplande meldingen" list added in Task 11). Commit.

```powershell
git add src/engine src/data/repos/contracts.ts src/hooks src/screens src/components/sheets src/i18n
git commit -m "6a: contracts on real data with expiry rule (F24)"
```

---

### Task 11: Diagnostics — scheduled notifications list and permission state

**Files:**
- Modify: `src/screens/SettingsDiagnostics.tsx` (D3), `src/hooks/useDiagnostics.ts`

- [ ] **Step 1:** Add a section `t('meldingen')` to Diagnostics with: permission state (`t('toegestaan')` / `t('geweigerd')` — add both strings via the prototype if missing), count of scheduled Kompas notifications from `notifications.list()` (add `list(): Promise<{ id: string; fireAt: Date; kind: string }[]>` to the adapter, reading `getAllScheduledNotificationsAsync` and filtering `data.app === 'kompas'`), and the next five as `ListRow`s (`kind` · `fireAt` formatted). Web adapter returns `[]`. This section is not on the prototype's `settings-diagnostics` reference: render it only when not in demo mode so the visual test stays green, and file a prototype addition in the PR description (AGENTS.md §5).
- [ ] **Step 2:** Commit.

```powershell
git add src/screens src/hooks src/platform
git commit -m "6a: diagnostics shows scheduled notifications"
```

---

### Task 12: Device verification and PR

- [ ] **Step 1: Permission prompt** — first app open after this build asks for notification permission (Android 13+); decline → Diagnostics shows `geweigerd`, no crash, inbox still fills.
- [ ] **Step 2: Fire with the app closed** — sync at, say, 21:00; confirm Diagnostics lists `daily_allowance` for tomorrow 07:30; force-stop the app; next morning the notification arrives with title `€ 23 vandaag`; tapping it opens Today and the inbox row is read.
- [ ] **Step 3: Idempotence** — pull-to-refresh three times; Diagnostics count does not grow; `adb shell dumpsys notification --noredact | grep kompas` (or the Diagnostics list) shows one entry per event.
- [ ] **Step 4: Quiet hours and mute** — set quiet 22:00–07:00, create a wish whose `decide_after` is today (Phase 6b provides the sheet; until then insert via the demo toggle off + a test alert with `scheduleAt` 22:30) → planned at 07:00 next day; `Demp 24 uur` → Diagnostics list drops every non-critical entry.
- [ ] **Step 5: Contract** — add a contract 40 days before its notice deadline → two scheduled `contract_expiring` entries (26 and 40 days ahead), both in the Diagnostics list.
- [ ] **Step 6:** `npm test`, `npm run typecheck`, `npm run drift`, full visual run green. PR "Phase 6a: alerts, notifications, inbox, contracts" with the drift output, the visual summary, and the two prototype additions raised (Diagnostics notifications section, three channel names).

## Phase exit checklist (phone spec §17 Phase 6, this third)

- Tomorrow's 07:30 allowance notification is scheduled after a sync and fires with the app closed.
- Rescheduling twice leaves exactly one notification per event.
- A contract 40 days from its notice deadline schedules `contract_expiring` (14 days before the deadline and on the deadline).
- The planner never schedules more than 56 (unit test with 90 candidates).
- Quiet hours shift non-critical notifications to 07:00; `commitment_risk` and expired `bank_session_expiring` ignore them; `Demp 24 uur` suppresses non-critical scheduling for 24 h.
- Every rule kind in §12.2 has a pure function with a unit test; the inbox shows each open alert once with the §10 copy in the app language; tapping deep-links to the right screen.
- Visual test green for `inbox`, `inbox-empty`, `settings-notifications`, `plan-contracts` in EN/NL/AR.
