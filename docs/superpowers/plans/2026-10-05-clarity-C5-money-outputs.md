# Clarity C5: Money outputs Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** One period picker that drives every Money section, with real "vs last period" deltas, In / Out / Kept (fixed and variable apart), spend by category, shop and product for every category, a Receipts list with source label and linked state, one What changed page, one shared Explain sheet, and the Mine / Shared / All filter.

**Architecture:** A pure period engine (`engine/period.ts`) turns the owner's choice (a payday period by offset, or a custom range) into a window, the previous window and a like-for-like compare window. Every Money reader takes that one `ResolvedPeriod`: grouped SQL for In/Out/Kept and categories, the existing store catalog for shops, the existing item-analytics engine (fed an explicit list of periods, with receipt lines taking their linked debit's category) for products, rising and leaks. Screens are built prototype first; the Explain sheet is one component fed by a registry of builders that C6 extends.

**Tech Stack:** Expo SDK 57 / React Native 0.86, expo-router, drizzle + expo-sqlite (better-sqlite3 in Jest), TanStack Query, zustand, TypeScript, Jest + Testing Library, Playwright visual suite (design-sync).

**Spec:** `docs/superpowers/specs/2026-10-05-clarity-design.md` section 5 (Outputs, Money period picker, Products for every category, Receipts list, What changed, Explain sheet) and section 1 (Money area). Source analyses: `.superpowers/sdd/ia/`.

## Prerequisites (checked in Task 0)
- C0 merged: `receiptSourceLabel` (`src/services/receipts/sourceLabel.ts`), `check_note`, delete tombstones, `goBack` and history tabs, health backfill.
- C1 merged: contracts are fixed costs (not used here except labels).
- C2 merged (prototype redesign: the five areas, the Money hub frames) and C3 merged (tab bar, header, + button, hubs, route redirects, names). This plan edits what C2/C3 made. Where it says "the Money hub frame" it means the frame C2 created for Money; Task 0 prints its real id and route.

## Rulings
- **Ruling: In / Out / Kept are account truth, defined once in `repos/money.ts`.** In = credits with an income source or a category of kind `income`. Out = debits less refunds in categories of kind `fixed` or `variable` (a row with no category counts as variable), excluding rows of an income source, rows whose counterparty is one of the owner's own savings accounts, and kinds `transfer`, `ignore`, `savings`. Fixed = rows linked to a fixed cost or in a `fixed` category (pay-later instalments are in category `openstaand`, kind `fixed`, so they sit here); Variable = the rest. Kept = In − Out. "Saved" (money moved to own savings accounts, the same SQL as `savingsMoved`) is shown beside Kept, not inside Out. Cash the owner noted (`cash_log`) is not in Out (the ATM withdrawal already is), so the by-category list sums exactly to Out. — Why: "what left my account" must reconcile with the bank and with its own category list. — Cost if wrong: one SQL predicate and its tests.
- **Ruling: the open period compares like for like.** Today is in the middle of a period, so "vs last period" for an open period compares with the same number of days of the previous period (`compare` window); a closed period compares with the whole previous period. The picker shows a one-line note when the compare window is shorter ("Same days last period"). — Why: a half period against a whole one always looks like a fall. — Cost if wrong: `comparableWindow` returns `prev`.
- **Ruling: a custom range is a synthetic period.** It becomes an engine `Cycle` (`nextPayday` = the day after its end) and its previous window is the equal-length range before it; the item analytics get `[previous, range]` as their list of periods. The picker's arrows step a custom range by its own length. — Why: every existing reader already takes a `Cycle`; nothing needs a second code path. — Cost if wrong: a custom range could be dropped from the picker.
- **Ruling: a receipt line takes the category of its linked debit.** A bol.com receipt linked to a Clothing debit has its lines in Clothing, whatever grocery subcategory the classifier gave them (today the classifier only knows grocery subcategories, so non-grocery lines were invisible outside Groceries). Unlinked receipts keep their subcategory's category and do not enter the spend tree until linked (the tree already counts only linked lines). A line with no subcategory is read as "Other" under its debit's category instead of being dropped. — Why: this is the whole of "products for every category" without changing the classifier (C9 owns that). — Cost if wrong: one mapping line in `loadAnalyticsInputFor`.
- **Ruling: shops reuse the store catalog.** "By shop" is `storeCatalog` with a second window (`compareCents` added), non-store payees excluded as the Shops screen does. — Why: one definition of a shop, no second ledger. — Cost if wrong: a second reader.
- **Ruling: Mine / Shared / All is a row filter today.** Shared = a transaction linked to a fixed cost that has a live split window covering its date, or the debit of a purchase with a split. A receipt is Shared when its linked transaction is. Amounts stay full; "your share" arithmetic is C8's. The filter shows only when this phone is in a household. When C8 adds the switch on transactions and receipts, it extends `SHARED_TX` in `src/sharing/scope.ts` only. — Why: C5 must not depend on C8. — Cost if wrong: the SQL fragment.
- **Ruling: the Explain sheet is one component plus a registry.** `ExplainModel` (engine/explain.ts) is data; `ExplainSheet` renders it; `useExplain(kind, props)` looks the builder up in `EXPLAIN_BUILDERS`. C5 registers `in`, `out`, `kept`, `spent` and an adapter for `left` over today's terms; C6 replaces `left` and adds `due`, `outstanding`, `health`. — Why: six users (Left to spend, Spent, Kept, Due totals, Outstanding, Health) must not grow six sheets. — Cost if wrong: re-point a registry key.
- **Ruling: In / Out / Kept names in NL and AR are chosen here** (the spec's name table has no row for them): NL Erbij / Eraf / Overgehouden, AR الوارد / الصادر / المتبقي. Cost if wrong: three dictionary lines each.
- **Ruling: routes.** Money screens live under `/money/...`: `/money` (overview), `/money/receipts`, `/money/changed`, `/money/product/<key>` (a product's page), with redirects from `/insights/leaks`, `/insights/movers`, `/insights/compare` to `/money/changed`. C3's route table is the authority for the overview route; if it already holds these ids with other paths, use C3's paths and change nothing else. Prototype ids: `money` (C2's), `money-receipts`, `money-changed`, `money-product`, sheet `sh-period`, sheet `sh-explain` (kept, now generic).

## Global Constraints
- Every UI task is prototype first, then design-sync, then the app (AGENTS.md section 5). Never edit `theme/`, `i18n/` or `design/` by hand.
- Three languages always; new English text is written in the prototype and its Dutch and Arabic go at the anchors in `prototype/parts/10-extra-i18n.html` (above the `/* NL anchor … */`, `/* AR anchor … */` lines). A composed sentence with a value needs a RULES entry; this plan avoids them (amount and label sit in separate nodes).
- No hex literals outside `theme/` and `design/`; no inline user-facing text; format through `src/lib/money.ts` / `src/lib/dates.ts`.
- One code component per prototype component (`data-component`).
- No implementation word on a screen: cycle, commitment, candidate, provision, liability, alias, coverage are not shown (spec section success criteria). Say Period, Fixed cost, Outstanding.
- Performance (AGENTS.md section 7): one indexed statement per view (under 50 ms on the perf seed), lists virtualised, new query roots registered in `src/hooks/queryKeys.ts`.
- Security: never log receipt raw text, tokens or mail bodies; `receipts.raw_json` / `raw_source` are never selected by Money readers.
- Commit messages end with `Co-Authored-By: Claude Sonnet 5.5 <noreply@anthropic.com>`.
- Gates (last task): `npx tsc --noEmit`, `node tools/design-sync/check-drift.mjs`, the routes check, `npm test -- --ci`, the visual suite on a static export, an emulator pass on `kompas-p8`.

## Review Focus
1. **An empty database or a new install** (no transactions, no payday): the picker shows this period with both arrows off, In/Out/Kept read 0, no NaN, no delta chip. Pinned in Task 1 (`firstBooking` null) and Task 3 (empty ledger).
2. **A period with refunds and own transfers:** a refund lowers Out in its category; a transfer between own accounts and a transfer to own savings change neither In nor Out. Pinned in Task 3.
3. **A custom range that starts after it ends, or reaches into the future:** swapped or clamped, never an empty crash; a future end makes the period open. Pinned in Task 1.
4. **A receipt linked to a non-grocery debit, and a receipt line with no subcategory:** lines land in the debit's category, none vanish. Pinned in Task 4.
5. **Arabic and a Latin shop name ("bol.com", "AH to go")** in a row: the shop name is isolated (`storeName`) so digits and order survive; amounts never mirror. Pinned in Task 12 (screen test in `ar`).
6. **Mine / Shared / All without a household:** the filter is hidden and "All" is the only scope used. Pinned in Task 2 and Task 12.
7. **A shared fixed cost whose split window ended before the debit's date:** the debit is Mine. Pinned in Task 2.

---

## File Structure
- Create `src/engine/period.ts`: period selection, windows, like-for-like compare (pure).
- Create `src/sharing/scope.ts`: Mine / Shared / All SQL.
- Create `src/data/repos/money.ts`: In/Out/Kept and by-category readers.
- Modify `src/data/repos/analytics.ts`: `loadAnalyticsInputFor`, category follows the debit, `analyticsInputForPeriod`.
- Modify `src/engine/itemAnalytics.ts`: `rankedIn`, `risers`, `productPrices`.
- Modify `src/services/stores/queries.ts`, `src/services/stores/purchases.ts`; create `src/services/stores/shopTotals.ts`.
- Create `src/engine/changed.ts`; modify `src/engine/leaks.ts` (export a constant).
- Modify `src/data/repos/receipts.ts`: `listReceiptsPage`.
- Create `src/engine/explain.ts`, `src/components/ExplainSheet.tsx`, `src/hooks/useExplain.ts`; replace `src/components/sheets/HeroExplain.tsx`.
- Create `src/state/period.ts`, `src/hooks/useResolvedPeriod.ts`, `src/hooks/useMoney.ts`, `src/hooks/useChanged.ts`, `src/hooks/useReceiptsList.ts`, `src/hooks/useProductPrices.ts`.
- Create `src/components/PeriodPicker.tsx`, `src/components/sheets/Period.tsx`, `src/screens/MoneyReceipts.tsx`, `src/screens/MoneyChanged.tsx`, `src/screens/MoneyProduct.tsx`; modify the Money overview screen C2/C3 left (today `src/screens/Insights.tsx`).
- Create `src/data/demo/money.ts`.
- Modify `prototype/parts/*.html`, `tools/design-sync/tests/routes.json`.

---

### Task 0: Preflight (what C2 and C3 left)

**Files:**
- Read only: `design/screens.json`, `tools/design-sync/tests/routes.json`, `app/(tabs)/`, `src/screens/`.

**Interfaces:**
- Consumes: the repo after C0, C1, C2, C3.
- Produces: the real Money ids and routes, written into the commit message of Task 11 and used wherever this plan says `money`.

- [ ] **Step 1: Confirm the prerequisites exist**

Run:
```bash
test -f src/services/receipts/sourceLabel.ts && echo sourceLabel-ok
grep -n "goBack" src/navigation/*.ts | head -3
node -e "const s=require('./design/screens.json');console.log(s.screens.filter(x=>/money|insights/i.test(x.id+x.group)).map(x=>x.group+' '+x.id).join('\n'))"
node -e "const r=require('./tools/design-sync/tests/routes.json');console.log(Object.entries(r.screens).filter(([k])=>/money|insights/.test(k)).map(([k,v])=>k+' '+v.route+' '+v.status).join('\n'))"
ls "app/(tabs)"
```
Expected: `sourceLabel-ok`, a `goBack` export, and the Money/Insights ids with their routes. If `sourceLabel.ts` is missing, stop: C0 has not merged.

- [ ] **Step 2: Record the Money ids**

Write down: the Money overview id and route (this plan: `money`, `/money`), the group name used in `SCREENS` in `prototype/parts/7-js.html` (this plan: `'Money'`), and the `data-tab` value C2 gave Money screens (this plan: `money`). If any differs, substitute it in Tasks 11 to 14; nothing else in the plan depends on it.

- [ ] **Step 3: Commit nothing** (read-only task). Continue to Task 1.

---

### Task 1: The period engine

**Files:**
- Create: `src/engine/period.ts`
- Test: `src/engine/__tests__/period.test.ts`

**Interfaces:**
- Consumes: `cycleForDay`, `cycleContaining`, `Cycle` from `src/engine/cycle.ts`; `addDays`, `daysBetween` from `src/lib/dateMath.ts`.
- Produces:
```ts
export type PeriodSel = { kind: 'cycle'; offset: number } | { kind: 'range'; from: string; to: string };
export const THIS_PERIOD: PeriodSel;
export interface PeriodWindow { start: string; end: string; days: number }
export interface PeriodEnv { payday: number | null; today: string; salaryDates?: string[]; firstBooking: string | null }
export interface ResolvedPeriod {
  sel: PeriodSel; window: PeriodWindow; prev: PeriodWindow; compare: PeriodWindow;
  open: boolean; canPrev: boolean; canNext: boolean;
  cycle: Cycle;      // the window as an engine Cycle
  prevCycle: Cycle;  // the previous window as an engine Cycle
}
export function resolvePeriod(sel: PeriodSel, env: PeriodEnv): ResolvedPeriod;
export function shiftPeriod(sel: PeriodSel, dir: -1 | 1): PeriodSel;
```

- [ ] **Step 1: Write the failing test**

```ts
// src/engine/__tests__/period.test.ts
import { resolvePeriod, shiftPeriod, THIS_PERIOD, type PeriodEnv } from '../period';

const env: PeriodEnv = { payday: 24, today: '2026-09-13', firstBooking: '2026-01-05' };

test('this period: the payday period holding today, open, compared with the same days of the previous one', () => {
  const p = resolvePeriod(THIS_PERIOD, env);
  expect(p.window).toEqual({ start: '2026-08-24', end: '2026-09-23', days: 31 });
  expect(p.prev).toEqual({ start: '2026-07-24', end: '2026-08-23', days: 31 });
  expect(p.open).toBe(true);
  // day 21 of 31 today: the same 21 days of the previous period
  expect(p.compare).toEqual({ start: '2026-07-24', end: '2026-08-13', days: 21 });
  expect([p.canPrev, p.canNext]).toEqual([true, false]);
});

test('last period is closed and compares with the whole period before it', () => {
  const p = resolvePeriod({ kind: 'cycle', offset: -1 }, env);
  expect(p.window.start).toBe('2026-07-24');
  expect(p.open).toBe(false);
  expect(p.compare).toEqual(p.prev);
  expect(p.prev.start).toBe('2026-06-24');
  expect(p.canNext).toBe(true);
});

test('no payday: calendar months', () => {
  const p = resolvePeriod(THIS_PERIOD, { ...env, payday: null });
  expect(p.window).toEqual({ start: '2026-09-01', end: '2026-09-30', days: 30 });
  expect(p.prev.start).toBe('2026-08-01');
});

test('the previous arrow stops at the first booking', () => {
  const p = resolvePeriod({ kind: 'cycle', offset: -7 }, { ...env, firstBooking: '2026-02-10' });
  expect(p.window.start).toBe('2026-01-24');
  expect(p.canPrev).toBe(false);
});

test('an empty install: no first booking, no previous period to offer', () => {
  const p = resolvePeriod(THIS_PERIOD, { ...env, firstBooking: null });
  expect([p.canPrev, p.canNext]).toEqual([false, false]);
});

test('a custom range: its previous window is the equal-length range before it', () => {
  const p = resolvePeriod({ kind: 'range', from: '2026-09-01', to: '2026-09-10' }, env);
  expect(p.window).toEqual({ start: '2026-09-01', end: '2026-09-10', days: 10 });
  expect(p.prev).toEqual({ start: '2026-08-22', end: '2026-08-31', days: 10 });
  expect(p.open).toBe(false);
  expect(p.cycle.nextPayday).toBe('2026-09-11');
  expect(p.canNext).toBe(true);
});

test('a range given backwards is swapped; one reaching past today is open', () => {
  const swapped = resolvePeriod({ kind: 'range', from: '2026-09-10', to: '2026-09-01' }, env);
  expect(swapped.window.start).toBe('2026-09-01');
  const open = resolvePeriod({ kind: 'range', from: '2026-09-10', to: '2026-09-30' }, env);
  expect(open.open).toBe(true);
  expect(open.compare.days).toBe(4); // 10..13 Sep is 4 days so far
  expect(open.canNext).toBe(false);
});

test('shiftPeriod steps a period by one and a range by its own length, never past this period', () => {
  expect(shiftPeriod(THIS_PERIOD, -1)).toEqual({ kind: 'cycle', offset: -1 });
  expect(shiftPeriod({ kind: 'cycle', offset: -1 }, 1)).toEqual(THIS_PERIOD);
  expect(shiftPeriod(THIS_PERIOD, 1)).toEqual(THIS_PERIOD);
  expect(shiftPeriod({ kind: 'range', from: '2026-09-01', to: '2026-09-10' }, -1)).toEqual({ kind: 'range', from: '2026-08-22', to: '2026-08-31' });
});
```

- [ ] **Step 2: Run it to see it fail**

Run: `npx jest src/engine/__tests__/period.test.ts`
Expected: FAIL, "Cannot find module '../period'".

- [ ] **Step 3: Write the implementation**

```ts
// src/engine/period.ts
import { addDays, daysBetween } from '@/lib/dateMath';
import { cycleContaining, cycleForDay, type Cycle } from './cycle';

// The Money period picker's one decision (spec section 5): which days a figure covers, which days it is compared
// with, and whether the arrows may move. Pure; the readers take a ResolvedPeriod and never look at the clock.
export type PeriodSel = { kind: 'cycle'; offset: number } | { kind: 'range'; from: string; to: string };
export const THIS_PERIOD: PeriodSel = { kind: 'cycle', offset: 0 };

export interface PeriodWindow { start: string; end: string; days: number }
export interface PeriodEnv { payday: number | null; today: string; salaryDates?: string[]; firstBooking: string | null }
export interface ResolvedPeriod {
  sel: PeriodSel;
  window: PeriodWindow;
  prev: PeriodWindow;
  /** What "vs last period" compares with: the previous window, cut to the same number of days while this one is open. */
  compare: PeriodWindow;
  open: boolean;
  canPrev: boolean;
  canNext: boolean;
  cycle: Cycle;
  prevCycle: Cycle;
}

const win = (start: string, end: string): PeriodWindow => ({ start, end, days: daysBetween(start, end) + 1 });

function rangeCycle(w: PeriodWindow, today: string): Cycle {
  const elapsed = Math.min(w.days, Math.max(0, daysBetween(w.start, today) + 1));
  return { start: w.start, end: w.end, days: w.days, elapsed, left: w.days - elapsed, nextPayday: addDays(w.end, 1), source: 'calendar' };
}

function cycleAt(env: PeriodEnv, offset: number): Cycle {
  let c = cycleForDay(env.payday, env.today, env.salaryDates);
  for (let n = 0; n > offset; n--) c = cycleContaining(env.payday, addDays(c.start, -1), env.salaryDates);
  return c;
}

export function resolvePeriod(sel: PeriodSel, env: PeriodEnv): ResolvedPeriod {
  let cycle: Cycle;
  let prevCycle: Cycle;
  let open: boolean;
  let canNext: boolean;
  if (sel.kind === 'cycle') {
    const offset = Math.min(0, sel.offset);
    cycle = cycleAt(env, offset);
    prevCycle = cycleContaining(env.payday, addDays(cycle.start, -1), env.salaryDates);
    open = offset === 0;
    canNext = offset < 0;
  } else {
    const [from, to] = sel.from <= sel.to ? [sel.from, sel.to] : [sel.to, sel.from];
    const w = win(from, to);
    cycle = rangeCycle(w, env.today);
    prevCycle = rangeCycle(win(addDays(from, -w.days), addDays(from, -1)), env.today);
    open = to >= env.today;
    canNext = to < env.today;
  }
  const window = win(cycle.start, cycle.end);
  const prev = win(prevCycle.start, prevCycle.end);
  const elapsed = Math.max(1, daysBetween(window.start, env.today) + 1);
  const compare = open ? win(prev.start, addDays(prev.start, Math.min(elapsed, prev.days) - 1)) : prev;
  const canPrev = env.firstBooking != null && prev.end >= env.firstBooking;
  return { sel, window, prev, compare, open, canPrev, canNext: env.firstBooking != null && canNext, cycle, prevCycle };
}

export function shiftPeriod(sel: PeriodSel, dir: -1 | 1): PeriodSel {
  if (sel.kind === 'cycle') return { kind: 'cycle', offset: Math.min(0, sel.offset + dir) };
  const len = daysBetween(sel.from, sel.to) + 1;
  return { kind: 'range', from: addDays(sel.from, dir * len), to: addDays(sel.to, dir * len) };
}
```

Note for the executor: the `{ kind: 'range', ... }` swap case in `shiftPeriod` assumes `from <= to`; `resolvePeriod` swaps first, and the picker sheet (Task 12) always stores a swapped range.

- [ ] **Step 4: Run it to see it pass**

Run: `npx jest src/engine/__tests__/period.test.ts`
Expected: PASS, 8 tests.

- [ ] **Step 5: Commit**

```bash
git add src/engine/period.ts src/engine/__tests__/period.test.ts
git commit -m "feat(money): period engine with like-for-like compare window

Co-Authored-By: Claude Sonnet 5.5 <noreply@anthropic.com>"
```

---

### Task 2: Mine / Shared / All as SQL

**Files:**
- Create: `src/sharing/scope.ts`
- Test: `src/sharing/__tests__/scope.test.ts`

**Interfaces:**
- Consumes: tables `share_splits`, `share_household`, `purchases`, `transactions`.
- Produces:
```ts
export type Scope = 'all' | 'mine' | 'shared';
export const SHARED_TX: SQL; // true for a transaction aliased `t`
export function scopeSql(scope: Scope): SQL; // `and <cond>` or empty; transactions must be aliased `t`
export async function householdOn(db: Db): Promise<boolean>;
```

- [ ] **Step 1: Write the failing test**

```ts
// src/sharing/__tests__/scope.test.ts
import { sql } from 'drizzle-orm';
import { makeTestDb } from '@/data/__tests__/testDb';
import { seedTaxonomy } from '@/data/seed';
import { accounts, commitments, shareSplits, transactions, categories } from '@/data/schema';
import { eq } from 'drizzle-orm';
import { householdOn, scopeSql } from '../scope';

async function setup() {
  const { db, raw } = makeTestDb();
  await seedTaxonomy(db);
  const [{ id: acc }] = await db.insert(accounts).values({ provider: 'camt', iban: 'NL00TEST0000000001', name: 'R', createdAt: 't' }).returning({ id: accounts.id });
  const [{ id: wonen }] = await db.select({ id: categories.id }).from(categories).where(eq(categories.key, 'wonen'));
  const [{ id: rent }] = await db.insert(commitments).values({ label: 'Huur', amountCents: 100000, cadence: 'monthly', dueDay: 24, categoryId: wonen, confirmed: 1, active: 1 }).returning({ id: commitments.id });
  const tx = (id: number, date: string, commitmentId: number | null) =>
    db.insert(transactions).values({ id, accountId: acc, bookingDate: date, amountCents: -1000, descriptionRaw: 'x', merchantKey: `name:${id}`, commitmentId, source: 'camt', dedupeHash: `h${id}`, createdAt: 't' });
  await tx(1, '2026-03-24', rent); // before the split began
  await tx(2, '2026-06-24', rent); // inside the live window
  await tx(3, '2026-06-25', null);
  return { db, raw, rent, tx };
}
const ids = async (db: Awaited<ReturnType<typeof setup>>['db'], scope: Parameters<typeof scopeSql>[0]) =>
  ((await db.values<[number]>(sql`select t.id from transactions t where 1 = 1 ${scopeSql(scope)} order by t.id`)) as unknown as [number][]).map((r) => r[0]);

test('without a household nothing is shared and the filter is off', async () => {
  const { db } = await setup();
  expect(await householdOn(db)).toBe(false);
  expect(await ids(db, 'all')).toEqual([1, 2, 3]);
  expect(await ids(db, 'shared')).toEqual([]);
  expect(await ids(db, 'mine')).toEqual([1, 2, 3]);
});

test('a debit is shared from the day its fixed cost was split; a split window that ended leaves later debits mine', async () => {
  const { db, rent } = await setup();
  await db.insert(shareSplits).values({ kind: 'commitment', attachedId: rent, label: 'Huur', amountCents: 100000, payerId: 'me', mode: 'equal', since: '2026-05-01', cadence: 'monthly', dueDay: 24, categoryKey: 'wonen' });
  expect(await ids(db, 'shared')).toEqual([2]);
  expect(await ids(db, 'mine')).toEqual([1, 3]);
  await db.update(shareSplits).set({ until: '2026-06-01' });
  expect(await ids(db, 'shared')).toEqual([]);
});

test('the debit of a split purchase is shared', async () => {
  const { db, raw } = await setup();
  raw.exec(`insert into purchases (id, origin, merchant, total_cents, purchased_at, status, transaction_id, created_at) values (50, 'own', 'Bol', 1000, '2026-06-25', 'matched', 3, 't')`);
  await db.insert(shareSplits).values({ kind: 'purchase', attachedId: 50, label: 'Bol', amountCents: 1000, payerId: 'me', mode: 'equal' });
  expect(await ids(db, 'shared')).toEqual([3]);
});
```

- [ ] **Step 2: Run it to see it fail**

Run: `npx jest src/sharing/__tests__/scope.test.ts`
Expected: FAIL, "Cannot find module '../scope'". (If the purchases insert fails on a missing NOT NULL column, add that column to the raw `insert` from `src/data/schema.ts` `purchases`; the test intent is unchanged.)

- [ ] **Step 3: Write the implementation**

```ts
// src/sharing/scope.ts
import { sql, type SQL } from 'drizzle-orm';
import type { Db } from '@/data/db';

// Money's Mine / Shared / All (spec section 5). Today a transaction is shared when its fixed cost has a split window
// covering its booking date, or when it is the debit of a purchase with a split. C8 adds the switch on a transaction and a
// receipt: it extends SHARED_TX here and nothing else. Amounts stay full (your share is C8's arithmetic).
export type Scope = 'all' | 'mine' | 'shared';

/** A condition on a transaction aliased `t`. */
export const SHARED_TX: SQL = sql`(
  exists (select 1 from share_splits s where s.kind = 'commitment' and s.attached_id = t.commitment_id and s.since <= t.booking_date and (s.until is null or t.booking_date < s.until))
  or exists (select 1 from purchases p join share_splits s on s.kind = 'purchase' and s.attached_id = p.id where p.transaction_id = t.id))`;

export function scopeSql(scope: Scope): SQL {
  return scope === 'shared' ? sql`and ${SHARED_TX}` : scope === 'mine' ? sql`and not ${SHARED_TX}` : sql``;
}

/** The filter is shown only when this phone is in a household. */
export async function householdOn(db: Db): Promise<boolean> {
  const [r] = (await db.values<[number]>(sql`select exists(select 1 from share_household)`)) as unknown as [number][];
  return Number(r?.[0] ?? 0) === 1;
}
```

- [ ] **Step 4: Run it to see it pass**

Run: `npx jest src/sharing/__tests__/scope.test.ts`
Expected: PASS, 3 tests.

- [ ] **Step 5: Commit**

```bash
git add src/sharing/scope.ts src/sharing/__tests__/scope.test.ts
git commit -m "feat(money): Mine/Shared/All scope SQL

Co-Authored-By: Claude Sonnet 5.5 <noreply@anthropic.com>"
```

---

### Task 3: In, Out and Kept, and spend by category

**Files:**
- Create: `src/data/repos/money.ts`, `src/data/__tests__/moneyFixture.ts`
- Test: `src/data/repos/__tests__/money.test.ts`

**Interfaces:**
- Consumes: `ResolvedPeriod` (Task 1), `Scope`, `scopeSql` (Task 2), `CATEGORY_KEY`.
- Produces:
```ts
export interface MoneyFigures { inCents: number; outFixedCents: number; outVariableCents: number; outCents: number; keptCents: number; savedCents: number }
export interface MoneyTotals { now: MoneyFigures; before: MoneyFigures }
export async function moneyTotals(db: Db, p: ResolvedPeriod, scope?: Scope): Promise<MoneyTotals>;
export interface CategoryRow { key: string; label: string; kind: 'fixed' | 'variable'; cents: number; beforeCents: number; deltaCents: number }
export async function categoryTotals(db: Db, p: ResolvedPeriod, scope?: Scope): Promise<CategoryRow[]>;
// test fixture
export async function seedMoney(db: Db): Promise<{ acc: number; cat: Record<string, number>; rent: number; tx: (date: string, cents: number, key: string, o?: { category?: string; commitmentId?: number; incomeSourceId?: number; iban?: string; name?: string; receiptId?: number }) => Promise<number> }>;
```

- [ ] **Step 1: Write the fixture and the failing test**

```ts
// src/data/__tests__/moneyFixture.ts
import { eq } from 'drizzle-orm';
import type { Db } from '../db';
import { seedTaxonomy } from '../seed';
import { accounts, categories, commitments, incomeSources, transactions } from '../schema';

// One small ledger used by the Money tests. This period (24 Aug – 23 Sep 2026) and the 21 days compared with it.
export async function seedMoney(db: Db) {
  await seedTaxonomy(db);
  const cat: Record<string, number> = {};
  for (const c of await db.select({ id: categories.id, key: categories.key }).from(categories)) cat[c.key] = c.id;
  const [{ id: acc }] = await db.insert(accounts).values({ provider: 'camt', iban: 'NL00TEST0000000001', name: 'Betaal', createdAt: 't' }).returning({ id: accounts.id });
  await db.insert(accounts).values({ provider: 'camt', iban: 'NL00SAVE0000000002', name: 'Spaar', role: 'savings', createdAt: 't' });
  const [{ id: src }] = await db.insert(incomeSources).values({ label: 'Salaris', amountCents: 300000, cadence: 'monthly', dayOfMonth: 24, isPrimary: 1, confirmed: 1, active: 1 }).returning({ id: incomeSources.id });
  const [{ id: rent }] = await db.insert(commitments).values({ label: 'Huur', amountCents: 100000, cadence: 'monthly', dueDay: 24, categoryId: cat.wonen, confirmed: 1, active: 1 }).returning({ id: commitments.id });
  let n = 0;
  const tx = async (date: string, cents: number, key: string, o: { category?: string; commitmentId?: number; incomeSourceId?: number; iban?: string; name?: string; receiptId?: number } = {}) => {
    n++;
    const [r] = await db.insert(transactions).values({ accountId: acc, bookingDate: date, amountCents: cents, descriptionRaw: key, merchantKey: key, displayName: o.name ?? key, categoryId: o.category ? cat[o.category] : null, commitmentId: o.commitmentId ?? null, incomeSourceId: o.incomeSourceId ?? null, counterpartyIban: o.iban ?? null, receiptId: o.receiptId ?? null, source: 'camt', dedupeHash: `m${n}`, createdAt: 't' }).returning({ id: transactions.id });
    return r.id;
  };
  // this period
  await tx('2026-08-24', 300000, 'name:werkgever', { category: 'inkomen', incomeSourceId: src });
  await tx('2026-08-24', -100000, 'name:huur', { category: 'wonen', commitmentId: rent });
  await tx('2026-08-30', -5000, 'name:ah', { category: 'boodschappen', name: 'Albert Heijn' });
  await tx('2026-09-02', 1000, 'name:ah', { category: 'boodschappen', name: 'Albert Heijn' }); // a refund
  await tx('2026-09-03', -20000, 'iban:NL00SAVE0000000002', { category: 'sparen', iban: 'NL00SAVE0000000002' });
  await tx('2026-09-04', -5000, 'name:eigen', { category: 'overboeking' }); // between own accounts
  await tx('2026-09-12', -3000, 'name:cafe', { category: 'uiteten', name: 'Cafe Zon' });
  // the previous period: 24 Jul – 23 Aug (the first 21 days end 13 Aug)
  await tx('2026-07-24', 300000, 'name:werkgever', { category: 'inkomen', incomeSourceId: src });
  await tx('2026-07-24', -100000, 'name:huur', { category: 'wonen', commitmentId: rent });
  await tx('2026-07-30', -3000, 'name:ah', { category: 'boodschappen', name: 'Albert Heijn' });
  await tx('2026-08-20', -9000, 'name:ah', { category: 'boodschappen', name: 'Albert Heijn' }); // after the compare window
  return { acc, cat, rent, tx };
}
```

```ts
// src/data/repos/__tests__/money.test.ts
import { makeTestDb } from '@/data/__tests__/testDb';
import { seedMoney } from '@/data/__tests__/moneyFixture';
import { resolvePeriod, THIS_PERIOD } from '@/engine/period';
import { categoryTotals, moneyTotals } from '../money';

const env = { payday: 24, today: '2026-09-13', firstBooking: '2026-07-24' };

test('In, Out (fixed and variable apart) and Kept; a refund lowers Out; own transfers and savings are not Out', async () => {
  const { db } = makeTestDb();
  await seedMoney(db);
  const t = await moneyTotals(db, resolvePeriod(THIS_PERIOD, env));
  expect(t.now).toEqual({ inCents: 300000, outFixedCents: 100000, outVariableCents: 7000, outCents: 107000, keptCents: 193000, savedCents: 20000 });
  // 5000 + 3000 − 1000 refund = 7000 variable
});

test('the previous period is compared on the same days only while the period is open', async () => {
  const { db } = makeTestDb();
  await seedMoney(db);
  const open = await moneyTotals(db, resolvePeriod(THIS_PERIOD, env));
  expect(open.before).toMatchObject({ inCents: 300000, outFixedCents: 100000, outVariableCents: 3000 }); // the 9000 of 20 Aug is outside the 21 days
  const closed = await moneyTotals(db, resolvePeriod({ kind: 'cycle', offset: -1 }, env));
  expect(closed.now).toMatchObject({ outVariableCents: 12000 }); // 3000 + 9000, the whole previous period
});

test('by category sums to Out, each with its previous figure and delta', async () => {
  const { db } = makeTestDb();
  await seedMoney(db);
  const p = resolvePeriod(THIS_PERIOD, env);
  const rows = await categoryTotals(db, p);
  expect(rows.map((r) => [r.key, r.kind, r.cents, r.beforeCents, r.deltaCents])).toEqual([
    ['wonen', 'fixed', 100000, 100000, 0],
    ['boodschappen', 'variable', 4000, 3000, 1000],
    ['uiteten', 'variable', 3000, 0, 3000],
  ]);
  expect(rows.reduce((a, r) => a + r.cents, 0)).toBe((await moneyTotals(db, p)).now.outCents);
});

test('an empty ledger is all zeros, never NaN', async () => {
  const { db } = makeTestDb();
  const t = await moneyTotals(db, resolvePeriod(THIS_PERIOD, { ...env, firstBooking: null }));
  expect(t.now).toEqual({ inCents: 0, outFixedCents: 0, outVariableCents: 0, outCents: 0, keptCents: 0, savedCents: 0 });
  expect(await categoryTotals(db, resolvePeriod(THIS_PERIOD, env))).toEqual([]);
});
```

- [ ] **Step 2: Run it to see it fail**

Run: `npx jest src/data/repos/__tests__/money.test.ts`
Expected: FAIL, "Cannot find module '../money'".

- [ ] **Step 3: Write the implementation**

```ts
// src/data/repos/money.ts
import { CATEGORY_KEY } from '@/lib/categoryKeys';
import { sql, type SQL } from 'drizzle-orm';
import type { Db } from '../db';
import type { PeriodWindow, ResolvedPeriod } from '@/engine/period';
import { scopeSql, type Scope } from '@/sharing/scope';

// Money's In / Out / Kept (spec section 5, ruling in docs/superpowers/plans/2026-10-05-clarity-C5-money-outputs.md): what
// came into and left the account, never counting transfers between own accounts or money moved to own savings. One
// statement reads the period and the window it is compared with.
const SAVINGS_IBAN = sql`(select iban from accounts where role = 'savings' and iban is not null)`;
const COUNTED = sql`(coalesce(k.kind, 'variable') in ('fixed', 'variable') and t.income_source_id is null and (t.counterparty_iban is null or t.counterparty_iban not in ${SAVINGS_IBAN}))`;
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

export interface CategoryRow { key: string; label: string; kind: 'fixed' | 'variable'; cents: number; beforeCents: number; deltaCents: number }

/** Out by category, biggest first; the rows sum to `moneyTotals(...).now.outCents`. */
export async function categoryTotals(db: Db, p: ResolvedPeriod, scope: Scope = 'all'): Promise<CategoryRow[]> {
  const { lo, hi } = span(p);
  const rows = (await db.values<[string, string, string, number, number]>(sql`select coalesce(k.key, ${CATEGORY_KEY.other}), coalesce(k.name, 'Overig'), coalesce(k.kind, 'variable'),
      ${sumIf(sql`${within(p.window)}`, sql`-t.amount_cents`)}, ${sumIf(sql`${within(p.compare)}`, sql`-t.amount_cents`)}
    from transactions t left join categories k on k.id = t.category_id
    where t.booking_date >= ${lo} and t.booking_date <= ${hi} and ${COUNTED} ${scopeSql(scope)}
    group by 1`)) as unknown as [string, string, string, number, number][];
  return rows
    .map(([key, label, kind, cents, before]) => ({ key, label, kind: kind === 'fixed' ? ('fixed' as const) : ('variable' as const), cents: Number(cents), beforeCents: Number(before), deltaCents: Number(cents) - Number(before) }))
    .filter((r) => r.cents !== 0 || r.beforeCents !== 0)
    .sort((a, b) => b.cents - a.cents || a.label.localeCompare(b.label));
}
```

- [ ] **Step 4: Run it to see it pass**

Run: `npx jest src/data/repos/__tests__/money.test.ts`
Expected: PASS, 4 tests. (The empty-ledger test runs on a database with no categories table rows: `db.values` still returns one aggregate row of zeros.)

- [ ] **Step 5: Add the perf proof**

Add to `src/hooks/__tests__/hooks.perf.test.ts` (follow the file's existing `time(...)` helper and `PLAN_ALLOWLIST` shape; the statement reads transactions by `booking_date` range so it needs no allowlist entry): a case "moneyTotals and categoryTotals" running both for `THIS_PERIOD` on the perf seed with budget 50 ms each and at most 2 statements. Run `npx jest --runInBand --testPathIgnorePatterns=/node_modules/ src/hooks/__tests__/hooks.perf.test.ts` and expect PASS.

- [ ] **Step 6: Commit**

```bash
git add src/data/repos/money.ts src/data/__tests__/moneyFixture.ts src/data/repos/__tests__/money.test.ts src/hooks/__tests__/hooks.perf.test.ts
git commit -m "feat(money): In/Out/Kept and by-category readers

Co-Authored-By: Claude Sonnet 5.5 <noreply@anthropic.com>"
```

---

### Task 4: Item analytics over any list of periods, lines in their debit's category

**Files:**
- Modify: `src/data/repos/analytics.ts` (`loadAnalyticsInput`, lines ~82-142)
- Test: `src/data/repos/__tests__/analyticsPeriod.test.ts`

**Interfaces:**
- Consumes: `Cycle`, `ResolvedPeriod`, `PeriodEnv`.
- Produces:
```ts
export async function loadAnalyticsInputFor(db: Db, list: Cycle[]): Promise<AnalyticsInput>; // oldest first, consecutive
export async function analyticsInputForPeriod(db: Db, p: ResolvedPeriod, env: { payday: number | null; salaryDates?: string[] }): Promise<AnalyticsInput>;
// loadAnalyticsInput(db, cycle, payday?, salaryDates?) keeps its signature and calls loadAnalyticsInputFor.
```

- [ ] **Step 1: Write the failing test**

```ts
// src/data/repos/__tests__/analyticsPeriod.test.ts
import { makeTestDb } from '@/data/__tests__/testDb';
import { seedMoney } from '@/data/__tests__/moneyFixture';
import { receipts, receiptItems, transactions } from '@/data/schema';
import { eq } from 'drizzle-orm';
import { subcategoryByName, upsertProduct } from '../products';
import { analyticsInputForPeriod, loadAnalyticsInputFor } from '../analytics';
import { cycleForDay } from '@/engine/cycle';
import { resolvePeriod } from '@/engine/period';

const cycle = cycleForDay(24, '2026-09-13');

async function clothingReceipt() {
  const { db } = makeTestDb();
  const { tx } = await seedMoney(db);
  const txId = await tx('2026-09-10', -5000, 'name:bol', { category: 'kleding', name: 'bol.com' });
  const [r] = await db.insert(receipts).values({ source: 'mail', merchant: 'bol.com', purchasedAt: '2026-09-09T10:00:00.000Z', totalCents: 5000, transactionId: txId, status: 'confirmed', createdAt: 't' }).returning({ id: receipts.id });
  await db.update(transactions).set({ receiptId: r.id }).where(eq(transactions.id, txId));
  const sub = (await subcategoryByName(db, 'boodschappen', 'Non-food'))!;
  const product = await upsertProduct(db, 'T-shirt', sub, 'pc');
  await db.insert(receiptItems).values([
    { receiptId: r.id, name: 'T-shirt', lineTotalCents: 3000, subcategoryId: sub, productId: product },
    { receiptId: r.id, name: 'Socks', lineTotalCents: 2000 }, // never classified
  ]);
  return { db, r };
}

test('a receipt linked to a clothing debit puts all its lines in clothing, classified or not', async () => {
  const { db } = await clothingReceipt();
  const i = await loadAnalyticsInputFor(db, [cycle]);
  expect(i.items.map((l) => [l.categoryKey, l.subcategoryName, l.lineTotalCents])).toEqual([['kleding', 'Non-food', 3000], ['kleding', 'Other', 2000]]);
});

test('a line of an unlinked receipt that was never classified is left out, a classified one keeps its subcategory category', async () => {
  const { db, r } = await clothingReceipt();
  await db.update(receipts).set({ transactionId: null }).where(eq(receipts.id, r.id));
  const i = await loadAnalyticsInputFor(db, [cycle]);
  expect(i.items.map((l) => [l.categoryKey, l.lineTotalCents])).toEqual([['boodschappen', 3000]]);
});

test('a custom range is read as [previous range, range] with the range current', async () => {
  const { db } = await clothingReceipt();
  const p = resolvePeriod({ kind: 'range', from: '2026-09-01', to: '2026-09-12' }, { payday: 24, today: '2026-09-13', firstBooking: '2026-07-24' });
  const i = await analyticsInputForPeriod(db, p, { payday: 24 });
  expect(i.cycles.map((c) => [c.start, c.end])).toEqual([['2026-08-20', '2026-08-31'], ['2026-09-01', '2026-09-12']]);
  expect(i.current).toBe(1);
  expect(i.transactions.filter((t) => t.cycleIdx === 1).length).toBeGreaterThan(0);
});
```

- [ ] **Step 2: Run it to see it fail**

Run: `npx jest src/data/repos/__tests__/analyticsPeriod.test.ts`
Expected: FAIL, "loadAnalyticsInputFor is not a function".

- [ ] **Step 3: Implement**

In `src/data/repos/analytics.ts` split `loadAnalyticsInput` after the `list` is built. Replace its first lines (`const pd = …` through `const to = …`) and keep the rest in a new exported function:

```ts
export async function loadAnalyticsInput(db: Db, cycle: Cycle, payday?: number | null, salaryDates?: string[]): Promise<AnalyticsInput> {
  const pd = payday === undefined ? await getSetting<number>(db, 'payday') : payday;
  // The history snaps to the salary's real dates, as the current cycle does (Q2).
  return loadAnalyticsInputFor(db, cyclesBack(pd, cycle, WINDOW, salaryDates ?? (pd == null ? [] : await listSalaryDates(db))));
}

/** The engine's input for an explicit list of consecutive periods, oldest first (a custom range is `[previous, range]`). */
export async function loadAnalyticsInputFor(db: Db, list: Cycle[]): Promise<AnalyticsInput> {
  const cycles = list.map((c, idx) => ({ idx, start: c.start, end: c.end }));
  // (idxOf, from, to and everything below unchanged)
```

Then in the body make the two changes of the ruling:

1. In the transaction loop remember each spend debit's category: before the loop `const catOfTx = new Map<number, string>();` and inside it, right after `bookedOn.set(txId, date);` and the `spend` check: `catOfTx.set(txId, c!.key);` (after `if (!spend(c)) continue;`).
2. In the item SQL drop `and ri.subcategory_id is not null`; in the item loop replace `const sub = subs.get(subcategoryId); if (!sub?.categoryKey) continue;` with:

```ts
    const sub = subcategoryId != null ? subs.get(subcategoryId) : undefined;
    // The line takes its linked debit's category (a bol.com order paid under Kleding is Kleding), else its subcategory's.
    const categoryKey = (transactionId != null ? catOfTx.get(transactionId) : undefined) ?? sub?.categoryKey;
    if (!categoryKey) continue; // unlinked and unclassified: nothing says where it belongs
```
and use `categoryKey`, `subcategoryId: subcategoryId ?? 0`, `subcategoryName: sub?.name ?? UNSORTED`, `discretionary: sub?.discretionary ?? false` in the pushed object. Add `const UNSORTED = 'Other';` near `NOT_SPEND`. Update the `ItemV` tuple type so `subcategoryId` is `number | null`.

Append:

```ts
/** The input for the Money period picker: a payday period reads its 13-period history, a custom range reads itself and the range before it. */
export function analyticsInputForPeriod(db: Db, p: ResolvedPeriod, env: { payday: number | null; salaryDates?: string[] }): Promise<AnalyticsInput> {
  return p.sel.kind === 'cycle' ? loadAnalyticsInput(db, p.cycle, env.payday, env.salaryDates) : loadAnalyticsInputFor(db, [p.prevCycle, p.cycle]);
}
```
with `import type { ResolvedPeriod } from '@/engine/period';`.

Also change `src/hooks/analyticsInput.ts` cache key to include the period: the existing key `[qk.analytics, demo, state, cycle.start, cycle.end]` already differs per cycle; add `kind` is unnecessary because a custom range with the same start/end as a payday period yields a different list: append `p.sel.kind` by extending the helper signature in Task 10, not here.

- [ ] **Step 4: Run it and the analytics suites**

Run: `npx jest src/data/repos/__tests__/analyticsPeriod.test.ts src/data/repos/__tests__/itemAnalytics.test.ts src/hooks/__tests__/analyticsReal.test.ts src/data/repos/__tests__/currentCycle.test.ts`
Expected: PASS. If an existing test asserted that unclassified lines are absent, change its expectation to the new "Other" line (the ruling's intent) and say so in the commit message.

- [ ] **Step 5: Commit**

```bash
git add src/data/repos/analytics.ts src/data/repos/__tests__/analyticsPeriod.test.ts
git commit -m "feat(money): item analytics over any list of periods; receipt lines take their debit's category

Co-Authored-By: Claude Sonnet 5.5 <noreply@anthropic.com>"
```

---

### Task 5: Spend by shop, with the compare window

**Files:**
- Modify: `src/services/stores/purchases.ts:104-122` (`KeyTotals`, `unlinkedTotals`), `src/services/stores/queries.ts` (`storeCatalog`, `CatalogRow`)
- Create: `src/services/stores/shopTotals.ts`
- Test: `src/services/stores/__tests__/shopTotals.test.ts`

**Interfaces:**
- Consumes: `storeCatalog(db, { cycle, today })` and `unlinkedTotals(db, { cycle, year })`.
- Produces:
```ts
// storeCatalog gains an optional `compare?: { start: string; end: string }`; CatalogRow gains `compareCents: number` (0 without compare).
export interface ShopRow { key: string; name: string; categoryKey: string | null; cents: number; beforeCents: number; deltaCents: number; count: number }
export async function shopTotals(db: Db, p: ResolvedPeriod, today: string): Promise<ShopRow[]>; // biggest first, non-shops excluded
```

- [ ] **Step 1: Write the failing test**

```ts
// src/services/stores/__tests__/shopTotals.test.ts
import { makeTestDb } from '@/data/__tests__/testDb';
import { seedMoney } from '@/data/__tests__/moneyFixture';
import { resolvePeriod, THIS_PERIOD } from '@/engine/period';
import { shopTotals } from '../shopTotals';

const env = { payday: 24, today: '2026-09-13', firstBooking: '2026-07-24' };

test('a shop with its spend this period and in the same days of the previous one', async () => {
  const { db } = makeTestDb();
  await seedMoney(db);
  const rows = await shopTotals(db, resolvePeriod(THIS_PERIOD, env), env.today);
  const ah = rows.find((r) => r.name === 'Albert Heijn')!;
  expect(ah).toMatchObject({ cents: 4000, beforeCents: 3000, deltaCents: 1000 });
  // the own-savings transfer and the transfer between own accounts are not shops
  expect(rows.map((r) => r.name)).not.toEqual(expect.arrayContaining(['name:eigen']));
});

test('closed period compares with the whole previous period', async () => {
  const { db } = makeTestDb();
  await seedMoney(db);
  const rows = await shopTotals(db, resolvePeriod({ kind: 'cycle', offset: -1 }, env), env.today);
  expect(rows.find((r) => r.name === 'Albert Heijn')).toMatchObject({ cents: 12000, beforeCents: 0 });
});
```

- [ ] **Step 2: Run it to see it fail**

Run: `npx jest src/services/stores/__tests__/shopTotals.test.ts`
Expected: FAIL, "Cannot find module '../shopTotals'".

- [ ] **Step 3: Implement**

`purchases.ts`: add `compareCents: number` to `KeyTotals`, an optional `compare?: { start: string; end: string }` to `unlinkedTotals`' options, one more sum in the statement and one more tuple member:

```ts
  const inCompare = o.compare ? sql`booking_date >= ${o.compare.start} AND booking_date <= ${o.compare.end}` : sql`0`;
  // … in the select list, after the cycle sum:
  //   coalesce(sum(CASE WHEN ${inCompare} THEN -amount_cents ELSE 0 END), 0),
  // and in Row: add `number` after the first number; the mapper reads it as `compareCents: Number(compareCents)`.
```
Keep the column order consistent in `Row` and the destructuring (`[key, cycleCents, compareCents, yearCents, …]`).

`queries.ts`: `storeCatalog(db, o: { cycle; today; compare?: { start: string; end: string } })` passes `compare` to `unlinkedTotals`; in `Acc` add `compareCents: 0`; in the totals loop `a.compareCents += t.compareCents`; in the ledger loop `if (o.compare && within(p, o.compare.start, o.compare.end)) a.compareCents += p.cents;`; `CatalogRow` gets `compareCents`.

`shopTotals.ts`:

```ts
// src/services/stores/shopTotals.ts
import type { Db } from '@/data/db';
import type { ResolvedPeriod } from '@/engine/period';
import { storeCatalog } from './queries';

export interface ShopRow { key: string; name: string; categoryKey: string | null; cents: number; beforeCents: number; deltaCents: number; count: number }

/** Money → by shop: the Shops screen's definition of a shop (non-shops excluded), over the period and its compare window. */
export async function shopTotals(db: Db, p: ResolvedPeriod, today: string): Promise<ShopRow[]> {
  const rows = await storeCatalog(db, { cycle: { start: p.window.start, end: p.window.end }, compare: { start: p.compare.start, end: p.compare.end }, today });
  return rows
    .filter((r) => !r.excluded && (r.cycleCents !== 0 || r.compareCents !== 0))
    .map((r) => ({ key: r.key, name: r.name, categoryKey: r.categoryKey, cents: r.cycleCents, beforeCents: r.compareCents, deltaCents: r.cycleCents - r.compareCents, count: r.count }))
    .sort((a, b) => b.cents - a.cents || a.name.localeCompare(b.name));
}
```

- [ ] **Step 4: Run it and the store suites**

Run: `npx jest src/services/stores src/hooks/__tests__/useStores.test.ts src/hooks/__tests__/storeDetail.review.test.ts`
Expected: PASS (existing store tests unchanged: `compare` is optional).

- [ ] **Step 5: Commit**

```bash
git add src/services/stores
git commit -m "feat(money): spend by shop over a period and its compare window

Co-Authored-By: Claude Sonnet 5.5 <noreply@anthropic.com>"
```

---

### Task 6: Products for every category, with price per shop over time

**Files:**
- Modify: `src/engine/itemAnalytics.ts` (`Row` gets `categoryKey`; new `rankedIn`, `productPrices`, `risers`)
- Test: `src/engine/__tests__/itemAnalyticsMoney.test.ts`

**Interfaces:**
- Consumes: `AnalyticsInput`, `ItemLine`, `Ranked` (existing).
- Produces:
```ts
export function rankedIn(i: AnalyticsInput, categoryKey: string, cycleIdx: number, limit?: number): Ranked[]; // products of one category, biggest first
export interface ShopPrice { store: string; latestUnitCents: number | null; latestDate: string; buys: number; series: { cycleIdx: number; unitCents: number }[] }
export interface ProductPrices { unit: 'kg' | 'l' | 'pc' | null; shops: ShopPrice[]; cheapest: string | null; buysPerCycle: number }
export function productPrices(i: AnalyticsInput, productKey: string): ProductPrices;
export interface Riser { key: string; label: string; nameEn?: string | null; nameAr?: string | null; cents: number; prevCents: number; deltaCents: number }
// prevUntil: the last day of the previous period counted (like for like), null = the whole previous period
export function risers(i: AnalyticsInput, level: 'subcategory' | 'product', cycleIdx: number, prevUntil: string | null, limit?: number): Riser[]; // biggest increase first
```

- [ ] **Step 1: Write the failing test**

```ts
// src/engine/__tests__/itemAnalyticsMoney.test.ts
import type { AnalyticsInput, ItemLine } from '../itemAnalytics';
import { productPrices, rankedIn, risers } from '../itemAnalytics';

const line = (o: Partial<ItemLine> & Pick<ItemLine, 'cycleIdx' | 'date' | 'lineTotalCents'>): ItemLine => ({
  store: 'ah', categoryKey: 'boodschappen', subcategoryId: 1, subcategoryName: 'Zuivel & eieren', discretionary: false, productId: 1, productName: 'Melk', quantityNorm: 1, unitNorm: 'l', receiptId: 1, transactionId: 1, ...o,
});
const input = (items: ItemLine[]): AnalyticsInput => ({ cycles: [{ idx: 0, start: '2026-07-24', end: '2026-08-23' }, { idx: 1, start: '2026-08-24', end: '2026-09-23' }], current: 1, items, transactions: [] });

test('rankedIn lists the products of one category, any category', () => {
  const i = input([
    line({ cycleIdx: 1, date: '2026-09-02', lineTotalCents: 120 }),
    line({ cycleIdx: 1, date: '2026-09-03', lineTotalCents: 5000, categoryKey: 'kleding', productId: 2, productName: 'T-shirt', subcategoryName: 'Non-food', quantityNorm: null, unitNorm: null }),
  ]);
  expect(rankedIn(i, 'kleding', 1).map((r) => [r.key, r.totalCents])).toEqual([['T-shirt', 5000]]);
  expect(rankedIn(i, 'boodschappen', 1).map((r) => r.key)).toEqual(['Melk']);
});

test('price per shop over time, the cheapest shop now and how often it is bought', () => {
  const i = input([
    line({ cycleIdx: 0, date: '2026-08-05', lineTotalCents: 110, store: 'ah' }),
    line({ cycleIdx: 1, date: '2026-09-02', lineTotalCents: 120, store: 'ah', receiptId: 2 }),
    line({ cycleIdx: 1, date: '2026-09-05', lineTotalCents: 99, store: 'lidl', receiptId: 3 }),
  ]);
  const p = productPrices(i, 'Melk');
  expect(p.unit).toBe('l');
  expect(p.shops.map((s) => [s.store, s.latestUnitCents, s.buys])).toEqual([['ah', 120, 2], ['lidl', 99, 1]]);
  expect(p.shops[0].series).toEqual([{ cycleIdx: 0, unitCents: 110 }, { cycleIdx: 1, unitCents: 120 }]);
  expect(p.cheapest).toBe('lidl');
  expect(p.buysPerCycle).toBe(1.5);
});

test('a product with no unit price falls back to what one buy costs; the cheapest ignores shops sold by another unit', () => {
  const i = input([
    line({ cycleIdx: 1, date: '2026-09-02', lineTotalCents: 500, store: 'ah', quantityNorm: null, unitNorm: null }),
    line({ cycleIdx: 1, date: '2026-09-03', lineTotalCents: 450, store: 'bol', receiptId: 2, quantityNorm: null, unitNorm: null }),
  ]);
  const p = productPrices(i, 'Melk');
  expect(p.unit).toBeNull();
  expect(p.cheapest).toBe('bol');
  const mixed = productPrices(input([line({ cycleIdx: 1, date: '2026-09-02', lineTotalCents: 120, store: 'ah' }), line({ cycleIdx: 1, date: '2026-09-03', lineTotalCents: 10, store: 'x', receiptId: 2, quantityNorm: 10, unitNorm: 'pc' })]), 'Melk');
  expect(mixed.cheapest).toBe('ah'); // x is priced per piece, ah per litre: not comparable
});

test('risers counts the previous period only to the same day while it is open', () => {
  const i = input([
    line({ cycleIdx: 0, date: '2026-08-05', lineTotalCents: 100 }),
    line({ cycleIdx: 0, date: '2026-08-20', lineTotalCents: 900 }),
    line({ cycleIdx: 1, date: '2026-09-02', lineTotalCents: 300 }),
  ]);
  expect(risers(i, 'product', 1, null)[0]).toMatchObject({ key: 'Melk', cents: 300, prevCents: 1000, deltaCents: -700 });
  expect(risers(i, 'product', 1, '2026-08-13')[0]).toMatchObject({ prevCents: 100, deltaCents: 200 });
});
```

- [ ] **Step 2: Run it to see it fail**

Run: `npx jest src/engine/__tests__/itemAnalyticsMoney.test.ts`
Expected: FAIL, "rankedIn is not a function" (or the import of a missing export).

- [ ] **Step 3: Implement**

In `itemAnalytics.ts`: add `categoryKey?: string` to `Row`; in `buildRows`' `fromItems` mapping add `categoryKey: l.categoryKey`. Then append:

```ts
/** The products of one category (any category), ranked like `ranked` for one period. */
export function rankedIn(i: AnalyticsInput, categoryKey: string, cycleIdx: number, limit?: number): Ranked[] {
  const rows = rowsOf(i, 'product', null).filter((r) => r.categoryKey === categoryKey);
  const groups = groupRows(rows);
  const start = dataStart(i);
  const keys = [...new Set(rows.filter((r) => r.cycleIdx === cycleIdx).map((r) => r.key))];
  const out = keys.map((k) => stats(groups.get(k)!, k, cycleIdx, start)).filter((r) => r.totalCents > 0).sort((a, b) => b.totalCents - a.totalCents || a.label.localeCompare(b.label));
  return limit == null ? out : out.slice(0, limit);
}

export interface ShopPrice { store: string; latestUnitCents: number | null; latestDate: string; buys: number; series: { cycleIdx: number; unitCents: number }[] }
export interface ProductPrices { unit: 'kg' | 'l' | 'pc' | null; shops: ShopPrice[]; cheapest: string | null; buysPerCycle: number }

/** One product's price in each shop it was bought in: per kilo, litre or piece when the lines say so, else per buy. */
export function productPrices(i: AnalyticsInput, productKey: string): ProductPrices {
  const rows = rowsOf(i, 'product', null).filter((r) => r.key === productKey && r.store && r.cycleIdx >= 0);
  const unit = (rows.find((r) => r.unit)?.unit ?? null) as ProductPrices['unit'];
  const unitCents = (rs: Row[]) => unitPrice(rs).cents ?? Math.round(rs.reduce((a, r) => a + r.cents, 0) / rs.length);
  const stores = [...new Set(rows.map((r) => r.store!))];
  const shops: ShopPrice[] = stores.map((store) => {
    const mine = rows.filter((r) => r.store === store).sort((a, b) => a.date.localeCompare(b.date));
    const last = mine[mine.length - 1];
    const cycles = [...new Set(mine.map((r) => r.cycleIdx))].sort((a, b) => a - b);
    return { store, latestUnitCents: unitCents([last]), latestDate: last.date, buys: new Set(mine.map((r) => r.receiptId)).size, series: cycles.map((c) => ({ cycleIdx: c, unitCents: unitCents(mine.filter((r) => r.cycleIdx === c)) })) };
  }).sort((a, b) => b.buys - a.buys || a.store.localeCompare(b.store));
  // Only shops priced the same way as the product's own unit compete for "cheapest".
  const comparable = shops.filter((s) => (rows.find((r) => r.store === s.store && r.date === s.latestDate)?.unit ?? null) === unit);
  const cheapest = comparable.length ? comparable.reduce((a, b) => ((b.latestUnitCents ?? Infinity) < (a.latestUnitCents ?? Infinity) ? b : a)).store : null;
  const cycles = new Set(rows.map((r) => r.cycleIdx)).size || 1;
  return { unit, shops, cheapest, buysPerCycle: Math.round((new Set(rows.map((r) => r.receiptId)).size / cycles) * 10) / 10 };
}

export interface Riser { key: string; label: string; nameEn?: string | null; nameAr?: string | null; cents: number; prevCents: number; deltaCents: number }

/** The biggest increases against the previous period; `prevUntil` cuts the previous period to the days the current one has had. */
export function risers(i: AnalyticsInput, level: 'subcategory' | 'product', cycleIdx: number, prevUntil: string | null, limit = 10): Riser[] {
  const by = new Map<string, Riser>();
  for (const r of rowsOf(i, level, null)) {
    const now = r.cycleIdx === cycleIdx;
    const before = r.cycleIdx === cycleIdx - 1 && (prevUntil == null || r.date <= prevUntil);
    if (!now && !before) continue;
    const x = by.get(r.key) ?? { key: r.key, label: r.label, nameEn: r.nameEn, nameAr: r.nameAr, cents: 0, prevCents: 0, deltaCents: 0 };
    if (now) x.cents += r.cents; else x.prevCents += r.cents;
    by.set(r.key, x);
  }
  return [...by.values()].map((x) => ({ ...x, deltaCents: x.cents - x.prevCents })).sort((a, b) => b.deltaCents - a.deltaCents || a.label.localeCompare(b.label)).slice(0, limit);
}
```

- [ ] **Step 4: Run it and the existing item analytics tests**

Run: `npx jest src/engine/__tests__/itemAnalyticsMoney.test.ts src/engine/__tests__/itemAnalytics.test.ts src/data/repos/__tests__/itemAnalytics.test.ts`
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add src/engine/itemAnalytics.ts src/engine/__tests__/itemAnalyticsMoney.test.ts
git commit -m "feat(money): products per category, price per shop over time, risers like for like

Co-Authored-By: Claude Sonnet 5.5 <noreply@anthropic.com>"
```

---

### Task 7: What changed

**Files:**
- Create: `src/engine/changed.ts`
- Modify: `src/engine/leaks.ts` (export `SMALL_TREAT_CENTS`)
- Test: `src/engine/__tests__/changed.test.ts`

**Interfaces:**
- Consumes: `LeakInput` (engine/leaks.ts), `ShopRow` (Task 5), `Riser` (Task 6), `CategoryRow` (Task 3).
- Produces:
```ts
export type LeakReason = 'small-frequent' | 'habit' | 'receipt-kinds';
export function leakReason(l: Pick<LeakInput, 'key' | 'visits' | 'medianCents'>): LeakReason;
export interface ChangedRow { id: string; kind: 'leak' | 'shop' | 'product' | 'category'; key: string; label: string; cents: number; deltaCents: number | null; reason?: LeakReason; meta?: { visits: number; medianCents: number }; series?: number[]; categoryKey?: string | null; nameEn?: string | null; nameAr?: string | null }
export interface ChangedPage { leaks: ChangedRow[]; rising: ChangedRow[]; compare: ChangedRow[] }
export function buildChanged(i: { leaks: LeakInput[]; shops: ShopRow[]; products: Riser[]; categories: CategoryRow[] }): ChangedPage;
```

- [ ] **Step 1: Write the failing test**

```ts
// src/engine/__tests__/changed.test.ts
import { buildChanged, leakReason } from '../changed';

const leak = (o: Partial<{ key: string; name: string; visits: number; medianCents: number; totalCents: number; series: number[] }>) => ({ key: 'coffee', name: 'Coffee Company', visits: 9, medianCents: 420, totalCents: 3800, series: [3, 5, 9], ...o });

test('a leak says why it is one, from the engine thresholds', () => {
  expect(leakReason(leak({ visits: 9, medianCents: 420 }))).toBe('small-frequent');
  expect(leakReason(leak({ visits: 3, medianCents: 4000 }))).toBe('habit');
  expect(leakReason(leak({ key: 'receipt-kinds' }))).toBe('receipt-kinds');
});

test('leak rows never repeat the shop name in their meta; rising keeps only increases; compare keeps what moved', () => {
  const page = buildChanged({
    leaks: [leak({})],
    shops: [
      { key: 'ah', name: 'Albert Heijn', categoryKey: 'boodschappen', cents: 4000, beforeCents: 3000, deltaCents: 1000, count: 3 },
      { key: 'jumbo', name: 'Jumbo', categoryKey: 'boodschappen', cents: 1000, beforeCents: 2000, deltaCents: -1000, count: 1 },
    ],
    products: [{ key: 'Melk', label: 'Melk', cents: 300, prevCents: 100, deltaCents: 200 }, { key: 'Brood', label: 'Brood', cents: 100, prevCents: 400, deltaCents: -300 }],
    categories: [
      { key: 'uiteten', label: 'Uit eten', kind: 'variable', cents: 3000, beforeCents: 0, deltaCents: 3000 },
      { key: 'wonen', label: 'Wonen', kind: 'fixed', cents: 100000, beforeCents: 100000, deltaCents: 0 },
    ],
  });
  expect(page.leaks[0].reason).toBe('small-frequent');
  expect(page.leaks[0].meta).toEqual({ visits: 9, medianCents: 420 });
  expect(JSON.stringify(page.leaks[0].meta).toLowerCase()).not.toContain('coffee');
  expect(page.rising.map((r) => [r.kind, r.key, r.deltaCents])).toEqual([['shop', 'ah', 1000], ['product', 'Melk', 200]]);
  expect(page.compare.map((r) => r.key)).toEqual(['uiteten']); // wonen did not move
});

test('nothing changed is three empty sections, not an error', () => {
  expect(buildChanged({ leaks: [], shops: [], products: [], categories: [] })).toEqual({ leaks: [], rising: [], compare: [] });
});
```

- [ ] **Step 2: Run it to see it fail**

Run: `npx jest src/engine/__tests__/changed.test.ts`
Expected: FAIL, "Cannot find module '../changed'".

- [ ] **Step 3: Implement**

In `src/engine/leaks.ts` change `const SMALL_TREAT_CENTS = 1500;` to `export const SMALL_TREAT_CENTS = 1500;` and `export const SMALL_TREAT_VISITS = 6;` (replace the literal `6` in `leaks()` with it).

```ts
// src/engine/changed.ts
import { RECEIPT_KINDS_ID, SMALL_TREAT_CENTS, SMALL_TREAT_VISITS, type LeakInput } from './leaks';
import type { Riser } from './itemAnalytics';

// The engine imports nothing from src/data or src/services (engine/__tests__/boundary.test.ts): the two row shapes it reads are
// written here, and `CategoryRow` (repos/money.ts) and `ShopRow` (services/stores/shopTotals.ts) satisfy them structurally.
interface CategoryRow { key: string; label: string; cents: number; deltaCents: number }
interface ShopRow { key: string; name: string; categoryKey: string | null; cents: number; deltaCents: number }

// Money → What changed (spec section 5): leaks, rising and compare on one page. Pure: it orders and shapes what the
// readers return; the reason line of a leak comes from the same thresholds that made it a leak.
export type LeakReason = 'small-frequent' | 'habit' | 'receipt-kinds';
export function leakReason(l: Pick<LeakInput, 'key' | 'visits' | 'medianCents'>): LeakReason {
  if (l.key === RECEIPT_KINDS_ID) return 'receipt-kinds';
  return l.visits >= SMALL_TREAT_VISITS && l.medianCents <= SMALL_TREAT_CENTS ? 'small-frequent' : 'habit';
}

export interface ChangedRow {
  id: string; kind: 'leak' | 'shop' | 'product' | 'category'; key: string; label: string; cents: number; deltaCents: number | null;
  reason?: LeakReason; meta?: { visits: number; medianCents: number }; series?: number[]; categoryKey?: string | null; nameEn?: string | null; nameAr?: string | null;
}
export interface ChangedPage { leaks: ChangedRow[]; rising: ChangedRow[]; compare: ChangedRow[] }

const RISING_EACH = 5;

export function buildChanged(i: { leaks: LeakInput[]; shops: ShopRow[]; products: Riser[]; categories: CategoryRow[] }): ChangedPage {
  const leaks = i.leaks.map((l): ChangedRow => ({ id: `leak:${l.key}`, kind: 'leak', key: l.key, label: l.name, cents: l.totalCents, deltaCents: null, reason: leakReason(l), meta: { visits: l.visits, medianCents: l.medianCents }, series: l.series }));
  const shops = i.shops.filter((s) => s.deltaCents > 0).sort((a, b) => b.deltaCents - a.deltaCents).slice(0, RISING_EACH)
    .map((s): ChangedRow => ({ id: `shop:${s.key}`, kind: 'shop', key: s.key, label: s.name, cents: s.cents, deltaCents: s.deltaCents, categoryKey: s.categoryKey }));
  const products = i.products.filter((p) => p.deltaCents > 0).slice(0, RISING_EACH)
    .map((p): ChangedRow => ({ id: `product:${p.key}`, kind: 'product', key: p.key, label: p.label, cents: p.cents, deltaCents: p.deltaCents, nameEn: p.nameEn, nameAr: p.nameAr }));
  const compare = i.categories.filter((c) => c.deltaCents !== 0).sort((a, b) => Math.abs(b.deltaCents) - Math.abs(a.deltaCents))
    .map((c): ChangedRow => ({ id: `category:${c.key}`, kind: 'category', key: c.key, label: c.label, cents: c.cents, deltaCents: c.deltaCents, categoryKey: c.key }));
  return { leaks, rising: [...shops, ...products], compare };
}
```

A leak row's meta line is composed on screen from `visits` and `medianCents` only ("9 visits · median € 4,20"); the shop name is the row title, never in the meta. The screen test in Task 13 asserts it.

- [ ] **Step 4: Run it and the leak suites**

Run: `npx jest src/engine/__tests__/changed.test.ts src/engine/__tests__/leaks.test.ts src/data/repos/__tests__/leaks.test.ts`
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add src/engine/changed.ts src/engine/leaks.ts src/engine/__tests__/changed.test.ts
git commit -m "feat(money): What changed page engine (leaks, rising, compare)

Co-Authored-By: Claude Sonnet 5.5 <noreply@anthropic.com>"
```

---

### Task 8: The Receipts list reader

**Files:**
- Modify: `src/data/repos/receipts.ts` (append `listReceiptsPage`)
- Test: `src/data/repos/__tests__/receiptsList.test.ts`

**Interfaces:**
- Consumes: `allDescriptors` from `src/integrations/receipts/descriptors.ts` (kinds `mail`, `store`, `photo`), `Scope`, `scopeSql`.
- Produces:
```ts
export interface ReceiptListRow { id: number; source: string; merchant: string; manual: boolean; purchasedAt: string; totalCents: number; linked: boolean; itemCount: number }
export interface ReceiptListFilter {
  period?: { from: string; to: string } | null;     // inclusive days
  source?: 'email' | 'shop' | 'scan' | 'hand' | null;
  linked?: boolean | null;
  search?: string;                                   // shop name or an item name
  scope?: Scope;
  limit: number;
  after?: { purchasedAt: string; id: number } | null; // keyset paging, newest first
}
export async function listReceiptsPage(db: Db, f: ReceiptListFilter): Promise<ReceiptListRow[]>;
```
`receiptSourceLabel` (services) is applied by the hook (Task 10), not here: repos import nothing above them.

- [ ] **Step 1: Write the failing test**

```ts
// src/data/repos/__tests__/receiptsList.test.ts
import { makeTestDb } from '@/data/__tests__/testDb';
import { seedMoney } from '@/data/__tests__/moneyFixture';
import { receipts, receiptItems, transactions } from '@/data/schema';
import { eq } from 'drizzle-orm';
import { listReceiptsPage } from '../receipts';

async function setup() {
  const { db } = makeTestDb();
  const { tx } = await seedMoney(db);
  const t = await tx('2026-09-10', -2500, 'name:lidl', { category: 'boodschappen', name: 'Lidl' });
  const add = async (o: { source: string; merchant: string; at: string; cents: number; txId?: number | null; raw?: string | null; ext: string; items?: string[] }) => {
    const [r] = await db.insert(receipts).values({ source: o.source, externalId: o.ext, merchant: o.merchant, purchasedAt: o.at, totalCents: o.cents, transactionId: o.txId ?? null, rawJson: o.raw === undefined ? '{}' : o.raw, status: 'confirmed', createdAt: 't' }).returning({ id: receipts.id });
    for (const n of o.items ?? []) await db.insert(receiptItems).values({ receiptId: r.id, name: n, lineTotalCents: 100 });
    if (o.txId) await db.update(transactions).set({ receiptId: r.id }).where(eq(transactions.id, o.txId));
    return r.id;
  };
  const lidl = await add({ source: 'lidl', merchant: 'Lidl', at: '2026-09-10T16:00:00.000Z', cents: 2500, txId: t, ext: 'a', items: ['Melk', 'Brood'] });
  const bol = await add({ source: 'mail', merchant: 'bol.com', at: '2026-09-09T10:00:00.000Z', cents: 5000, ext: 'b', items: ['T-shirt'] });
  const scan = await add({ source: 'photo', merchant: 'Jumbo', at: '2026-09-08T10:00:00.000Z', cents: 900, ext: 'c' });
  const hand = await add({ source: 'photo', merchant: 'Markt', at: '2026-09-07T10:00:00.000Z', cents: 400, raw: null, ext: 'd' });
  return { db, lidl, bol, scan, hand };
}

test('newest first, with linked state, item count and the manual flag', async () => {
  const { db, lidl, bol, scan, hand } = await setup();
  const rows = await listReceiptsPage(db, { limit: 10 });
  expect(rows.map((r) => r.id)).toEqual([lidl, bol, scan, hand]);
  expect(rows[0]).toMatchObject({ linked: true, itemCount: 2, manual: false });
  expect(rows[1]).toMatchObject({ linked: false, itemCount: 1 });
  expect(rows[3].manual).toBe(true);
});

test('filter by source and by linked state, search by shop or item', async () => {
  const { db, lidl, bol, scan, hand } = await setup();
  const ids = async (f: Partial<Parameters<typeof listReceiptsPage>[1]>) => (await listReceiptsPage(db, { limit: 10, ...f })).map((r) => r.id);
  expect(await ids({ source: 'email' })).toEqual([bol]);
  expect(await ids({ source: 'shop' })).toEqual([lidl]);
  expect(await ids({ source: 'scan' })).toEqual([scan]);
  expect(await ids({ source: 'hand' })).toEqual([hand]);
  expect(await ids({ linked: false })).toEqual([bol, scan, hand]);
  expect(await ids({ search: 'bol' })).toEqual([bol]);
  expect(await ids({ search: 'brood' })).toEqual([lidl]);
});

test('a period, and keyset paging that never repeats or skips a row', async () => {
  const { db, lidl, bol, scan, hand } = await setup();
  expect((await listReceiptsPage(db, { limit: 10, period: { from: '2026-09-08', to: '2026-09-09' } })).map((r) => r.id)).toEqual([bol, scan]);
  const first = await listReceiptsPage(db, { limit: 2 });
  const last = first[first.length - 1];
  const next = await listReceiptsPage(db, { limit: 2, after: { purchasedAt: last.purchasedAt, id: last.id } });
  expect([...first, ...next].map((r) => r.id)).toEqual([lidl, bol, scan, hand]);
});

test('a search with SQL wildcards finds nothing it should not', async () => {
  const { db } = await setup();
  expect(await listReceiptsPage(db, { limit: 10, search: '%' })).toEqual([]);
});
```

- [ ] **Step 2: Run it to see it fail**

Run: `npx jest src/data/repos/__tests__/receiptsList.test.ts`
Expected: FAIL, "listReceiptsPage is not a function".

- [ ] **Step 3: Implement**

Append to `src/data/repos/receipts.ts` (add imports `allDescriptors` from `@/integrations/receipts/descriptors`, `scopeSql, type Scope` from `@/sharing/scope`; `sql`, `and` are already imported):

```ts
export interface ReceiptListRow { id: number; source: string; merchant: string; manual: boolean; purchasedAt: string; totalCents: number; linked: boolean; itemCount: number }
export interface ReceiptListFilter {
  period?: { from: string; to: string } | null;
  source?: 'email' | 'shop' | 'scan' | 'hand' | null;
  linked?: boolean | null;
  search?: string;
  scope?: Scope;
  limit: number;
  after?: { purchasedAt: string; id: number } | null;
}

const like = (s: string) => `%${s.replace(/[\\%_]/g, (c) => `\\${c}`).toLowerCase()}%`;

/** The Receipts list (Money → Receipts): every receipt, newest first, keyset-paged. Never selects the raw text of a receipt. */
export async function listReceiptsPage(db: Db, f: ReceiptListFilter): Promise<ReceiptListRow[]> {
  const ids = (kind: string) => sql.join(allDescriptors().filter((d) => d.kind === kind).map((d) => sql`${d.id}`), sql`, `);
  const cond = [sql`1 = 1`];
  if (f.period) cond.push(sql`r.purchased_at >= ${f.period.from} and r.purchased_at < ${addDays(f.period.to, 1)}`);
  if (f.source === 'email') cond.push(sql`r.source in (${ids('mail')})`);
  if (f.source === 'shop') cond.push(sql`r.source in (${ids('store')})`);
  if (f.source === 'scan') cond.push(sql`r.source = 'photo' and r.raw_json is not null`);
  if (f.source === 'hand') cond.push(sql`r.source = 'photo' and r.raw_json is null`);
  if (f.linked != null) cond.push(f.linked ? sql`r.transaction_id is not null` : sql`r.transaction_id is null`);
  if (f.search?.trim()) cond.push(sql`(lower(r.merchant) like ${like(f.search.trim())} escape '\\' or exists (select 1 from receipt_items i where i.receipt_id = r.id and lower(i.name) like ${like(f.search.trim())} escape '\\'))`);
  if (f.after) cond.push(sql`(r.purchased_at < ${f.after.purchasedAt} or (r.purchased_at = ${f.after.purchasedAt} and r.id < ${f.after.id}))`);
  // A receipt is shared when its debit is.
  const scope = f.scope && f.scope !== 'all' ? sql`and r.transaction_id in (select t.id from transactions t where 1 = 1 ${scopeSql(f.scope)})` : sql``;
  const rows = (await db.values<[number, string, string, number, string, number, number | null, number]>(sql`
    select r.id, r.source, r.merchant, (r.source = 'photo' and r.raw_json is null), r.purchased_at, r.total_cents, r.transaction_id,
      (select count(*) from receipt_items i where i.receipt_id = r.id)
    from receipts r where ${sql.join(cond, sql` and `)} ${scope}
    order by r.purchased_at desc, r.id desc limit ${f.limit}`)) as unknown as [number, string, string, number, string, number, number | null, number][];
  return rows.map(([id, source, merchant, manual, purchasedAt, totalCents, tx, n]) => ({ id, source, merchant, manual: !!manual, purchasedAt, totalCents, linked: tx != null, itemCount: Number(n) }));
}
```

Note: the `src/data/repos/__tests__/layering.test.ts` rule (repos import nothing above them) still holds: `descriptors.ts` is pure data and `receipts.ts` already imports from it.

- [ ] **Step 4: Run it and the layering test**

Run: `npx jest src/data/repos/__tests__/receiptsList.test.ts src/data/repos/__tests__/layering.test.ts src/data/repos/__tests__/receiptWrite.test.ts`
Expected: PASS.

- [ ] **Step 5: Perf proof**

Add to `hooks.perf.test.ts`: `listReceiptsPage(db, { limit: 20 })` on the perf seed, budget 5 ms and at most 1 statement (it uses `receipts_purchased_at_idx`); and with `{ limit: 20, linked: false }` the same budget. Run the perf file as in Task 3 Step 5. If the planner reports a scan of `receipts` for the `search` form, add `listReceiptsPage search` to `PLAN_ALLOWLIST` with the reason "a typed search is a user-triggered scan of ~1 500 rows".

- [ ] **Step 6: Commit**

```bash
git add src/data/repos/receipts.ts src/data/repos/__tests__/receiptsList.test.ts src/hooks/__tests__/hooks.perf.test.ts
git commit -m "feat(money): Receipts list reader (source, linked, search, paging)

Co-Authored-By: Claude Sonnet 5.5 <noreply@anthropic.com>"
```

---

### Task 9: The shared Explain sheet

**Files:**
- Create: `src/engine/explain.ts`, `src/components/ExplainSheet.tsx`, `src/hooks/useExplain.ts`
- Modify: `src/components/sheets/index.ts:10` (the `'explain'` entry), `src/screens/Today.tsx:168`
- Delete (end of task): `src/components/sheets/HeroExplain.tsx` and its test case in `src/components/sheets/__tests__/sheets.test.tsx:157`
- Test: `src/engine/__tests__/explain.test.ts`, `src/components/__tests__/ExplainSheet.test.tsx`

**Interfaces:**
- Consumes: `MoneyTotals`, `CategoryRow`, `useToday().explain` (today's terms for `left`).
- Produces:
```ts
// src/engine/explain.ts
export type ExplainLink = { route: string } | { sheet: string; props?: Record<string, unknown> }; // a SheetId (the engine does not import the overlay store)
export interface ExplainPart { label: string; cents: number; link?: ExplainLink }
export interface ExplainLine { id: string; label: string; cents: number; sign: '+' | '−' | ''; link?: ExplainLink; parts?: ExplainPart[]; note?: string }
export interface ExplainModel { title: string; period?: string; lines: ExplainLine[]; total: { label: string; cents: number }; foot?: { label: string; cents: number } }
export const EXPLAIN_PARTS_SHOWN = 4;
export function visibleParts(line: ExplainLine): { shown: ExplainPart[]; more: number };
export function sumOfLines(lines: ExplainLine[]): number; // + lines add, − lines subtract, '' lines are not summed
// src/hooks/useExplain.ts
export type ExplainKind = 'left' | 'in' | 'out' | 'kept' | 'spent';
export const EXPLAIN_BUILDERS: Record<string, (props: Record<string, unknown>) => Promise<ExplainModel | null>>; // C6 adds 'due', 'outstanding', 'health'
export function useExplain(kind: string, props?: Record<string, unknown>): { data: ExplainModel | null | undefined };
// src/components/ExplainSheet.tsx
export function ExplainSheet(props: { model: ExplainModel; onLink: (l: ExplainLink) => void; onClose: () => void }): JSX.Element;
```
`SheetId` gets one more sheet in Task 12 (`'period'`); the `'explain'` id stays.

- [ ] **Step 1: Write the failing tests**

```ts
// src/engine/__tests__/explain.test.ts
import { sumOfLines, visibleParts, type ExplainLine } from '../explain';

const line = (o: Partial<ExplainLine> & Pick<ExplainLine, 'id' | 'cents' | 'sign'>): ExplainLine => ({ label: o.id, ...o });

test('plus lines add, minus lines subtract, plain lines are not summed', () => {
  expect(sumOfLines([line({ id: 'in', cents: 300000, sign: '+' }), line({ id: 'fixed', cents: 100000, sign: '−' }), line({ id: 'saved', cents: 20000, sign: '' })])).toBe(200000);
});

test('a line shows its first parts and says how many more', () => {
  const parts = [1, 2, 3, 4, 5, 6].map((n) => ({ label: `p${n}`, cents: n }));
  expect(visibleParts(line({ id: 'x', cents: 21, sign: '−', parts }))).toEqual({ shown: parts.slice(0, 4), more: 2 });
  expect(visibleParts(line({ id: 'y', cents: 1, sign: '+' }))).toEqual({ shown: [], more: 0 });
});
```

```tsx
// src/components/__tests__/ExplainSheet.test.tsx
import { fireEvent, render } from '@testing-library/react-native';
import { ExplainSheet } from '../ExplainSheet';
import type { ExplainModel } from '@/engine/explain';

const model: ExplainModel = {
  title: 'How is this calculated?', period: '24 Aug – 23 Sep',
  lines: [
    { id: 'in', label: 'In', cents: 300000, sign: '+', link: { route: '/money/receipts' } },
    { id: 'fixed', label: 'Fixed', cents: 100000, sign: '−', parts: [{ label: 'Huur', cents: 100000, link: { route: '/plan/fixed' } }] },
  ],
  total: { label: 'Kept', cents: 200000 },
};

test('every line, part and the total are shown, and a line opens where its number comes from', () => {
  const onLink = jest.fn();
  const { getByText, getAllByText } = render(<ExplainSheet model={model} onLink={onLink} onClose={jest.fn()} />);
  expect(getByText('How is this calculated?')).toBeTruthy();
  expect(getByText('24 Aug – 23 Sep')).toBeTruthy();
  expect(getAllByText(/3\.000/).length).toBeGreaterThan(0);
  fireEvent.press(getByText('In'));
  expect(onLink).toHaveBeenCalledWith({ route: '/money/receipts' });
  fireEvent.press(getByText('Huur'));
  expect(onLink).toHaveBeenLastCalledWith({ route: '/plan/fixed' });
  expect(getByText('Kept')).toBeTruthy();
});

test('Close closes', () => {
  const onClose = jest.fn();
  const { getByText } = render(<ExplainSheet model={model} onLink={jest.fn()} onClose={onClose} />);
  fireEvent.press(getByText('Close'));
  expect(onClose).toHaveBeenCalled();
});
```
(If the repo's render helpers need `renderSheet`/`withQueryClient` as in `src/components/sheets/__tests__/sheets.test.tsx:157`, wrap the same way; the assertions do not change. The sheet's sticky Close button comes from `useSheetSticky`; follow `HeroExplain.tsx`.)

- [ ] **Step 2: Run them to see them fail**

Run: `npx jest src/engine/__tests__/explain.test.ts src/components/__tests__/ExplainSheet.test.tsx`
Expected: FAIL, modules not found.

- [ ] **Step 3: Implement the engine file and the component**

```ts
// src/engine/explain.ts
// The data behind every "how is this calculated" sheet (Left to spend, Spent, In, Out, Kept, Due, Outstanding, Health).
// A builder fills it; ExplainSheet only draws it. Labels arrive translated; amounts stay cents.
export type ExplainLink = { route: string } | { sheet: string; props?: Record<string, unknown> }; // a SheetId (the engine does not import the overlay store)
export interface ExplainPart { label: string; cents: number; link?: ExplainLink }
export interface ExplainLine { id: string; label: string; cents: number; sign: '+' | '−' | ''; link?: ExplainLink; parts?: ExplainPart[]; note?: string }
export interface ExplainModel { title: string; period?: string; lines: ExplainLine[]; total: { label: string; cents: number }; foot?: { label: string; cents: number } }

export const EXPLAIN_PARTS_SHOWN = 4;
export function visibleParts(line: ExplainLine): { shown: ExplainPart[]; more: number } {
  const all = line.parts ?? [];
  return { shown: all.slice(0, EXPLAIN_PARTS_SHOWN), more: Math.max(0, all.length - EXPLAIN_PARTS_SHOWN) };
}
export const sumOfLines = (lines: ExplainLine[]): number => lines.reduce((a, l) => a + (l.sign === '+' ? l.cents : l.sign === '−' ? -l.cents : 0), 0);
```

```tsx
// src/components/ExplainSheet.tsx
import { View } from 'react-native';
import { Txt } from './primitives/Txt';
import { Press } from './primitives/Pressable';
import { Button } from './Button';
import { MoneyText } from './MoneyText';
import { useSheetSticky } from './Sheet';
import { useTheme } from '@/lib/theme';
import { useSession } from '@/state/session';
import { t } from '@/i18n';
import { visibleParts, type ExplainLine, type ExplainLink, type ExplainModel } from '@/engine/explain';

// prototype/parts/5-sheets.html Sheet/HeroExplain, generalised (sh-explain): a `.kv` row per line, each a link back to where
// its number comes from, the parts of a line beneath it, then the total and a foot row.
export function ExplainSheet({ model, onLink, onClose }: { model: ExplainModel; onLink: (l: ExplainLink) => void; onClose: () => void }) {
  const lang = useSession((s) => s.lang);
  const { color } = useTheme();
  useSheetSticky(<Button label={t('close', lang)} variant="secondary" onPress={onClose} />);

  const row = (l: ExplainLine, i: number) => {
    const { shown, more } = visibleParts(l);
    const body = (
      <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'baseline', minHeight: 48 }}>
        <Txt>{l.sign ? `${l.sign} ${l.label}` : l.label}</Txt>
        <MoneyText cents={l.cents} size="m" color={color.ink} />
      </View>
    );
    return (
      <View key={l.id} style={{ borderTopWidth: i > 0 ? 1 : 0, borderTopColor: color.rule }}>
        {l.link ? <Press onPress={() => onLink(l.link!)} style={{ width: '100%' }}>{body}</Press> : body}
        {shown.map((p) => {
          const inner = (
            <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'baseline', minHeight: 32, paddingStart: 16 }}>
              <Txt style="meta" color={color['ink-2']} textStyle={{ flexShrink: 1 }}>{p.label}</Txt>
              <MoneyText cents={p.cents} size="meta" color={color['ink-2']} />
            </View>
          );
          return p.link ? <Press key={p.label} onPress={() => onLink(p.link!)} style={{ width: '100%' }}>{inner}</Press> : <View key={p.label}>{inner}</View>;
        })}
        {more > 0 && l.link && (
          <Press onPress={() => onLink(l.link!)} style={{ width: '100%' }}>
            <Txt style="meta" color={color.brand} textStyle={{ paddingStart: 16, minHeight: 32 }}>{`+ ${more}`}</Txt>
          </Press>
        )}
        {l.note ? <Txt style="meta" color={color['ink-2']} textStyle={{ paddingStart: 16, paddingBottom: 8 }}>{l.note}</Txt> : null}
      </View>
    );
  };

  return (
    <>
      <Txt style="title">{model.title}</Txt>
      {model.period ? <Txt style="meta" color={color['ink-2']}>{model.period}</Txt> : null}
      <View style={{ marginTop: 12 }}>
        {model.lines.map(row)}
        <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'baseline', minHeight: 48, borderTopWidth: 1, borderTopColor: color.rule }}>
          <Txt weight="500">{model.total.label}</Txt>
          <MoneyText cents={model.total.cents} size="m" color={color.ink} />
        </View>
        {model.foot ? (
          <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'baseline', minHeight: 40, borderTopWidth: 1, borderTopColor: color.rule }}>
            <Txt style="meta" color={color['ink-2']}>{model.foot.label}</Txt>
            <MoneyText cents={model.foot.cents} size="meta" color={color['ink-2']} />
          </View>
        ) : null}
      </View>
    </>
  );
}
```

- [ ] **Step 4: Write the registry and the host sheet**

```ts
// src/hooks/useExplain.ts
import { useQuery } from '@tanstack/react-query';
import { getDb } from '@/data/db';
import { categoryTotals, moneyTotals } from '@/data/repos/money';
import { currentCycle } from '@/data/repos/engineInputs';
import { resolvePeriod, THIS_PERIOD, type PeriodSel } from '@/engine/period';
import type { ExplainModel } from '@/engine/explain';
import { t, trStored } from '@/i18n';
import { cycleRange } from '@/i18n/compose';
import { rawDayMonth } from '@/lib/dates';
import { amsterdamDay } from '@/lib/dates';
import { useClock } from '@/lib/clock';
import { useSession } from '@/state/session';
import { qk } from './queryKeys';
import { FORMATTED } from '@/lib/queryMeta';
import { periodEnv } from './useResolvedPeriod';

export type ExplainBuilder = (o: { sel: PeriodSel; now: Date; lang: 'en' | 'nl' | 'ar'; props: Record<string, unknown> }) => Promise<ExplainModel | null>;

const money = (kind: 'in' | 'out' | 'kept' | 'spent'): ExplainBuilder => async ({ sel, now, lang }) => {
  const db = getDb();
  const p = resolvePeriod(sel, await periodEnv(db, now));
  const [totals, cats] = await Promise.all([moneyTotals(db, p), categoryTotals(db, p)]);
  const n = totals.now;
  const period = cycleRange(rawDayMonth(p.window.start), rawDayMonth(p.window.end), lang);
  const part = (k: 'fixed' | 'variable') => cats.filter((c) => c.kind === k).map((c) => ({ label: trStored(c.label, lang), cents: c.cents, link: { route: `/money?category=${c.key}` } }));
  const inLine = { id: 'in', label: t('in', lang), cents: n.inCents, sign: '+' as const, link: { route: '/money/receipts' } };
  const fixedLine = { id: 'fixed', label: t('fixed-costs', lang), cents: n.outFixedCents, sign: '−' as const, parts: part('fixed'), link: { route: '/plan/fixed' } };
  const varLine = { id: 'variable', label: t('variable-spending', lang), cents: n.outVariableCents, sign: '−' as const, parts: part('variable'), link: { route: '/money' } };
  const note = (id: string, cents: number) => ({ id, label: t(id, lang), cents, sign: '' as const });
  if (kind === 'in') return { title: t('how-is-this-calculated', lang), period, lines: [inLine], total: { label: t('in', lang), cents: n.inCents } };
  if (kind === 'out' || kind === 'spent') return { title: t('how-is-this-calculated', lang), period, lines: [fixedLine, varLine], total: { label: t('out', lang), cents: n.outCents }, foot: { label: t('transfers-between-your-own-accounts-are-not-counted', lang), cents: 0 } };
  return { title: t('how-is-this-calculated', lang), period, lines: [inLine, fixedLine, varLine, note('saved-to-your-own-savings', n.savedCents)], total: { label: t('kept', lang), cents: n.keptCents } };
};

/** The registry. Step 5 adds 'left'; C6 replaces it and adds 'due', 'outstanding' and 'health'. */
export const EXPLAIN_BUILDERS: Record<string, ExplainBuilder> = { in: money('in'), out: money('out'), spent: money('spent'), kept: money('kept') };

export function useExplain(kind: string, props: Record<string, unknown> = {}) {
  const now = useClock();
  const lang = useSession((s) => s.lang);
  const demo = useSession((s) => s.demo);
  const sel = (props.sel as PeriodSel | undefined) ?? THIS_PERIOD;
  return useQuery({
    queryKey: [qk.explain, demo, kind, sel, lang], meta: FORMATTED,
    queryFn: async () => (EXPLAIN_BUILDERS[kind] ? EXPLAIN_BUILDERS[kind]({ sel, now, lang, props }) : null),
  });
}
```

The file imports only what it uses (drop `currentCycle`, `amsterdamDay` and `cycleRange`'s unused siblings if your editor flags them). `periodEnv(db, now)` is added in Task 10 (`useResolvedPeriod.ts`); to keep this task self-contained, write it now in `src/hooks/useResolvedPeriod.ts` as only that function (Task 10 adds the hook beside it):

```ts
// src/hooks/useResolvedPeriod.ts
import { sql } from 'drizzle-orm';
import type { Db } from '@/data/db';
import { currentCycle } from '@/data/repos/engineInputs';
import type { PeriodEnv } from '@/engine/period';
import { amsterdamDay } from '@/lib/dates';

/** What the period engine needs from the phone: the payday, the salary's real dates, today and the first booking. */
export async function periodEnv(db: Db, now: Date): Promise<PeriodEnv> {
  const { payday, salaryDates } = await currentCycle(db, now);
  const [r] = (await db.values<[string | null]>(sql`select min(booking_date) from transactions`)) as unknown as [string | null][];
  return { payday, today: amsterdamDay(now), salaryDates, firstBooking: r?.[0] ?? null };
}
```

Register the roots in `src/hooks/queryKeys.ts` `QUERY_READS`:

```ts
  // Money (C5): the picker's environment, the figures, one explain sheet, What changed, the Receipts list and a product's prices.
  period: ['settings', 'transactions'],
  money: ['transactions', 'receipts', 'settings', 'plan', 'stores', 'sharing'],
  explain: ['transactions', 'receipts', 'settings', 'plan', 'cycles', 'sharing'],
  changed: ['transactions', 'receipts', 'settings', 'stores'],
  receiptsList: ['receipts', 'transactions', 'sharing', 'settings'],
  productPrices: ['receipts', 'transactions', 'settings'],
```

Replace the `'explain'` entry in `src/components/sheets/index.ts` with `'explain': () => require('./Explain').Explain,` and create the host (the one place that reads `props.kind`):

```tsx
// src/components/sheets/Explain.tsx
import { useRouter } from 'expo-router';
import { ExplainSheet } from '../ExplainSheet';
import { useOverlay, type SheetId } from '@/state/overlay';
import { useExplain } from '@/hooks/useExplain';
import type { ExplainLink } from '@/engine/explain';

// Sheet/Explain (sh-explain): one host for every kind; the opener says which (`openSheet('explain', { kind: 'left' })`).
export function Explain() {
  const router = useRouter();
  const sheet = useOverlay((s) => s.sheet);
  const closeSheet = useOverlay((s) => s.closeSheet);
  const openSheet = useOverlay((s) => s.openSheet);
  const props = (sheet?.props ?? {}) as Record<string, unknown>;
  const { data } = useExplain(String(props.kind ?? 'left'), props);
  if (!data) return null;
  const go = (l: ExplainLink) => { closeSheet(); if ('route' in l) router.push(l.route as never); else openSheet(l.sheet as SheetId, l.props); };
  return <ExplainSheet model={data} onLink={go} onClose={closeSheet} />;
}
```

- [ ] **Step 5: The `left` adapter and the Today opener**

Keep today's behaviour exact until C6: in `useExplain.ts` add a `left` builder over the terms Today already builds, the existing `HeroExplain` rows as data instead of JSX, and register it as `left` in `EXPLAIN_BUILDERS`:

```ts
import { loadToday } from '@/hooks/useToday';
const left: ExplainBuilder = async ({ now, lang }) => {
  const m = await loadToday(getDb(), { now, lang, demo: useSession.getState().demo, state: useSession.getState().state });
  const e = m.explain;
  if (!e) return null;
  return {
    title: t('how-is-this-calculated', lang),
    lines: [
      { id: 'income', label: t('income-this-period', lang), cents: e.incomeCents, sign: '+', link: { sheet: 'income' } },
      { id: 'fixed', label: t('fixed-costs-3', lang), cents: e.fixedCents, sign: '−', link: { route: '/plan/fixed' } },
      { id: 'provisions', label: t('provisions', lang), cents: e.provisionsCents, sign: '−', link: { route: '/plan/provisions' } },
      { id: 'savings', label: t('savings-buffer', lang), cents: e.savingsCents, sign: '−', link: { route: '/plan/goals' } },
      { id: 'variable', label: t('variable-spent', lang), cents: e.variableCents, sign: '−', link: { route: '/transactions' } },
    ],
    total: { label: t('safe-to-spend', lang), cents: e.freeCents },
    foot: { label: perDayDays(e.days, lang), cents: e.perDayCents },
  };
};
// and in the registry: `left,`
```
(import `perDayDays` from `@/i18n/compose`; `loadToday` is exported from `src/hooks/useToday.ts`). In `src/screens/Today.tsx:168` change `openSheet('explain')` to `openSheet('explain', { kind: 'left' })`. Delete `HeroExplain.tsx` and replace the `HeroExplain` test in `sheets.test.tsx` with the equivalent against `Explain` through `renderSheet(<Explain />)` with `sheet: { id: 'explain', props: { kind: 'left' } }` set in the overlay store beforehand (assert "Income this period" and "Close" as before).

- [ ] **Step 6: Run the suites**

Run: `npx jest src/engine/__tests__/explain.test.ts src/components/__tests__/ExplainSheet.test.tsx src/components/sheets/__tests__/sheets.test.tsx src/screens/__tests__/Today.test.tsx src/hooks/__tests__/queryKeys.test.ts`
Expected: PASS. (`queryKeys.test.ts` checks every `[qk.x` root is registered and every root reads something.)

- [ ] **Step 7: Commit**

```bash
git add src/engine/explain.ts src/components/ExplainSheet.tsx src/components/sheets src/hooks/useExplain.ts src/hooks/useResolvedPeriod.ts src/hooks/queryKeys.ts src/screens/Today.tsx src/engine/__tests__/explain.test.ts src/components/__tests__/ExplainSheet.test.tsx
git commit -m "feat(money): one shared Explain sheet with a registry of builders

Co-Authored-By: Claude Sonnet 5.5 <noreply@anthropic.com>"
```

---

### Task 10: The period store and the Money hooks

**Files:**
- Create: `src/state/period.ts`, `src/hooks/useMoney.ts`, `src/hooks/useChanged.ts`, `src/hooks/useReceiptsList.ts`, `src/hooks/useProductPrices.ts`; extend `src/hooks/useResolvedPeriod.ts`
- Modify: `src/hooks/analyticsInput.ts`
- Test: `src/state/__tests__/period.test.ts`, `src/hooks/__tests__/useMoney.test.ts`

**Interfaces:**
- Consumes: Tasks 1 to 9.
- Produces:
```ts
// src/state/period.ts
export const usePeriod: UseBoundStore<StoreApi<{ sel: PeriodSel; scope: Scope; set(sel: PeriodSel): void; setScope(s: Scope): void; reset(): void }>>;
// src/hooks/useResolvedPeriod.ts (adds)
export function useResolvedPeriod(): { data: ResolvedPeriod | undefined; sel: PeriodSel; prev(): void; next(): void; set(sel: PeriodSel): void };
// src/hooks/useMoney.ts
export interface MoneyModel {
  period: { label: string; compareNote: string | null; canPrev: boolean; canNext: boolean; open: boolean };
  figures: { inCents: number; outCents: number; keptCents: number; outFixedCents: number; outVariableCents: number; savedCents: number };
  deltas: { in: string | null; out: string | null; kept: string | null }; // "+ € 120 compared with last period"
  categories: { key: string; label: string; cents: number; deltaCents: number; kind: 'fixed' | 'variable'; shareBps: number }[];
  shops: { key: string; name: string; cents: number; deltaCents: number; categoryKey: string | null }[];
  products: { key: string; name: string; categoryKey: string; cents: number; buys: number; deltaCents: number }[]; // all categories
  household: boolean;
}
export function useMoney(): { data: MoneyModel | undefined };
export function buildMoney(i: MoneyInput): MoneyModel; // pure
```

- [ ] **Step 1: Write the failing tests**

```ts
// src/state/__tests__/period.test.ts
import { usePeriod } from '../period';
import { THIS_PERIOD } from '@/engine/period';

beforeEach(() => usePeriod.getState().reset());

test('one choice for every Money section, this period and All by default', () => {
  expect(usePeriod.getState()).toMatchObject({ sel: THIS_PERIOD, scope: 'all' });
  usePeriod.getState().set({ kind: 'cycle', offset: -2 });
  usePeriod.getState().setScope('shared');
  expect(usePeriod.getState()).toMatchObject({ sel: { kind: 'cycle', offset: -2 }, scope: 'shared' });
  usePeriod.getState().reset();
  expect(usePeriod.getState().scope).toBe('all');
});
```

```ts
// src/hooks/__tests__/useMoney.test.ts
import { buildMoney } from '../useMoney';
import { resolvePeriod, THIS_PERIOD } from '@/engine/period';

const p = resolvePeriod(THIS_PERIOD, { payday: 24, today: '2026-09-13', firstBooking: '2026-07-24' });
const base = {
  lang: 'en' as const, p, household: false,
  totals: { now: { inCents: 300000, outFixedCents: 100000, outVariableCents: 7000, outCents: 107000, keptCents: 193000, savedCents: 20000 }, before: { inCents: 300000, outFixedCents: 100000, outVariableCents: 3000, outCents: 103000, keptCents: 197000, savedCents: 0 } },
  categories: [
    { key: 'wonen', label: 'Wonen', kind: 'fixed' as const, cents: 100000, beforeCents: 100000, deltaCents: 0 },
    { key: 'boodschappen', label: 'Boodschappen', kind: 'variable' as const, cents: 7000, beforeCents: 3000, deltaCents: 4000 },
  ],
  shops: [{ key: 'ah', name: 'Albert Heijn', categoryKey: 'boodschappen', cents: 7000, beforeCents: 3000, deltaCents: 4000, count: 2 }],
  products: [
    { key: 'Melk', label: 'Melk', totalCents: 300, count: 2, deltaPrevCents: 100, categoryKey: 'boodschappen' },
    { key: 'T-shirt', label: 'T-shirt', totalCents: 5000, count: 1, deltaPrevCents: 5000, categoryKey: 'kleding' },
  ],
};

test('figures, real deltas against the compare window, category shares', () => {
  const m = buildMoney(base);
  expect(m.figures).toMatchObject({ inCents: 300000, outCents: 107000, keptCents: 193000, savedCents: 20000 });
  expect(m.deltas.in).toBeNull(); // unchanged: no chip
  expect(m.deltas.out).toContain('40'); // + € 40 against the same days last period
  expect(m.categories.map((c) => [c.key, c.shareBps])).toEqual([['wonen', 9346], ['boodschappen', 654]]);
  expect(m.period.compareNote).not.toBeNull(); // the period is open: "Same days last period"
});

test('products come from every category, biggest first', () => {
  expect(buildMoney(base).products.map((x) => [x.key, x.categoryKey])).toEqual([['T-shirt', 'kleding'], ['Melk', 'boodschappen']]);
});

test('a new install is zeros with no chips and no NaN', () => {
  const zero = { inCents: 0, outFixedCents: 0, outVariableCents: 0, outCents: 0, keptCents: 0, savedCents: 0 };
  const m = buildMoney({ ...base, totals: { now: zero, before: zero }, categories: [], shops: [], products: [] });
  expect(m.deltas).toEqual({ in: null, out: null, kept: null });
  expect(m.categories).toEqual([]);
});
```

- [ ] **Step 2: Run them to see them fail**

Run: `npx jest src/state/__tests__/period.test.ts src/hooks/__tests__/useMoney.test.ts`
Expected: FAIL, modules not found.

- [ ] **Step 3: Implement the store and `buildMoney`**

```ts
// src/state/period.ts
import { create } from 'zustand';
import { THIS_PERIOD, type PeriodSel } from '@/engine/period';
import type { Scope } from '@/sharing/scope';

// The one period every Money section reads (spec section 5): the picker writes it, each hook reads it.
export interface PeriodState { sel: PeriodSel; scope: Scope; set(sel: PeriodSel): void; setScope(s: Scope): void; reset(): void }
export const usePeriod = create<PeriodState>((set) => ({
  sel: THIS_PERIOD, scope: 'all',
  set: (sel) => set({ sel }),
  setScope: (scope) => set({ scope }),
  reset: () => set({ sel: THIS_PERIOD, scope: 'all' }),
}));
```

`useMoney.ts`: the pure builder and the hook.

```ts
// src/hooks/useMoney.ts
import { useQuery } from '@tanstack/react-query';
import { getDb } from '@/data/db';
import { categoryTotals, moneyTotals, type CategoryRow, type MoneyTotals } from '@/data/repos/money';
import { analyticsInputForPeriod } from '@/data/repos/analytics';
import { shopTotals, type ShopRow } from '@/services/stores/shopTotals';
import { householdOn } from '@/sharing/scope';
import { ranked, rankedIn } from '@/engine/itemAnalytics';
import { resolvePeriod, type ResolvedPeriod } from '@/engine/period';
import { cycleRange, deltaVsLastPeriod } from '@/i18n/compose';
import { trStored, t } from '@/i18n';
import { formatCents } from '@/lib/money';
import { rawDayMonth } from '@/lib/dates';
import { useClock } from '@/lib/clock';
import { useSession, type Lang } from '@/state/session';
import { usePeriod } from '@/state/period';
import { qk } from './queryKeys';
import { FORMATTED } from '@/lib/queryMeta';
import { periodEnv } from './useResolvedPeriod';
import { demoMoney } from '@/data/demo/money';

export interface MoneyInput {
  lang: Lang; p: ResolvedPeriod; totals: MoneyTotals; categories: CategoryRow[]; shops: ShopRow[]; household: boolean;
  products: { key: string; label: string; totalCents: number; count: number; deltaPrevCents: number; categoryKey: string }[];
}
export interface MoneyModel {
  period: { label: string; compareNote: string | null; canPrev: boolean; canNext: boolean; open: boolean };
  figures: { inCents: number; outCents: number; keptCents: number; outFixedCents: number; outVariableCents: number; savedCents: number };
  deltas: { in: string | null; out: string | null; kept: string | null };
  categories: { key: string; label: string; cents: number; deltaCents: number; kind: 'fixed' | 'variable'; shareBps: number }[];
  shops: { key: string; name: string; cents: number; deltaCents: number; categoryKey: string | null }[];
  products: { key: string; name: string; categoryKey: string; cents: number; buys: number; deltaCents: number }[];
  household: boolean;
}

export function buildMoney(i: MoneyInput): MoneyModel {
  const n = i.totals.now, b = i.totals.before;
  const chip = (delta: number) => (delta === 0 ? null : deltaVsLastPeriod(formatCents(delta, { lang: i.lang, sign: 'plus', whole: true }), i.lang));
  const out = i.categories.reduce((a, c) => a + c.cents, 0);
  return {
    period: {
      label: cycleRange(rawDayMonth(i.p.window.start), rawDayMonth(i.p.window.end), i.lang),
      compareNote: i.p.open && i.p.compare.days < i.p.prev.days ? t('same-days-last-period', i.lang) : null,
      canPrev: i.p.canPrev, canNext: i.p.canNext, open: i.p.open,
    },
    figures: { inCents: n.inCents, outCents: n.outCents, keptCents: n.keptCents, outFixedCents: n.outFixedCents, outVariableCents: n.outVariableCents, savedCents: n.savedCents },
    deltas: { in: chip(n.inCents - b.inCents), out: chip(n.outCents - b.outCents), kept: chip(n.keptCents - b.keptCents) },
    categories: i.categories.map((c) => ({ key: c.key, label: trStored(c.label, i.lang), cents: c.cents, deltaCents: c.deltaCents, kind: c.kind, shareBps: out > 0 ? Math.round((c.cents / out) * 10000) : 0 })),
    shops: i.shops.map((s) => ({ key: s.key, name: s.name, cents: s.cents, deltaCents: s.deltaCents, categoryKey: s.categoryKey })),
    products: [...i.products].sort((x, y) => y.totalCents - x.totalCents).map((p) => ({ key: p.key, name: p.label, categoryKey: p.categoryKey, cents: p.totalCents, buys: p.count, deltaCents: p.deltaPrevCents })),
    household: i.household,
  };
}

export function useMoney() {
  const now = useClock();
  const lang = useSession((s) => s.lang);
  const demo = useSession((s) => s.demo);
  const state = useSession((s) => s.state);
  const sel = usePeriod((s) => s.sel);
  const scope = usePeriod((s) => s.scope);
  return useQuery({
    queryKey: [qk.money, demo, state, lang, sel, scope], meta: FORMATTED,
    queryFn: async (): Promise<MoneyModel> => {
      if (demo) return demoMoney(lang, sel);
      const db = getDb();
      const env = await periodEnv(db, now);
      const p = resolvePeriod(sel, env);
      const [totals, categories, shops, household, input] = await Promise.all([
        moneyTotals(db, p, scope), categoryTotals(db, p, scope), shopTotals(db, p, env.today), householdOn(db), analyticsInputForPeriod(db, p, env),
      ]);
      const cats = [...new Set(input.items.filter((l) => l.cycleIdx === input.current).map((l) => l.categoryKey))];
      const products = cats.flatMap((c) => rankedIn(input, c, input.current).map((r) => ({ key: r.key, label: r.label, totalCents: r.totalCents, count: r.count, deltaPrevCents: r.deltaPrevCents, categoryKey: c })));
      return buildMoney({ lang, p, totals, categories, shops, products, household });
    },
  });
}
```
(`ranked` import is unused: remove it. `t('same-days-last-period')` is the id of the English "Same days last period" added in Task 11.) Shops and products are not scope-filtered in C5 (the row filter applies to the transactions-based figures and the Receipts list); say so in the screen's footnote only if the executor sees it confuse a tester, not in the UI.

- [ ] **Step 4: The hook for the picker, What changed, Receipts list, product prices**

Append to `src/hooks/useResolvedPeriod.ts`:

```ts
import { useQuery } from '@tanstack/react-query';
import { getDb } from '@/data/db';
import { resolvePeriod, shiftPeriod, type PeriodSel, type ResolvedPeriod } from '@/engine/period';
import { useClock } from '@/lib/clock';
import { usePeriod } from '@/state/period';
import { qk } from './queryKeys';

export function useResolvedPeriod() {
  const now = useClock();
  const sel = usePeriod((s) => s.sel);
  const set = usePeriod((s) => s.set);
  const q = useQuery({ queryKey: [qk.period, sel], queryFn: async (): Promise<ResolvedPeriod> => resolvePeriod(sel, await periodEnv(getDb(), now)) });
  return { data: q.data, sel, set, prev: () => set(shiftPeriod(sel, -1)), next: () => set(shiftPeriod(sel, 1)) };
}
```
(merge the imports with the file's existing ones.)

`useChanged.ts`:

```ts
// src/hooks/useChanged.ts
import { useQuery } from '@tanstack/react-query';
import { getDb } from '@/data/db';
import { getLeaks } from '@/data/repos/analytics';
import { analyticsInputForPeriod } from '@/data/repos/analytics';
import { categoryTotals } from '@/data/repos/money';
import { shopTotals } from '@/services/stores/shopTotals';
import { risers } from '@/engine/itemAnalytics';
import { buildChanged, type ChangedPage } from '@/engine/changed';
import { resolvePeriod } from '@/engine/period';
import { useClock } from '@/lib/clock';
import { useSession } from '@/state/session';
import { usePeriod } from '@/state/period';
import { qk } from './queryKeys';
import { FORMATTED } from '@/lib/queryMeta';
import { periodEnv } from './useResolvedPeriod';
import { demoChanged } from '@/data/demo/money';

export function useChanged() {
  const now = useClock();
  const lang = useSession((s) => s.lang);
  const demo = useSession((s) => s.demo);
  const sel = usePeriod((s) => s.sel);
  const scope = usePeriod((s) => s.scope);
  return useQuery({
    queryKey: [qk.changed, demo, lang, sel, scope], meta: FORMATTED,
    queryFn: async (): Promise<ChangedPage> => {
      if (demo) return demoChanged();
      const db = getDb();
      const env = await periodEnv(db, now);
      const p = resolvePeriod(sel, env);
      const [leaks, shops, categories, input] = await Promise.all([
        getLeaks(db, p.cycle, false, env.salaryDates), shopTotals(db, p, env.today), categoryTotals(db, p, scope), analyticsInputForPeriod(db, p, env),
      ]);
      // an open period counts the previous one only to the same day
      const prevUntil = p.open ? p.compare.end : null;
      return buildChanged({ leaks, shops, categories, products: risers(input, 'product', input.current, prevUntil) });
    },
  });
}
```

`useReceiptsList.ts`: infinite query over `listReceiptsPage` with page size 20, builds rows with `receiptSourceLabel(r, lang)` and `storeName(merchant, lang)`:

```ts
// src/hooks/useReceiptsList.ts
import { useInfiniteQuery } from '@tanstack/react-query';
import { getDb } from '@/data/db';
import { listReceiptsPage, type ReceiptListFilter, type ReceiptListRow } from '@/data/repos/receipts';
import { receiptSourceLabel } from '@/services/receipts/sourceLabel';
import { resolvePeriod } from '@/engine/period';
import { storeName } from '@/i18n/compose';
import { formatCents } from '@/lib/money';
import { formatDay } from '@/lib/dates';
import { useClock } from '@/lib/clock';
import { useSession, type Lang } from '@/state/session';
import { usePeriod } from '@/state/period';
import { qk } from './queryKeys';
import { FORMATTED } from '@/lib/queryMeta';
import { periodEnv } from './useResolvedPeriod';
import { demoReceipts } from '@/data/demo/money';

export const RECEIPTS_PAGE = 20;
export interface ReceiptListItem { id: number; title: string; sourceLabel: string; date: string; amount: string; linked: boolean }
export type ReceiptsFilters = Pick<ReceiptListFilter, 'source' | 'linked' | 'search'>;

export function receiptItem(r: ReceiptListRow, lang: Lang): ReceiptListItem {
  return { id: r.id, title: storeName(r.merchant, lang), sourceLabel: receiptSourceLabel(r, lang), date: formatDay(r.purchasedAt.slice(0, 10), lang), amount: formatCents(r.totalCents, { lang }), linked: r.linked };
}

export function useReceiptsList(filters: ReceiptsFilters) {
  const now = useClock();
  const lang = useSession((s) => s.lang);
  const demo = useSession((s) => s.demo);
  const sel = usePeriod((s) => s.sel);
  const scope = usePeriod((s) => s.scope);
  return useInfiniteQuery({
    queryKey: [qk.receiptsList, demo, lang, sel, scope, filters], meta: FORMATTED,
    initialPageParam: null as { purchasedAt: string; id: number } | null,
    queryFn: async ({ pageParam }): Promise<{ items: ReceiptListItem[]; next: { purchasedAt: string; id: number } | null }> => {
      if (demo) return { items: demoReceipts(lang, filters), next: null };
      const db = getDb();
      const p = resolvePeriod(sel, await periodEnv(db, now));
      const rows = await listReceiptsPage(db, { ...filters, scope, period: { from: p.window.start, to: p.window.end }, limit: RECEIPTS_PAGE, after: pageParam });
      const last = rows[rows.length - 1];
      return { items: rows.map((r) => receiptItem(r, lang)), next: rows.length === RECEIPTS_PAGE && last ? { purchasedAt: last.purchasedAt, id: last.id } : null };
    },
    getNextPageParam: (page) => page.next,
  });
}
```

`useProductPrices.ts`:

```ts
// src/hooks/useProductPrices.ts
import { useQuery } from '@tanstack/react-query';
import { getDb } from '@/data/db';
import { analyticsInputForPeriod } from '@/data/repos/analytics';
import { productPrices, type ProductPrices } from '@/engine/itemAnalytics';
import { resolvePeriod } from '@/engine/period';
import { useClock } from '@/lib/clock';
import { useSession } from '@/state/session';
import { usePeriod } from '@/state/period';
import { qk } from './queryKeys';
import { periodEnv } from './useResolvedPeriod';
import { demoProductPrices } from '@/data/demo/money';

export function useProductPrices(productKey: string) {
  const now = useClock();
  const demo = useSession((s) => s.demo);
  const sel = usePeriod((s) => s.sel);
  return useQuery({
    queryKey: [qk.productPrices, demo, productKey, sel],
    queryFn: async (): Promise<ProductPrices> => {
      if (demo) return demoProductPrices(productKey);
      const db = getDb();
      const env = await periodEnv(db, now);
      return productPrices(await analyticsInputForPeriod(db, resolvePeriod(sel, env), env), productKey);
    },
  });
}
```
These four hooks import `@/data/demo/money` (created in Task 12; until then create it with the four function stubs `demoMoney`, `demoChanged`, `demoReceipts`, `demoProductPrices` returning the prototype's literal figures; Task 12 Step 1 fills them with the real values; to keep this task green write the minimal return values now: empty arrays and zero figures, typed by the same interfaces).

Finally `src/hooks/analyticsInput.ts`: no change needed (its key already holds start and end; a custom range with the same days as a payday period reads a different list, so add `o.kind` to the key): change its signature's `o` to include `kind?: 'cycle' | 'range'` and the key to `[qk.analytics, o.demo, o.state, cycle.start, cycle.end, o.kind ?? 'cycle']`. No caller changes.

- [ ] **Step 5: Run the suites**

Run: `npx jest src/state/__tests__/period.test.ts src/hooks/__tests__/useMoney.test.ts src/hooks/__tests__/queryKeys.test.ts src/hooks/__tests__/analyticsReal.test.ts`
Expected: PASS.

- [ ] **Step 6: Commit**

```bash
git add src/state src/hooks src/data/demo/money.ts
git commit -m "feat(money): period store and Money hooks

Co-Authored-By: Claude Sonnet 5.5 <noreply@anthropic.com>"
```

---

### Task 11: Prototype first: the Money frames

**Files:**
- Modify: `prototype/parts/4-insights-settings.html` (the Money overview frame C2 made; today `s-insights`), create the new frames in `prototype/parts/4c-extra-screens.html`, the sheets in `prototype/parts/5-sheets.html` (`sh-explain`) and `prototype/parts/5b-extra-sheets.html` (`sh-period`), strings in `prototype/parts/10-extra-i18n.html`, screens list in `prototype/parts/7-js.html` (`SCREENS`), `tools/design-sync/tests/routes.json`
- Generated (never by hand): `design/`, `i18n/`, `theme/`

**Interfaces:**
- Consumes: Task 0's ids. The prototype's classes: `.screen`, `.card`, `.list`, `.kv`, `.section-header`, `.chip`, `.seg`, `.t-title`, `.t-meta`, `.t-amount`, `.ink-2`, `.link`.
- Produces (ids the app tasks use): screens `money` (changed), `money-receipts`, `money-changed`, `money-product`; sheets `sh-period`, `sh-explain` (generic). Component names (`data-component`): `Screen/Money`, `Screen/MoneyReceipts`, `Screen/MoneyChanged`, `Screen/MoneyProduct`, `Sheet/Period`, `Sheet/Explain`, `PeriodPicker`, `FigureRow`, `ScopeChips`.

- [ ] **Step 1: Money overview frame (edit the existing one)**

In the Money frame replace the inert `.cycle-selector` markup with the live picker and add the three figures and the three lists. The frame's body, in order:

```html
<div class="cycle-selector" data-component="PeriodPicker">
  <button class="iconbtn round" aria-label="Previous period" onclick="toast('Previous period')"><svg class="i"><use href="#i-chev-l"/></svg></button>
  <button class="period-label" onclick="openSheet('sh-period')">24 Aug – 23 Sep</button>
  <button class="iconbtn round" aria-label="Next period" disabled><svg class="i"><use href="#i-chev-r"/></svg></button>
</div>
<div class="t-meta ink-2" style="text-align:center;margin-top:6px">Same days last period</div>
<div class="chips" data-component="ScopeChips" style="margin-top:12px">
  <span class="chip filter on">All</span><span class="chip filter">Mine</span><span class="chip filter">Shared</span>
</div>
<div class="card" style="padding:14px 16px;margin-top:12px" data-component="FigureRow">
  <button class="kv" style="width:100%;text-align:left" onclick="openSheet('sh-explain')"><span>In</span><span class="t-amount">€ 3.300,00</span></button>
  <div class="t-meta ink-2" style="text-align:end">+ € 120 compared with last period</div>
  <button class="kv" style="width:100%;text-align:left" onclick="openSheet('sh-explain')"><span>Out</span><span class="t-amount">€ 2.480,00</span></button>
  <div class="t-meta ink-2" style="text-align:end">+ € 40 compared with last period</div>
  <div class="t-meta ink-2" style="display:flex;justify-content:space-between"><span>Fixed</span><span class="money">€ 1.830,00</span></div>
  <div class="t-meta ink-2" style="display:flex;justify-content:space-between"><span>Variable</span><span class="money">€ 650,00</span></div>
  <button class="kv" style="width:100%;text-align:left;font-weight:500" onclick="openSheet('sh-explain')"><span>Kept</span><span class="t-amount">€ 820,00</span></button>
  <div class="t-meta ink-2" style="display:flex;justify-content:space-between"><span>Saved</span><span class="money">€ 250,00</span></div>
</div>
<div class="seg" style="margin-top:16px"><button class="on">By category</button><button>By shop</button><button>By product</button></div>
<div class="list card" id="money-by">
  <!-- 6 rows: category chip, name, amount, delta; each row onclick="go('money-product')" for the product tab, openSheet for category -->
</div>
<div class="section-header"><span class="t-section">What changed</span><a href="#" onclick="go('money-changed');return false">All</a></div>
<div class="section-header"><span class="t-section">Receipts</span><a href="#" onclick="go('money-receipts');return false">All</a></div>
```
Use the existing demo numbers from `renderInsights()` in `7-js.html` (`BUDGETS`, `LEAKS`, `HEALTH`) for the rows so the demo stays one dataset; the three figures above are the new literals and are copied verbatim into `src/data/demo/money.ts` in Task 12 (In € 3.300,00, Out € 2.480,00 of which Fixed € 1.830,00 and Variable € 650,00, Kept € 820,00, Saved € 250,00; deltas + € 120 / + € 40 / + € 80).

The segmented control switches `#money-by` between three renderings in `renderMoney()` (add it beside `renderInsights()` in `7-js.html`): categories from `BUDGETS` with a `+ € x` delta on each, shops from the demo `STORES` list, products from `PRODUCTS` of every category (add two non-grocery products, "T-shirt, Clothing, € 50,00, bought 1×" and "Phone case, Electronics, € 19,00, bought 1×", to the demo list so "every category" is visible in the frame).

- [ ] **Step 2: Period sheet, Explain sheet, new screens**

`sh-period` in `5b-extra-sheets.html` (`data-component="Sheet/Period"`):
```html
<div class="sheet" id="sh-period" hidden data-component="Sheet/Period">
  <div class="handle"></div>
  <div class="sheet-body">
    <div class="t-title">Choose a period</div>
    <div class="list t-body" style="margin-top:12px">
      <button class="kv" style="width:100%;text-align:left;min-height:48px" onclick="closeSheet()"><span>This period</span><span class="t-meta ink-2">24 Aug – 23 Sep</span></button>
      <button class="kv" style="width:100%;text-align:left;min-height:48px" onclick="closeSheet()"><span>Last period</span><span class="t-meta ink-2">24 Jul – 23 Aug</span></button>
    </div>
    <div class="t-section" style="margin-top:16px">Earlier periods</div>
    <div class="list t-body">
      <button class="kv" style="width:100%;text-align:left;min-height:44px"><span>24 Jun – 23 Jul</span></button>
      <button class="kv" style="width:100%;text-align:left;min-height:44px"><span>24 May – 23 Jun</span></button>
      <button class="kv" style="width:100%;text-align:left;min-height:44px"><span>24 Apr – 23 May</span></button>
    </div>
    <div class="t-section" style="margin-top:16px">Custom range</div>
    <div class="field-row"><label class="field"><span>From</span><input value="1-9-2026"></label><label class="field"><span>To</span><input value="12-9-2026"></label></div>
  </div>
  <div class="sticky"><button class="btn primary" onclick="closeSheet()">Apply</button></div>
</div>
```
`sh-explain`: replace the HeroExplain body by the generic Money one (lines In, Fixed costs with its parts, Variable spending, Saved to your own savings, total Kept, foot "Transfers between your own accounts are not counted") and keep the title "How is this calculated?"; `data-component` becomes `Sheet/Explain`. The existing Today "Left to spend" explanation stays reachable from Today with its current rows (C6 redraws it); to keep one `sh-explain` frame, give the prototype sheet a second state selected by `openSheet('sh-explain', {kind:'left'})` only if the prototype's `openSheet` supports props; otherwise keep two frames `sh-explain` (Money) and `sh-explain-left` and register both ids in `routes.json` (the app has one host; the visual route `?sheet=sh-explain-left` maps to `{ kind: 'left' }` in `sheetIdFromPrototype`'s caller in `app/_layout.tsx`).

New screens in `4c-extra-screens.html`, each `<section class="screen" id="s-money-…" data-tab="money" data-component="Screen/…">` (use the Money group's `data-tab` from Task 0):
- `money-receipts`: header `Receipts`; search field (`SearchField`); two chip rows (`All sources · Email · Shop · Scan · Added by hand` and `All · Linked · Not linked yet`); a `.list.card` of six `.row`s: title (shop), meta line `10 Sep · Shop · Lidl Plus` , amount, and a `.chip` `Linked` or `Not linked yet` (status chip, `Not linked yet` neutral). Rows include one email (`Email · bol.com`, not linked), one scan, one added by hand.
- `money-changed`: title `What changed`; three sections with `.section-header`: `Leaks` (3 `LeakRow`s: name, meta `9 visits · median € 4,20`, reason line `Small and frequent visits` in `.t-meta ink-2`, total, sparkline), `Rising` (a `Shops` and a `Products` group of `RankedRow`s with `+ € x`), `Compare` (category rows `Eating out + € 30` etc. with the `PaceRuler`-less two-bar `BarPair`). Leak rows must not repeat the shop name in their meta line (Coffee Company's meta is `9 visits · median € 4,20`).
- `money-product`: title = product name, subtitle category chip; `Price per shop` card (one row per shop: name, latest price per unit, `Cheapest now` brand chip on the cheapest); `Price over time` card (a small line per shop, reuse `MiniBars`/`Sparkline` markup of the product page in `insights-product`); `Bought` row (`6×` and `usually Saturday`).

Register all four in `SCREENS` in `7-js.html` under the Money group and add `renderMoney()` calls to the screen router the same way `renderInsights()` is called.

- [ ] **Step 3: Strings (English in the frames, NL and AR at the anchors)**

Check each key first (`grep -c "'<key>':" prototype/parts/10-extra-i18n.html prototype/parts/8-ar.html prototype/parts/9-i18n.html`); add only the missing ones above the `NL anchor` / `AR anchor` lines:

| English | Dutch | Arabic |
|---|---|---|
| Choose a period | Kies een periode | اختر فترة |
| Last period | Vorige periode | الفترة السابقة |
| Earlier periods | Eerdere periodes | فترات سابقة |
| Custom range | Eigen periode | نطاق مخصص |
| From | Van | من |
| To | Tot | إلى |
| Apply | Toepassen | تطبيق |
| Same days last period | Dezelfde dagen vorige periode | نفس الأيام من الفترة السابقة |
| In | Erbij | الوارد |
| Out | Eraf | الصادر |
| Kept | Overgehouden | المتبقي |
| Fixed | Vast | ثابتة |
| Variable | Variabel | متغيرة |
| Saved | Gespaard | تم ادخاره |
| Variable spending | Variabele uitgaven | إنفاق متغير |
| Saved to your own savings | Naar je eigen spaarrekening | محوّل إلى مدخراتك |
| Transfers between your own accounts are not counted | Overboekingen tussen je eigen rekeningen tellen niet mee | التحويلات بين حساباتك لا تُحتسب |
| By category | Per categorie | حسب الفئة |
| By shop | Per winkel | حسب المتجر |
| By product | Per product | حسب المنتج |
| Mine | Van mij | لي |
| Shared | Gedeeld | مشترك |
| All | Alles | الكل |
| Receipts | Bonnen | الإيصالات |
| Search receipts | Zoek bonnen | ابحث في الإيصالات |
| All sources | Alle bronnen | كل المصادر |
| Linked | Gekoppeld | مرتبط |
| Not linked yet | Nog niet gekoppeld | غير مرتبط بعد |
| What changed | Wat is veranderd | ما الذي تغيّر |
| Rising | Stijgend | في ارتفاع |
| Shops | Winkels | المتاجر |
| Products | Producten | المنتجات |
| Nothing changed this period | Niets veranderd deze periode | لم يتغير شيء في هذه الفترة |
| Small and frequent visits | Kleine, frequente bezoeken | زيارات صغيرة ومتكررة |
| A habit category, seen often | Gewoontecategorie, vaak gezien | فئة اعتيادية تتكرر كثيرًا |
| Snacks, drinks and ready meals on receipts | Snacks, drank en kant-en-klaar op bonnen | وجبات خفيفة ومشروبات ووجبات جاهزة في الإيصالات |
| Price per shop | Prijs per winkel | السعر لكل متجر |
| Price over time | Prijs in de tijd | السعر عبر الزمن |
| Cheapest now | Nu het goedkoopst | الأرخص الآن |
| Bought | Gekocht | تم شراؤه |
| Other | Overig | أخرى |

("Email", "Shop", "Scan", "Added by hand" and "Leaks", "Compare" exist from C0/the old screens; skip them. The composed sentences `+ € 120 compared with last period` and the period range already have rules (`deltaVsLastPeriod`, `cycleRange`).)

- [ ] **Step 4: Build, regenerate, list the ids**

Run:
```bash
python prototype/build.py
node tools/design-sync/extract.mjs && node tools/design-sync/gen-theme.mjs && node tools/design-sync/gen-strings.mjs
node -e "const s=require('./i18n/en.json');for(const k of ['same-days-last-period','in','out','kept','fixed','variable','variable-spending','saved-to-your-own-savings','by-category','by-shop','by-product','mine','shared','all','receipts','not-linked-yet','what-changed','rising','shops','products','price-per-shop','price-over-time','cheapest-now','bought','other','choose-a-period','last-period','earlier-periods','custom-range','from','to','apply','transfers-between-your-own-accounts-are-not-counted','small-and-frequent-visits','a-habit-category-seen-often','snacks-drinks-and-ready-meals-on-receipts','nothing-changed-this-period','all-sources','linked','search-receipts'])console.log(k, s[k]===undefined?'MISSING':'ok')"
```
Expected: every key `ok`. A key printed `MISSING` has a numeric suffix because the English collided with another string (`in-2`, `all-2`, …): print `Object.keys(s).filter(k=>k.startsWith('in'))`, and use the real id in Tasks 9, 10, 12 and 13 (the code in this plan uses the plain slug).

- [ ] **Step 5: routes.json**

Add (status `planned` until Task 13, then `done`) to `tools/design-sync/tests/routes.json`:
```json
"money-receipts": { "route": "/money/receipts", "status": "planned", "group": "Money", "label": "Receipts" },
"money-changed": { "route": "/money/changed", "status": "planned", "group": "Money", "label": "What changed" },
"money-product": { "route": "/money/product/Melk", "status": "planned", "group": "Money", "label": "Product prices" },
"sh-period": { "route": "/?sheet=sh-period", "status": "planned", "label": "Period" }
```
and re-label `sh-explain` as `"label": "Explain"`. Remove the now-redirected `insights-leaks`, `insights-movers`, `insights-compare` entries only if C3 has not already turned them into redirect entries (the drift check requires every prototype screen listed; since the three frames are removed from the prototype in this step, delete their markup in `4-insights-settings.html` / `4c-extra-screens.html` and their `SCREENS` rows, then their entries and `design/reference/*/insights-{leaks,movers,compare}.png`).

- [ ] **Step 6: Check drift**

Run: `node tools/design-sync/check-drift.mjs`
Expected: exit 0. (It lists any prototype screen or sheet missing from routes.json.)

- [ ] **Step 7: Commit**

```bash
git add prototype tools/design-sync design i18n theme
git commit -m "design(money): period picker, In/Out/Kept, by category/shop/product, Receipts, What changed, product prices, Explain

Co-Authored-By: Claude Sonnet 5.5 <noreply@anthropic.com>"
```

---

### Task 12: The app: picker, Money overview, demo data

**Files:**
- Create: `src/components/PeriodPicker.tsx`, `src/components/sheets/Period.tsx`, `src/components/ScopeChips.tsx`, `src/components/FigureRow.tsx`, `src/data/demo/money.ts` (complete)
- Modify: `src/state/overlay.ts` (SheetId + SHEET_IDS get `'period'`), `src/components/sheets/index.ts`, `src/screens/Insights.tsx` (the Money overview; rename the file to `Money.tsx` only if C3 already did), `src/screens/__tests__/Insights.test.tsx`
- Delete: `src/components/CycleSelector.tsx` use in Insights (the component stays for any other caller; grep first)
- Test: `src/screens/__tests__/Money.test.tsx`, `src/components/__tests__/PeriodPicker.test.tsx`

**Interfaces:**
- Consumes: `useMoney`, `usePeriod`, `useResolvedPeriod`, `parseEndDate` (from `src/components/sheets/ContractEdit.tsx`, exported), the frames of Task 11.
- Produces: `PeriodPicker({ label, note, canPrev, canNext, onPrev, onNext, onOpen })`, `ScopeChips({ value, onChange })`, `FigureRow({ label, cents, delta, onPress, strong? })`.

- [ ] **Step 1: Demo data (the prototype's literals)**

`src/data/demo/money.ts` exports `demoMoney(lang, sel)`, `demoChanged()`, `demoReceipts(lang, filters)`, `demoProductPrices(key)` and returns the values typed in Task 11 Step 1: figures (In 330000, Out 248000 = Fixed 183000 + Variable 65000, Kept 82000, Saved 25000), deltas "+ € 120" on In, "+ € 40" on Out, "+ € 80" on Kept, `compareNote` shown, categories from the demo budgets with their `+` deltas, shops from the demo stores, products of every category including T-shirt and Phone case. `demoMoney` ignores `sel` except that `{kind:'cycle', offset:-1}` returns the same figures with `period.open=false` and no compare note (so the picker test can see the note disappear). Receipts: the six prototype rows with `sourceLabel` strings built with `receiptSourceLabel`'s composers (`emailSource`, `shopSource`) so NL and AR render the rules, filtered by `filters.source` and `filters.linked`.

- [ ] **Step 2: Write the failing tests**

```tsx
// src/components/__tests__/PeriodPicker.test.tsx
import { fireEvent, render } from '@testing-library/react-native';
import { PeriodPicker } from '../PeriodPicker';

test('arrows step the period and are off when they cannot; the label opens the sheet; the compare note shows', () => {
  const onPrev = jest.fn(), onNext = jest.fn(), onOpen = jest.fn();
  const { getByText, getByLabelText } = render(<PeriodPicker label="24 Aug – 23 Sep" note="Same days last period" canPrev canNext={false} onPrev={onPrev} onNext={onNext} onOpen={onOpen} />);
  fireEvent.press(getByLabelText('Previous period'));
  expect(onPrev).toHaveBeenCalled();
  fireEvent.press(getByLabelText('Next period'));
  expect(onNext).not.toHaveBeenCalled();
  fireEvent.press(getByText('24 Aug – 23 Sep'));
  expect(onOpen).toHaveBeenCalled();
  expect(getByText('Same days last period')).toBeTruthy();
});
```

```tsx
// src/screens/__tests__/Money.test.tsx
import { fireEvent, render } from '@testing-library/react-native';
import { Insights as Money } from '../Insights';
import { useMoney, type MoneyModel } from '@/hooks/useMoney';
import { useSession } from '@/state/session';
import { usePeriod } from '@/state/period';

jest.mock('expo-router', () => ({ useRouter: () => ({ push: jest.fn() }) }));
jest.mock('@/hooks/useMoney', () => ({ useMoney: jest.fn() }));
jest.mock('@/hooks/useResolvedPeriod', () => ({ useResolvedPeriod: () => ({ data: undefined, prev: jest.fn(), next: jest.fn(), set: jest.fn(), sel: { kind: 'cycle', offset: 0 } }) }));
jest.mock('@/hooks/useHeaderIcons', () => ({ useHeaderIcons: () => [] }));
const mockMoney = useMoney as unknown as jest.Mock;

const model = (o: Partial<MoneyModel> = {}): MoneyModel => ({
  period: { label: '24 Aug – 23 Sep', compareNote: 'Same days last period', canPrev: true, canNext: false, open: true },
  figures: { inCents: 330000, outCents: 248000, keptCents: 82000, outFixedCents: 183000, outVariableCents: 65000, savedCents: 25000 },
  deltas: { in: '+ € 120 compared with last period', out: '+ € 40 compared with last period', kept: null },
  categories: [{ key: 'wonen', label: 'Wonen', cents: 183000, deltaCents: 0, kind: 'fixed', shareBps: 7379 }, { key: 'kleding', label: 'Kleding', cents: 5000, deltaCents: 5000, kind: 'variable', shareBps: 202 }],
  shops: [{ key: 'ah', name: 'Albert Heijn', cents: 31200, deltaCents: 4000, categoryKey: 'boodschappen' }],
  products: [{ key: 'T-shirt', name: 'T-shirt', categoryKey: 'kleding', cents: 5000, buys: 1, deltaCents: 5000 }],
  household: false, ...o,
});

beforeEach(() => { useSession.setState({ lang: 'en', demo: false }); usePeriod.getState().reset(); });

test('In, Out, Kept with their real deltas, fixed and variable apart, saved beside Kept', () => {
  mockMoney.mockReturnValue({ data: model() });
  const { getByText, getAllByText } = render(<Money />);
  expect(getByText('In')).toBeTruthy();
  expect(getByText('+ € 120 compared with last period')).toBeTruthy();
  expect(getByText('Fixed')).toBeTruthy();
  expect(getByText('Variable')).toBeTruthy();
  expect(getAllByText(/820/).length).toBeGreaterThan(0);
});

test('a product from a non-grocery category is listed under By product', () => {
  mockMoney.mockReturnValue({ data: model() });
  const { getByText } = render(<Money />);
  fireEvent.press(getByText('By product'));
  expect(getByText('T-shirt')).toBeTruthy();
});

test('Mine / Shared / All shows only with a household', () => {
  mockMoney.mockReturnValue({ data: model() });
  expect(render(<Money />).queryByText('Shared')).toBeNull();
  mockMoney.mockReturnValue({ data: model({ household: true }) });
  const { getByText } = render(<Money />);
  fireEvent.press(getByText('Shared'));
  expect(usePeriod.getState().scope).toBe('shared');
});

test('Arabic: the shop name is isolated so its Latin text and digits keep their order', () => {
  useSession.setState({ lang: 'ar', demo: false });
  mockMoney.mockReturnValue({ data: model({ shops: [{ key: 'ah', name: 'AH to go', cents: 1200, deltaCents: 0, categoryKey: 'boodschappen' }] }) });
  const { getByText } = render(<Money />);
  fireEvent.press(getByText('حسب المتجر'));
  expect(getByText('⁨AH to go⁩')).toBeTruthy();
});
```

- [ ] **Step 3: Run them to see them fail**

Run: `npx jest src/components/__tests__/PeriodPicker.test.tsx src/screens/__tests__/Money.test.tsx`
Expected: FAIL (components missing; `Insights` still reads `useInsights`).

- [ ] **Step 4: Implement the components**

`PeriodPicker` is `CycleSelector` made live: the same pill, the label is a `Press` that calls `onOpen`, the arrows are disabled (`opacity 0.3`, no callback) when `canPrev` / `canNext` is false, and a `t('same-days-last-period')`-style `note` line sits under it:

```tsx
// src/components/PeriodPicker.tsx
import { View } from 'react-native';
import { Txt } from './primitives/Txt';
import { Press } from './primitives/Pressable';
import { IconButton } from './IconButton';
import { useTheme } from '@/lib/theme';
import { boxShadow } from '@/lib/shadow';
import { t } from '@/i18n';

// prototype PeriodPicker: CycleSelector's pill, live. chev-l / chev-r keep pointing the same physical way in every
// language (earlier / later in time). The label opens Sheet/Period.
export function PeriodPicker(p: { label: string; note?: string | null; canPrev: boolean; canNext: boolean; onPrev: () => void; onNext: () => void; onOpen: () => void }) {
  const { color, shadow } = useTheme();
  return (
    <View>
      <View testID="period-picker" style={[{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', height: 44, marginTop: 4, paddingHorizontal: 6, borderRadius: 22, backgroundColor: color.sheet }, boxShadow(shadow.card)]}>
        <View style={{ opacity: p.canPrev ? 1 : 0.3 }}><IconButton name="chev-l" onPress={p.canPrev ? p.onPrev : () => {}} label={t('previous-period')} round /></View>
        <Press onPress={p.onOpen} accessibilityRole="button"><Txt weight="500" textStyle={{ fontSize: 14, lineHeight: 20 }}>{p.label}</Txt></Press>
        <View style={{ opacity: p.canNext ? 1 : 0.3 }}><IconButton name="chev-r" onPress={p.canNext ? p.onNext : () => {}} label={t('next-period')} round /></View>
      </View>
      {p.note ? <Txt style="meta" color={color['ink-2']} textStyle={{ textAlign: 'center', marginTop: 6 }}>{p.note}</Txt> : null}
    </View>
  );
}
```
`ScopeChips` renders three `Chip variant="filter"` (`pressed` = selected) with `t('all')`, `t('mine')`, `t('shared')`; `FigureRow` is a `Press`able `KvRow` (label at start, `MoneyText size="m"` amount at end, optional `delta` as a `meta` line under it, `strong` weight 500 for Kept). `Period.tsx` (Sheet/Period) lists This period, Last period, the next 10 earlier periods (labels built with `resolvePeriod({kind:'cycle', offset: -n}, env).window` through `cycleRange(rawDayMonth(...))`, loaded once through a `useQuery` keyed `[qk.period, 'list']`), and two `TextField`s From / To parsed with `parseEndDate`; Apply is disabled until both parse, then `usePeriod.getState().set({ kind: 'range', from, to })` (swapped by `resolvePeriod`) and closes; choosing a row sets `{kind:'cycle', offset}`. Add `'period'` to `SheetId` and `SHEET_IDS` in `src/state/overlay.ts` and `'period': () => require('./Period').Period` in `sheets/index.ts`.

- [ ] **Step 5: Wire the Money overview**

In `src/screens/Insights.tsx` (the Money overview): replace `useInsights` by `useMoney` + `useResolvedPeriod`; replace the inert `CycleSelector` by `PeriodPicker` (`onPrev/onNext` from `useResolvedPeriod`, `onOpen = () => openSheet('period')`, `label`/`note`/`canPrev`/`canNext` from `model.period`); render `ScopeChips` only `model.household`; render the three `FigureRow`s (each `onPress = () => openSheet('explain', { kind: 'in' | 'out' | 'kept', sel })`), the fixed / variable / saved meta rows, then a `Segmented` (`t('by-category')`, `t('by-shop')`, `t('by-product')`) switching a `List card` among `model.categories` (category `Chip`, label, `MoneyText`, delta, `onPress` opens `/money?category=<key>`), `model.shops` (`storeName(name, lang)`, opens `/stores/<key>` via `storeHref`) and `model.products` (opens `/money/product/<key>` via `encodeURIComponent`). Keep the existing Trend, planned-vs-actual and groceries sections only if C2's frame still shows them; the frame is the authority. Delete `buildInsights`' `deltaCents: ... : 0` branch together with `useInsights`' inert delta once no screen reads it (`grep -rn "deltaCents" src/hooks/useInsights.ts src/screens/Insights.tsx`), and adapt `src/screens/__tests__/Insights.test.tsx` and `src/hooks/__tests__/insights.test.ts` to the removed fields.

- [ ] **Step 6: Run the suites**

Run: `npx jest src/components/__tests__/PeriodPicker.test.tsx src/screens/__tests__/Money.test.tsx src/screens/__tests__/Insights.test.tsx src/hooks/__tests__/insights.test.ts`
Expected: PASS.

- [ ] **Step 7: Commit**

```bash
git add src
git commit -m "feat(money): live period picker, In/Out/Kept, by category/shop/product on the Money overview

Co-Authored-By: Claude Sonnet 5.5 <noreply@anthropic.com>"
```

---

### Task 13: The app: Receipts list, What changed, product prices, redirects

**Files:**
- Create: `src/screens/MoneyReceipts.tsx`, `src/screens/MoneyChanged.tsx`, `src/screens/MoneyProduct.tsx`, `app/(tabs)/money/receipts.tsx`, `app/(tabs)/money/changed.tsx`, `app/(tabs)/money/product/[key].tsx` (place under the Money route folder C3 made; if its name differs use it)
- Modify: `app/(tabs)/insights/leaks.tsx`, `movers.tsx`, `compare.tsx` become redirects; `tools/design-sync/tests/routes.json` (`planned` to `done`)
- Delete: `src/screens/InsightsLeaks.tsx`, `InsightsMovers.tsx`, `InsightsCompare.tsx` and their tests, after their content is covered here
- Test: `src/screens/__tests__/MoneyReceipts.test.tsx`, `MoneyChanged.test.tsx`, `MoneyProduct.test.tsx`

**Interfaces:**
- Consumes: `useReceiptsList`, `useChanged`, `useProductPrices`, `PeriodPicker`, `ScopeChips`, `ExplainSheet` via `openSheet`, components `LeakRow`, `RankedRow`, `MoverRow`, `BarPair`, `SearchField`, `Chip`, `Segmented`.
- Produces: routes `/money/receipts`, `/money/changed`, `/money/product/[key]`.

- [ ] **Step 1: Write the failing tests**

```tsx
// src/screens/__tests__/MoneyReceipts.test.tsx
import { fireEvent, render } from '@testing-library/react-native';
import { MoneyReceipts } from '../MoneyReceipts';
import { useReceiptsList } from '@/hooks/useReceiptsList';
import { useSession } from '@/state/session';

const push = jest.fn();
jest.mock('expo-router', () => ({ useRouter: () => ({ push, back: jest.fn() }) }));
jest.mock('@/hooks/useReceiptsList', () => ({ useReceiptsList: jest.fn(), RECEIPTS_PAGE: 20 }));
jest.mock('@/hooks/useResolvedPeriod', () => ({ useResolvedPeriod: () => ({ data: undefined, prev: jest.fn(), next: jest.fn(), set: jest.fn(), sel: { kind: 'cycle', offset: 0 } }) }));
const list = useReceiptsList as unknown as jest.Mock;
const item = (o: object) => ({ id: 1, title: 'Lidl', sourceLabel: 'Shop · Lidl Plus', date: '10 Sep', amount: '€ 25.00', linked: true, ...o });
beforeEach(() => { useSession.setState({ lang: 'en', demo: false }); push.mockClear(); });

test('each receipt shows its source label, shop, date, total and whether it is linked', () => {
  list.mockReturnValue({ data: { pages: [{ items: [item({}), item({ id: 2, title: 'bol.com', sourceLabel: 'Email · bol.com', linked: false })], next: null }] }, hasNextPage: false, fetchNextPage: jest.fn() });
  const { getByText, getAllByText } = render(<MoneyReceipts />);
  expect(getByText('Shop · Lidl Plus')).toBeTruthy();
  expect(getByText('Email · bol.com')).toBeTruthy();
  expect(getAllByText('Linked').length).toBe(1);
  expect(getAllByText('Not linked yet').length).toBe(1);
  fireEvent.press(getByText('bol.com'));
  expect(push).toHaveBeenCalledWith('/receipts/2');
});

test('the chips and the search narrow the query', () => {
  list.mockReturnValue({ data: { pages: [{ items: [], next: null }] }, hasNextPage: false, fetchNextPage: jest.fn() });
  const { getByText, getByPlaceholderText } = render(<MoneyReceipts />);
  fireEvent.press(getByText('Not linked yet'));
  fireEvent.press(getByText('Email'));
  fireEvent.changeText(getByPlaceholderText('Search receipts'), 'bol');
  expect(list).toHaveBeenLastCalledWith({ source: 'email', linked: false, search: 'bol' });
});

test('an empty list is an instruction with one button, not a blank page', () => {
  list.mockReturnValue({ data: { pages: [{ items: [], next: null }] }, hasNextPage: false, fetchNextPage: jest.fn() });
  const { getByText } = render(<MoneyReceipts />);
  expect(getByText('Scan a receipt')).toBeTruthy();
});
```

```tsx
// src/screens/__tests__/MoneyChanged.test.tsx
import { render } from '@testing-library/react-native';
import { MoneyChanged } from '../MoneyChanged';
import { useChanged } from '@/hooks/useChanged';
import { useSession } from '@/state/session';

jest.mock('expo-router', () => ({ useRouter: () => ({ push: jest.fn(), back: jest.fn() }) }));
jest.mock('@/hooks/useChanged', () => ({ useChanged: jest.fn() }));
jest.mock('@/hooks/useResolvedPeriod', () => ({ useResolvedPeriod: () => ({ data: undefined, prev: jest.fn(), next: jest.fn(), set: jest.fn(), sel: { kind: 'cycle', offset: 0 } }) }));
const mock = useChanged as unknown as jest.Mock;
beforeEach(() => useSession.setState({ lang: 'en', demo: false }));

test('three sections; a leak row carries its reason and a meta line that does not repeat the shop name', () => {
  mock.mockReturnValue({ data: {
    leaks: [{ id: 'leak:c', kind: 'leak', key: 'c', label: 'Coffee Company', cents: 3800, deltaCents: null, reason: 'small-frequent', meta: { visits: 9, medianCents: 420 }, series: [3, 5, 9] }],
    rising: [{ id: 'shop:ah', kind: 'shop', key: 'ah', label: 'Albert Heijn', cents: 4000, deltaCents: 1000 }],
    compare: [{ id: 'category:uiteten', kind: 'category', key: 'uiteten', label: 'Eating out', cents: 3000, deltaCents: 3000, categoryKey: 'uiteten' }],
  } });
  const { getByText, getAllByText } = render(<MoneyChanged />);
  expect(getByText('Leaks')).toBeTruthy();
  expect(getByText('Rising')).toBeTruthy();
  expect(getByText('Compare')).toBeTruthy();
  expect(getByText('Small and frequent visits')).toBeTruthy();
  expect(getAllByText(/Coffee Company/).length).toBe(1); // the title only
  expect(getByText(/9 visits/)).toBeTruthy();
});

test('nothing changed says so', () => {
  mock.mockReturnValue({ data: { leaks: [], rising: [], compare: [] } });
  expect(render(<MoneyChanged />).getByText('Nothing changed this period')).toBeTruthy();
});
```

```tsx
// src/screens/__tests__/MoneyProduct.test.tsx
import { render } from '@testing-library/react-native';
import { MoneyProduct } from '../MoneyProduct';
import { useProductPrices } from '@/hooks/useProductPrices';
import { useSession } from '@/state/session';

jest.mock('expo-router', () => ({ useRouter: () => ({ back: jest.fn() }), useLocalSearchParams: () => ({ key: 'Melk' }) }));
jest.mock('@/hooks/useProductPrices', () => ({ useProductPrices: jest.fn() }));
const mock = useProductPrices as unknown as jest.Mock;
beforeEach(() => useSession.setState({ lang: 'en', demo: false }));

test('price per shop, the cheapest shop now and how often it is bought', () => {
  mock.mockReturnValue({ data: { unit: 'l', cheapest: 'lidl', buysPerCycle: 1.5, shops: [
    { store: 'ah', latestUnitCents: 120, latestDate: '2026-09-02', buys: 2, series: [{ cycleIdx: 0, unitCents: 110 }, { cycleIdx: 1, unitCents: 120 }] },
    { store: 'lidl', latestUnitCents: 99, latestDate: '2026-09-05', buys: 1, series: [{ cycleIdx: 1, unitCents: 99 }] },
  ] } });
  const { getByText, getAllByText } = render(<MoneyProduct />);
  expect(getByText('Melk')).toBeTruthy();
  expect(getByText('Cheapest now')).toBeTruthy();
  expect(getAllByText(/0,99|0\.99/).length).toBeGreaterThan(0);
  expect(getByText('Price per shop')).toBeTruthy();
});
```

- [ ] **Step 2: Run them to see them fail**

Run: `npx jest src/screens/__tests__/MoneyReceipts.test.tsx src/screens/__tests__/MoneyChanged.test.tsx src/screens/__tests__/MoneyProduct.test.tsx`
Expected: FAIL (screens missing).

- [ ] **Step 3: Implement the three screens**

`MoneyReceipts.tsx` (frame `money-receipts`): `ScreenHeader` with `goBack` (C0's `goBack` helper from `src/navigation`, as other pushed screens), title `t('receipts')`, `PeriodPicker` (same props as Task 12 from `useResolvedPeriod` + the period query), `ScopeChips` when `household`, `SearchField` (placeholder `t('search-receipts')`, local `useState` debounced 250 ms into the filter), two `ScrollView horizontal` chip rows (source: `All sources, Email, Shop, Scan, Added by hand` mapped to `null | 'email' | 'shop' | 'scan' | 'hand'`; linked: `All, Linked, Not linked yet` mapped to `null | true | false`; selected = `Chip variant="filter" pressed`), then a virtualised `FlatList` of rows from `data.pages.flatMap(p => p.items)` with `keyExtractor = String(id)`, `onEndReached = fetchNextPage` while `hasNextPage`, `getItemLayout` fixed at 64. A row: title (`Txt weight 500`, from `item.title`), meta `${date} · ${sourceLabel}` (`Txt meta ink-2`), amount (`LtrText amount`), a `Chip sm` `t('linked')` (status `fine`) or `t('not-linked-yet')` (default); `onPress = () => router.push(`/receipts/${id}` as never)`. Empty: `EmptyState` with the one button `t('scan-a-receipt')` (the C3 + sheet's scan route). The hook is called as `useReceiptsList({ source, linked, search })` with exactly those three keys (the test pins it).

`MoneyChanged.tsx` (frame `money-changed`): header + `PeriodPicker`; three `SectionHeader`s (`t('leaks')`, `t('rising')`, `t('compare-2')` or the id the generated strings gave "Compare"); leaks as `LeakRow` with `name={row.label}`, `meta={tr(`${visits} visits · median ${formatCents(medianCents, { lang, whole: true })}`, lang)}` built from `row.meta` only, and under it a `Txt meta ink-2` with the reason line (`t('small-and-frequent-visits')`, `t('a-habit-category-seen-often')`, `t('snacks-drinks-and-ready-meals-on-receipts')` by `row.reason`); each leak row `onPress` opens its shop (`/stores/<key>` for a merchant leak, `/money/receipts` for the receipt-kinds leak). Rising: `Shops` and `Products` sub-labels (`t('shops')`, `t('products')`), rows via `RankedRow` with `+ €` delta (`formatCents(delta, { sign: 'plus', whole: true })`); a shop row opens `/stores/<key>`, a product row `/money/product/<key>`. Compare: `BarPair`-free rows (category `Chip`, `MoneyText` now, delta); each opens `/money?category=<key>`. When all three are empty show `t('nothing-changed-this-period')`.

`MoneyProduct.tsx` (frame `money-product`): `useLocalSearchParams<{ key: string }>()`; title the product key via `trStored`; `Price per shop` card (`shops.map` rows: `storeName(s.store → storeLabel(s.store), lang)`, `formatCents(s.latestUnitCents)` with the unit suffix from `PRICE_LABEL`-style words reused from `src/data/repos/analytics.ts` strings ("per kg", "per litre", "per piece" already in the dictionary), a `Chip brand` `t('cheapest-now')` on the `cheapest` shop); `Price over time` card (one `MiniBars`/`Sparkline` line per shop from `series`); a `Bought` row (`t('bought')` and `${buysPerCycle}×`).

Route files (each `import { X } from '@/screens/X'; export default function Screen() { return <X />; }`). Redirects, in `app/(tabs)/insights/{leaks,movers,compare}.tsx`:
```tsx
import { Redirect } from 'expo-router';
export default function Screen() { return <Redirect href="/money/changed" />; }
```
Delete the three old screens and their tests. In `src/navigation/features.ts` replace the `leaks`, `rising` and `compare` rows with one row `{ key: 'changed', route: '/money/changed', icon: 'trend', labelId: <the id of "What changed">, group: 'money' }` and update `features.test.ts`'s expected list; in the prototype `sh-menu` (`prototype/parts/areas/shell-sheets.html`) do the same (one row `What changed` → `go('money-changed')`) and rebuild (spec section 1, Side menu).

- [ ] **Step 4: Run the suites**

Run: `npx jest src/screens/__tests__/MoneyReceipts.test.tsx src/screens/__tests__/MoneyChanged.test.tsx src/screens/__tests__/MoneyProduct.test.tsx src/navigation`
Expected: PASS. (The back-nav Playwright spec from `nav-back` is extended in Task 14.)

- [ ] **Step 5: routes.json and commit**

Set `money-receipts`, `money-changed`, `money-product`, `sh-period` to `"status": "done"`.

```bash
git add src app tools/design-sync/tests/routes.json
git commit -m "feat(money): Receipts list, What changed (leaks, rising, compare), product prices; old Insights pages redirect

Co-Authored-By: Claude Sonnet 5.5 <noreply@anthropic.com>"
```

---

### Task 14: Visual references, back-nav and drift

**Files:**
- Modify: `tools/design-sync/tests/back-nav.spec.ts` (nav-back lane's spec), `design/reference/**` (generated by the capture, committed)

- [ ] **Step 1: Extend the back-nav spec**

Add the three new routes and the three redirects to the spec's route list in the same shape as its existing entries: `/money/receipts`, `/money/changed`, `/money/product/Melk` each "opens from Money and Back returns to Money"; `/insights/leaks`, `/insights/movers`, `/insights/compare` each "lands on /money/changed".

- [ ] **Step 2: Capture the references (en, nl, ar) on a static export**

Run in one terminal: `npm run visual:static`. In another:
```bash
KOMPAS_APP_URL=http://localhost:8090 npx playwright test -c tools/design-sync/playwright.config.ts --update-snapshots -g "money|sh-period|sh-explain"
KOMPAS_APP_URL=http://localhost:8090 npx playwright test -c tools/design-sync/playwright.config.ts -g "money|sh-period|sh-explain|back-nav"
```
Expected: the second run passes with no pixel difference; the images for `money`, `money-receipts`, `money-changed`, `money-product`, `sh-period`, `sh-explain` exist in `design/reference/{en,nl,ar}/`. Open each Arabic image: the period range and amounts keep their order, the layout mirrors.

- [ ] **Step 3: Drift**

Run: `node tools/design-sync/check-drift.mjs`
Expected: exit 0.

- [ ] **Step 4: Commit**

```bash
git add tools/design-sync design/reference
git commit -m "test(money): visual references for the Money frames, back-nav for the new routes

Co-Authored-By: Claude Sonnet 5.5 <noreply@anthropic.com>"
```

---

### Task 15: Gates

- [ ] **Step 1:** `npx tsc --noEmit` — Expected: no errors.
- [ ] **Step 2:** `node tools/design-sync/check-drift.mjs` and the routes check (`node tools/design-sync/check-routes.mjs` if it exists, else the routes test inside `npm test`) — Expected: exit 0, no entry other than `done`.
- [ ] **Step 3:** `npx jest --clearCache && npm test -- --ci` — Expected: all suites pass, the perf suites included (`tools/run-tests.mjs` runs them serially). A perf test slower than its budget means the task that added the query is not done.
- [ ] **Step 4:** the visual suite on a static export (as in Task 14, whole suite, not filtered) — Expected: all references pass in en, nl and ar.
- [ ] **Step 5: Emulator pass on `kompas-p8`.** Build and install the debug app, open Money, and check: the arrows step through periods and stop at the first booking; the picker sheet applies a custom range and the figures change; In / Out / Kept deltas show only when non-zero; Out equals the sum of the category list; By product lists a non-grocery product; Receipts filters by source and linked state and scrolls to a second page; What changed opens a shop, a product and a category; the Explain sheet from In, Out, Kept and Today's Left to spend opens and its lines navigate; with a household paired the filter shows and Shared lists only split items; in Arabic everything mirrors and the shop name "bol.com" keeps its order. Note any tap that takes more than 100 ms to show.
- [ ] **Step 6:** `npx drizzle-kit generate --name verify_noop` — Expected: no new file (C5 changes no table).
- [ ] **Step 7: Commit** any fix the gates forced, with its test, then hand the branch back.

---

## Self-review (run while writing)
- **Spec coverage:** period picker on every Money section (Tasks 1, 10, 12, 13) and real deltas (Task 3, 12); In / Out incl. fixed costs / Kept (3); by category, shop, product for every category (3, 4, 5, 6, 12); receipts list with source label and linked state, filter by source and linked, search (8, 13); What changed with leaks reason, rising shops and products, compare, rows that explain themselves and open shop/product/category, leak meta without the shop name (7, 13); shared Explain component (9; C6 adds Due, Outstanding, Health); Mine / Shared / All (2, 12). Inert Insights arrows removed (12).
- **Placeholders:** none; where the plan says "the id C2 chose" Task 0 prints it and states the single substitution.
- **Type consistency:** `ResolvedPeriod`, `PeriodSel`, `CategoryRow`, `ShopRow`, `Riser`, `ProductPrices`, `ChangedRow`, `ExplainModel`, `ReceiptListRow`/`ReceiptListItem`, `MoneyModel` are defined once and used with the same field names in Tasks 3 to 13.
- **Review Focus:** items 1 to 7 each map to a test: empty install (Tasks 1 and 3 and 10), refunds and own transfers (3), reversed or future range (1), receipt in non-grocery debit and unclassified line (4), Arabic shop name (12), no household (2 and 12), ended split window (2).
