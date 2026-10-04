> **Superseded 4 Oct 2026:** replaced by `docs/superpowers/plans/2026-10-04-shopping-list.md` (rebased on today's code and the rulings of 4 Oct). Kept for history; do not execute this file.

# Boodschappenlijst — smart lists with live best prices — Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Daily/weekly/monthly shopping lists that renew themselves, smart adding from the owner's own products, and a "Controleer prijzen" check across four cross-checked price sources that plans the purchase for the best total and saving.

**Architecture:**
- Lists live in three new tables; an engine handles renewal and rhythm suggestions (pure, in `src/engine/shopping.ts`).
- Prices come from pluggable `PriceSource` adapters (store apps, store websites, the Checkjebon file, AI web search) behind one orchestrator with a quote cache and request limits.
- Jev matches typed words and judges product equivalence. Code does all the offer and plan arithmetic.

**Tech Stack:** Expo SDK 57 / React Native, expo-router, drizzle-orm + SQLite, zod 4, TanStack Query, zustand, jest + better-sqlite3; the TypeSafe Jev client; the owner's AI model via `complete()`.

**Spec:** `docs/superpowers/specs/2026-09-27-shopping-list-design.md`

**Runs after:** the side-nav/mail-triage plan and the Winkels plan (`docs/superpowers/plans/2026-09-27-stores.md`). This plan uses:
- the drawer registry, including the `planned` flag on `/lists`;
- the Jev client (`src/integrations/typesafe/client.ts`);
- `jaroWinkler` (`src/normalise/similarity.ts`) and `resolveStore`/`listStores` (Winkels);
- the store clients `src/integrations/receipts/{ah,jumbo,lidl}`.

## Global Constraints

- Prototype first → regenerate (`python prototype/build.py && node tools/design-sync/extract.mjs && node tools/design-sync/gen-theme.mjs && node tools/design-sync/gen-strings.mjs`, plus `gen-icons.mjs` after new icons) → code. Never hand-edit `theme/`, `i18n/`, `design/`.
- No hex outside `theme/`; no inline user-facing text.
- Copy is authored in English (English-first); add Dutch and Arabic in the NL/AR dictionaries at the anchors in AGENTS.md; amounts in dictionary text use the source notation. Strings, composed-sentence rules and their anchor lines: AGENTS.md §3.
- Light and dark, NL/EN/AR (RTL: start/end; amounts isolated in AR) for every screen, sheet and state.
- New prototype frames and sheets:
  - add `tools/design-sync/tests/routes.json` entries;
  - add new sheet ids to `capture.mjs` line 26 and screens to SCREENS in `prototype/parts/7-js.html`;
  - reference PNGs come from the repo's capture workflow (local capture cannot run), and entries turn `"done"` once captured.
- **No preset product or brand lists.** Products come from the owner's receipts and the stores' own results.
- All Jev question texts and thresholds live in **`src/services/shopping/shoppingQuestions.ts`**. Bands: act ≥ 0.80, ask 0.50–0.80, ignore < 0.50. Calls are logged in `llm_calls` (tasks `listWord`, `productEquivalence`, `webPrice`) and counted in Diagnose under one label, "Boodschappenlijst".
- **Price check limits:** one store at a time; at most 60 requests per check; quotes cached 6 h per (query, store, source); the Checkjebon file at most once a day, on Wi-Fi.
- **Data leaving the phone:**
  - to store searches: product words only;
  - to Jev: item and product names and sizes;
  - to the AI web search: product names;
  - the price file is downloaded whole.
- Everything works without AI keys: plain local search, and exact normalised name + size matches only.
- **Each commit:** `npx jest`, `npx tsc --noEmit` and `node tools/design-sync/check-drift.mjs` green first. Trailers `Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>` and `Claude-Session: https://claude.ai/code/session_01Rnt2FTVeyEdoMnpwDWNGQa`. No model ids in commits.

## Review Focus

1. **An item with qty 1 and a "1+1 gratis" offer.** Expected: the offer brings no saving, and the plan uses the single-item price. Test in Task 7.
2. **An offer that ends before the shopping day (the list's day is Saturday, the offer ends Friday).** Expected: ignored in totals, and shown as "verloopt vr". Test in Task 7.
3. **Two sources disagree by 20 cents and one of them is the day-old price file.** Expected: the store app price wins, and the item shows "prijzen verschillen" with both. Test in Task 7.
4. **A price check with 30 items across 4 stores (more than 60 requests).** Expected: the most-bought items go first, then it stops at 60 with "niet alle prijzen gecontroleerd (18 over)". Test in Task 4.
5. **A week list whose week ends while the app is closed for 10 days.** Expected: on the next open, exactly one new list for the current week (not one per missed week), with the unticked items carried once. Test in Task 2.

---

### Task 1: Tables and repos

**Files:**
- Modify: `src/data/schema.ts`; a generated migration (next free number) + `src/data/migrations/migrations.js`; `src/data/demo/seed.ts` (seed order)
- Create: `src/data/repos/shopping.ts`, `src/data/repos/__tests__/shopping.test.ts`

**Interfaces:**
- Produces:
  ```ts
  // schema per spec §2.1, plus priceQuotes { id, queryNorm, storeKey, source: 'app'|'web'|'file'|'ai', title, sizeNorm real|null, unit 'kg'|'l'|'pc'|null, priceCents, unitPriceCents|null, offerJson|null, url|null, fetchedAt, confirmed 0|1; index(queryNorm, storeKey, source, fetchedAt) }
  export type Rhythm = 'day' | 'week' | 'month' | 'once';
  export type ListRow = typeof shoppingLists.$inferSelect; export type ItemRow = typeof shoppingItems.$inferSelect; export type QuoteRow = typeof priceQuotes.$inferSelect;
  export async function createList(db: Db, l: { name: string; rhythm: Rhythm; startsOn: string; endsOn: string; stores: string[] }, now: Date): Promise<number>;
  export async function openLists(db: Db): Promise<ListRow[]>;
  export async function closedLists(db: Db, limit: number): Promise<ListRow[]>;
  export async function closeList(db: Db, id: number, status: 'done' | 'expired', now: Date): Promise<void>;
  export async function listItems(db: Db, listId: number): Promise<ItemRow[]>;
  export async function addItem(db: Db, i: { listId: number; text: string; productId: number | null; qty?: number; unit?: 'pc'|'kg'|'l' | null; origin: 'typed'|'suggested'|'carried'|'always'; always?: boolean }): Promise<number>;
  export async function updateItem(db: Db, id: number, patch: Partial<Omit<ItemRow, 'id' | 'listId'>>): Promise<void>;
  export async function removeItem(db: Db, id: number): Promise<void>;
  export async function wordLink(db: Db, wordNorm: string): Promise<{ productId: number; source: 'ai' | 'manual'; confidence: number | null } | null>;
  export async function setWordLink(db: Db, wordNorm: string, productId: number, source: 'ai' | 'manual', confidence: number | null): Promise<void>; // manual never overwritten by ai
  export async function cachedQuotes(db: Db, queryNorm: string, storeKey: string, source: string, since: string): Promise<QuoteRow[]>;
  export async function saveQuotes(db: Db, rows: Omit<QuoteRow, 'id'>[]): Promise<void>;
  ```
- [ ] **Step 1: Write failing tests** (`makeTestDb()`):
  - create, add, update and remove round-trip;
  - `openLists` excludes closed ones;
  - a manual word link is not overwritten by an `ai` write;
  - `cachedQuotes` returns only rows newer than `since`;
  - the migration applies on an empty DB and on one at the previous migration.
- [ ] **Step 2: Run** `npx jest src/data/repos/__tests__/shopping.test.ts`. Expected: FAIL.
- [ ] **Step 3: Implement** the schema, the generated migration and the repo.
- [ ] **Step 4: Run.** Expected: PASS; full gate.
- [ ] **Step 5: Commit** "Add shopping list tables and repos".

### Task 2: Renewal, rhythm suggestions, receipts tick items off

**Files:**
- Create: `src/engine/shopping.ts` (pure), `src/services/shopping/lists.ts`, tests `src/engine/__tests__/shopping.test.ts`, `src/services/shopping/__tests__/lists.test.ts`
- Modify: `src/integrations/receipts/classify.ts` (after `receipt_items.product_id` is written: call `checkListsFromReceipt`), `src/services/sync/appSync.ts` (on open/sync: `renewDueLists`)

**Interfaces:**
- Consumes: the Task 1 repo; `PricedLine` / `unitPriceCents` (`src/engine/basket.ts`).
- Produces:
  ```ts
  export function periodFor(rhythm: Rhythm, day: string): { startsOn: string; endsOn: string }; // day: same day; week: Mon–Sun; month: 1st–last; Amsterdam days
  export function rhythmSuggestions(lines: { productId: number; date: string }[], today: string, exclude: Set<number>, max = 8): { productId: number; intervalDays: number; daysSince: number }[]; // ≥ 3 purchases in 12 months, median interval, due at ≥ 0.8 × interval, ranked by daysSince/interval
  export async function renewDueLists(db: Db, now: Date): Promise<number[]>; // new list ids; one new list per rhythm for the CURRENT period, however many periods were missed
  export async function finishList(db: Db, listId: number, now: Date): Promise<number | null>; // "Klaar": done + next list (null for 'once')
  export async function reuseList(db: Db, listId: number, now: Date): Promise<number>; // "Opnieuw gebruiken"
  export async function suggestionsFor(db: Db, listId: number, today: string): Promise<{ productId: number; name: string }[]>; // skipped ones remembered per list (setting `list.skipped.<id>`)
  export async function checkListsFromReceipt(db: Db, receiptId: number, now: Date): Promise<number>; // items checked
  ```
  Renewal carries the unticked items (`carried`) and the `always` items (`always`) once, never duplicating a product.
- [ ] **Step 1: Write failing tests.**
  - Engine:
    - `periodFor('week', '2026-10-01')` gives `2026-09-28`–`2026-10-04`;
    - a month over a DST change keeps whole days;
    - rhythm: purchases every 9 days, 8 days since the last → due; 5 days → not due; 2 purchases → none;
    - at most 8 suggestions, ranked.
  - Lists:
    - `finishList` creates the next week list with the unticked and always items, with no duplicates;
    - Review Focus 5: an expired week list 10 days later gives exactly one new list for the current week;
    - `reuseList` copies all items;
    - a skipped suggestion is not suggested again for that list;
    - a Lidl receipt with a product on the list checks it and sets `paidCents` and `receiptItemId`.
- [ ] **Step 2: Run.** Expected: FAIL.
- [ ] **Step 3: Implement.**
- [ ] **Step 4: Run.** Expected: PASS; full gate.
- [ ] **Step 5: Commit** "Shopping lists: renewal, rhythm suggestions, receipt check-off".

### Task 3: Smart adding (local search + Jev)

**Files:**
- Create: `src/services/shopping/shoppingQuestions.ts` (all questions + thresholds for this plan; this task adds `LIST_WORD`), `src/services/shopping/addItem.ts`, tests `src/services/shopping/__tests__/addItem.test.ts`

**Interfaces:**
- Consumes: `jaroWinkler`; `systemOne`, `typesafeKey`; the Task 1 repo.
- Produces:
  ```ts
  export async function productCandidates(db: Db, typed: string, max = 8): Promise<{ productId: number; name: string; unit: 'kg'|'l'|'pc'|null; lastStore: string | null; lastBought: string | null; score: number }[]>; // products.canonical_name, product_aliases.name_norm, receipt item names; JW + recency
  export type AddResult = { kind: 'linked'; productId: number } | { kind: 'pick'; options: { productId: number; name: string }[] } | { kind: 'free' };
  export async function resolveTyped(db: Db, typed: string, deps?: { fetch?: typeof fetch }): Promise<AddResult>;
  ```
  The flow is:
  1. a word link, used directly;
  2. otherwise the candidates;
  3. then Jev Choice over the candidates plus `none` (≥ 0.80 → linked and remembered as `ai`; 0.50–0.80 → pick from the top 3; below that, or `none` → free);
  4. without a key: a single candidate with JW ≥ 0.95 → linked, else pick from the top 3.
- [ ] **Step 1: Write failing tests:**
  - "melk" with a remembered link → linked, and no Jev call;
  - a Jev answer at 0.85 → linked and remembered;
  - at 0.60 → pick from 3; at 0.40 → free; `none` → free;
  - no key → the JW rule;
  - the Jev request state holds names, units, last store and date only;
  - no products at all → free.
- [ ] **Step 2: Run.** Expected: FAIL.
- [ ] **Step 3: Implement.**
- [ ] **Step 4: Run.** Expected: PASS; full gate.
- [ ] **Step 5: Commit** "Shopping lists: smart adding from own products".

### Task 4: Price source interface, Checkjebon file, orchestrator

**Files:**
- Create: `src/integrations/prices/types.ts`, `src/integrations/prices/checkjebon.ts`, `src/services/shopping/priceCheck.ts`, fixtures `tests/fixtures/prices/checkjebon-sample.json` (a small made-up slice in the documented shape), tests `src/integrations/prices/__tests__/checkjebon.test.ts`, `src/services/shopping/__tests__/priceCheck.test.ts`
- Modify: `docs/stores.md` ("Prices" section: sources, endpoints, failure notes)

**Interfaces:**
- Produces:
  ```ts
  export type PriceSourceKind = 'app' | 'web' | 'file' | 'ai';
  export interface Offer { kind: 'percent'|'x_for_y'|'nth_half'|'n_plus_m'|'fixed_price'|'unknown'; percent?: number; x?: number; yCents?: number; n?: number; m?: number; priceCents?: number; validFrom: string | null; validUntil: string | null; text: string }
  export interface Quote { store: string; title: string; sizeNorm: number | null; unit: 'kg'|'l'|'pc'|null; priceCents: number; unitPriceCents: number | null; offer?: Offer; source: PriceSourceKind; fetchedAt: string; url?: string }
  export interface PriceSource { kind: PriceSourceKind; stores: string[]; search(q: { text: string; product?: { name: string; unit: string | null; sizeNorm: number | null } }, store: string, deps: { fetch: typeof fetch; now: Date }): Promise<Quote[]> }
  export function checkjebonSource(db: Db): PriceSource; // file cached in the app's document dir; refreshed when older than 24 h and on Wi-Fi (expo-network)
  export type CheckProgress = { store: string; state: 'busy' | 'ok' | 'failed' }[];
  export async function runPriceCheck(db: Db, listId: number, sources: PriceSource[], deps: { fetch: typeof fetch; now: Date; onProgress?: (p: CheckProgress) => void }): Promise<{ quotes: Map<number /*itemId*/, Quote[]>; failed: string[]; skipped: number }>;
  ```
  `runPriceCheck`:
  - uses the list's stores, one store at a time;
  - orders items by how often they were bought;
  - uses cached quotes newer than 6 h;
  - makes at most 60 requests, then `skipped` counts the rest;
  - records a failing source in `failed` and keeps going.
- [ ] **Step 1: Write failing tests:**
  - Checkjebon: searching the fixture for "halfvolle melk" at `ah` returns quotes with size and unit parsed, and the source `file` with the file's date;
  - no refresh when the file is under 24 h old; no download off Wi-Fi;
  - orchestrator:
    - cache hit → no fetch;
    - Review Focus 4: 30 items × 4 stores → 60 requests and `skipped` 60 (the most-bought items first);
    - a source throwing → named in `failed`, the others' quotes still returned;
    - progress callbacks in store order.
- [ ] **Step 2: Run.** Expected: FAIL.
- [ ] **Step 3: Implement.**
- [ ] **Step 4: Run.** Expected: PASS; full gate.
- [ ] **Step 5: Commit** "Price sources: interface, Checkjebon file, price check".

### Task 5: Store app sources (AH, Jumbo, Lidl Plus)

**Files:**
- Create: `src/integrations/prices/ahApp.ts`, `jumboApp.ts`, `lidlPlusOffers.ts`, fixtures `tests/fixtures/prices/{ah,jumbo,lidl}/*.json` (made-up, documented shapes), tests `src/integrations/prices/__tests__/storeApps.test.ts`
- Modify: `docs/stores.md` (endpoints and upstream projects per store)

**Interfaces:**
- Consumes: the `PriceSource` / `Quote` / `Offer` types (Task 4); the existing store clients and tokens (`src/integrations/receipts/{ah,jumbo,lidl}/client.ts`, SecureStore tokens).
- Produces: `ahAppSource(): PriceSource`, `jumboAppSource(): PriceSource`, `lidlPlusOffersSource(): PriceSource`. Each has `kind: 'app'` and maps its store's product search and offers into `Quote`, with the offer's structured fields filled in and `offer.text` always set.
  - **AH:** product search plus the Bonus period; personal offers when logged in.
  - **Jumbo:** product search plus promotions.
  - **Lidl Plus:** only this week's offers and coupons, and only when logged in. A product not on offer returns no quote.
- [ ] **Step 1: Write failing tests:** per store:
  - the fixture maps to quotes with size, unit and price;
  - an offer maps to its kind ("1+1 gratis" → `n_plus_m` {n:1,m:1}; "2e halve prijs" → `nth_half`; "2 voor € 3" → `x_for_y`; "25% korting" → `percent`), with validity dates;
  - 401 → no quotes and a log line; 429 → the source reports failed;
  - no login (Lidl) → no quotes;
  - the request contains only the query words.
- [ ] **Step 2: Run.** Expected: FAIL.
- [ ] **Step 3: Implement.**
- [ ] **Step 4: Run.** Expected: PASS; full gate.
- [ ] **Step 5: Commit** "Price sources: AH, Jumbo and Lidl Plus apps".

### Task 6: Store website sources and the AI web search

**Files:**
- Create:
  - `src/integrations/prices/websites.ts`: one `PriceSource` per site (ah.nl, jumbo.com, plus.nl, dirk.nl, hoogvliet.com, vomar.nl, aldi.nl), each with its own parser;
  - `src/integrations/prices/aiWebSearch.ts`;
  - fixtures `tests/fixtures/prices/web/*.json|html` (made-up, documented shapes);
  - tests `src/integrations/prices/__tests__/websites.test.ts`, `aiWebSearch.test.ts`.
- Modify: `config/providers.json` (a `webSearch: boolean` capability per provider; true only where the provider's API offers web search), `docs/stores.md`

**Interfaces:**
- Produces:
  - `websiteSources(): PriceSource[]` (`kind: 'web'`);
  - `aiWebSearchSource(db): PriceSource | null`. It is null when the configured provider has no `webSearch`. Its quotes have `kind: 'ai'`, a `url`, and are **never counted** until confirmed. It is only asked for items with no quote from any other source.
- [ ] **Step 1: Write failing tests:**
  - each site fixture maps to quotes with size, unit, price and offer;
  - a changed page (fixture with a missing field) → no quotes, not a crash;
  - AI web search: null without the capability;
  - a model answer without a URL is dropped;
  - quotes carry `source 'ai'` and confirmed = 0;
  - it is only asked for items without other quotes.
- [ ] **Step 2: Run.** Expected: FAIL.
- [ ] **Step 3: Implement.**
- [ ] **Step 4: Run.** Expected: PASS; full gate.
- [ ] **Step 5: Commit** "Price sources: store websites and the AI web search".

### Task 7: Equivalence, offers, cross-check, three plans

**Files:**
- Create: `src/services/shopping/equivalence.ts`, `src/engine/offers.ts` (pure), `src/engine/plans.ts` (pure), tests `src/services/shopping/__tests__/equivalence.test.ts`, `src/engine/__tests__/offers.test.ts`, `src/engine/__tests__/plans.test.ts`
- Modify: `src/services/shopping/shoppingQuestions.ts` (+ `PRODUCT_EQUIVALENCE`)

**Interfaces:**
- Produces:
  ```ts
  export async function judgeEquivalence(db: Db, wanted: { name: string; unit: string | null; sizeNorm: number | null }[], found: Map<number, Quote[]>): Promise<Map<number, { quote: Quote; band: 'act' | 'ask' | 'ignore'; confidence: number }[]>>; // one fan-out request per check; no key → exact name+size only
  export function parseOffer(text: string, validFrom: string | null, validUntil: string | null): Offer; // 'unknown' when not parsed
  export function priceFor(q: Quote, qty: number, shoppingDay: string): { cents: number; offerApplied: boolean; offerIgnored?: 'expired' | 'qty' | 'unknown' };
  export function crossCheck(quotes: Quote[]): { chosen: Quote; state: 'confirmed' | 'differs' | 'single' }; // within 1 cent → confirmed; else freshest store source wins: app > web > file
  export type PlanKind = 'per_item' | 'one_store' | 'two_stores';
  export function plans(items: { itemId: number; qty: number; perStore: Map<string, number /*cents*/> }[], usualStore: string | null): Record<PlanKind, { totalCents: number; priced: number; unpriced: number; saving: number | null; byStore: Record<string, number[]> }>;
  ```
  - `saving` is measured against the usual store's total for the same priced items.
  - Items without a counted price are excluded from every plan equally.
  - `two_stores` is the best split over any pair of the list's stores.
- [ ] **Step 1: Write failing tests.**
  - Offers:
    - "25% korting" on € 2,00 → € 1,50;
    - "2 voor € 3" at qty 2 → € 3, at qty 1 → the normal price;
    - "2e halve prijs" at qty 2 → 1.5 × the price;
    - Review Focus 1: "1+1 gratis" at qty 1 → the normal price (`offerIgnored 'qty'`), at qty 2 → 1 × the price;
    - Review Focus 2: an offer ending Friday with a Saturday shopping day → ignored (`'expired'`);
    - unparsable → `unknown`, not applied.
  - Cross-check:
    - app € 1,19 and file € 1,19 → confirmed;
    - Review Focus 3: app € 1,19 and file € 1,39 → `differs` with the app chosen;
    - a single source → `single`.
  - Equivalence:
    - bands at 0.49 / 0.50 / 0.79 / 0.80;
    - 1 L vs 1.5 L judged not comparable in the fixture answer → ignore;
    - no key → exact matches only;
    - the request holds names and sizes only.
  - Plans:
    - three items over AH / Lidl / Jumbo → the per-item total is the sum of the minima;
    - one-store picks the lowest single total;
    - two-stores picks the best pair;
    - the saving is measured against the usual store;
    - an unpriced item is excluded from all plans.
- [ ] **Step 2: Run.** Expected: FAIL.
- [ ] **Step 3: Implement.**
- [ ] **Step 4: Run.** Expected: PASS; full gate.
- [ ] **Step 5: Commit** "Price engine: equivalence, offers, cross-check, three plans".

### Task 8: Prototype + Boodschappenlijst overview

**Files:**
- Modify: prototype `2-shell.html` (icon `i-list` if missing), `4b-extra-screens.html` (frames `lists` and `lists-empty`), `7-js.html` (SCREENS), `10-extra-i18n.html`; `tools/design-sync/tests/routes.json`; `src/navigation/features.ts` (`/lists` no longer `planned`); `src/components/TabBar.tsx` (`HIDDEN_ROUTES['lists']`, `['lists/[id]']` → `'index'`)
- Create: `app/(tabs)/lists/index.tsx`, `app/(tabs)/lists/_layout.tsx`, `src/screens/Lists.tsx`, `src/hooks/useLists.ts`, `src/data/demo/shopping.ts` (spec §5.4 demo), tests `src/screens/__tests__/Lists.test.tsx`

**Interfaces:**
- Consumes: `openLists`, `closedLists`, `listItems`, `createList`, `periodFor`.
- Produces: `useLists(): { current: { id; name; rhythm; done: number; total: number; plannedCents: number | null }[]; history: … } | undefined`.
- [ ] **Step 1: Prototype:**
  - the `lists` frame:
    - the current Dag / Week / Maand lists, each with progress "7 van 12" and "gepland € 45,60";
    - a history section;
    - a **Nieuwe lijst** button;
  - the `lists-empty` frame: "Nog geen boodschappenlijst.";
  - EN/AR strings, regenerate, and routes.json entries (planned).
- [ ] **Step 2: Write failing tests:**
  - the demo renders the current lists in rhythm order with progress, and the history;
  - Nieuwe lijst creates a week list for the current period and routes to it;
  - the empty state;
  - the drawer shows Boodschappenlijst under Winkelen;
  - Arabic has isolated amounts; dark mode uses tokens.
- [ ] **Step 3: Run.** Expected: FAIL.
- [ ] **Step 4: Implement** with existing components.
- [ ] **Step 5: Run.** Expected: PASS; full gate.
- [ ] **Step 6: Commit** "Add the Boodschappenlijst overview".

### Task 9: List detail

**Files:**
- Modify: prototype `4b-extra-screens.html` (frames `list-detail`, `list-detail-plan`, `list-detail-shopped`), `10-extra-i18n.html`, English-anchored rules at the RULES/AR_RULES anchors (AGENTS.md §3) for the English of these Dutch lines: "(\d+) van (\d+)", "gepland € …", "betaald € … · gepland € …", "€ (.+) goedkoper: (.+)", "niet alle prijzen gecontroleerd \((\d+) over\)"), routes.json
- Create: `app/(tabs)/lists/[id].tsx`, `src/screens/ListDetail.tsx`, `src/hooks/useListDetail.ts`, tests `src/screens/__tests__/ListDetail.test.tsx`

**Interfaces:**
- Consumes: Tasks 2–7 (`resolveTyped`, `suggestionsFor`, `runPriceCheck`, `judgeEquivalence`, `crossCheck`, `priceFor`, `plans`, `finishList`, `reuseList`); the sources from Tasks 4–6, filtered to the list's stores.
- Produces: `useListDetail(id)` with `{ list, items (with price line: cents, source, state ✓/≠, offer chip), suggestions, check: { running, progress, failed, skipped }, plans, paidVsPlanned }` and mutations `add`, `toggle`, `remove`, `acceptSuggestion`, `skipSuggestion`, `checkPrices`, `choosePlan`, `finish`, `reuse`.
- [ ] **Step 1: Prototype** the three frames per spec §5.2:
  - `list-detail`: the add field with "Voorgesteld" chips, items with checkboxes and price lines, and the **Controleer prijzen** button;
  - `list-detail-plan`: the progress "AH ✓ · Lidl ✓ · Jumbo …", the three plan cards with saving, and the items grouped by store with subtotals;
  - `list-detail-shopped`: "betaald € 43,10 · gepland € 45,60", plus **Opnieuw gebruiken**.

  Then: strings, regenerate, routes entries (planned).
- [ ] **Step 2: Write failing tests:**
  - adding "melk" linked vs pick vs free shows the right UI;
  - toggling an item persists it;
  - accepting and skipping a suggestion;
  - Controleer prijzen shows the progress, then the plan cards with totals and savings;
  - a failed source is named;
  - "niet alle prijzen gecontroleerd (n over)" appears when some were skipped;
  - choosing a plan regroups by store with subtotals;
  - ✓/≠ and offer chips render;
  - Klaar creates the next list;
  - a closed list shows paid vs planned and Opnieuw gebruiken;
  - NL/EN/AR with isolated amounts; dark tokens.
- [ ] **Step 3: Run.** Expected: FAIL.
- [ ] **Step 4: Implement.**
- [ ] **Step 5: Run.** Expected: PASS; full gate.
- [ ] **Step 6: Commit** "Add the list detail with price check and plans".

### Task 10: Sheets — item prices, plan, list settings, pick product

**Files:**
- Modify: prototype `5b-extra-sheets.html` (`sh-item-prices`, `sh-plan`, `sh-list-settings`, `sh-pick-product`), `10-extra-i18n.html`, `tools/design-sync/capture.mjs`, routes.json, `src/state/overlay.ts`, `src/components/sheets/index.ts`
- Create: `src/components/sheets/ItemPrices.tsx`, `PlanChooser.tsx`, `ListSettings.tsx`, `PickProduct.tsx`, tests `src/components/sheets/__tests__/ShoppingSheets.test.tsx`

**Interfaces:**
- Consumes: Tasks 1–9.
- Produces: `sh-item-prices` rows per store and source (price, date, offer, ✓/≠), "alternatief?" rows, and "via web" rows with **Bevestigen** (which sets `priceQuotes.confirmed = 1`, so it counts from then on). `sh-list-settings` edits the rhythm, shopping day, stores (from `listStores`, with the usual stores preselected) and always items.
- [ ] **Step 1: Prototype** the four sheets; strings, capture list, routes entries (planned).
- [ ] **Step 2: Write failing tests:**
  - item prices lists every source with its date;
  - Bevestigen on a via-web row makes it count in the plans;
  - the plan chooser sets `chosen_plan` and regroups;
  - list settings saves the rhythm, day, stores and always items, and the stores default to the usual ones;
  - pick product links the item and remembers the word as `manual`;
  - each sheet renders in 3 languages.
- [ ] **Step 3: Run.** Expected: FAIL.
- [ ] **Step 4: Implement.**
- [ ] **Step 5: Run.** Expected: PASS; full gate.
- [ ] **Step 6: Commit** "Shopping list sheets".

### Task 11: Docs and wrap-up

**Files:**
- Modify:
  - `README.md` "What leaves the phone": rows for the store searches (product words), Checkjebon (a download), TypeSafe (item and product names), and the AI provider (web search: product names);
  - `docs/stores.md` Prices section, completed;
  - `docs/DECISIONS.md`: the sources and their order, the cross-check rule, the limits, the offer kinds, "no preset product lists", and the capture workflow for references.
- [ ] **Step 1:** Update the docs.
- [ ] **Step 2:** Run the full gate and the visual suite once the capture workflow has refreshed the references. Expected: all green, and every routes.json entry `"done"`.
- [ ] **Step 3: Commit** "Docs: Boodschappenlijst".
