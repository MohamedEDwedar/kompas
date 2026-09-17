# Kompas Phase 6b — Behavioural loop Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** The five behavioural features work on real data: pre-purchase check (quick action, share target), pay-yourself-first with standing-order verification, wishlist with cooling-off, weekly review with housekeeping, and cash logging counted as variable spend.

**Architecture:** Pure engine functions (`purchaseCheck`, `wishlist`, `review`, cash rule in `budget`) fed by repositories; alert rule inputs for `wish_decide`, `weekly_review`, `payday_save`, `savings_not_moved` are supplied through the `AlertContext` that Phase 6a built; the `SyncOrchestrator` step `verifyPaydaySavings()` is implemented here. Screens and sheets from D1/D2 (`Check`, `Wish`, `Cash`, `WishDecide`, `PlanWishlist`, `WeeklyReview`, Today's `ReviewCard` and payday banner) switch from fixture-derived models to hooks; demo mode keeps rendering the same pixels.

**Tech Stack:** Expo (expo-sharing for the share target, expo-linking, expo-notifications via 6a's scheduler), drizzle-orm, @tanstack/react-query, zustand, jest-expo.

**Spec:** `docs/superpowers/specs/2026-09-17-kompas-app-design.md` §5–§6 (stage 6); `kompas-phone-spec.md` §6 (`wishlist`, `cash_log`, `goals`, `cycles`), §7 (step 4 `verifyPaydaySavings`), §11.5, §12.2 rows `payday_save`, `savings_not_moved`, `wish_decide`, `weekly_review`, §15.1, §15.2, §15.5, §15.6, §15.14, §17 Phase 6 acceptance; `kompas-build-spec.md` §21.1, §21.2, §21.5, §21.6, §21.14; `kompas-ui-spec.md` §5.2 (Today states), §5.15, line 384 (Wensenlijst rows and decide sheet); prototype `5-sheets.html` (`sh-check`, `sh-wish`, `sh-cash`, `sh-decide`), `3-scan-plan.html` 226–238 (`s-plan-wishlist`), `4-insights-settings.html` 99–113 (`s-review`), `4b-extra-screens.html` 1–27 (`s-today-payday`), `7-js.html` `runCheck()`.

## Global Constraints

- Names of repositories, hooks, composers or engine helpers that this plan uses but no earlier plan defines are created in the task that first uses them, with the signature given at the use site, in the module named there; do not invent a different name for the same thing.
- Stage 0, D1–D3, Phases 1–5 and 6a are done. Assumed 6a interfaces (verify names in `src/app/alerts/` before starting; if they differ, adapt this plan's imports, not 6a):
  ```ts
  // src/app/alerts/context.ts
  export interface AlertContext { now: Date; cycle: Cycle; today: TodayModel; /* 6a fields … */ }
  export function buildAlertContext(db: Db, now: Date): Promise<AlertContext>;
  // src/app/alerts/rules.ts
  export type AlertDraft = { kind: string; dedupeKey: string; severity: 'info' | 'warn' | 'critical'; payload: Record<string, unknown>; scheduledFor?: string; route?: string };
  export const RULES: Record<string, (ctx: AlertContext) => AlertDraft[]>;   // keyed by kind; 6a left wish_decide, weekly_review, payday_save, savings_not_moved returning []
  // src/app/alerts/store.ts
  export function upsertAlerts(db: Db, drafts: AlertDraft[]): Promise<void>;  // idempotent on dedupe_key
  // src/app/notifications/Scheduler.ts
  export const NotificationScheduler: { reschedule(db: Db, now: Date): Promise<void> };
  // src/app/sync/SyncOrchestrator.ts has a step `await verifyPaydaySavings(db, now)` imported from src/app/payday.ts (stub returning void until this plan).
  ```
- No hex/rgb literals outside `theme/`; no inline user-facing text; Dutch literals only in `src/i18n/compose.ts`; `t('<id>')` ids must exist in `i18n/nl.json` (check with `node -e "console.log(require('./i18n/nl.json')['<id>'])"`).
- Engine (`src/engine/`) stays pure: no React, no `src/data`, `now` passed in.
- Money integer cents; dates `yyyy-MM-dd`; timestamps ISO UTC.
- Tone rules (phone spec §12.3): facts only, no exclamation marks, no "again/still/only".
- The visual test (`npm run visual`) stays green for all 61 screens; demo mode keeps its fixture values. Run `npm run drift` before every commit.
- Commit after every task with the attribution lines from the session's system reminder.

## File structure

```
src/engine/purchaseCheck.ts                 rewritten to §11.5 (verdict fine|tight|over)
src/engine/wishlist.ts                      decideAfter(), matchWish(), extendDecide()
src/engine/review.ts                        buildWeeklyReview() pure
src/engine/budget.ts                        + variableSpendWithCash()
src/engine/__tests__/{purchaseCheck,wishlist,review,cash}.test.ts
src/data/repos/wishlist.ts · cashLog.ts · review.ts (+ goals.ts additions)
src/hooks/usePurchaseCheck.ts · useWishlist.ts · useReview.ts (replaces the D1 stub) · useToday.ts (showReview, paydayBanner)
src/app/payday.ts                           detectPayday(), verifyPaydaySavings()
src/app/alerts/rules.wishlist.ts · rules.review.ts · rules.payday.ts   (registered into RULES)
src/app/share.ts                            parseSharedText(), useShareTarget()
src/components/sheets/Check.tsx · Wish.tsx · Cash.tsx · WishDecide.tsx   (wired to hooks)
src/components/Verdict.tsx                  word: 'fine' | 'tight' | 'over'
src/screens/PlanWishlist.tsx · WeeklyReview.tsx · Today.tsx            (hooks instead of fixture views)
src/i18n/compose.ts                         + composers listed per task
app.json                                    expo-sharing plugin + Android SEND intent filter
```

---

### Task 1: `purchaseCheck` aligned to §11.5

**Files:**
- Modify: `src/engine/purchaseCheck.ts`, `src/engine/__tests__/purchaseCheck.test.ts`, `src/components/Verdict.tsx`, `src/components/sheets/Check.tsx`, `src/i18n/compose.ts`

**Interfaces:**
- Produces:
  ```ts
  export interface CheckInput { amountCents: number; safeCents: number; dailyAllowanceCents: number; daysLeft: number; category?: { key: string; label: string; spentCents: number; limitCents: number }; newCommitmentRisk?: boolean }
  export interface CheckResult { verdict: 'fine' | 'tight' | 'over'; allowanceDays: number; categoryAfterCents?: number; categoryAfterRatio?: number; safeAfterCents: number; dailyAfterCents: number }
  export function purchaseCheck(i: CheckInput): CheckResult;
  // Verdict now takes the engine verdict; words come from t('past') | t('krap') | t('niet-nu')
  export function Verdict(p: { word: 'fine' | 'tight' | 'over'; lines: string[] }): JSX.Element;
  // compose.ts
  export const daysOfAllowance = (days: number, lang?: Lang) => tr(`Dit is ${fmtDays(days)} dag van je dagbudget.`, lang); // fmtDays: 1 decimal, comma, no trailing ,0
  export const categoryAfter = (label: string, afterCents: number, limitCents: number, lang?: Lang) => tr(`${label} staat dan op ${formatCents(afterCents, { whole: true })} van ${formatCents(limitCents, { whole: true })}.`, lang);
  export const thenPerDay = (cents: number, lang?: Lang) => tr(`Daarna ${formatCents(cents, { whole: true })} per dag tot salaris.`, lang);
  export const belowZeroBy = (cents: number, lang?: Lang) => tr(`Je zit dan ${formatCents(cents, { whole: true })} onder nul deze periode.`, lang);
  ```

- [ ] **Step 1: Replace the test file**

```ts
import { purchaseCheck } from '../purchaseCheck';
const base = { safeCents: 41230, dailyAllowanceCents: 2300, daysLeft: 11 };
test('§11.5 quantities', () => {
  const r = purchaseCheck({ ...base, amountCents: 8000, category: { key: 'kleding', label: 'Kleding', spentCents: 9600, limitCents: 15000 } });
  expect(r.allowanceDays).toBeCloseTo(3.478, 2);
  expect(r.categoryAfterCents).toBe(17600);
  expect(r.categoryAfterRatio).toBeCloseTo(1.173, 2);
  expect(r.safeAfterCents).toBe(33230);
  expect(r.dailyAfterCents).toBe(3021);
});
test('tight when the category limit is exceeded', () => {
  expect(purchaseCheck({ ...base, amountCents: 8000, category: { key: 'kleding', label: 'Kleding', spentCents: 9600, limitCents: 15000 } }).verdict).toBe('tight');
});
test('fine when safe after ≥ 0, category within limit and daily after ≥ half the allowance', () => {
  expect(purchaseCheck({ ...base, amountCents: 2000, category: { key: 'overig', label: 'Overig', spentCents: 2200, limitCents: 8000 } }).verdict).toBe('fine');
});
test('tight when daily after drops below 50 % of the allowance', () => {
  expect(purchaseCheck({ ...base, amountCents: 30000 }).verdict).toBe('tight'); // (41230−30000)/11 = 1021 < 1150
});
test('over when safe after < 0 or a commitment becomes at risk', () => {
  expect(purchaseCheck({ ...base, amountCents: 50000 }).verdict).toBe('over');
  expect(purchaseCheck({ ...base, amountCents: 100, newCommitmentRisk: true }).verdict).toBe('over');
});
test('dailyAfter never negative; zero days left divides safely', () => {
  expect(purchaseCheck({ ...base, amountCents: 50000 }).dailyAfterCents).toBe(0);
  expect(purchaseCheck({ ...base, daysLeft: 0, amountCents: 100 }).dailyAfterCents).toBe(41130);
});
```

- [ ] **Step 2: Run** → `npx jest src/engine/__tests__/purchaseCheck` → FAIL (old shape).

- [ ] **Step 3: Implement**

```ts
export interface CheckInput { amountCents: number; safeCents: number; dailyAllowanceCents: number; daysLeft: number; category?: { key: string; label: string; spentCents: number; limitCents: number }; newCommitmentRisk?: boolean }
export interface CheckResult { verdict: 'fine' | 'tight' | 'over'; allowanceDays: number; categoryAfterCents?: number; categoryAfterRatio?: number; safeAfterCents: number; dailyAfterCents: number }

export function purchaseCheck(i: CheckInput): CheckResult {
  const allowanceDays = i.dailyAllowanceCents > 0 ? i.amountCents / i.dailyAllowanceCents : Infinity;
  const safeAfterCents = i.safeCents - i.amountCents;
  const dailyAfterCents = i.daysLeft > 0 ? Math.round(Math.max(0, safeAfterCents) / i.daysLeft) : Math.max(0, safeAfterCents);
  const categoryAfterCents = i.category ? i.category.spentCents + i.amountCents : undefined;
  const categoryAfterRatio = i.category && i.category.limitCents > 0 ? categoryAfterCents! / i.category.limitCents : undefined;
  let verdict: CheckResult['verdict'] = 'fine';
  if (safeAfterCents < 0 || i.newCommitmentRisk) verdict = 'over';
  else if ((categoryAfterRatio ?? 0) > 1 || dailyAfterCents < 0.5 * i.dailyAllowanceCents) verdict = 'tight';
  return { verdict, allowanceDays, categoryAfterCents, categoryAfterRatio, safeAfterCents, dailyAfterCents };
}
```

- [ ] **Step 4: Update `Verdict` and the `Check` sheet**

`Verdict` maps `fine → t('past')`, `tight → t('krap')`, `over → t('niet-nu')` and the background `statusColor(word).bg` (over → `over-bg`). `Check.tsx` builds lines with the composers: `daysOfAllowance(r.allowanceDays)`, `categoryAfter(label, r.categoryAfterCents, limit)` when a category is chosen, and `r.safeAfterCents >= 0 ? thenPerDay(r.dailyAfterCents) : belowZeroBy(-r.safeAfterCents)` as the muted last line. The demo reference (`sh-check.png`: € 80, Kleding, "Past.") shows the prototype's own rule; with §11.5 the same input is `tight` ("Krap."). Sheets are not in the visual test; record in `docs/DECISIONS.md` that the prototype sheet copy is superseded by §11.5 and re-push the sheet through the design-change path (prototype `runCheck()` → §11.5 rule) in this task: edit `7-js.html` `runCheck()` to the §11.5 thresholds, `python prototype/build.py`, regenerate `design/` references for `sh-check` and `sh-decide` per `tools/design-sync/README.md`.

`newCommitmentRisk` input: `usePurchaseCheck` (Task 2) computes it with the Phase 3 projection (`projectCommitments(balanceCents - amountCents, …)` from `src/engine/projection.ts`; if that export is named differently, use the Phase 3 function that returns per-commitment `risk`).

- [ ] **Step 5: Run tests, commit**

```powershell
npx jest src/engine src/components; npm run drift
git add src/engine src/components src/i18n prototype design i18n theme docs/DECISIONS.md
git commit -m "Phase 6b: pre-purchase check per §11.5"
```

---

### Task 2: `usePurchaseCheck` hook and the Check quick action on real data

**Files:**
- Create: `src/hooks/usePurchaseCheck.ts`, `src/hooks/__tests__/usePurchaseCheck.test.ts`
- Modify: `src/components/sheets/Check.tsx`

**Interfaces:**
- Produces:
  ```ts
  export function usePurchaseCheck(): { run(amountCents: number, categoryKey?: string): CheckResult | null; ready: boolean; categories: { key: string; label: string }[] };
  export function buildCheckInput(today: TodayModel, budgets: BudgetRow[], amountCents: number, categoryKey: string | undefined, risk: (balanceAfter: number) => boolean): CheckInput; // pure, exported for tests
  ```
- Consumes: `useToday()` (`hero.safeCents`, `hero.perDayCents` — add `perDayCents` to `TodayModel.hero` if Phase 3 did not), `listBudgetsWithSpend`.

- [ ] **Step 1: Test `buildCheckInput`**

```ts
import { buildCheckInput } from '../usePurchaseCheck';
test('maps Today and the budget row into CheckInput', () => {
  const today: any = { hero: { safeCents: 41230, perDayCents: 2300 }, cycle: { left: 11 }, balance: { cents: 181240 } };
  const budgets: any = [{ key: 'kleding', label: 'Kleding', spentCents: 9600, limitCents: 15000 }];
  const i = buildCheckInput(today, budgets, 8000, 'kleding', (after) => after < 100000);
  expect(i).toEqual({ amountCents: 8000, safeCents: 41230, dailyAllowanceCents: 2300, daysLeft: 11, category: { key: 'kleding', label: 'Kleding', spentCents: 9600, limitCents: 15000 }, newCommitmentRisk: false });
});
```

- [ ] **Step 2: Run → FAIL. Implement**

`buildCheckInput` as above (`newCommitmentRisk = risk(today.balance.cents - amountCents)`). `usePurchaseCheck` reads `useToday()` and `useQuery(['budgets', cycle])`, and `risk` from the Phase 3 projection over `listCommitments`. `Check.tsx`: `AmountInput` → `run(cents, categoryKey)` on every change (debounce not needed; pure and cheap); category picker lists `categories` (variable budgets). The sticky `t('zet-op-wensenlijst')` button calls `addWish` from Task 4 with the amount and label `t('wens')`-less: label field is absent on the Check sheet, so pass `label: categoryLabel ?? t('wens')` and open the `wish` sheet prefilled instead (`openSheet('wish', { amountCents, categoryKey })`).

- [ ] **Step 3: Run, commit**

```powershell
git add src/hooks src/components/sheets/Check.tsx
git commit -m "Phase 6b: Check sheet on real data"
```

---

### Task 3: Share target → prefilled check

**Files:**
- Create: `src/app/share.ts`, `src/app/__tests__/share.test.ts`
- Modify: `app.json`, `app/_layout.tsx`
- Install: `npx expo install expo-sharing`

**Interfaces:**
- Produces:
  ```ts
  export function parseSharedText(text: string): { amountCents: number | null; label: string | null; url: string | null };
  export function useShareTarget(): void; // on mount and on foreground: reads shared payloads, opens sheet 'check' with { amountCents, label, url }
  ```
- Docs (Context7, expo-sharing): `Sharing.getSharedPayloads()` "Returns raw data shared with the app. Returns an empty array if no data has been shared with the app." → `SharePayload[]` with `mimeType` (default `text/plain`), `shareType` (`text` | `url` | `file` …), `value` ("For `text`, this is the message body. For `url`, this is the URL string."). `Sharing.getResolvedSharedPayloadsAsync()` adds URL metadata (may need network). iOS activation rules are plugin options (`supportsText`, `supportsWebUrlWithMaxCount`); Android needs an intent filter.

- [ ] **Step 1: Test the parser**

```ts
import { parseSharedText } from '../share';
test('euro amounts in shared text', () => {
  expect(parseSharedText('Nike Air Max 90 € 129,95 https://www.zalando.nl/x')).toEqual({ amountCents: 12995, label: 'Nike Air Max 90', url: 'https://www.zalando.nl/x' });
  expect(parseSharedText('€79')).toEqual({ amountCents: 7900, label: null, url: null });
  expect(parseSharedText('https://bol.com/p/1')).toEqual({ amountCents: null, label: null, url: 'https://bol.com/p/1' });
  expect(parseSharedText('Koptelefoon EUR 249.00')).toEqual({ amountCents: 24900, label: 'Koptelefoon', url: null });
});
```

- [ ] **Step 2: Run → FAIL. Implement**

```ts
import * as Sharing from 'expo-sharing';
import { useEffect } from 'react';
import { AppState } from 'react-native';
import { useOverlay } from '@/state/overlay';
import { log } from '@/lib/log';

const AMOUNT = /(?:€|eur)\s?(\d{1,5}(?:[.,]\d{2})?)|(\d{1,5}(?:[.,]\d{2})?)\s?(?:€|eur)/i;
const URL = /https?:\/\/\S+/i;

export function parseSharedText(text: string) {
  const url = URL.exec(text)?.[0] ?? null;
  const m = AMOUNT.exec(text);
  const raw = m?.[1] ?? m?.[2] ?? null;
  const amountCents = raw ? Math.round(parseFloat(raw.replace(',', '.')) * 100) : null;
  let label: string | null = text.replace(URL, '').replace(AMOUNT, '').replace(/\s+/g, ' ').trim() || null;
  if (label && label.length > 60) label = label.slice(0, 60);
  return { amountCents, label, url };
}

export function useShareTarget() {
  const openSheet = useOverlay((s) => s.openSheet);
  useEffect(() => {
    const check = () => {
      const payloads = Sharing.getSharedPayloads();
      if (!payloads.length) return;
      const text = payloads.map((p) => p.value ?? '').join(' ');
      const parsed = parseSharedText(text);
      log.info('share target', parsed);
      openSheet('check', parsed);
    };
    check();
    const sub = AppState.addEventListener('change', (s) => s === 'active' && check());
    return () => sub.remove();
  }, [openSheet]);
}
// ponytail: getSharedPayloads() is re-read on every foreground; if expo-sharing exposes a share event listener in the installed SDK, use it instead and drop the AppState hook.
```

`app.json`: add the plugin and the Android intent filter:
```json
"plugins": [["expo-sharing", { "ios": { "activationRules": { "supportsText": true, "supportsWebUrlWithMaxCount": 1 } } }]],
"android": { "intentFilters": [{ "action": "SEND", "data": [{ "mimeType": "text/plain" }], "category": ["DEFAULT"] }] }
```
(Check the installed `expo-sharing` README for the exact plugin option names; the iOS shape above follows `ActivationRuleOptions` from the docs.) Call `useShareTarget()` inside `AppProviders`. `Check.tsx` accepts `props.amountCents`/`props.label` from the overlay store and shows the label as a meta line under the title when present. Web: `getSharedPayloads` is not available; guard with `Platform.OS !== 'web'`.

- [ ] **Step 3: Verify on the phone**

`npx expo prebuild --platform android && npx expo run:android --device`; share "Sneakers € 80" from any app → Kompas opens the Check sheet with € 80 and "Sneakers".

- [ ] **Step 4: Commit**

```powershell
git add app.json src/app app/_layout.tsx src/components/AppProviders.tsx src/components/sheets/Check.tsx package.json package-lock.json
git commit -m "Phase 6b: share target opens a prefilled check"
```

---

### Task 4: Wishlist engine, repository and CRUD

**Files:**
- Create: `src/engine/wishlist.ts`, `src/engine/__tests__/wishlist.test.ts`, `src/data/repos/wishlist.ts`, `src/hooks/useWishlist.ts`
- Modify: `src/components/sheets/Wish.tsx`, `src/i18n/compose.ts`

**Interfaces:**
- Produces:
  ```ts
  // engine
  export const COOLOFF_DAYS = 7, COOLOFF_LONG_DAYS = 14, COOLOFF_LONG_FROM_CENTS = 25000;
  export function decideAfter(amountCents: number, createdAt: string, cooloffDays?: number): string;  // yyyy-MM-dd
  export function extendDecide(decideAfter: string, days?: number): string;
  export interface WishRow { id: number; label: string; amountCents: number; categoryId: number | null; url: string | null; createdAt: string; decideAfter: string; status: 'parked' | 'bought' | 'dropped'; decidedAt: string | null; transactionId: number | null }
  export function matchWish(wishes: WishRow[], tx: { id: number; amountCents: number; displayName: string; bookingDate: string }): WishRow | null; // parked or bought-unlinked, |amount| within 2 %, booked ≥ createdAt, label word in merchant or merchant word in label
  export function daysUntilDecide(w: WishRow, now: Date): number; // ≤ 0 → "beslis nu"
  export function parkedTotal(wishes: WishRow[]): number;
  // repo
  export function listWishes(db, status?: WishRow['status']): Promise<WishRow[]>;
  export function addWish(db, w: { label: string; amountCents: number; categoryId?: number | null; url?: string | null }, now: Date): Promise<number>;
  export function updateWish(db, id: number, patch: Partial<Pick<WishRow, 'status' | 'decidedAt' | 'transactionId' | 'decideAfter'>>): Promise<void>;
  // hook
  export function useWishlist(): { wishes: WishRow[]; parkedCents: number; add(...): Promise<void>; decide(id, outcome: 'bought' | 'dropped' | 'wait'): Promise<void> } & UseQueryResult;
  // compose
  export const decideIn = (days: number, lang?: Lang) => tr(days <= 0 ? 'beslis nu' : `beslis over ${days} dagen`, lang);
  export const parked = (cents: number, lang?: Lang) => tr(`${formatCents(cents, { whole: true })} geparkeerd`, lang);
  export const parkedUntil = (day: string, lang?: Lang) => tr(`Geparkeerd tot ${day}`, lang);
  export const moreDaysUntil = (days: number, day: string, lang?: Lang) => tr(`Nog ${days} dagen, tot ${day}`, lang);
  export const boughtAs = (label: string, lang?: Lang) => tr(`Gekocht, genoteerd als ${label}`, lang);
  ```
- Setting `wishlist.cooloff_days` (default 7) read through `getSetting`.

- [ ] **Step 1: Tests**

```ts
import { decideAfter, extendDecide, matchWish, daysUntilDecide, parkedTotal } from '../wishlist';
const w = (o: any) => ({ id: 1, label: 'Sneakers', amountCents: 8000, categoryId: 6, url: null, createdAt: '2026-09-06', decideAfter: '2026-09-13', status: 'parked', decidedAt: null, transactionId: null, ...o });
test('7 days, 14 days from € 250', () => {
  expect(decideAfter(8000, '2026-09-06')).toBe('2026-09-13');
  expect(decideAfter(24900, '2026-09-13')).toBe('2026-09-27');
  expect(decideAfter(25000, '2026-09-13')).toBe('2026-09-27');
  expect(decideAfter(8000, '2026-09-06', 3)).toBe('2026-09-09');
});
test('wait adds 7 days', () => { expect(extendDecide('2026-09-13')).toBe('2026-09-20'); });
test('matching a transaction marks the wish', () => {
  const tx = { id: 9, amountCents: -7995, displayName: 'Zalando Sneakers', bookingDate: '2026-09-14' };
  expect(matchWish([w({})], tx)?.id).toBe(1);
  expect(matchWish([w({ status: 'dropped' })], tx)).toBeNull();
  expect(matchWish([w({})], { ...tx, amountCents: -5000 })).toBeNull();
  expect(matchWish([w({ createdAt: '2026-09-20' })], tx)).toBeNull();
});
test('days until decide and parked total', () => {
  expect(daysUntilDecide(w({}), new Date('2026-09-13T12:00:00+02:00'))).toBe(0);
  expect(daysUntilDecide(w({ decideAfter: '2026-09-27' }), new Date('2026-09-13T12:00:00+02:00'))).toBe(14);
  expect(parkedTotal([w({}), w({ id: 2, amountCents: 24900 }), w({ id: 3, status: 'bought' })])).toBe(32900);
});
```

- [ ] **Step 2: Run → FAIL. Implement**

```ts
import { addDays, toIso } from '@/lib/dates';
export const COOLOFF_DAYS = 7, COOLOFF_LONG_DAYS = 14, COOLOFF_LONG_FROM_CENTS = 25000;
export function decideAfter(amountCents: number, createdAt: string, cooloffDays = COOLOFF_DAYS): string {
  return addDays(createdAt, amountCents >= COOLOFF_LONG_FROM_CENTS ? Math.max(cooloffDays, COOLOFF_LONG_DAYS) : cooloffDays);
}
export const extendDecide = (d: string, days = COOLOFF_DAYS) => addDays(d, days);
const words = (s: string) => s.toLowerCase().split(/[^a-z0-9à-ÿ]+/).filter((x) => x.length >= 3);
export function matchWish(wishes: WishRow[], tx: { id: number; amountCents: number; displayName: string; bookingDate: string }): WishRow | null {
  const amt = Math.abs(tx.amountCents);
  const m = words(tx.displayName);
  return wishes.find((w) => (w.status === 'parked' || (w.status === 'bought' && !w.transactionId)) && tx.bookingDate >= w.createdAt
    && Math.abs(amt - w.amountCents) <= Math.max(50, w.amountCents * 0.02)
    && words(w.label).some((x) => m.includes(x))) ?? null;
}
export function daysUntilDecide(w: WishRow, now: Date): number {
  return Math.max(0, Math.round((new Date(w.decideAfter).getTime() - new Date(toIso(now)).getTime()) / 86_400_000));
}
export const parkedTotal = (ws: WishRow[]) => ws.filter((w) => w.status === 'parked').reduce((a, w) => a + w.amountCents, 0);
```
Repo functions are straight Drizzle over `schema.wishlist`. `addWish` reads `wishlist.cooloff_days` and stores `decide_after = decideAfter(amount, toIso(now), setting)`. `useWishlist().decide(id, 'wait')` → `updateWish(id, { decideAfter: extendDecide(w.decideAfter) })`; `'dropped'` → status + `decidedAt`; `'bought'` → status + `decidedAt` (transaction link comes from Task 5). After each mutation call `NotificationScheduler.reschedule(db, now)` so `wish_decide` moves, and invalidate `['wishlist']`, `['today']`, `['plan']`.

`Wish.tsx`: fields → `add({ label, amountCents, categoryId, url })`; the toggle line shows `t('beslis-over-7-dagen')` or the 14-day variant via `decideIn(days)` computed from `decideAfter(amount, today)`; sticky `t('parkeren')` → toast `parkedUntil(formatDay(decideAfter))`.

- [ ] **Step 3: Run, commit**

```powershell
git add src/engine src/data/repos/wishlist.ts src/hooks/useWishlist.ts src/components/sheets/Wish.tsx src/i18n/compose.ts
git commit -m "Phase 6b: wishlist engine, repo and Wish sheet"
```

---

### Task 5: Wishlist screen, WishDecide sheet, auto-match at sync, `wish_decide` alert

**Files:**
- Modify: `src/screens/PlanWishlist.tsx`, `src/components/sheets/WishDecide.tsx`, `src/app/sync/SyncOrchestrator.ts` (post-processing step), `src/app/alerts/rules.ts` (register), `src/hooks/useToday.ts` (bought-unlinked wishes count as pending variable spend)
- Create: `src/app/alerts/rules.wishlist.ts`, `src/app/alerts/__tests__/rules.wishlist.test.ts`, `src/app/sync/matchWishes.ts`

**Interfaces:**
- Produces:
  ```ts
  export function wishDecideRule(ctx: AlertContext & { wishes: WishRow[] }): AlertDraft[]; // one draft per parked wish with decide_after ≤ now+7d: dedupeKey `wish_decide:${id}:${decideAfter}`, scheduledFor `${decideAfter}T18:00 local`, route `/plan/wishlist?wish=${id}`, payload { wishId, label, amountCents, check: CheckResult }
  export async function matchWishes(db: Db, newTransactionIds: number[], now: Date): Promise<number>; // links matches, marks bought
  ```
- `buildAlertContext` gains `wishes: await listWishes(db, 'parked')` (add the field in 6a's context builder; it is a one-line addition there).

- [ ] **Step 1: Rule test**

```ts
import { wishDecideRule } from '../rules.wishlist';
test('schedules a wish_decide at 18:00 on decide_after with a fresh check', () => {
  const ctx: any = { now: new Date('2026-09-13T12:00:00+02:00'), today: { hero: { safeCents: 41230, perDayCents: 2300 }, cycle: { left: 11 }, balance: { cents: 181240 } }, budgets: [], wishes: [{ id: 1, label: 'Sneakers', amountCents: 8000, categoryId: null, createdAt: '2026-09-06', decideAfter: '2026-09-13', status: 'parked' }, { id: 2, label: 'Koptelefoon', amountCents: 24900, categoryId: null, createdAt: '2026-09-13', decideAfter: '2026-09-27', status: 'parked' }] };
  const d = wishDecideRule(ctx);
  expect(d).toHaveLength(1);
  expect(d[0].dedupeKey).toBe('wish_decide:1:2026-09-13');
  expect(d[0].scheduledFor).toMatch(/^2026-09-13T18:00/);
  expect(d[0].payload.check).toEqual(expect.objectContaining({ verdict: expect.any(String) }));
});
```

- [ ] **Step 2: Run → FAIL. Implement**

`rules.wishlist.ts` filters `ctx.wishes` by `decideAfter ≤ addDays(toIso(now), 7)`, builds the check with `buildCheckInput(ctx.today, ctx.budgets, w.amountCents, categoryKeyOf(w.categoryId), () => false)` and `purchaseCheck`, and emits the draft (severity `info`; title composer `wishDecideTitle(label, cents)` → `Sneakers € 80 — beslis nu`, body from `Verdict` lines). Register: `RULES.wish_decide = (ctx) => wishDecideRule(ctx)`.

`matchWishes`: for each new transaction (debit), `matchWish(parkedOrBoughtUnlinked, tx)` → `updateWish(id, { status: 'bought', decidedAt: now, transactionId: tx.id })`; return the count; log it. Add to `SyncOrchestrator` step 4 after `rematchReceipts()`.

`PlanWishlist.tsx`: `useWishlist()`; rows `label`, `decideIn(daysUntilDecide(w, now))` (in `tight` when 0), amount, chevron → `openSheet('decide', { wishId })`; meta `parked(parkedCents)`; empty → `EmptyState` icon `bookmark` `t('nog-geen-wensen')` (verify the id; if absent, the prototype has no empty wishlist state: use `t('wensenlijst')` list only). `WishDecide.tsx`: title `${label} · ${formatCents(amount, { whole: true })}`, meta `parkedOn(formatDay(createdAt))` (composer `Geparkeerd op 6 sep`), `Verdict` from a fresh `usePurchaseCheck().run(amount, categoryKey)`, buttons `t('gekocht')` → `decide(id, 'bought')` + toast `boughtAs(categoryLabel)`; `t('laten-gaan')` → `'dropped'` + toast `t('laten-gaan')`; text `t('nog-7-dagen')` → `'wait'` + toast `moreDaysUntil(7, formatDay(newDecideAfter))`. Deep link `/plan/wishlist?wish=<id>` opens the sheet on mount.

`useToday`: `variableSpentCents` adds `bought` wishes without `transactionId` decided within the cycle (they are expected debits), so safe-to-spend drops on "Gekocht" before the bank posts; once matched the transaction itself counts. Add a unit test in `src/hooks/__tests__/useToday.test.ts`: a bought-unlinked wish of € 80 lowers `hero.safeCents` by 8000.

- [ ] **Step 3: Run all, visual, commit**

```powershell
npx jest; npm run visual -- -g "plan-wishlist"; npm run drift
git add src app
git commit -m "Phase 6b: wishlist screen, decide sheet, auto-match and wish_decide alert"
```

---

### Task 6: Cash logging

**Files:**
- Create: `src/data/repos/cashLog.ts`, `src/engine/__tests__/cash.test.ts`
- Modify: `src/engine/budget.ts`, `src/data/repos/budgets.ts` (`listBudgetsWithSpend` joins cash), `src/components/sheets/Cash.tsx`, `src/hooks/useToday.ts`

**Interfaces:**
- Produces:
  ```ts
  export interface CashLogRow { id: number; spentAt: string; amountCents: number; categoryId: number; note: string | null; source: 'manual' | 'chat' }
  export function addCashLog(db, r: { amountCents: number; categoryId: number; note?: string | null; source?: 'manual' | 'chat' }, now: Date): Promise<number>;
  export function listCashLogs(db, cycleStart: string, cycleEnd: string): Promise<CashLogRow[]>;
  // engine/budget.ts
  export function variableSpendWithCash(i: { spendByCategory: Record<number, number>; cashByCategory: Record<number, number>; atmWithdrawalCents: number; atmCategoryId: number | null }): Record<number, number>;
  // Rule §15.14 / build spec §21.14: cash logs add to their category; when any cash log exists in the cycle, ATM withdrawals are removed from variable spend; otherwise ATM withdrawals stay in 'overig' (they already are, via the seed rule 'Geldopname' → overig).
  ```

- [ ] **Step 1: Test**

```ts
import { variableSpendWithCash } from '../budget';
test('cash adds to its category and removes ATM withdrawals when cash logs exist', () => {
  expect(variableSpendWithCash({ spendByCategory: { 1: 31200, 7: 2200 }, cashByCategory: { 4: 350 }, atmWithdrawalCents: 5000, atmCategoryId: 7 })).toEqual({ 1: 31200, 7: -2800 + 5000, 4: 350 });
});
test('without cash logs ATM withdrawals stay where the rule put them', () => {
  expect(variableSpendWithCash({ spendByCategory: { 7: 7200 }, cashByCategory: {}, atmWithdrawalCents: 5000, atmCategoryId: 7 })).toEqual({ 7: 7200 });
});
```
(First expectation written out: category 7 is 2200 − 5000 + 5000 = 2200? No — the ATM amount is part of `spendByCategory[7]` already, so removing it gives 2200 − 5000; the test must use a consistent fixture: `spendByCategory: { 1: 31200, 7: 7200 }` with ATM 5000 inside → result `{ 1: 31200, 7: 2200, 4: 350 }`. Use that.)

- [ ] **Step 2: Run → FAIL. Implement**

```ts
export function variableSpendWithCash({ spendByCategory, cashByCategory, atmWithdrawalCents, atmCategoryId }: { spendByCategory: Record<number, number>; cashByCategory: Record<number, number>; atmWithdrawalCents: number; atmCategoryId: number | null }): Record<number, number> {
  const out = { ...spendByCategory };
  const hasCash = Object.keys(cashByCategory).length > 0;
  if (hasCash && atmCategoryId != null && atmWithdrawalCents) out[atmCategoryId] = (out[atmCategoryId] ?? 0) - atmWithdrawalCents;
  for (const [k, v] of Object.entries(cashByCategory)) out[Number(k)] = (out[Number(k)] ?? 0) + v;
  return out;
}
```
`listBudgetsWithSpend` gains a `cashByCategory` query (`select category_id, sum(amount_cents) from cash_log where spent_at between …`) and `atmWithdrawalCents` (`sum(-amount_cents) from transactions join merchant_rules … where merchant_key in ('geldopname','gea')` — reuse the Phase 1 seed rule key for ATM withdrawals; look it up in `src/data/seed/rules.ts` and name the constant `ATM_MERCHANT_KEYS`). Apply `variableSpendWithCash` before returning `spentCents` per budget. `Cash.tsx`: `AmountInput` + category chips (variable categories from `categories` where kind = 'variable') + note → `addCashLog` → toast `t('contant-genoteerd')`, invalidate `['today']`, `['budgets']`, `['transactions']`. Transactions list: cash entries are not transactions; they appear in Insights totals only (build spec §21.14 says nothing about listing them; skip listing).

- [ ] **Step 3: Run, commit**

```powershell
git add src/engine src/data src/components/sheets/Cash.tsx src/hooks
git commit -m "Phase 6b: cash logging counted as variable spend"
```

---

### Task 7: Payday detection, pay-yourself-first, savings verification

**Files:**
- Create: `src/app/payday.ts`, `src/app/__tests__/payday.test.ts`, `src/app/alerts/rules.payday.ts`, `src/app/alerts/__tests__/rules.payday.test.ts`
- Modify: `src/data/repos/goals.ts` (`listGoals`, `updateGoalProgress`), `src/hooks/useToday.ts` (`paydayBanner`), `src/screens/Today.tsx` (banner actions), `src/app/alerts/rules.ts` (register), `src/app/alerts/context.ts` (`payday`, `goals`, `savingsTransfers`)

**Interfaces:**
- Produces:
  ```ts
  // payday.ts (pure parts exported for tests)
  export function findPaydayTransaction(txs: { id: number; bookingDate: string; incomeSourceId: number | null; amountCents: number }[], primaryIncomeSourceId: number, cycle: Cycle): { id: number; bookingDate: string } | null;
  export function savingsVerification(i: { paydayDate: string; goals: { id: number; monthlyContributionCents: number; savingsAccountId: number | null; savingsIban: string | null }[]; transfers: { bookingDate: string; amountCents: number; accountId: number; counterpartyIban: string | null }[]; now: Date }): { goalId: number; movedCents: number; verified: boolean; overdue: boolean }[];
  // overdue = now ≥ paydayDate + 3 days and movedCents < target
  export async function verifyPaydaySavings(db: Db, now: Date): Promise<void>; // reads primary income source, this cycle's transactions, goals; writes goals.manual_balance_cents += moved (only when the goal has no reachable savings account) and settings 'payday.last_detected' = bookingDate; the overdue result feeds savings_not_moved through the context
  // rules
  export function paydaySaveRule(ctx): AlertDraft[];        // scheduled: nextPayday 08:00, dedupe `payday_save:${nextPayday}`, payload { sumCents, bankPackage }, title t('salaris-verwacht-vandaag'), body composer setAside(sumCents, 'Buffer'); plus an immediate inbox draft `payday_save:received:${date}` when payday was detected today
  export function savingsNotMovedRule(ctx): AlertDraft[];   // warn inbox when verification.overdue, dedupe `savings_not_moved:${paydayDate}:${goalId}`, title t('sparen-niet-gezien-deze-periode'), body composer expectedToGoal(cents, label, formatDay(paydayDate))
  ```
- Composers: `setAside = (cents, goal) => tr(\`Zet ${formatCents(cents,{whole:true})} apart voor ${goal}.\`)`, `salaryReceivedSetAside = (cents, goal) => tr(\`Salaris ontvangen. Zet ${…} apart voor ${goal}.\`)`, `standingOrderOn = (day) => tr(\`Periodieke overboeking op de ${day}e\`)`, `expectedToGoal = (cents, goal, day) => tr(\`${…} naar ${goal} verwacht na ${day}.\`)`.

- [ ] **Step 1: Tests**

```ts
import { findPaydayTransaction, savingsVerification } from '../payday';
const cycle: any = { start: '2026-08-24', end: '2026-09-23' };
test('finds the primary income credit in the cycle', () => {
  expect(findPaydayTransaction([{ id: 1, bookingDate: '2026-08-24', incomeSourceId: 1, amountCents: 245000 }, { id: 2, bookingDate: '2026-08-20', incomeSourceId: 1, amountCents: 245000 }], 1, cycle)).toEqual({ id: 1, bookingDate: '2026-08-24' });
  expect(findPaydayTransaction([], 1, cycle)).toBeNull();
});
const goals = [{ id: 1, monthlyContributionCents: 25000, savingsAccountId: 2, savingsIban: 'NL00ABNA0000005678' }];
test('a transfer ≥ target within 3 days verifies the goal', () => {
  const r = savingsVerification({ paydayDate: '2026-08-24', goals, transfers: [{ bookingDate: '2026-08-25', amountCents: -25000, accountId: 1, counterpartyIban: 'NL00ABNA0000005678' }], now: new Date('2026-09-13') });
  expect(r[0]).toEqual({ goalId: 1, movedCents: 25000, verified: true, overdue: false });
});
test('nothing moved after 3 days is overdue; before 3 days it is pending', () => {
  expect(savingsVerification({ paydayDate: '2026-08-24', goals, transfers: [], now: new Date('2026-08-28') })[0].overdue).toBe(true);
  expect(savingsVerification({ paydayDate: '2026-08-24', goals, transfers: [], now: new Date('2026-08-26') })[0].overdue).toBe(false);
});
```

- [ ] **Step 2: Run → FAIL. Implement**

```ts
export function findPaydayTransaction(txs, primaryIncomeSourceId, cycle) {
  const t = txs.filter((x) => x.incomeSourceId === primaryIncomeSourceId && x.amountCents > 0 && x.bookingDate >= cycle.start && x.bookingDate <= cycle.end).sort((a, b) => a.bookingDate.localeCompare(b.bookingDate))[0];
  return t ? { id: t.id, bookingDate: t.bookingDate } : null;
}
export function savingsVerification({ paydayDate, goals, transfers, now }) {
  const until = addDays(paydayDate, 3);
  return goals.map((g) => {
    const moved = transfers.filter((t) => t.bookingDate >= paydayDate && t.bookingDate <= until && t.amountCents < 0 && (t.counterpartyIban === g.savingsIban)).reduce((a, t) => a - t.amountCents, 0);
    const verified = moved >= g.monthlyContributionCents;
    return { goalId: g.id, movedCents: moved, verified, overdue: !verified && toIso(now) > until };
  });
}
```
`verifyPaydaySavings(db, now)`: primary income source = `income_sources where is_primary = 1` (Phase 2 column; if it is named `primary`, adapt); on a found payday not equal to `settings['payday.last_detected']`, write the setting and (for goals whose `savings_account_id` is not synced via PSD2) add `movedCents` to `manual_balance_cents`. Savings transfers are transactions with `category.kind = 'savings'` (Phase 2 rule) — use those as `transfers`. Results are cached on the context: `buildAlertContext` adds `payday: { date, detectedToday }`, `goals`, `savings: savingsVerification(...)`.

Rules: `paydaySaveRule` emits (a) a scheduled draft for `cycle.nextPayday` at 08:00 with `sumCents = Σ active goals' monthly contributions` and `route '/'`; (b) when `payday.detectedToday`, an inbox draft. `savingsNotMovedRule` emits one warn draft per overdue goal. Register both in `RULES`.

`useToday`: `paydayBanner = payday.detectedToday || (payday.date && !verified && !overdue && no dismissal setting 'payday.banner_dismissed' === payday.date)`; banner actions: `t('open-abn-amro')` → `Linking.openURL('abnamro://')` with fallback to the Play Store URL when `canOpenURL` is false (the package name/scheme is an owner question, phone spec §20 Q11; default: reminder only, no deep link — read `docs/DECISIONS.md`); `t('gedaan')` → set `payday.banner_dismissed`. Goals screen (D2) shows the one-time standing-order recommendation card with `standingOrderOn(payday + 1)` until `settings['goals.standing_order_seen']` is set.

- [ ] **Step 3: Run, visual (today-payday must stay green: in demo the fixture setting `payday.last_detected` = cycle start and `detectedToday` comes from the `payday` overlay), commit**

```powershell
npx jest; npm run visual -- -g "today"; npm run drift
git add src
git commit -m "Phase 6b: payday detection, pay-yourself-first and savings verification"
```

---

### Task 8: Weekly review on real data

**Files:**
- Create: `src/engine/review.ts`, `src/engine/__tests__/review.test.ts`, `src/data/repos/review.ts`, `src/app/alerts/rules.review.ts`
- Modify: `src/hooks/useReview.ts`, `src/hooks/useToday.ts` (`showReview`), `src/screens/WeeklyReview.tsx`, `src/app/alerts/rules.ts`, `src/i18n/compose.ts`

**Interfaces:**
- Produces:
  ```ts
  export interface ReviewInput { now: Date; cycle: Cycle; weekStart: string; weekEnd: string; variableThisWeekCents: number; weeklyShareCents: number; topMerchants: { name: string; cents: number }[]; upcoming: { label: string; date: string; amountCents: number }[]; balanceCents: number; housekeeping: { needsReviewTx: number; needsReviewReceipts: number; candidates: number; wishesToDecide: number } }
  export interface ReviewModel { range: string; thisWeek: { spent: number; share: number; top3: string }; next7: { rows: { label: string; date: string; cents: number }[]; balanceAfterCents: number }; narration: string | null; cleanup: { label: string; route: string; count: number }[]; nothingToDo: boolean }
  export function weekBounds(now: Date): { weekStart: string; weekEnd: string }; // Monday..Sunday containing now
  export function buildWeeklyReview(i: ReviewInput): ReviewModel;
  export function isoWeek(d: Date): string;  // '2026-W37'
  export function reviewDue(now: Date, completedWeek: string | null): boolean; // Sunday (or later in the same ISO week) and not completed
  // repo
  export function reviewInput(db, now: Date): Promise<ReviewInput>;
  export function markReviewCompleted(db, now: Date, note: string | null): Promise<void>; // settings 'review.completed_week' = isoWeek(now); cycles.note appended for the current cycle
  // rule
  export function weeklyReviewRule(ctx): AlertDraft[];  // scheduled next Sunday 18:00, dedupe `weekly_review:${isoWeek}`, route '/review', title t('weekoverzicht-klaar'), body composer reviewBody(minutes=2, cleanupCount)
  // compose
  export const weekRange = (a: string, b: string) => …  // '7 – 13 sep' (already from D1)
  export const top3 = (rows: { name: string; cents: number }[]) => tr(`Top 3: ${rows.map((r) => `${r.name} ${formatCents(r.cents, { whole: true })}`).join(', ')}`);
  export const txWithoutCategory = (n: number) => tr(`${n} transacties zonder categorie`);
  export const receiptsToCheck = (n: number) => tr(`${n} bon te controleren`);  // the prototype has singular/plural ids: '1-bon-te-controleren'; pattern family from the Stage 0 audit
  export const fixedToConfirm = (n: number) => tr(`${n} vaste lasten te bevestigen`);
  export const wishesToDecide = (n: number) => tr(`${n} wens te beslissen`);
  export const reviewBody = (min: number, n: number) => tr(`${min} minuten. ${n} transacties om in te delen.`);
  ```

- [ ] **Step 1: Tests**

```ts
import { weekBounds, buildWeeklyReview, isoWeek, reviewDue } from '../review';
test('week bounds Monday–Sunday', () => { expect(weekBounds(new Date('2026-09-13T10:00:00+02:00'))).toEqual({ weekStart: '2026-09-07', weekEnd: '2026-09-13' }); });
test('iso week and due', () => {
  expect(isoWeek(new Date('2026-09-13T10:00:00+02:00'))).toBe('2026-W37');
  expect(reviewDue(new Date('2026-09-13T10:00:00+02:00'), null)).toBe(true);   // Sunday
  expect(reviewDue(new Date('2026-09-12T10:00:00+02:00'), null)).toBe(false);  // Saturday
  expect(reviewDue(new Date('2026-09-13T10:00:00+02:00'), '2026-W37')).toBe(false);
});
test('model: balance after upcoming, cleanup rows only when > 0, nothingToDo', () => {
  const m = buildWeeklyReview({ now: new Date('2026-09-13'), cycle: {} as any, weekStart: '2026-09-07', weekEnd: '2026-09-13', variableThisWeekCents: 21800, weeklyShareCents: 25300, topMerchants: [{ name: 'Albert Heijn', cents: 6700 }], upcoming: [{ label: 'Odido', date: '2026-09-15', amountCents: 2700 }], balanceCents: 181240, housekeeping: { needsReviewTx: 4, needsReviewReceipts: 0, candidates: 2, wishesToDecide: 1 } });
  expect(m.next7.balanceAfterCents).toBe(178540);
  expect(m.cleanup.map((c) => c.count)).toEqual([4, 2, 1]);
  expect(m.nothingToDo).toBe(false);
  expect(buildWeeklyReview({ ...({} as any), housekeeping: { needsReviewTx: 0, needsReviewReceipts: 0, candidates: 0, wishesToDecide: 0 }, upcoming: [], topMerchants: [], balanceCents: 0, variableThisWeekCents: 0, weeklyShareCents: 0, weekStart: '', weekEnd: '', now: new Date(), cycle: {} as any }).nothingToDo).toBe(true);
});
```

- [ ] **Step 2: Run → FAIL. Implement**

`weekBounds`: Monday = date − ((day + 6) % 7). `isoWeek`: standard ISO algorithm (Thursday trick). `reviewDue(now, completed)`: `now.getDay() === 0 && isoWeek(now) !== completed`. `buildWeeklyReview`: `weeklyShareCents = Σ limits × 7 / cycle.days` is computed by the repo (`reviewInput`), the engine just assembles: `cleanup` rows in the fixed order [tx → `/transactions?review=1`, receipts → `/scan/review/<first needs_review receipt id>` or `/transactions?receipts=review`, candidates → `/plan/confirm`, wishes → `/plan/wishlist`] filtered to `count > 0`; `narration: null` (Phase 8 fills it; the screen hides the "Waar ging het geld heen?" card when null, except in demo mode where the fixture text stays so the reference matches — keep a `demoNarration` in the fixture `settings` key `review.narration`). `reviewInput(db, now)`: variable spend this week from transactions + cash logs (`variableSpendWithCash`), top 3 merchants by debit sum, upcoming = commitments with due date in [now, now+7] via Phase 3's `nextDueDate`, balance = latest known balance of in-budget accounts, housekeeping counts from `transactions.needs_review`, `receipts.status='needs_review'`, recurring candidates (Phase 2 table/status), wishes with `decideAfter ≤ today`. `markReviewCompleted` writes the setting and appends the note to `cycles.note` (`note ? note + '\n' + text : text`).

`weeklyReviewRule`: next Sunday 18:00 (`now` if Sunday and before 18:00), dedupe by ISO week. Register. `useToday().showReview = reviewDue(now, completedWeek)`; `WeeklyReview.tsx` uses `useReview()`; `t('klaar')` → `markReviewCompleted(now, note)`, acknowledge the `weekly_review` alert, navigate `/`, toast `t('weekoverzicht-afgerond')`. When `nothingToDo`, the cleanup section shows `t('niets-op-te-ruimen')` (check id; UI spec §5.15).

- [ ] **Step 3: Run, visual (`review`, `today-payday`), commit**

```powershell
npx jest; npm run visual -- -g "review|today-payday"; npm run drift
git add src
git commit -m "Phase 6b: weekly review on real data with housekeeping"
```

---

### Task 9: Scheduler integration and exit checks

**Files:**
- Modify: `src/app/notifications/Scheduler.ts` only if it does not already read every scheduled draft generically (it should, per 6a; verify with a test that the three new kinds produce notifications)
- Create: `src/app/notifications/__tests__/schedule-6b.test.ts`

- [ ] **Step 1: Test the planned set for the next 7 days**

```ts
import { planNotifications } from '@/app/notifications/Scheduler'; // 6a's pure planner over alert drafts
test('wish_decide, weekly_review and payday_save appear once each', () => {
  const drafts = [
    { kind: 'wish_decide', dedupeKey: 'wish_decide:1:2026-09-13', severity: 'info', payload: {}, scheduledFor: '2026-09-13T18:00:00+02:00', route: '/plan/wishlist?wish=1' },
    { kind: 'weekly_review', dedupeKey: 'weekly_review:2026-W37', severity: 'info', payload: {}, scheduledFor: '2026-09-13T18:00:00+02:00', route: '/review' },
    { kind: 'payday_save', dedupeKey: 'payday_save:2026-09-24', severity: 'info', payload: {}, scheduledFor: '2026-09-24T08:00:00+02:00', route: '/' },
    { kind: 'wish_decide', dedupeKey: 'wish_decide:1:2026-09-13', severity: 'info', payload: {}, scheduledFor: '2026-09-13T18:00:00+02:00', route: '/plan/wishlist?wish=1' },
  ] as any[];
  const planned = planNotifications(drafts, new Date('2026-09-13T12:00:00+02:00'));
  expect(planned.map((p) => p.dedupeKey).sort()).toEqual(['payday_save:2026-09-24', 'weekly_review:2026-W37', 'wish_decide:1:2026-09-13']);
});
```
If `planNotifications` has another name in 6a, use that; the assertion (dedupe, one per event, within 7 days for the first two, and payday within 11 days is outside the 7-day window → adjust: expect only the two Sunday items and assert payday is excluded) must hold.

- [ ] **Step 2: Device check (phone spec §17 Phase 6 acceptance, this plan's share)**

On the phone with real data:
- Park a wish with cooling-off set to 1 day via `wishlist.cooloff_days` in Diagnostics → next day 18:00 a notification "Sneakers € 80 — beslis nu" arrives with the app closed; tapping opens the decide sheet.
- On Sunday 18:00 the "Weekoverzicht klaar" notification arrives; the Today card shows until `Klaar`; after `Klaar` it stays hidden that week.
- Salary booked → Today shows the payday banner; a € 250 transfer to the savings account within 3 days advances Buffer; with no transfer, day 4 shows `savings_not_moved` in the inbox.
- Log € 3,50 cash as Koffie → Today's Koffie & snacks ruler rises by € 3,50 and safe-to-spend drops by € 3,50.
- Share "€ 129,95 Nike Air Max" from the browser → Check sheet prefilled.
- `NotificationScheduler.reschedule()` twice → `Notifications.getAllScheduledNotificationsAsync()` has exactly one entry per dedupe key.

- [ ] **Step 3: Full checks and commit**

```powershell
npm run typecheck; npm test; npm run drift; npm run visual
git add src
git commit -m "Phase 6b: scheduler coverage for wish, review and payday alerts"
```

---

## Exit checklist (Phase 6 acceptance, 6b share)

- A wish reminds after cooling-off (`wish_decide` at `decide_after` 18:00) with a fresh check; Gekocht / Laten gaan / Nog 7 dagen work and reschedule.
- Sunday review arrives at 18:00; Today shows the ReviewCard until `Klaar`; the note lands on the cycle.
- Payday: `payday_save` scheduled at 08:00 on the next payday and an inbox item when received; savings verified within 3 days or `savings_not_moved`.
- Pre-purchase check verdicts follow §11.5; share target prefills it.
- Cash logs count as variable spend; ATM withdrawals excluded in cycles with cash logs.
- Rescheduling twice leaves exactly one notification per event.
- `npm test`, `npm run typecheck`, `npm run drift`, `npm run visual` green; demo screens unchanged.
