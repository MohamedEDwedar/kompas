# Shopping list (Boodschappenlijst) Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Daily, weekly and monthly shopping lists that renew themselves, smart adding from the owner's own products,
and a "Check prices" action that compares current prices and offers at the owner's supermarkets (store apps and the
Checkjebon file), plans the purchase for the best total and saving, and shows what was actually paid.

**Architecture:** Lists, items, word links and cached quotes are four new tables behind one repo
(`src/data/repos/shopping.ts`). Renewal, rhythm suggestions, offers, cross-check and plans are pure code
(`src/engine/`). Prices are a new AGENTS §6 module, `src/integrations/prices/` (interface, neutral types, registry,
`config/prices.json`, `providers/<id>/`, boundary test); the price-check orchestrator and smart adding live in
`src/services/shopping/`. Word matching and product equivalence go through the classifier layer; code does all the
arithmetic.

**Tech Stack:** Expo SDK 57 / React Native, expo-router, drizzle-orm + SQLite, zod 4, TanStack Query, zustand, Jest +
better-sqlite3; `classify` / `band` from `@/integrations/classifier`; `expo-network` (new, the Wi-Fi gate).

**Spec:** `docs/superpowers/specs/2026-09-27-shopping-list-design.md` (its section 9 records the rulings of 4 Oct 2026).
This plan replaces `docs/superpowers/plans/2026-09-27-shopping-list.md`.

## Preconditions (all merged before the task that needs them starts)

- **Receipt adapters** (`2026-10-03-receipt-source-adapters.md`) and its pending split of the registry:
  `src/integrations/receipts/descriptors.ts` (pure data: `descriptors()`, `descriptorOf()`, `isSourceId()`,
  `allDescriptors()`), `registry.ts` (sources), `hosts.ts` (UI hosts). Store hosts and ids are allowed in any
  `src/integrations/*/providers/` folder. The prices module reads store identity from `descriptors.ts` only, never
  from `registry.ts` (that would import every adapter).
- **The design lane's frames** (prototype parts `4d-shopping-screens.html`, `5c-shopping-sheets.html`, registered in
  `prototype/build.py`): screens `lists`, `lists-empty`, `list-detail`, `list-detail-plan`, `list-detail-shopped`;
  sheets `sh-item-prices`, `sh-plan`, `sh-list-settings`, `sh-pick-product`; NL and AR strings; SCREENS entries in
  `7-js.html`; `routes.json` entries (`planned`); the `capture.mjs` sheet list. Tasks 15, 16 and 17 name the frames
  they consume; they do not start before the design lane has merged them (AGENTS.md §4: prototype first). A screen
  task that finds a frame missing stops and reports it instead of drawing the screen in the prototype itself.
- Newest migration today is `0024_woozy_night_nurse.sql`; Task 1 adds `0025_*` (the next free number at merge time).

## Global Constraints

- Prototype first, then regenerate (`python prototype/build.py && node tools/design-sync/extract.mjs && node
  tools/design-sync/gen-theme.mjs && node tools/design-sync/gen-strings.mjs`), then code. Never hand-edit `theme/`,
  `i18n/` or `design/`. No hex outside `theme/`; no inline user-facing text.
- English is the source copy (AGENTS.md §3): new text is English in the prototype; Dutch and Arabic go in the `NL` and
  `AR` dictionaries (composed sentences as English-anchored `RULES` / `AR_RULES` at the anchors in
  `prototype/parts/10-extra-i18n.html`; `'<English>@2'` for a second wording). The English source names are: Shopping
  list, New list, Suggested, Check prices, Done, Use again, Choose product, Prices differ, Confirmed, Alternative?,
  planned, paid. Dutch store-offer text ("25% korting", "2e halve prijs") is store data: parsed as written, shown as
  written, never an i18n entry.
- Light and dark, NL/EN/AR (RTL: start/end; amounts isolated in AR) for every screen, sheet and state.
- **AGENTS §6:** prices are a new integration: interface, adapters under `providers/`, a registry, `config/prices.json`
  and a boundary test. Feature code never imports an adapter or names a store host or store id literal. A store's
  price adapter may reuse its receipt adapter's login by importing from `../../receipts/providers/<id>/`.
- **AGENTS §7:** every hook's key comes from `qk` (`src/hooks/queryKeys.ts`); new `DataArea` `lists` and `WRITE_AREAS`
  kinds; each screen hook is added to `src/hooks/__tests__/hooks.perf.test.ts` (screen query <= 10 ms and <= 15
  statements on the perf seed); lists are virtualised and paged; `renewDueLists` and the check-off step stay inside the
  sync steady-state budget (<= 20 ms); the price check runs off the render path, is bounded and throttled.
- **No preset product or brand lists.** Products come from the owner's receipts and the stores' own results. Search and
  display read `products.name_en` / `name_ar` and go through `itemName` (`src/i18n/itemName.ts`).
- **AI:** questions, prompt-version strings and caps live in `src/services/shopping/shoppingQuestions.ts`, like
  `src/services/stores/storeQuestions.ts`. Thresholds are never written in this feature: `band(task, confidence)`
  reads `config/classifier.json` (override under `bands.tasks.<task>` only after calibration). Tasks are `listWord` and
  `productEquivalence` (already in `CLASSIFIER_TASKS`, `src/integrations/ai/route.ts`); both join `TASK_ORDER` in
  `src/i18n/compose.ts` under the existing label id `shopping-list`. Calls are logged in `llm_calls` by `classify()`.
  Everything works without a key: plain local search; exact normalised name and size for equivalence.
- **Price check limits:** one store at a time; at most 60 requests per check; quotes cached 6 h per (query, store,
  source); the Checkjebon file at most once a day, on Wi-Fi.
- **Data leaving the phone:** to a store: product words only. To the classifier: names, units and sizes only. The
  Checkjebon file is downloaded whole. `README.md` "What leaves the phone" gets the rows (Task 19).
- **Migrations:** only Task 1 adds tables. After editing a `.sql` file run `npx jest --clearCache` (Jest caches it).
  Sharing S1 Task 3 is the next table-adding task and waits for Task 1.
- **Each commit:** `npx jest`, `npx tsc --noEmit`, `node tools/design-sync/check-drift.mjs` and
  `node tools/design-sync/gen-strings.mjs --check` green first. Commit trailer: the attribution the harness supplies.
  No model ids in commit messages.
- **Visual references** are produced locally (`npm run visual:static`, then `KOMPAS_APP_URL=http://localhost:8090 npx
  playwright test -c tools/design-sync/playwright.config.ts`, per CLAUDE.md) because GitHub Actions has no runners
  (`docs/STATUS.md`). Entries stay `planned` in `routes.json` until captured; the owner decides whether the CI rule
  "every entry must be done" is waived meanwhile.

## Parallel lanes and merge order

| Lane | Tasks | Files owned | Can start |
|---|---|---|---|
| A, data (serial) | 1, 2, 3, 4 | `schema.ts`, migration, `seed.ts`, `reset.ts`, `repos/shopping.ts`, `engine/shopping.ts`, `services/shopping/lists.ts`, `postProcess.ts`, `SyncOrchestrator.ts`, `queryKeys.ts` | now |
| B, pure price engine | 12, 13 | `engine/offers.ts`, `engine/crossCheck.ts`, `engine/plans.ts` | now (no schema, no UI) |
| C, prices module | 6, then 7, 9, 10, 11 in parallel, 8 | `src/integrations/prices/**`, `config/prices.json`; Task 8 also `services/shopping/priceCheck.ts` | 6 now; 8 after Task 1 |
| D, classifier | 5, then 14 | `services/shopping/{shoppingQuestions,addItem,equivalence}.ts`, `i18n/compose.ts` | 5 after Task 1; 14 after 5 and 6 |
| E, screens (serial, one agent) | 15, 16, 17 | `app/(tabs)/lists/**`, `screens/Lists*.tsx`, `hooks/useList*.ts`, `overlay.ts`, `sheets/index.ts`, `sheets/*`, `features.ts` | after the design lane's frames and the tasks each names |
| F, owner-gated | 18 | recorded fixtures, `docs/stores.md`, `docs/classifier.md` | with the owner on kompas-p8 |

Merge order (plan order is the merge order): 1, 2, 3, 4, 5, 6, 12, 13, 7, 8, 14, 9, 10, 11, 15, 16, 17, 18, 19. Tasks 9, 10
and 11 touch disjoint provider folders and `config/prices.json` keys of their own; if two of them are in flight, the
second rebases the registry line (`providers/index.ts`) that the first added. Only one lane at a time edits
`queryKeys.ts` (Task 4 registers every root and write kind this plan needs), `overlay.ts` and `sheets/index.ts`
(Tasks 16, 17, in that order).

## Review Focus

1. **A week list whose week ends while the app is closed for 10 days.** Expected: on the next open exactly one new list
   for the current week (not one per missed week), the unticked items carried once, the old list `expired`. Pinned in
   Task 2.
2. **A receipt whose items were re-written by the one-time repair (new `receipt_items` ids), checked twice.** Expected:
   the list item is checked once, `paid_cents` is set once (not doubled), `receipt_item_id` points at the new row, and a
   second run changes nothing. Pinned in Task 3.
3. **Offers and cross-check arithmetic.** Expected: "1+1 free" at quantity 1 brings no saving; an offer ending the day
   before the shopping day is ignored; a percent offer rounds to whole cents; a weighted item (`kg`, quantity 0.5) is
   priced by weight; two sources 20 cents apart where one is the day-old file: the app price wins and the item is
   flagged as differing. Pinned in Tasks 12 and 13.
4. **A price check of 30 items over 4 stores, with one source failing and the phone off Wi-Fi.** Expected: at most 60
   requests, the most-bought items first, the rest counted as skipped ("not all prices checked (N left)"), the failing
   source named and the others still counted, the Checkjebon file not downloaded off Wi-Fi. Pinned in Tasks 7 and 8.
5. **An English owner types "milk" while the product's canonical name is Dutch ("melk").** Expected: the product is a
   candidate through `products.name_en`; with no classifier key a single close candidate is still linked by the rule
   path and anything less is offered as a pick, never silently wrong. Pinned in Task 5.

---

### Task 1: Tables, repo, demo rows, reset

Lane A. First task; every later task reads these tables.

**Files:**
- Modify: `src/data/schema.ts`; generated migration `src/data/migrations/0025_*.sql` + `migrations.js` + `meta/` (run
  `npm run db:generate`); `src/data/demo/seed.ts` (`ORDER`); `src/data/demo/fixture.ts` (the demo list); `src/services/reset.ts`
- Create: `src/data/repos/shopping.ts`, `src/data/repos/__tests__/shopping.test.ts`

**Interfaces:**
- Produces (schema, Drizzle names; table names in snake case):
  - `shoppingLists` (`shopping_lists`): `id`, `name`, `rhythm` ('day'|'week'|'month'|'once'), `startsOn`, `endsOn`,
    `status` ('open'|'done'|'expired'), `stores` (JSON array of store keys, text), `chosenPlan`
    ('per_item'|'one_store'|'two_stores'|null), `shoppingDay` (text|null, default the list's own day), `createdAt`,
    `closedAt`, `shareId` (text, unique, null), `private` (integer, default 0), `updatedAt`. Index
    `shopping_lists_status_ends_idx (status, ends_on)`.
  - `shoppingItems` (`shopping_items`): `id`, `listId` (references `shoppingLists`), `text`, `productId` (references
    `products`, null), `qty` (real, default 1), `unit` ('pc'|'kg'|'l'|null), `always`, `checked`, `checkedAt`,
    `origin` ('typed'|'suggested'|'carried'|'always'), `plannedStore`, `plannedCents`, `plannedSource`, `paidCents`,
    `receiptItemId` (references `receiptItems`, null, `onDelete: 'set null'`: three places delete receipt items, `replaceReceiptItems` at `repos/receipts.ts:131`, receipt deletion at `:193` and `services/history.ts:38`; none may fail on a foreign key and none may lose the tick), `sort`, `shareId` (unique), `private` (default 0), `updatedAt`.
    Index `shopping_items_list_idx (list_id)`; index `shopping_items_product_idx (product_id)` (the check-off looks up by
    product).
  - `shoppingWordLinks` (`shopping_word_links`): `wordNorm` (primary key), `productId`, `source` ('ai'|'manual'),
    `confidence` (real, null).
  - `priceQuotes` (`price_quotes`): `id`, `queryNorm`, `storeKey` (a store key as the prices registry names it, never a
    literal in this file), `sourceId` (the provider id), `kind` ('app'|'file'), `title`, `sizeNorm` (real, null), `unit`
    ('kg'|'l'|'pc'|null), `priceCents`, `unitPriceCents` (null), `offerJson` (null), `url` (null), `fetchedAt`. Index
    `price_quotes_lookup_idx (query_norm, store_key, source_id, fetched_at)`.
- Produces (repo, all writes take `now: Date` and set `updatedAt`):
  ```ts
  export type Rhythm = 'day' | 'week' | 'month' | 'once';
  export type ListRow = typeof shoppingLists.$inferSelect;
  export type ItemRow = typeof shoppingItems.$inferSelect;
  export type QuoteRow = typeof priceQuotes.$inferSelect;
  export async function createList(db: Db, l: { name: string; rhythm: Rhythm; startsOn: string; endsOn: string; stores: string[]; shoppingDay?: string | null }, now: Date): Promise<number>;
  export async function getList(db: Db, id: number): Promise<ListRow | null>;
  export async function openLists(db: Db): Promise<ListRow[]>;
  export async function closedLists(db: Db, page: { before?: { closedAt: string; id: number } | null; limit: number }): Promise<{ rows: ListRow[]; next: { closedAt: string; id: number } | null }>; // keyset, newest first
  export async function closeList(db: Db, id: number, status: 'done' | 'expired', now: Date): Promise<void>;
  export async function updateList(db: Db, id: number, patch: Partial<Pick<ListRow, 'name' | 'rhythm' | 'stores' | 'chosenPlan' | 'shoppingDay' | 'endsOn'>>, now: Date): Promise<void>;
  export async function listItems(db: Db, listId: number): Promise<ItemRow[]>; // by sort, then id
  export async function addItem(db: Db, i: { listId: number; text: string; productId: number | null; qty?: number; unit?: 'pc' | 'kg' | 'l' | null; origin: ItemRow['origin']; always?: boolean }, now: Date): Promise<number>;
  export async function updateItem(db: Db, id: number, patch: Partial<Omit<ItemRow, 'id' | 'listId' | 'shareId'>>, now: Date): Promise<void>;
  export async function removeItem(db: Db, id: number): Promise<void>;
  export async function wordLink(db: Db, wordNorm: string): Promise<{ productId: number; source: 'ai' | 'manual'; confidence: number | null } | null>;
  export async function setWordLink(db: Db, wordNorm: string, productId: number, source: 'ai' | 'manual', confidence: number | null): Promise<void>; // a manual link is never overwritten by an ai one
  export async function cachedQuotes(db: Db, queryNorm: string, storeKey: string, sourceId: string, since: string): Promise<QuoteRow[]>;
  export async function saveQuotes(db: Db, rows: Omit<QuoteRow, 'id'>[]): Promise<void>; // chunked inserts (25 rows)
  ```
  `stores` is stored as JSON text; `ListRow.stores` is parsed by the repo into `string[]` (the repo returns
  `ListRow & { storeKeys: string[] }` through a `toList` mapper; tests assert `storeKeys`).
- Demo rows (spec section 5.4): `fixture.ts` gets `shoppingLists: [...]` with one open week list ("This week", 12
  items, 3 ticked, planned prices on 7, an AH and a Lidl item with `plannedSource`), one closed list, `shoppingWordLinks`
  and `priceQuotes` for AH, Lidl and Jumbo (one pair confirmed by app + file, one pair differing, one offer, one
  alternative). `Fixture` is derived from the schema, so no type change is needed. Rows use the existing product ids of
  the fixture.
- `ORDER` in `seed.ts`: insert `'shoppingLists', 'shoppingItems', 'shoppingWordLinks', 'priceQuotes'` after `'wishlist'`
  (items point at `receiptItems` and `products`, which come earlier). The demo test
  (`src/data/demo/__tests__`, "ORDER equals the schema's tables") fails until this is done.
- `reset.ts`: `resetReceipts` runs `update shopping_items set receipt_item_id = null, paid_cents = null` before it deletes
  `receipt_items` (the `set null` already frees the link; the explicit update also clears the amount paid); `resetPlan` deletes `shopping_items`, `shopping_lists`, `shopping_word_links` and `price_quotes`
  (items first) and drops the settings `list.skipped.%`; its doc comment names shopping lists. `resetEverything` needs
  no extra line because it runs every area.

- [ ] **Step 1: Write the failing tests** (`makeTestDb()` from `src/data/__tests__/testDb.ts`)

`src/data/repos/__tests__/shopping.test.ts`:
```ts
import { makeTestDb } from '@/data/__tests__/testDb';
import { seedTaxonomy } from '@/data/seed';
import { subcategories } from '@/data/schema';
import { upsertProduct } from '../products';
import { addItem, cachedQuotes, closedLists, closeList, createList, listItems, openLists, removeItem, saveQuotes, setWordLink, updateItem, wordLink } from '../shopping';

const NOW = new Date('2026-10-01T08:00:00Z');
const week = { name: 'This week', rhythm: 'week' as const, startsOn: '2026-09-28', endsOn: '2026-10-04', stores: ['ah', 'lidl'] };

test('create, add, update and remove round-trip', async () => {
  const { db } = makeTestDb();
  const id = await createList(db, week, NOW);
  const a = await addItem(db, { listId: id, text: 'melk', productId: null, origin: 'typed' }, NOW);
  await addItem(db, { listId: id, text: 'brood', productId: null, origin: 'typed', always: true }, NOW);
  await updateItem(db, a, { checked: 1, checkedAt: NOW.toISOString() }, NOW);
  expect((await listItems(db, id)).map((i) => [i.text, i.checked, i.always])).toEqual([['melk', 1, 0], ['brood', 0, 1]]);
  await removeItem(db, a);
  expect((await listItems(db, id)).map((i) => i.text)).toEqual(['brood']);
});

test('openLists leaves closed ones out; closedLists pages by keyset, newest first', async () => {
  const { db } = makeTestDb();
  const ids: number[] = [];
  for (let d = 0; d < 5; d++) ids.push(await createList(db, { ...week, name: `L${d}` }, NOW));
  for (const [i, id] of ids.slice(0, 4).entries()) await closeList(db, id, 'done', new Date(`2026-10-0${i + 1}T10:00:00Z`));
  expect((await openLists(db)).map((l) => l.id)).toEqual([ids[4]]);
  const p1 = await closedLists(db, { limit: 3 });
  expect(p1.rows.map((l) => l.name)).toEqual(['L3', 'L2', 'L1']);
  const p2 = await closedLists(db, { before: p1.next, limit: 3 });
  expect(p2.rows.map((l) => l.name)).toEqual(['L0']);
  expect(p2.next).toBeNull();
});

test('a manual word link is not overwritten by an ai one; a manual one replaces an ai one', async () => {
  const { db } = makeTestDb();
  await seedTaxonomy(db);
  const [sub] = await db.select({ id: subcategories.id }).from(subcategories).limit(1);
  const melk = await upsertProduct(db, 'Halfvolle melk', sub.id, 'l');
  const kaas = await upsertProduct(db, 'Jonge kaas', sub.id, 'kg');
  await setWordLink(db, 'melk', melk, 'manual', null);
  await setWordLink(db, 'melk', kaas, 'ai', 0.9);
  expect(await wordLink(db, 'melk')).toEqual({ productId: melk, source: 'manual', confidence: null });
  await setWordLink(db, 'kaas', melk, 'ai', 0.85);
  await setWordLink(db, 'kaas', kaas, 'manual', null);
  expect(await wordLink(db, 'kaas')).toEqual({ productId: kaas, source: 'manual', confidence: null });
});

test('cachedQuotes returns only rows newer than since', async () => {
  const { db } = makeTestDb();
  const q = (fetchedAt: string) => ({ queryNorm: 'melk', storeKey: 'ah', sourceId: 'ah', kind: 'app' as const, title: 'Halfvolle melk 1 l', sizeNorm: 1, unit: 'l' as const, priceCents: 119, unitPriceCents: 119, offerJson: null, url: null, fetchedAt });
  await saveQuotes(db, [q('2026-10-01T02:00:00Z'), q('2026-10-01T07:00:00Z')]);
  expect((await cachedQuotes(db, 'melk', 'ah', 'ah', '2026-10-01T06:00:00Z')).map((r) => r.fetchedAt)).toEqual(['2026-10-01T07:00:00Z']);
});
```
Also add to the same file: the migration applies on an empty database (it does, `makeTestDb` replays them all) and
`updatedAt` is set by `addItem`, `updateItem` and `updateList`.

Demo and reset tests:
- `src/data/demo/__tests__/` (existing "ORDER equals the schema's tables" test) goes green.
- `src/services/__tests__/reset.test.ts` (existing file; add cases): with a list item whose `receipt_item_id` points at a
  receipt item, `resetArea(db, 'receipts')` succeeds (no foreign-key error), the item stays with
  `receipt_item_id` and `paid_cents` null; `resetArea(db, 'plan')` empties the four tables.
- The three other deletions (add to `src/data/repos/__tests__/receiptWrite.test.ts` and `src/services/__tests__/history.test.ts` if
  it exists, else to `shopping.test.ts`): `replaceReceiptItems`, deleting a receipt and the history trim each succeed with a list item
  pointing at one of the deleted lines; the item stays ticked and keeps `paid_cents`, and `receipt_item_id` is null.

- [ ] **Step 2: Run** `npx jest src/data/repos/__tests__/shopping.test.ts src/services/__tests__/reset.test.ts src/data/demo`.
  Expected: FAIL (tables and repo missing).
- [ ] **Step 3: Implement** the schema, `npm run db:generate`, `npx jest --clearCache`, the repo, `ORDER`, fixture rows,
  reset changes.
- [ ] **Step 4: Run** the same command. Expected: PASS; then the full gate.
- [ ] **Step 5: Commit** "Shopping lists: tables, repo, demo rows, reset".

### Task 2: Periods, renewal, rhythm suggestions

Lane A. Needs Task 1.

**Files:**
- Create: `src/engine/shopping.ts` (pure), `src/services/shopping/lists.ts`, tests `src/engine/__tests__/shopping.test.ts`,
  `src/services/shopping/__tests__/lists.test.ts`
- Modify: `src/data/repos/shopping.ts` (add `purchaseRhythmInputs`, `skippedSuggestions`, `skipSuggestion`),
  `src/data/repos/__tests__/shopping.test.ts`

**Interfaces:**
- Consumes: Task 1 repo; `addDays`, `daysBetween` from `@/lib/dateMath` (pure, allowed in the engine);
  `amsterdamDay` for "today"; `getSetting` / `setSetting` (`src/data/repos/settings.ts`); `itemName`.
- Produces:
  ```ts
  // src/engine/shopping.ts (imports only @/lib/dateMath and types)
  export type Rhythm = 'day' | 'week' | 'month' | 'once';
  export function periodFor(rhythm: Rhythm, day: string): { startsOn: string; endsOn: string }; // day: the day; week: Monday-Sunday; month: 1st-last; once: the day
  export interface RhythmInput { productId: number; dates: string[] } // distinct purchase days, ascending, last 12 months
  export interface Suggestion { productId: number; intervalDays: number; daysSince: number }
  export function rhythmSuggestions(inputs: RhythmInput[], today: string, exclude: ReadonlySet<number>, max?: number): Suggestion[]; // >= 3 purchase days, median interval, due at daysSince >= 0.8 x interval, ranked by daysSince / interval, max 8
  // src/data/repos/shopping.ts
  export async function purchaseRhythmInputs(db: Db, since: string): Promise<RhythmInput[]>; // ONE aggregate statement, not listPricedLines
  export async function skippedSuggestions(db: Db, listId: number): Promise<Set<number>>;      // setting `list.skipped.<id>`
  export async function skipSuggestion(db: Db, listId: number, productId: number): Promise<void>;
  // src/services/shopping/lists.ts
  export async function renewDueLists(db: Db, now: Date): Promise<number[]>; // new list ids
  export async function finishList(db: Db, listId: number, now: Date): Promise<number | null>; // "Done": status done + next list (null for 'once')
  export async function reuseList(db: Db, listId: number, now: Date): Promise<number>; // "Use again": copy every item into a new open list, same rhythm, current period
  export async function suggestionsFor(db: Db, listId: number, today: string): Promise<{ productId: number; canonicalName: string; nameEn: string | null; nameAr: string | null }[]>;
  ```
  `purchaseRhythmInputs` is one statement using the receipts-first cross join of `listStapleLines`
  (`products.ts:89`): `select ri.product_id, group_concat(distinct substr(r.purchased_at,1,10)) from receipts r cross join
  receipt_items ri on ri.receipt_id = r.id where ri.product_id is not null and r.purchased_at >= ? group by ri.product_id
  having count(distinct substr(r.purchased_at,1,10)) >= 3`; dates are split and sorted in code.
  Renewal rules: `renewDueLists` closes every open list with `ends_on < today` as `expired`; for each rhythm other than
  `once` that had such a list it creates ONE list for the current period (if no open list of that rhythm covers today),
  carrying the unticked items (`origin 'carried'`) and `always` items (`'always'`) of the most recent list of that
  rhythm, one row per product (text for unlinked items). The new list keeps the old list's `stores`, name and
  `shoppingDay` weekday. Suggestions are never auto-added; `suggestionsFor` returns them as proposals.
- Statement budget: `renewDueLists` with nothing due is ONE indexed select (`shopping_lists_status_ends_idx`).

- [ ] **Step 1: Write the failing tests**

`src/engine/__tests__/shopping.test.ts`:
```ts
import { addDays } from '@/lib/dateMath';
import { periodFor, rhythmSuggestions } from '../shopping';

test('periods', () => {
  expect(periodFor('week', '2026-10-01')).toEqual({ startsOn: '2026-09-28', endsOn: '2026-10-04' });
  expect(periodFor('week', '2026-10-04')).toEqual({ startsOn: '2026-09-28', endsOn: '2026-10-04' }); // a Sunday ends its own week
  expect(periodFor('month', '2026-02-10')).toEqual({ startsOn: '2026-02-01', endsOn: '2026-02-28' });
  expect(periodFor('month', '2026-10-26')).toEqual({ startsOn: '2026-10-01', endsOn: '2026-10-31' }); // DST ends 25 Oct: whole days
  expect(periodFor('day', '2026-10-01')).toEqual({ startsOn: '2026-10-01', endsOn: '2026-10-01' });
  expect(periodFor('once', '2026-10-01')).toEqual({ startsOn: '2026-10-01', endsOn: '2026-10-01' });
});

const every9 = ['2026-08-01', '2026-08-10', '2026-08-19', '2026-08-28', '2026-09-06', '2026-09-15'];
test('rhythm: due at 0.8 of the interval, ranked, at least three purchase days', () => {
  expect(rhythmSuggestions([{ productId: 1, dates: every9 }], '2026-09-23', new Set())).toEqual([{ productId: 1, intervalDays: 9, daysSince: 8 }]); // 8 >= 7.2
  expect(rhythmSuggestions([{ productId: 1, dates: every9 }], '2026-09-20', new Set())).toEqual([]); // 5 < 7.2
  expect(rhythmSuggestions([{ productId: 2, dates: ['2026-09-01', '2026-09-10'] }], '2026-10-30', new Set())).toEqual([]); // two buys
  expect(rhythmSuggestions([{ productId: 1, dates: every9 }], '2026-09-23', new Set([1]))).toEqual([]); // already on the list
});
test('rhythm: at most 8, most overdue first', () => {
  // product i bought every 10 days, last bought i days before 2026-09-30 plus 8: all due, the longer ago the more overdue
  const inputs = Array.from({ length: 12 }, (_, i) => ({ productId: i + 1, dates: [addDays('2026-09-30', -(8 + i + 20)), addDays('2026-09-30', -(8 + i + 10)), addDays('2026-09-30', -(8 + i))] }));
  const out = rhythmSuggestions(inputs, '2026-09-30', new Set());
  expect(out).toHaveLength(8);
  expect(out.map((s) => s.productId)).toEqual([12, 11, 10, 9, 8, 7, 6, 5]);
});
```
`src/services/shopping/__tests__/lists.test.ts` (fixture: a week list `2026-09-14..2026-09-20` with items milk (unticked),
bread (ticked), coffee (always)):
```ts
const NOW0 = new Date('2026-09-14T08:00:00Z');
test('Review Focus 1: ten days later one new list for the current week, unticked carried once', async () => {
  const { db } = makeTestDb();
  const old = await createList(db, { name: 'Groceries', rhythm: 'week', startsOn: '2026-09-14', endsOn: '2026-09-20', stores: ['ah'] }, new Date('2026-09-14T08:00:00Z'));
  await addItem(db, { listId: old, text: 'milk', productId: null, origin: 'typed' }, NOW0);
  await addItem(db, { listId: old, text: 'bread', productId: null, origin: 'typed' }, NOW0);
  await addItem(db, { listId: old, text: 'coffee', productId: null, origin: 'typed', always: true }, NOW0);
  // bread ticked
  const [bread] = (await listItems(db, old)).filter((i) => i.text === 'bread');
  await updateItem(db, bread.id, { checked: 1 }, NOW0);
  const created = await renewDueLists(db, new Date('2026-09-30T09:00:00Z')); // a Wednesday, 10 days after the week ended
  expect(created).toHaveLength(1);
  const [list] = await openLists(db);
  expect([list.startsOn, list.endsOn]).toEqual(['2026-09-28', '2026-10-04']);
  expect((await listItems(db, list.id)).map((i) => [i.text, i.origin])).toEqual([['milk', 'carried'], ['coffee', 'always']]);
  expect((await getList(db, old))!.status).toBe('expired');
  expect(await renewDueLists(db, new Date('2026-09-30T10:00:00Z'))).toEqual([]); // idempotent
});
```
Further cases, all with concrete values: `finishList` on a week list sets `done`, creates the next list with the unticked and
always items and no duplicate product; `finishList` on `once` returns null; `reuseList` copies all items (ticked ones
unticked); a skipped suggestion is not suggested again for that list but is for another; `suggestionsFor` excludes
products already on the list; a month list that ended while no week list exists creates only a month list; `renewDueLists`
with nothing due runs one SQL statement (spy on `db.run`/`select` count as `hooks.perf.test.ts` does).

- [ ] **Step 2: Run** `npx jest src/engine/__tests__/shopping.test.ts src/services/shopping/__tests__/lists.test.ts`. Expected: FAIL.
- [ ] **Step 3: Implement.**
- [ ] **Step 4: Run.** Expected: PASS; then the full gate.
- [ ] **Step 5: Commit** "Shopping lists: periods, renewal, rhythm suggestions".

### Task 3: Receipts tick items off

Lane A. Needs Tasks 1 and 2 (the product link and the lists service).

**Files:**
- Create: `src/services/shopping/checkOff.ts`, `src/services/shopping/__tests__/checkOff.test.ts`
- Modify: `src/services/sync/postProcess.ts` (a step after `classifyPending`), `src/services/receipts/ReceiptPipeline.ts`
  (after `classifyItems`), tests `src/services/sync/__tests__/postProcess.test.ts` (existing), `src/services/receipts/__tests__/`

**Interfaces:**
- Consumes: Task 1 repo, `receipt_items.product_id`, `receipts`.
- Produces:
  ```ts
  /** Checks the open or just-closed (last 3 days) list items whose product is on these receipts; sets checked, checkedAt, paidCents and receiptItemId. Idempotent. */
  export async function checkListsFromReceipts(db: Db, receiptIds: number[], now: Date): Promise<number>; // items changed
  ```
  Rules:
  - Matching is by `product_id` between the list item and the receipt's items, within lists that are `open` or were
    closed in the last 3 days, and where the receipt date is on or after the list's `starts_on`.
  - One list item takes at most one receipt item; a receipt item feeds at most one list item. Several receipt lines of
    one product sum into `paid_cents` (`line_total_cents - discount_cents`), the first line's id is `receipt_item_id`.
  - Idempotent over a receipt whose items the repair re-wrote (`replaceReceiptItems`, `repos/receipts.ts:126`): that function
    inserts new `receipt_items` rows without a `product_id` and deletes the old ones, so the list item's `receipt_item_id` becomes
    null (`onDelete: 'set null'`, Task 1) and the item stays ticked with its `paid_cents`. Once `classifyPending` has given the new
    rows their products, the next `checkListsFromReceipts` re-points the item (`checked` and `receipt_item_id` null, product on the
    receipt) and recomputes `paid_cents` from the receipt's current lines: the amount is replaced, never added to.
  - It is a service called from `postProcess.ts` and `ReceiptPipeline.ts`. The integration `receipts/classify.ts` never
    calls a service (layering).
- `postProcess.ts` runs the step over the receipts this run touched: the ids come from `postProcessNew`'s receipt link
  step and from `classifyPending`'s result; if those do not expose ids today, extend their return types with
  `receiptIds: number[]` (additive). It returns the count as `listsChecked` for `SyncChanges.lists` (Task 4).

- [ ] **Step 1: Write the failing tests**

`src/services/shopping/__tests__/checkOff.test.ts`:
```ts
test('a receipt with a listed product checks the item and sets paid and receipt item', async () => {
  const { db } = await shoppingDb(); // helper in this file: taxonomy, product "Halfvolle melk", list with that product unticked
  const r = await addReceipt(db, { source: 'lidl', purchasedAt: '2026-10-01T10:00:00Z', items: [{ name: 'MELK HV', productId: P_MELK, lineTotalCents: 119, discountCents: 0 }] });
  expect(await checkListsFromReceipts(db, [r.id], NOW)).toBe(1);
  expect(await itemOf(db, 'melk')).toMatchObject({ checked: 1, paidCents: 119, receiptItemId: r.itemIds[0] });
});

test('Review Focus 2: repair re-writes the items; the tick survives, the next pass re-points and replaces the amount, never doubles', async () => {
  const { db } = await shoppingDb();
  const r = await addReceipt(db, { source: 'ah', purchasedAt: '2026-10-01T10:00:00Z', items: [{ name: 'MELK', productId: P_MELK, lineTotalCents: 119, discountCents: 20 }] });
  await checkListsFromReceipts(db, [r.id], NOW);
  expect(await itemOf(db, 'melk')).toMatchObject({ checked: 1, paidCents: 99, receiptItemId: r.itemIds[0] });
  const fresh = await rewriteItems(db, r.id, [{ name: 'Halfvolle melk', lineTotalCents: 119, discountCents: 20 }]); // replaceReceiptItems: new ids, no product yet
  expect(await itemOf(db, 'melk')).toMatchObject({ checked: 1, paidCents: 99, receiptItemId: null });              // set null, tick and amount kept
  expect(await checkListsFromReceipts(db, [r.id], NOW)).toBe(0);                                                  // new lines have no product yet: nothing to match
  await setLineProduct(db, fresh.itemIds[0], P_MELK);                                                              // what classifyPending does
  expect(await checkListsFromReceipts(db, [r.id], NOW)).toBe(1);                                                  // re-pointed
  expect(await itemOf(db, 'melk')).toMatchObject({ checked: 1, paidCents: 99, receiptItemId: fresh.itemIds[0] }); // 99, not 99 + 99
  expect(await checkListsFromReceipts(db, [r.id], NOW)).toBe(0);                                                  // a third pass changes nothing
});
```
`shoppingDb`, `addReceipt`, `rewriteItems`, `setLineProduct`, `itemOf` are small helpers in the test file (insert via the real repos:
`insertReceipt(db, receipt, items)` and `replaceReceiptItems(db, id, patch, items)` from `src/data/repos/receipts.ts`, `upsertProduct`). More cases with values: two receipt
lines of one product sum; a receipt dated before the list's `starts_on` checks nothing; a list closed 5 days ago is left
alone; an item with no product is never touched; an item already ticked by hand keeps `checkedAt` but gains
`paidCents`; the `postProcess` test asserts the step runs after `classifyPending` and that `postProcessNew` with no new
receipts adds no statement (steady state).

- [ ] **Step 2: Run** `npx jest src/services/shopping/__tests__/checkOff.test.ts src/services/sync/__tests__/postProcess.test.ts`. Expected: FAIL.
- [ ] **Step 3: Implement.**
- [ ] **Step 4: Run.** Expected: PASS; then the full gate.
- [ ] **Step 5: Commit** "Shopping lists: receipts tick items off".

### Task 4: Sync wiring and query keys

Lane A. Needs Tasks 2 and 3. The only task that edits `queryKeys.ts` for this plan.

**Files:**
- Modify: `src/services/sync/SyncOrchestrator.ts` (`steps.renewDueLists`, `SyncChanges.lists`, `noChanges`),
  `src/services/sync/appSync.ts` (wire the step), `src/hooks/queryKeys.ts`, `src/services/sync/postProcess.ts` (return
  `listsChecked`), tests `src/services/sync/__tests__/SyncOrchestrator.test.ts` (existing), `src/hooks/__tests__/queryKeys.test.ts`
  (existing), `src/hooks/__tests__/hooks.perf.test.ts` (sync steady state)

**Interfaces:**
- Produces:
  - `SyncChanges.lists: boolean` ("a list was renewed, closed or an item checked"); `noChanges()` sets it false.
  - `SyncDeps.steps.renewDueLists?: (db: Db, now: Date) => Promise<unknown>`; the orchestrator runs it after
    `postProcess` (so check-off has run) and before `refineStores`, as `run('lists', ...)`;
    `changes.lists = num(field(r,'length')) > 0 || num(field(pp,'listsChecked')) > 0`. (`renewDueLists` returns an
    array; wrap it in `appSync.ts` as `async (db, now) => ({ created: (await renewDueLists(db, now)).length })` and read
    `field(r,'created')`.)
  - `DataArea` `'lists'`; `syncAreas` maps `c.lists` to `'lists'`.
  - `QUERY_READS`: `lists: ['lists', 'receipts', 'settings']` (the overview), `listDetail: ['lists', 'receipts', 'stores', 'settings']`.
    `qk.lists`, `qk.listDetail`.
  - `WRITE_AREAS`: `listEdit: ['lists']` (create, tick, add, remove, choose plan, finish, reuse, settings),
    `listPrices: ['lists']` (a price check wrote quotes and planned prices).
- Throttle: the step is not throttled separately; it is one indexed select when nothing is due, and runs inside the
  existing 15-minute foreground throttle (`FOREGROUND_GAP_MS`). No work on the start path.

- [ ] **Step 1: Write the failing tests**
  - `SyncOrchestrator.test.ts`: with `steps.renewDueLists` returning `{ created: 1 }` the summary's `changes.lists` is
    true and `invalidate` is called with it; with `{ created: 0 }` and no checked items `hasChanges` stays false; a
    throwing `renewDueLists` is recorded as an `error` step and the run continues (every step isolated).
  - `queryKeys.test.ts` (the existing test that every root has a reader area and every write kind names areas): passes
    with the new entries; add `expect(rootsReading(['lists'])).toEqual(expect.arrayContaining(['lists', 'listDetail']))`
    and `expect(syncAreas({ ...noChanges(), lists: true })).toEqual(['lists'])`.
  - `hooks.perf.test.ts`: the sync steady-state case includes `renewDueLists` and stays <= 20 ms on the perf seed;
    add the check that the step prepares one SELECT only (use the statement counter that file already has).
- [ ] **Step 2: Run** `npx jest src/services/sync src/hooks/__tests__/queryKeys.test.ts`. Expected: FAIL.
- [ ] **Step 3: Implement.**
- [ ] **Step 4: Run** the two commands plus `npx jest src/hooks/__tests__/hooks.perf.test.ts`. Expected: PASS; full gate.
- [ ] **Step 5: Commit** "Shopping lists: sync step and query keys".

### Task 5: Smart adding (local search, then the classifier)

Lane D. Needs Task 1.

**Files:**
- Create: `src/services/shopping/shoppingQuestions.ts`, `src/services/shopping/addItem.ts`, tests
  `src/services/shopping/__tests__/addItem.test.ts`
- Modify: `src/i18n/compose.ts` (`TASK_ORDER`: `[['listWord','productEquivalence'],'shopping-list']`), test
  `src/i18n/__tests__/diagnoseLines.test.ts` (existing: `aiCallsPerTask`)

**Interfaces:**
- Consumes: `classify`, `band`, `classifierReady`, `ChoiceQuestion`, `OptionFacts` from `@/integrations/classifier`;
  `engineFor` from `@/integrations/ai/route`; `jaroWinkler` (`src/normalise/similarity.ts`); `nameNorm`
  (`src/normalise/item.ts`); `wordLink`, `setWordLink` (Task 1); `chainOf` (`src/data/repos/products.ts:78`).
- Produces (`shoppingQuestions.ts`, the pattern of `storeQuestions.ts`: questions, versions and caps only, no
  thresholds):
  ```ts
  export const LIST_WORD_TASK = 'listWord';
  export const PRODUCT_EQUIVALENCE_TASK = 'productEquivalence'; // asked in Task 14
  export const LIST_WORD_VERSION = 'listWord@v1';
  export const EQUIVALENCE_VERSION = 'productEquivalence@v1';
  export const MAX_CANDIDATES = 8;     // candidates sent
  export const PICK_SHOWN = 3;         // options in the pick sheet
  export const RULE_LINK_SIMILARITY = 0.95; // no classifier: one candidate this close is linked
  export const LIST_WORD_NONE = 'none';
  export function listWordQuestion(id: string, candidates: number): ChoiceQuestion; // options c0..cN-1 as OptionFacts (name, unit, last store, last bought) plus none
  ```
  `addItem.ts`:
  ```ts
  export interface Candidate { productId: number; canonicalName: string; nameEn: string | null; nameAr: string | null; unit: 'kg' | 'l' | 'pc' | null; lastStore: string | null; lastBought: string | null; score: number }
  export async function productCandidates(db: Db, typed: string, max?: number): Promise<Candidate[]>;
  export type AddResult = { kind: 'linked'; productId: number } | { kind: 'pick'; options: Candidate[] } | { kind: 'free' };
  export async function resolveTyped(db: Db, typed: string, deps?: { fetch?: typeof fetch }): Promise<AddResult>;
  ```
  `productCandidates`: one bounded SQL pre-filter (`products` where `canonical_name`, `name_en` or `name_ar` contains a
  token of `nameNorm(typed)`, union `product_aliases.name_norm` likewise, `limit 50`; never `listProducts`), then
  Jaro-Winkler on the normalised names (all three languages and aliases, best score per product), a small recency boost
  from the last purchase date (one grouped statement over `receipt_items_product_idx` for the <= 50 ids), top `max` (8).
  `resolveTyped` flow: (1) a word link, used directly; (2) the candidates (none: `free`); (3) if `!classifierReady(db)` or
  `engineFor(db,'listWord') === 'rules'`: one candidate with score >= `RULE_LINK_SIMILARITY` ->
  `linked`, else `pick` of the top 3; (4) otherwise one `classify()` call, `task: 'listWord'`, state
  `{ typed, candidates: [{ name, unit, lastStore, lastBought }] }` (names, units, store label and a date only); band with
  `band('listWord', answer.confidence)`: `act` and not `none` -> `linked` and `setWordLink(.., 'ai', conf)`; `ask` -> `pick`
  of the top 3; below, or `none` -> `free`. A `ClassifierError` falls back to step 3's rule (never throws to the UI).
  The owner's pick in the sheet is stored by the caller with `setWordLink(.., 'manual', null)` (Task 16).

- [ ] **Step 1: Write the failing tests** (`classifierFetch` from `@/test-utils/classifierFetch`, key mocked like
  `src/services/stores/__tests__/storeAi.test.ts`)
```ts
test('Review Focus 5: "milk" finds the Dutch product through nameEn; no key and one close candidate links', async () => {
  const { db } = await productsDb(); // "melk" (name_en "Milk"), "melkchocolade" (name_en "Milk chocolate")
  setKey(null); // no classifier key
  const c = await productCandidates(db, 'milk');
  expect(c[0]).toMatchObject({ canonicalName: 'Halfvolle melk', nameEn: 'Milk' });
  expect(await resolveTyped(db, 'milk')).toEqual({ kind: 'linked', productId: c[0].productId });
});
test('without a key several close candidates are offered as a pick', async () => {
  const { db } = await productsDb(); setKey(null);
  const r = await resolveTyped(db, 'mel');
  expect(r.kind).toBe('pick'); if (r.kind === 'pick') expect(r.options.length).toBeLessThanOrEqual(3);
});
test('bands: 0.85 links and remembers, 0.60 picks, 0.40 and none are free', async () => {
  for (const [confidence, expected] of [[0.85, 'linked'], [0.6, 'pick'], [0.4, 'free']] as const) {
    const { db } = await productsDb(); setKey('ts-key'); const sent: Sent[] = [];
    const r = await resolveTyped(db, 'melk', { fetch: classifierFetch((id) => ({ choice: 'c0', confidence }), sent) });
    expect(r.kind).toBe(expected);
  }
  // 0.80 is the config's act threshold: the boundary comes from bandsFor('listWord'), not from this file
});
```
More cases with values: a remembered link returns `linked` with no `classify` call (`sent` stays empty); a manual link
beats an `ai` answer; the answer `none` at 0.95 is `free`; the request `state` holds only `typed` and per candidate
`name`, `unit`, `lastStore`, `lastBought` (assert the key set); no products at all is `free` and sends nothing; a
`ClassifierRateLimited` falls back to the rule path; `aiCallsPerTask({ listWord: 2, productEquivalence: 1 }, 'en')`
contains "Shopping list 3"; a perf case: `productCandidates` on the perf seed <= 10 ms and one pre-filter statement plus
one history statement.
- [ ] **Step 2: Run** `npx jest src/services/shopping/__tests__/addItem.test.ts src/i18n/__tests__/diagnoseLines.test.ts`. Expected: FAIL.
- [ ] **Step 3: Implement.**
- [ ] **Step 4: Run.** Expected: PASS; full gate.
- [ ] **Step 5: Commit** "Shopping lists: smart adding from own products".

### Task 6: Prices module core (interface, types, registry, config, boundary test)

Lane C. Starts at once (no schema). Everything in Lane C builds on it.

**Files:**
- Create: `src/integrations/prices/types.ts`, `src/integrations/prices/registry.ts`, `src/integrations/prices/index.ts`,
  `src/integrations/prices/providers/index.ts` (the one list of adapters; empty array until Task 7),
  `config/prices.json`, tests `src/integrations/prices/__tests__/{registry,boundary}.test.ts`
- Modify: `docs/stores.md` (create the "Prices" section: the interface, the config, the failure kinds; per-store notes
  arrive with Tasks 7, 9, 10, 11)

**Interfaces:**
- Produces (`types.ts`, provider-neutral; no store name appears in this file):
  ```ts
  export type PriceKind = 'app' | 'file';
  export interface Offer { kind: 'percent' | 'x_for_y' | 'nth_half' | 'n_plus_m' | 'fixed_price' | 'unknown'; percent?: number; x?: number; yCents?: number; n?: number; m?: number; priceCents?: number; validFrom: string | null; validUntil: string | null; text: string }
  export interface Quote { store: string; title: string; sizeNorm: number | null; unit: 'kg' | 'l' | 'pc' | null; priceCents: number; unitPriceCents: number | null; offer?: Offer; kind: PriceKind; sourceId: string; fetchedAt: string; url?: string }
  export interface PriceQuery { text: string; product?: { name: string; unit: 'kg' | 'l' | 'pc' | null; sizeNorm: number | null } }
  export interface PriceDeps { fetch: typeof fetch; now: Date }
  export interface PriceSource { id: string; kind: PriceKind; stores: string[]; search(q: PriceQuery, store: string, deps: PriceDeps): Promise<Quote[]> }
  export class PriceSourceUnavailable extends Error {}       // down, blocked, timeout, 5xx: the source is named as failed
  export class PriceNotLoggedIn extends Error {}             // a store app source without a session: no quotes, not an error
  export class PriceRateLimited extends Error { constructor(public retryAfterMs?: number) { super('rate limited'); } }
  ```
  `registry.ts`: `priceSources(): PriceSource[]` (config order, `enabled !== false`), `sourcesFor(store: string): PriceSource[]`,
  `priceStoreOf(storeName: string): string | null` (maps a store's display name or merchant label to a price store id:
  first the receipt descriptors' `chain.pattern` through `allDescriptors()` from
  `@/integrations/receipts/descriptors`, then `config/prices.json` `chains` entries `{ id, label, pattern }` for
  chains with no receipt adapter such as Plus or Dirk), `priceStoreLabel(id: string): string`. It imports adapters only
  from `./providers`.
  `config/prices.json`:
  ```json
  { "limits": { "maxRequestsPerCheck": 60, "quoteTtlHours": 6, "fileTtlHours": 24 },
    "sources": [{ "id": "checkjebon" }, { "id": "ah" }, { "id": "lidl" }, { "id": "jumbo" }],
    "checkjebon": { "url": "https://raw.githubusercontent.com/supermarkt/checkjebon/main/data/supermarkets.json" },
    "chains": [{ "id": "plus", "label": "Plus", "pattern": "^plus\\b" }, { "id": "dirk", "label": "Dirk", "pattern": "^dirk\\b" }] }
  ```
  (This task ships `"sources": []`; Task 7 adds `checkjebon`, Tasks 9 to 11 the store apps.) Each `sources` id must have an
  adapter or the registry throws at load, as `config/receipts.json` does.
- Boundary test (`boundary.test.ts`), the shape of `receipts/__tests__/boundary.test.ts` with the widened rule: over
  `src/` and `app/`, every file outside any `src/integrations/*/providers/` folder, outside `src/data/demo/`,
  `src/test-utils/`, `__tests__/` must not (a) import `src/integrations/prices/providers/` except
  `prices/registry.ts` and `prices/providers/index.ts`, (b) name a store host (`ah.nl`, `jumbo.com`, `lidl.com`,
  `lidlplus.com`, `plus.nl`, `dirk.nl`, `hoogvliet.com`, `vomar.nl`, `aldi.nl`, `githubusercontent.com/supermarkt`),
  (c) switch on or build a store id literal (`'ah'`, `'lidl'`, `'jumbo'`, `'plus'`, `'dirk'` in a comparison, union, object
  key or `id:` field). Files under `src/integrations/prices/` outside `providers/` are scanned like any other: the types,
  the registry and the orchestrator carry no store names.

- [ ] **Step 1: Write the failing tests**
```ts
// registry.test.ts
import { priceSources, priceStoreOf, sourcesFor } from '../registry';
test('the sources come in config order and a disabled one leaves', () => {
  expect(priceSources().map((s) => s.id)).toEqual(['checkjebon', 'ah', 'lidl', 'jumbo']);
  jest.isolateModules(() => {
    jest.doMock('../../../../config/prices.json', () => ({ ...jest.requireActual('../../../../config/prices.json'), sources: [{ id: 'checkjebon' }, { id: 'ah', enabled: false }] }));
    expect(require('../registry').priceSources().map((s: { id: string }) => s.id)).toEqual(['checkjebon']);
  });
});
test('an unknown source id in the config fails at load', () => {
  jest.isolateModules(() => {
    jest.doMock('../../../../config/prices.json', () => ({ ...jest.requireActual('../../../../config/prices.json'), sources: [{ id: 'nope' }] }));
    expect(() => require('../registry')).toThrow(/no adapter for "nope"/);
  });
});
test('a store name maps to a price store through the receipt descriptors, then the chains in config', () => {
  expect(priceStoreOf('Albert Heijn')).toBe('ah');
  expect(priceStoreOf('PLUS Veghel')).toBe('plus');
  expect(priceStoreOf('Bakkerij Jansen')).toBeNull();
  expect(sourcesFor('ah').map((s) => s.id)).toContain('checkjebon'); // file covers chains an app does not
});
```
In this task the config ships `"sources": []` and `providers/index.ts` exports an empty list, so the first two registry tests above are
added in Task 7 (when the first adapter exists); the `priceStoreOf` test stays here.
`boundary.test.ts`: the scanning test above, plus two fixture assertions run against in-memory strings (a snippet naming
`https://www.ah.nl/zoeken` in a feature file is flagged; the same snippet under a `providers/` path is not).

- [ ] **Step 2: Run** `npx jest src/integrations/prices`. Expected: FAIL.
- [ ] **Step 3: Implement.** Config ships `"sources": []` in this task.
- [ ] **Step 4: Run.** Expected: PASS; full gate (the receipts boundary test stays green).
- [ ] **Step 5: Commit** "Prices: interface, registry, config, boundary test".

### Task 7: Checkjebon provider (the public daily file)

Lane C. Needs Task 6. Runs in parallel with Tasks 9, 10, 11.

**Files:**
- Create: `src/integrations/prices/providers/checkjebon/{index.ts,parse.ts,file.ts}`,
  `tests/fixtures/prices/checkjebon/supermarkets.slice.json` (a real slice, recorded live), tests
  `src/integrations/prices/providers/checkjebon/__tests__/checkjebon.test.ts`
- Modify: `src/integrations/prices/providers/index.ts` (add the adapter), `config/prices.json` (`"sources"` gets
  `{ "id": "checkjebon" }`), `package.json` (`npx expo install expo-network`), `docs/stores.md` ("Prices" -> Checkjebon:
  URL, shape, size, update cadence, failure notes)

**Interfaces:**
- Consumes: Task 6 types; `expo-file-system` (document directory), `expo-network` (`getNetworkStateAsync`).
- Produces: `createCheckjebonSource(deps?: { fs: FileStore; network: () => Promise<{ wifi: boolean }>; fetch: typeof fetch }): PriceSource`
  and `export const source`. `FileStore` is a two-method interface (`read(): Promise<string | null>`, `write(text,
  fetchedAt)`) with an `expo-file-system` implementation in `file.ts`. `stores` is the set of store ids the file's
  supermarkets map to (`priceStoreOf(name)`, built from the file's chain names at first parse, no literals).
  Behaviour:
  - the file lives in the document directory with its fetch time; it is refreshed when older than
    `limits.fileTtlHours` (24 h) and only on Wi-Fi; off Wi-Fi the cached file is used however old, with its own
    `fetchedAt` (the quote shows the file's date);
  - parsing runs off the render path: the whole file is parsed once per process into a per-chain token index (a Map of
    normalised word to product rows); `search` is an index lookup plus size parsing, not a scan of all products;
  - `search` returns `Quote`s with `kind: 'file'`, `sourceId: 'checkjebon'`, size and unit parsed from the file's size
    text ("1 l", "500 g", "6 stuks") into `sizeNorm` and `unit`, `unitPriceCents` derived;
  - a download failure with no cached file throws `PriceSourceUnavailable`; a malformed file (no array) throws it too and
    keeps the previous good file.

- [ ] **Step 1: Record the fixture live** (public, no owner needed):
  `curl -sS https://raw.githubusercontent.com/supermarkt/checkjebon/main/data/supermarkets.json -o %TEMP%/sm.json`, then
  keep, per chain, the first 20 products plus 5 whose names contain "melk" and "kaas" into
  `tests/fixtures/prices/checkjebon/supermarkets.slice.json` (a small script in the scratchpad; the fixture is the real
  shape, ~30 KB). Write the shape found (field names, size text forms) into the `docs/stores.md` Prices section. The
  plan's field-name assumptions (`n`, `c`, `d`, `p`, `s`, `l`) are checked here; the parser follows what is recorded.
- [ ] **Step 2: Write the failing tests**
```ts
test('searching the slice for halfvolle melk at the AH chain returns file quotes with size, unit and the file date', async () => {
  const s = createCheckjebonSource(fakes({ file: SLICE, fetchedAt: '2026-10-04T05:00:00Z', wifi: true }));
  const q = await s.search({ text: 'halfvolle melk' }, 'ah', deps);
  expect(q[0]).toMatchObject({ kind: 'file', sourceId: 'checkjebon', unit: 'l', fetchedAt: '2026-10-04T05:00:00Z' });
  expect(q[0].priceCents).toBeGreaterThan(0);
});
test('Review Focus 4 (file part): not refreshed under 24 h; not downloaded off Wi-Fi even when stale', async () => {
  const f = fakes({ file: SLICE, fetchedAt: '2026-10-04T05:00:00Z', wifi: true });
  await createCheckjebonSource(f).search({ text: 'melk' }, 'ah', { fetch: f.fetch, now: new Date('2026-10-04T20:00:00Z') });
  expect(f.fetch).not.toHaveBeenCalled();
  const off = fakes({ file: SLICE, fetchedAt: '2026-09-01T05:00:00Z', wifi: false });
  const q = await createCheckjebonSource(off).search({ text: 'melk' }, 'ah', { fetch: off.fetch, now: new Date('2026-10-04T20:00:00Z') });
  expect(off.fetch).not.toHaveBeenCalled();
  expect(q.length).toBeGreaterThan(0); // the old file still answers, dated 1 Sep
});
```
`fakes()` builds the in-memory `FileStore`, a `network` stub and a `fetch` jest mock. More cases: stale on Wi-Fi ->
one download, then the new date; a malformed download keeps the old file and throws `PriceSourceUnavailable` only when
no file exists; a second `search` in the same process does not re-parse (spy on the parse function); a product with no
size text gives `sizeNorm: null`; `searchmillis`: a search over the full recorded slice replicated 100 times
(~3 000 products) stays under 5 ms.
- [ ] **Step 3: Run** `npx jest src/integrations/prices/providers/checkjebon`. Expected: FAIL.
- [ ] **Step 4: Implement.**
- [ ] **Step 5: Run.** Expected: PASS; full gate (the prices boundary test stays green: the file URL sits under `providers/`).
- [ ] **Step 6: Live check (no owner needed):** `npx tsx -e` a one-off script in the scratchpad that runs the adapter
  with real `fetch` once and prints the number of quotes for "melk" at AH; paste the output in the task's report.
- [ ] **Step 7: Commit** "Prices: Checkjebon daily file".

### Task 8: Price-check orchestrator and quote cache

Lane C. Needs Tasks 1 and 6 (fake sources only; no real adapter needed).

**Files:**
- Create: `src/services/shopping/priceCheck.ts`, tests `src/services/shopping/__tests__/priceCheck.test.ts`,
  `src/integrations/prices/testing.ts` (a `fakeSource(...)` builder for tests, never imported by app code)

**Interfaces:**
- Consumes: Task 1 repo (`listItems`, `getList`, `cachedQuotes`, `saveQuotes`), Task 6 registry (`sourcesFor`,
  `priceStoreOf`, `priceStoreLabel`) and limits from `config/prices.json`, `staples()` ranking inputs
  (`listStapleLines`, `src/data/repos/products.ts:89`) for "most bought first", `nameNorm`.
- Produces:
  ```ts
  export type CheckProgress = { store: string; state: 'busy' | 'ok' | 'failed' }[];
  export interface PriceCheckResult { quotes: Map<number /* itemId */, Quote[]>; failed: { store: string; sourceId: string }[]; skipped: number; requests: number }
  export async function runPriceCheck(db: Db, listId: number, deps: { fetch: typeof fetch; now: Date; sources?: PriceSource[]; onProgress?: (p: CheckProgress) => void }): Promise<PriceCheckResult>;
  ```
  Rules:
  - the stores come from the list's `stores`, mapped to price store ids with `priceStoreOf`; a store with no price source
    is listed as failed with `sourceId: ''` ("no prices for this store") and not counted;
  - one store at a time, in list order; for each store, items ordered by purchase count (descending, then `sort`);
  - per (item, store, source): a cached quote newer than `quoteTtlHours` (6 h) is used with no request; otherwise one
    request; results are saved with `saveQuotes`;
  - the request budget is `maxRequestsPerCheck` (60) across the whole check; once spent, the remaining (item, store,
    source) pairs are counted in `skipped` and no further request is made;
  - a source that throws `PriceSourceUnavailable` or `PriceRateLimited` is named in `failed` once for that store; its
    remaining items for that store are not asked again; the other sources still run; `PriceNotLoggedIn` is silent (no
    quotes, not failed);
  - the query text is the item's text (or the linked product's display name); nothing else about the owner leaves;
  - it runs off the render path (the caller starts it from a mutation and shows `onProgress`); it never throws for a
    source failure.

- [ ] **Step 1: Write the failing tests**
```ts
test('Review Focus 4: 30 items x 4 stores stops at 60 requests, most bought first, the rest skipped', async () => {
  const { db, listId, itemIdsByBuys } = await listWith({ items: 30, stores: ['ah', 'lidl', 'jumbo', 'plus'] }); // item i bought (30 - i) times
  const calls: string[] = [];
  const src = (store: string) => fakeSource({ id: `s-${store}`, kind: 'app', stores: [store], search: async (q) => { calls.push(`${store}:${q.text}`); return [quote(store, q.text)]; } });
  const r = await runPriceCheck(db, listId, { fetch, now: NOW, sources: ['ah', 'lidl', 'jumbo', 'plus'].map(src) });
  expect(r.requests).toBe(60);
  expect(r.skipped).toBe(60); // 30 x 4 = 120 pairs, 60 asked
  expect(calls.slice(0, 3).map((c) => c.split(':')[1])).toEqual(itemIdsByBuys.slice(0, 3).map((i) => `item ${i}`)); // most bought first
  expect(calls.filter((c) => c.startsWith('plus:'))).toHaveLength(0); // the budget ran out before the 4th store: honest, not silent
});
test('a failing source is named and the others still count; a cached quote makes no request', async () => { /* values below */ });
```
Further cases: a source throwing `PriceSourceUnavailable` -> `failed: [{ store: 'jumbo', sourceId: 'jumbo' }]` and the
AH and Lidl quotes are returned; a quote saved 5 h ago is used (no call), one saved 7 h ago is re-fetched; progress
callbacks arrive in store order `busy` then `ok`/`failed`; `PriceNotLoggedIn` yields no quotes and no `failed`; a store
with no source is reported failed with an empty `sourceId`; the request text contains only the item words (assert
`calls` against the item texts, no other field).
- [ ] **Step 2: Run** `npx jest src/services/shopping/__tests__/priceCheck.test.ts`. Expected: FAIL.
- [ ] **Step 3: Implement.**
- [ ] **Step 4: Run.** Expected: PASS; full gate.
- [ ] **Step 5: Commit** "Shopping lists: the price-check orchestrator and quote cache".

### Task 9: Albert Heijn price adapter (search and Bonus)

Lane C. Needs Tasks 6 and 8's types only (Task 6). Disjoint from Tasks 10 and 11.

**Files:**
- Create: `src/integrations/prices/providers/ah/{index.ts,search.ts,offers.ts}`, `tests/fixtures/prices/ah/{search.json,bonus.json}`
  (made-up in the documented shape until Task 18 records real ones), tests `.../ah/__tests__/ah.test.ts`
- Modify: `src/integrations/prices/providers/index.ts`, `config/prices.json` (`{ "id": "ah" }`), `docs/stores.md` (AH row:
  operations, upstream lead `python-appie`, "unverified until recorded")

**Interfaces:**
- Consumes: Task 6 types and errors; the receipt adapter's login by import from `../../../receipts/providers/ah/`:
  `AH_HEADERS`, `refreshTokens` (`client.ts`) and the token keeper (`createTokenKeeper`, `receipts/storeAuth.ts:41`,
  `sourceId: 'ah'`, the same SecureStore keys so the one login serves both). New calls are new GraphQL operations on
  the host `client.ts` already uses (`api.ah.nl/graphql`), written in `search.ts`; the receipt client is not edited.
- Produces: `createAhPriceSource(deps?: { fetch; keeper? }): PriceSource` with `id: 'ah'`, `kind: 'app'`, `stores: ['ah']`
  and `export const source`. Maps product search results to `Quote` (size text to `sizeNorm`/`unit`, price in cents) and
  the Bonus / personal offer fields to `Offer` (`offers.ts`: structured fields first; the offer text is always set;
  validity dates from the response). No session: throws `PriceNotLoggedIn`. 401 after a refresh: `PriceNotLoggedIn`.
  429: `PriceRateLimited`. 5xx or network: `PriceSourceUnavailable`.

- [ ] **Step 1: Write the failing tests** (fake `fetch` returning the fixtures)
  - the search fixture maps to quotes with size, unit and price (`1,19` -> 119); unit price derived;
  - a Bonus fixture row maps to an `Offer`: "1+1 gratis" -> `n_plus_m {n:1,m:1}`, "2e halve prijs" -> `nth_half`,
    "2 voor € 3" -> `x_for_y {x:2,yCents:300}`, "25% korting" -> `percent 25`, "nu € 1,99" -> `fixed_price 199`, an
    unreadable text -> `unknown`; `validFrom`/`validUntil` carried;
  - no stored token -> `PriceNotLoggedIn`; 401 -> one refresh, then `PriceNotLoggedIn`; 429 with retry-after ->
    `PriceRateLimited(ms)`; 503 -> `PriceSourceUnavailable`;
  - the request body contains the query words and nothing else (assert the serialised variables);
  - the adapter file imports from `receipts/providers/ah` and never from `receipts/registry` (a one-line static check
    through the prices boundary test, extended in this task with: price adapters import receipt providers only via
    `../../../receipts/providers/<own id>/`).
- [ ] **Step 2: Run** `npx jest src/integrations/prices/providers/ah`. Expected: FAIL.
- [ ] **Step 3: Implement.**
- [ ] **Step 4: Run.** Expected: PASS; full gate.
- [ ] **Step 5: Commit** "Prices: Albert Heijn search and Bonus".

### Task 10: Lidl Plus price adapter (offers and coupons)

Lane C. Needs Task 6. Disjoint from Tasks 9 and 11.

**Files:**
- Create: `src/integrations/prices/providers/lidl/{index.ts,offers.ts}`, `tests/fixtures/prices/lidl/offers.json` (made-up in the
  documented shape until Task 18), tests `.../lidl/__tests__/lidl.test.ts`
- Modify: `src/integrations/prices/providers/index.ts`, `config/prices.json` (`{ "id": "lidl" }`), `docs/stores.md` (Lidl row:
  upstream lead `Andre0512/lidl-plus`, "unverified until recorded")

**Interfaces:**
- Consumes: Task 6; from `../../../receipts/providers/lidl/`: `lidlConfig`, `refreshTokens` (`client.ts`) and the token keeper
  with `sourceId: 'lidl'`. The offers and coupons calls are new (the receipt client has auth and tickets only).
- Produces: `createLidlPriceSource(deps?): PriceSource`, `id: 'lidl'`, `kind: 'app'`, `stores: ['lidl']`. It returns a quote
  only for products on this week's offers or in the owner's coupons whose title matches the query (token overlap on the
  normalised title); a product not on offer returns no quote (the Checkjebon file supplies the regular Lidl price). Not
  logged in: `PriceNotLoggedIn`. Errors as Task 9.

- [ ] **Step 1: Write the failing tests**
  - an offers fixture row whose title contains "melk" returns one quote with an `Offer` and `validUntil`; a query with no
    token overlap returns `[]` without error;
  - a coupon row maps to an `Offer` (`kind` from its text, `text` set);
  - no token -> `PriceNotLoggedIn`; 401 -> refresh then `PriceNotLoggedIn`; 429 -> `PriceRateLimited`; 5xx ->
    `PriceSourceUnavailable`;
  - one offers download serves many searches within a check (the second `search` makes no request: the adapter keeps
    the week's offers in memory for the process, keyed by day).
- [ ] **Step 2: Run** `npx jest src/integrations/prices/providers/lidl`. Expected: FAIL.
- [ ] **Step 3: Implement.**
- [ ] **Step 4: Run.** Expected: PASS; full gate.
- [ ] **Step 5: Commit** "Prices: Lidl Plus offers and coupons".

### Task 11: Jumbo price adapter (through the jumbo.com bridge)

Lane C. Needs Task 6. Disjoint from Tasks 9 and 10.

**Files:**
- Create: `src/integrations/prices/providers/jumbo/{index.ts,queries.ts}`, `tests/fixtures/prices/jumbo/{search.json,promotions.json}`
  (made-up until Task 18), tests `.../jumbo/__tests__/jumbo.test.ts`
- Modify: `src/integrations/prices/providers/index.ts`, `config/prices.json` (`{ "id": "jumbo" }`), `config/jumbo.json`
  (new persisted-query hashes for search and promotions, recorded in Task 18; placeholders are not allowed: until then
  the adapter reads them with `hash ?? throw PriceSourceUnavailable('query not recorded')`), `docs/stores.md` (Jumbo row)

**Interfaces:**
- Consumes: Task 6; `jumboBridge.get` and `BridgeUnavailable` from `../../../receipts/providers/jumbo/bridge`. The bridge needs its
  hidden WebView mounted (`providers/jumbo/Host.tsx`); without it the call throws `BridgeUnavailable`. In jest the
  bridge is always faked.
- Produces: `createJumboPriceSource(deps?: { bridge: { get(path: string, headers: Record<string, string>): Promise<{ status: number; body: string }> } }): PriceSource`,
  `id: 'jumbo'`, `kind: 'app'`, `stores: ['jumbo']`. `BridgeUnavailable` -> `PriceSourceUnavailable` ("open the Jumbo
  sign-in once"); HTTP 401/403 through the bridge -> `PriceNotLoggedIn`.
  The bridge's WebView is mounted in the app root on native only (the Jumbo web-source plan), so with the app in the background
  or on web the call throws `BridgeUnavailable`: the orchestrator treats it like any other source failure (named, the rest still
  count). The request carries the client headers from `config/jumbo.json` (client name and version), as the receipt source does.

- [ ] **Step 1: Write the failing tests** (fake bridge)
  - the search fixture maps to quotes; promotions map to `Offer`s as in Task 9;
  - `BridgeUnavailable` -> `PriceSourceUnavailable`; bridge 401 -> `PriceNotLoggedIn`; 429 -> `PriceRateLimited`;
  - the bridge path carries the query words and the recorded persisted-query hash only, and the headers are the config's client headers;
  - a missing hash in `config/jumbo.json` throws `PriceSourceUnavailable` (no half call).
- [ ] **Step 2: Run** `npx jest src/integrations/prices/providers/jumbo`. Expected: FAIL.
- [ ] **Step 3: Implement.**
- [ ] **Step 4: Run.** Expected: PASS; full gate.
- [ ] **Step 5: Commit** "Prices: Jumbo search and promotions".

### Task 12: Offers and per-item price (pure)

Lane B. No schema, no UI; starts now. Needs only the `Quote` / `Offer` types: if Task 6 has not merged, this task adds
`src/integrations/prices/types.ts` itself with the exact content in Task 6 and Task 6 rebases onto it (same file,
same text).

**Files:**
- Create: `src/engine/offers.ts`, `src/engine/__tests__/offers.test.ts`

**Interfaces:**
- Produces:
  ```ts
  export function parseOffer(text: string, validFrom: string | null, validUntil: string | null): Offer; // 'unknown' when not parsed; Dutch store text: "25% korting", "2 voor € 3", "2e halve prijs", "1+1 gratis", "nu € 1,99"
  export interface PricedItem { cents: number; offerApplied: boolean; offerIgnored?: 'expired' | 'qty' | 'unknown' }
  export function priceFor(q: Quote, qty: number, shoppingDay: string): PricedItem; // cents for the whole quantity; weighted: qty x price per kg when q.unit === 'kg' and the item unit is kg
  ```
  Rules: percent offers round to whole cents (half up) on the line total; `x_for_y` applies per full group of `x` and
  charges the rest at the normal price; `nth_half` gives 50% on every second unit; `n_plus_m` ("1+1") needs
  `qty >= n + m` per group; `fixed_price` replaces the unit price; an offer with `validUntil < shoppingDay` or
  `validFrom > shoppingDay` is ignored (`'expired'`); an unknown kind is not applied (`'unknown'`) and the text stays for
  display; a quantity below the offer's need is `'qty'`. `offers.ts` imports only types and `@/lib/dateMath`.

- [ ] **Step 1: Write the failing tests** (concrete numbers)
```ts
const q = (priceCents: number, offer?: Offer, unit: Quote['unit'] = 'pc'): Quote => ({ store: 'x', title: 't', sizeNorm: 1, unit, priceCents, unitPriceCents: priceCents, kind: 'app', sourceId: 'x', fetchedAt: '2026-10-01T00:00:00Z', offer });
test('Review Focus 3: 1+1 free at qty 1 gives no saving; at qty 2 it halves the pair', () => {
  const o = parseOffer('1+1 gratis', '2026-09-28', '2026-10-04');
  expect(priceFor(q(200, o), 1, '2026-10-03')).toEqual({ cents: 200, offerApplied: false, offerIgnored: 'qty' });
  expect(priceFor(q(200, o), 2, '2026-10-03')).toEqual({ cents: 200, offerApplied: true });
  expect(priceFor(q(200, o), 3, '2026-10-03')).toEqual({ cents: 400, offerApplied: true }); // one pair free, one full price
});
test('an offer that ended the day before the shopping day is ignored', () => {
  const o = parseOffer('25% korting', '2026-09-28', '2026-10-02'); // Friday
  expect(priceFor(q(200, o), 1, '2026-10-03')).toEqual({ cents: 200, offerApplied: false, offerIgnored: 'expired' }); // Saturday
});
test('percent offers round to whole cents; groups; second half', () => {
  expect(priceFor(q(199, parseOffer('25% korting', null, null)), 1, '2026-10-03').cents).toBe(149); // 149.25 -> 149
  expect(priceFor(q(333, parseOffer('25% korting', null, null)), 3, '2026-10-03').cents).toBe(749); // 999 * .75 = 749.25
  expect(priceFor(q(200, parseOffer('2 voor € 3', null, null)), 2, '2026-10-03').cents).toBe(300);
  expect(priceFor(q(200, parseOffer('2 voor € 3', null, null)), 1, '2026-10-03').cents).toBe(200);
  expect(priceFor(q(200, parseOffer('2e halve prijs', null, null)), 2, '2026-10-03').cents).toBe(300);
});
test('a weighted item is priced by weight, and an unparsable offer is shown but not counted', () => {
  expect(priceFor(q(1000, undefined, 'kg'), 0.5, '2026-10-03').cents).toBe(500);
  const u = parseOffer('Extra voordelig!', null, null);
  expect(u.kind).toBe('unknown');
  expect(priceFor(q(200, u), 1, '2026-10-03')).toEqual({ cents: 200, offerApplied: false, offerIgnored: 'unknown' });
});
```
- [ ] **Step 2: Run** `npx jest src/engine/__tests__/offers.test.ts`. Expected: FAIL.
- [ ] **Step 3: Implement.**
- [ ] **Step 4: Run.** Expected: PASS; `npx jest src/engine/__tests__/boundary.test.ts` stays green; full gate.
- [ ] **Step 5: Commit** "Price engine: offers and per-item prices".

### Task 13: Cross-check and the three plans (pure)

Lane B. Needs Task 12's `priceFor` (same lane, same agent, serial).

**Files:**
- Create: `src/engine/crossCheck.ts`, `src/engine/plans.ts`, tests `src/engine/__tests__/{crossCheck,plans}.test.ts`

**Interfaces:**
- Produces:
  ```ts
  export type CheckState = 'confirmed' | 'differs' | 'single';
  export function crossCheck(quotes: Quote[]): { chosen: Quote; state: CheckState } | null; // null for []; two or more sources within 1 cent -> confirmed; else the freshest store source wins: app before file; ties by fetchedAt
  export type PlanKind = 'per_item' | 'one_store' | 'two_stores';
  export interface PlanItem { itemId: number; perStore: ReadonlyMap<string, number /* cents for the whole quantity, offers applied */> }
  export interface Plan { totalCents: number; priced: number; unpriced: number; savingCents: number | null; byStore: Record<string, number[] /* itemIds */>; notHere: number[] /* priced elsewhere, not by this plan's stores */ }
  export function plans(items: PlanItem[], usualStore: string | null): Record<PlanKind, Plan>;
  ```
  Rules:
  - `unpriced` counts the items no store prices; they are excluded from every plan equally and listed as "no price".
  - `per_item`: each priced item at its cheapest store; `notHere` is empty.
  - `one_store`: only stores that price every item some store prices are candidates; if none does, the stores with the
    most items priced. Lowest total wins; ties by the store that prices more items, then by store id. Items that store
    lacks go in `notHere`.
  - `two_stores`: the same rule over every pair of the list's stores (each item at the cheaper of the pair).
  - `savingCents` = baseline minus the plan's total over the items the plan buys; the baseline prices each of those items
    at the usual store, or at its cheapest quote anywhere when the usual store lacks it (so the saving is never inflated);
    `null` when `usualStore` is null.

- [ ] **Step 1: Write the failing tests**
```ts
const quote = (kind: 'app' | 'file', priceCents: number, fetchedAt: string): Quote => ({ store: 'ah', title: 'm', sizeNorm: 1, unit: 'l', priceCents, unitPriceCents: priceCents, kind, sourceId: kind, fetchedAt });
test('Review Focus 3: the app price wins over the day-old file and the item is flagged as differing', () => {
  const r = crossCheck([quote('file', 139, '2026-10-03T05:00:00Z'), quote('app', 119, '2026-10-04T08:00:00Z')])!;
  expect(r.chosen.priceCents).toBe(119); expect(r.state).toBe('differs');
});
test('within one cent from two sources is confirmed; one source is single; none is null', () => {
  expect(crossCheck([quote('app', 119, 'a'), quote('file', 120, 'b')])!.state).toBe('confirmed');
  expect(crossCheck([quote('app', 119, 'a')])!.state).toBe('single');
  expect(crossCheck([])).toBeNull();
});
const m = (o: Record<string, number>) => new Map(Object.entries(o));
const items = [
  { itemId: 1, perStore: m({ ah: 119, lidl: 99, jumbo: 129 }) },
  { itemId: 2, perStore: m({ ah: 300, lidl: 350 }) },
  { itemId: 3, perStore: m({ ah: 90, jumbo: 80 }) },
  { itemId: 4, perStore: m({}) },
];
test('plans: per item, one store, best pair, saving against the usual store, unpriced excluded equally', () => {
  const p = plans(items, 'ah');
  expect(p.per_item).toMatchObject({ totalCents: 479, priced: 3, unpriced: 1, savingCents: 30, notHere: [] }); // 99 + 300 + 80; baseline at ah 119 + 300 + 90 = 509
  expect(p.per_item.byStore).toEqual({ lidl: [1], ah: [2], jumbo: [3] });
  expect(p.one_store).toMatchObject({ totalCents: 509, priced: 3, unpriced: 1, savingCents: 0, notHere: [] }); // only ah prices items 1, 2 and 3
  expect(p.one_store.byStore).toEqual({ ah: [1, 2, 3] });
  expect(p.two_stores).toMatchObject({ totalCents: 489, savingCents: 20, notHere: [] }); // lidl for 1 (99), ah for 2 and 3 (300 + 90); ah+jumbo is 499
  expect(p.two_stores.byStore).toEqual({ lidl: [1], ah: [2, 3] });
});
test('ties go to the store that prices more items, then to the store id; no usual store means no saving', () => {
  const tie = [{ itemId: 1, perStore: m({ lidl: 100, ah: 100 }) }];
  expect(plans(tie, null).one_store.byStore).toEqual({ ah: [1] });
  expect(plans(tie, null).one_store.savingCents).toBeNull();
});
test('when no store prices everything, the stores with the most items win and the rest are notHere; nothing priced is all zeros', () => {
  const split = [{ itemId: 1, perStore: m({ ah: 100 }) }, { itemId: 2, perStore: m({ lidl: 200 }) }];
  expect(plans(split, 'ah').one_store.notHere).toHaveLength(1);
  expect(plans([{ itemId: 9, perStore: m({}) }], 'ah').per_item).toMatchObject({ totalCents: 0, priced: 0, unpriced: 1 });
});
```
A list with a single store gives `two_stores` equal to `one_store` (add that case).
- [ ] **Step 2: Run** `npx jest src/engine/__tests__/crossCheck.test.ts src/engine/__tests__/plans.test.ts`. Expected: FAIL.
- [ ] **Step 3: Implement.**
- [ ] **Step 4: Run.** Expected: PASS; engine boundary test green; full gate.
- [ ] **Step 5: Commit** "Price engine: cross-check and the three plans".

### Task 14: Product equivalence through the classifier

Lane D. Needs Task 5 (questions file) and Task 6 (types).

**Files:**
- Create: `src/services/shopping/equivalence.ts`, tests `src/services/shopping/__tests__/equivalence.test.ts`
- Modify: `src/services/shopping/shoppingQuestions.ts` (`equivalenceQuestion`, `MAX_EQUIVALENCE_PAIRS`)

**Interfaces:**
- Consumes: `classify`, `band`, `buildBatch`, `classifierLimits`, `classifierReady`, `YesNoQuestion`; `engineFor`;
  `nameNorm`; `Quote` (Task 6).
- Produces:
  ```ts
  export const MAX_EQUIVALENCE_PAIRS = 120; // pairs per check; the rest fall back to the rule
  export function equivalenceQuestion(id: string): YesNoQuestion; // "Is `<id>.found` the same kind of product as `<id>.wanted`, in a comparable size?" yes/no sides with examples (1 l vs 1.5 l is not comparable; store brand vs A-brand of the same kind is)
  export interface Wanted { name: string; unit: 'kg' | 'l' | 'pc' | null; sizeNorm: number | null }
  export type Judged = { quote: Quote; verdict: 'use' | 'alternative' | 'drop'; yes: number | null };
  export async function judgeEquivalence(db: Db, wanted: Map<number, Wanted>, found: Map<number, Quote[]>, deps?: { fetch?: typeof fetch }): Promise<Map<number, Judged[]>>;
  ```
  Flow: pairs `(wanted, found)` whose exact normalised name and size already match are `use` with no question. Other
  pairs (up to `MAX_EQUIVALENCE_PAIRS`) become one `YesNoQuestion` each, state per pair
  `{ wanted: { name, unit, size }, found: { title, unit, size } }` (names and sizes only), batched with `buildBatch` under
  `classifierLimits().maxStateTokens` into as many `classify()` requests as the batch needs (`task:
  'productEquivalence'`); `band('productEquivalence', yes)`: `act` -> `use`, `ask` -> `alternative`, else `drop`. No
  classifier (`!classifierReady(db)` or `engineFor(...) === 'rules'`), or a `ClassifierError`, or pairs beyond the cap:
  only exact normalised name plus same size count (`use`); everything else is `drop`. An `alternative` is shown, never
  counted in the plans (Task 17 filters on `verdict === 'use'`).

- [ ] **Step 1: Write the failing tests** (`classifierFetch`)
```ts
test('bands at 0.49 / 0.50 / 0.79 / 0.80 use the config thresholds, not literals', async () => {
  for (const [yes, verdict] of [[0.49, 'drop'], [0.5, 'alternative'], [0.79, 'alternative'], [0.8, 'use']] as const) {
    const sent: Sent[] = [];
    const r = await judgeEquivalence(db, wanted1, found1, { fetch: classifierFetch(() => ({ yes }), sent) });
    expect(r.get(1)![0].verdict).toBe(verdict);
  }
});
test('the request holds names and sizes only, one question per differing pair, exact matches ask nothing', async () => {
  const sent: Sent[] = [];
  await judgeEquivalence(db, wanted2, found2, { fetch: classifierFetch(() => ({ yes: 0.9 }), sent) });
  expect(Object.keys(sent[0].questions)).toHaveLength(1); // the exact-match pair was not asked
  expect(JSON.stringify(sent[0].state)).not.toMatch(/storeKey|priceCents|url/);
});
```
Further cases: a fixture answer "1 l vs 1.5 l" -> `drop` at yes 0.1; no key -> exact name and size only, nothing sent;
more than 120 pairs -> the surplus falls back to the rule; a batch over `maxStateTokens` is split into two
`classify()` calls (assert `sent.length === 2`); `ClassifierRateLimited` -> rule fallback, no throw.
- [ ] **Step 2: Run** `npx jest src/services/shopping/__tests__/equivalence.test.ts`. Expected: FAIL.
- [ ] **Step 3: Implement.**
- [ ] **Step 4: Run.** Expected: PASS; full gate.
- [ ] **Step 5: Commit** "Shopping lists: product equivalence".

### Task 15: The Shopping list overview screen

Lane E. Needs Tasks 1, 2, 4 and **the design lane's frames `lists` and `lists-empty`** (consumes them; stops and reports if
absent).

**Files:**
- Create: `app/(tabs)/lists/_layout.tsx`, `app/(tabs)/lists/index.tsx`, `src/screens/Lists.tsx`, `src/hooks/useLists.ts`,
  tests `src/screens/__tests__/Lists.test.tsx`, `src/hooks/__tests__/useLists.test.ts`
- Modify: `src/navigation/features.ts` (the `lists` entry loses `planned: true`), `src/components/TabBar.tsx`
  (`HIDDEN_ROUTES.lists = 'index'`, one entry for the nested stack, like `stores`), `app/(tabs)/_layout.tsx` (register the
  `lists` stack as `stores` is), `src/hooks/__tests__/hooks.perf.test.ts` (add `useLists`), `src/data/demo` wiring only if
  `useLists` needs a demo branch (demo data comes from the Task 1 fixture through the real queries)

**Interfaces:**
- Consumes: `openLists`, `closedLists`, `createList`, `listItems`-counts (add `listProgress(db, ids)`: one grouped
  statement returning `{ listId, total, done, plannedCents }`, in `repos/shopping.ts` with a test), `periodFor`, `qk.lists`,
  `invalidate(client, 'listEdit')`, `listStores` for the default stores of a new list.
- Produces: `useLists(): { current: ListCard[]; history: ListCard[]; hasMore: boolean; loadMore(): void; create(rhythm): Promise<number> }`
  where `ListCard = { id; name; rhythm; done; total; plannedCents: number | null; endsOn }`; history pages by the keyset
  cursor (`DONE_PAGE`-style constant `HISTORY_PAGE = 20`) and the screen is a virtualised `SectionList`. The default stores
  of a new list are the owner's top stores of the last 3 months: `listStores(db, { cycle: { start: monthsAgo3, end:
  today }, sort: 'spend', query: '', today })`, first three keys.
- Screen follows the `lists` frame: current day/week/month lists with progress ("7 of 12") and "planned € ...", a History
  section, a **New list** button; `lists-empty`: one line and the same button. The drawer shows **Shopping list** under the
  **Shopping** group (`features.ts`, `GROUP_LABEL`).

- [ ] **Step 1: Write the failing tests**
  - the demo renders the current lists in rhythm order (day, week, month) with progress and planned amounts, and the
    history section below;
  - **New list** creates a week list for the current period with the owner's top stores and routes to `/lists/<id>`;
  - the empty state (`lists-empty`);
  - the drawer lists **Shopping list** under **Shopping** and the row is no longer planned (`features.ts` test);
  - AR: amounts isolated, RTL; dark mode uses tokens (the screen test pattern of `Stores.test.tsx`);
  - `useLists` key is `[qk.lists, ...]` and the hooks key test passes; `hooks.perf.test.ts`: `useLists` on the perf seed <=
    10 ms and <= 15 statements; `listProgress` is one statement.
- [ ] **Step 2: Run** `npx jest src/screens/__tests__/Lists.test.tsx src/hooks/__tests__/useLists.test.ts src/navigation`. Expected: FAIL.
- [ ] **Step 3: Implement** with existing components (`ScreenHeader`, `SectionHeader`, `ListRow`, `EmptyState`, the
  `Todo.tsx` `SectionList` pattern).
- [ ] **Step 4: Run** the same plus `npx jest src/hooks/__tests__/hooks.perf.test.ts src/screens/__tests__/lists.perf.test.tsx`.
  Expected: PASS; full gate; `npm run visual:static` then the Playwright run for the `lists` and `lists-empty` entries
  (report differences against the design lane's frames; do not edit the prototype).
- [ ] **Step 5: Commit** "Shopping list: the overview screen".

### Task 16: List detail (add, tick, suggestions, finish, reuse) and its sheets

Lane E. Needs Tasks 5 and 15 and **the design lane's frames `list-detail` and `list-detail-shopped`, and sheets
`sh-pick-product` and `sh-list-settings`**.

**Files:**
- Create: `app/(tabs)/lists/[id].tsx`, `src/screens/ListDetail.tsx`, `src/hooks/useListDetail.ts`,
  `src/components/sheets/{PickProduct,ListSettings}.tsx`, tests `src/screens/__tests__/ListDetail.test.tsx`,
  `src/components/sheets/__tests__/ListSheets.test.tsx`, `src/hooks/__tests__/useListDetail.test.ts`
- Modify: `src/state/overlay.ts` (`SheetId` + `'pick-product'`, `'list-settings'`; `SHEET_IDS`),
  `src/components/sheets/index.ts` (`SHEETS`, lazy `require`), `src/hooks/__tests__/hooks.perf.test.ts`,
  `tools/design-sync/capture.mjs` line 26 and `tools/design-sync/tests/routes.json` only if the design lane has not already
  listed these sheets (it normally has; check, do not duplicate)

**Interfaces:**
- Consumes: Tasks 1, 2, 5 (`resolveTyped`, `setWordLink`, `suggestionsFor`, `skipSuggestion`, `finishList`, `reuseList`,
  `updateItem`, `addItem`, `removeItem`, `updateList`); `useActionToast`; `itemName`; the `Wish.tsx` / `Todo.tsx` row and add
  patterns.
- Produces: `useListDetail(id)` returns `{ list, items: ItemView[], suggestions, done, total, plannedCents, paidCents,
  mode: 'open' | 'closed' }` and the mutations `add(text)`, `toggle(itemId)`, `remove(itemId)`, `acceptSuggestion(productId)`,
  `skipSuggestion(productId)`, `finish()`, `reuse()`, `setStores(keys)`, `setRhythm(r)`, `setShoppingDay(day)`,
  `setAlways(itemId, on)`, `choose(itemId, productId)` (the pick sheet's choice: remembered as a `manual` word link).
  Items render with `itemName(...)` so an English or Arabic owner sees their language. The list is virtualised.
  Screen: add field with live suggestions and **Suggested** chips; items with checkboxes; **Done**; on closed lists **Use
  again** and "paid € 43,10 · planned € 45,60". Sheets: `sh-pick-product` (top 3 candidates plus "my own words"),
  `sh-list-settings` (rhythm, shopping day, stores from `listStores` with the usual stores preselected, always items).
  The **Check prices** button is drawn by Task 17.

- [ ] **Step 1: Write the failing tests**
  - adding "melk" with a remembered link shows the item linked; a `pick` result opens `sh-pick-product`, choosing stores a
    `manual` link and links the item; a `free` result adds a free-text item;
  - toggling persists; **Done** creates the next list and routes to it; **Use again** copies the items;
  - accepting a suggestion adds it with `origin 'suggested'`; skipping hides it and it stays hidden after a refetch;
  - the closed view shows "paid ... · planned ..." and **Use again**;
  - `sh-list-settings` saves rhythm, day, stores and always items; stores default to the usual ones;
  - EN/NL/AR with isolated amounts; dark tokens; each sheet renders in 3 languages; a 500-item list mounts at most 2x the
    cost of 20 (`lists.perf.test.tsx` pattern); `useListDetail` <= 10 ms and <= 15 statements on the perf seed.
- [ ] **Step 2: Run** `npx jest src/screens/__tests__/ListDetail.test.tsx src/components/sheets/__tests__/ListSheets.test.tsx src/hooks/__tests__/useListDetail.test.ts`. Expected: FAIL.
- [ ] **Step 3: Implement.**
- [ ] **Step 4: Run** the same plus the perf tests. Expected: PASS; full gate; the Playwright run for `list-detail`,
  `list-detail-shopped`, `sh-pick-product`, `sh-list-settings`.
- [ ] **Step 5: Commit** "Shopping list: list detail and its sheets".

### Task 17: Check prices and plans on the list detail, with their sheets

Lane E. Needs Tasks 8, 12, 13, 14 and 16, **the design lane's frame `list-detail-plan` and sheets `sh-item-prices` and
`sh-plan`**, and at least the Checkjebon adapter (Task 7) for a real source; the store adapters (9, 10, 11) join the
registry as they merge, with no change here.

**Files:**
- Create: `src/hooks/usePriceCheck.ts`, `src/components/sheets/{ItemPrices,PlanChooser}.tsx`, tests
  `src/hooks/__tests__/usePriceCheck.test.ts`, `src/components/sheets/__tests__/PriceSheets.test.tsx`,
  additions to `src/screens/__tests__/ListDetail.test.tsx`
- Modify: `src/screens/ListDetail.tsx` (button, progress, plan cards, regroup), `src/hooks/useListDetail.ts` (price lines,
  plans), `src/state/overlay.ts` (`'item-prices'`, `'plan'`), `src/components/sheets/index.ts`,
  `src/i18n/compose.ts` only for composed strings the frame needs (English-anchored rules at the `RULES` / `AR_RULES`
  anchors in `10-extra-i18n.html`, written by the design lane: "7 of 12", "planned € ...", "paid € ... · planned € ...", "€ ...
  cheaper: ...", "not all prices checked (N left)")

**Interfaces:**
- Consumes: `runPriceCheck` (Task 8), `judgeEquivalence` (14), `crossCheck`, `priceFor`, `plans` (12, 13), `updateItem`,
  `updateList`, `priceStoreLabel`, `qk.listDetail`, `invalidate(client, 'listPrices')`.
- Produces: `usePriceCheck(listId)`: `{ start(): void; progress: CheckProgress; running: boolean; failed; skipped; error }`.
  `start` mounts the work as a mutation that runs `runPriceCheck`, then `judgeEquivalence` over the found quotes, then
  stores nothing but the cache (quotes are already saved) and invalidates `listPrices`; it never blocks input and a second
  tap while running is ignored. `useListDetail` gains per item: the chosen quote through `crossCheck` over the quotes with
  verdict `use`, state ✓ confirmed / ≠ differs, offer chip, `alternative` rows (not counted), and the three plans from
  `plans(...)` using `priceFor` per store with the list's shopping day; the usual store is the list store with the most
  spend in the last 3 months (`listStores`, 3-month cycle, sort `spend`). Choosing a plan sets `chosen_plan` and each item's
  `planned_store`, `planned_cents`, `planned_source` and regroups the list by store with subtotals in the plan's order.
  Items without a counted price show "no price" and are excluded from every plan equally. A failing source is named
  ("Jumbo prices not available now"). After shopping, items show paid vs planned (Task 3 data).
- Sheets: `sh-item-prices` (every quote per store with source icon, date, offer, ✓/≠ and "Alternative?" rows),
  `sh-plan` (the three plans with total, items priced and saving; choose one).

- [ ] **Step 1: Write the failing tests**
  - tapping **Check prices** shows progress ("AH ✓ · Lidl ✓ · Jumbo ...") then the plan cards with totals and savings (fake
    sources through `usePriceCheck`'s injectable `sources`);
  - a failed source is named, the others still count; "not all prices checked (N left)" appears when `skipped > 0`;
  - a second tap during a running check starts nothing;
  - choosing a plan regroups the items by store with subtotals and persists `chosen_plan` and the planned fields;
  - the ✓/≠ marker and the offer chip render; an `alternative` row is listed in `sh-item-prices` and not in any total;
  - an unpriced item shows "no price" and the plans exclude it;
  - EN/NL/AR with isolated amounts, dark; the sheets render in 3 languages; `usePriceCheck` adds no statement to
    `useListDetail`'s budget (<= 15).
- [ ] **Step 2: Run** `npx jest src/hooks/__tests__/usePriceCheck.test.ts src/components/sheets/__tests__/PriceSheets.test.tsx src/screens/__tests__/ListDetail.test.tsx`. Expected: FAIL.
- [ ] **Step 3: Implement.**
- [ ] **Step 4: Run** the same plus `npx jest src/hooks/__tests__/hooks.perf.test.ts`. Expected: PASS; full gate; the Playwright run
  for `list-detail-plan`, `sh-item-prices`, `sh-plan`.
- [ ] **Step 5: Commit** "Shopping list: check prices, plans and their sheets".

### Task 18: Live checks and calibration (owner-gated)

Lane F. Runs on kompas-p8 with the owner's accounts (AH, Lidl and Jumbo are signed in there). Not a task for a worktree
agent without the owner. Everything before it is merged and green on fakes.

**Files:**
- Create: `tests/fixtures/prices/{ah,lidl,jumbo}/*.json` (recorded and scrubbed, replacing the made-up ones),
  `tests/fixtures/jev/{l1-list-word,e1-equivalence}.{set,answers}.json`
- Modify: the three store adapters' parsers where the recording differs from the documented shapes; `config/jumbo.json` (the
  recorded persisted-query hashes); `src/integrations/classifier/eval/areas.ts` (areas `listWord`, `equivalence`);
  `docs/stores.md` (Prices: recorded endpoints, shapes, failure notes per store); `docs/classifier.md` (Calibration: the two
  areas, the act thresholds the recording supports; add `bands.tasks.listWord` / `productEquivalence` in
  `config/classifier.json` only if the recording says the defaults are wrong)

- [ ] **Step 1 (owner):** on kompas-p8, run a price check for ten typical items; record each store's real search, offers and
  Bonus/coupon responses (the way `tools/eb-record.ts` records Enable Banking); scrub personal fields.
- [ ] **Step 2:** replace the made-up fixtures, fix the parsers until Tasks 9, 10, 11 tests pass on the real shapes; add a
  case per shape difference found.
- [ ] **Step 3:** build the two labelled sets (about 30 typed words with the right product among candidates; about 40
  wanted/found pairs including the size traps) and record the answers with `tools/jev-eval.ts --record`; register the areas;
  the jest eval tests judge them by the task's bands; write the calibration into `docs/classifier.md`.
- [ ] **Step 4:** on the device, one end-to-end run: add items, Check prices, choose a plan, shop, scan a receipt, see paid vs
  planned. Note any source that failed and why in `docs/stores.md`.
- [ ] **Step 5:** `npx jest`, `npx tsc --noEmit`, the drift and strings checks; commit "Shopping list: recorded fixtures and calibration".

### Task 19: Docs and wrap-up

Lane A/E tail. After Task 17 (Task 18 may land before or after; the docs say "recorded" or "made up" truthfully).

**Files:**
- Modify: `README.md` ("What leaves the phone": store searches carry product words only; the Checkjebon file is downloaded
  whole; the classifier receives names, units and sizes; prices are cached on the phone), `docs/stores.md` (Prices section
  complete), `docs/DECISIONS.md` (a dated entry: sources and their order, the cross-check rule, the limits, the offer kinds,
  "no preset product lists", websites and AI web search cut and why, prices as their own module), `docs/STATUS.md`
  (Shopping list shipped; the owner-gated live check state)

- [ ] **Step 1:** Update the docs.
- [ ] **Step 2:** Run the full gate and the visual suite once (`npm run visual:static` then Playwright). Expected: all green
  except references the owner has not captured yet; list those in the report and keep their `routes.json` entries `planned`.
- [ ] **Step 3: Commit** "Docs: shopping list".

---

## Self-review (writing-plans rules, done 4 Oct 2026)

- **Spec coverage:** lists, renewal, rhythm, check-off: Tasks 1-4. Smart adding: 5. Sources (app, file): 6-11; limits, cache:
  8; equivalence: 14; offers, cross-check, plans: 12, 13; screens and sheets (spec section 5.1 to 5.3): 15-17; demo (5.4): 1;
  privacy and docs: 19; calibration and live: 18. Website sources and AI web search (spec 4.1 items 2 and 4): cut by ruling R3,
  recorded in spec section 9.
- **Names used consistently:** `Quote`, `Offer`, `PriceSource`, `PriceKind`, `PriceNotLoggedIn`, `PriceSourceUnavailable`,
  `PriceRateLimited` (Task 6) are the names every later task uses; `runPriceCheck` / `PriceCheckResult` (8); `priceFor`,
  `parseOffer` (12); `crossCheck`, `plans`, `PlanKind` (13); `resolveTyped`, `productCandidates` (5); `judgeEquivalence`
  (14); `checkListsFromReceipts` (3, plural, as the service takes ids); `renewDueLists`, `finishList`, `reuseList`,
  `suggestionsFor` (2); write kinds `listEdit`, `listPrices` and roots `lists`, `listDetail` (4).
- **Placeholders:** none. Tests list concrete values; where a test is described as a list of further cases ("More cases"),
  every case names its inputs and its expected value in the same bullet, to be written out as code in the red step.
