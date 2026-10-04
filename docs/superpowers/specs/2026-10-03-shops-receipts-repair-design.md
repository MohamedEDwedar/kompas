# Shops & receipts repair — design

Date: 2026-10-03 · Owner request: "a very deep review and fixes" of shops, receipts, items, prices and categories,
"to be sure every part works as expected". Approved in conversation section by section (four sections, all "yes").

## 1. Goal and success criteria

The owner uses the store connections and the Shops screens daily and reports them "full of bugs in every single way".
Done means all of the following hold on the owner's kompas-p8 emulator with their real accounts, and each is pinned by
a test that failed first:

1. Lidl, Albert Heijn and Jumbo all connect, and Settings → Receipts shows each as connected with its last sync.
2. Every store receipt holds exactly its printed lines and prices: no repeated lines, none missing; item lines plus
   discounts add up to the receipt total. Receipts already stored wrongly are repaired.
3. The receipt screen lists every item; identical lines are merged with a count.
4. Item names show in the app language (EN / NL / AR) with the printed Dutch name small underneath; brand names stay
   as printed.
5. The Shops list shows each shop's all-time total, this period's amount and the last visit; bank rows of a shop join
   that shop under a clean name; a shop's detail page filters by any period.
6. The whole area — connections, import, items, categories, prices, shop identity, totals — is reviewed, not only the
   reported symptoms.

Out of scope (owner, 3 Oct): the receipt-source adapter conversion (STATUS "Adapter conversions") — it is the very
next plan, built on this repair's fixtures and tests, so a regression is never split between a fix and a restructure;
new stores (none requested); the shopping list (on the owner's word only).

## 2. What is broken today (verified in the code, 3 Oct)

| # | Symptom (owner's screenshots) | Cause found |
|---|---|---|
| B1 | Lidl 3 Oct €49.93 shows "49 items", first six "Kinder jurk-0521900 €6.99"; 6 Sep €86.83 shows 144 items, all "Vijgen vers €3.99" | Not re-sync duplication: `receipts_source_external_id_unique` + `receiptExists` skip known receipts, and items are written once (`insertReceipt`). The Lidl normaliser (`src/integrations/receipts/lidl/normalise.ts:20-37`) makes **every** leaf `<span class="article" data-art-description>` an item and only skips a repeat that carries `data-art-quantity`. If the real HTML splits one printed line over several spans, each span becomes an item (the counts are perfect squares, 7² and 12², consistent with n spans per line). The fixture (`tests/fixtures/stores/lidl/receipt-detail.json`) is idealised; `raw_json` stores the normalised result, not the HTML, so the database cannot show what Lidl sent. To be confirmed against a real receipt. |
| B2 | Receipt detail shows 6 rows then "… 43 more", nothing opens | `src/screens/ReceiptDetail.tsx:36,73` — `VISIBLE_ROWS = 6`, the "more" row has no action; the prototype (`prototype/parts/3-scan-plan.html:58-64`) is the same. Row keys are `name-price`, which clash for repeated lines. |
| B3 | Shops list: "Bea Google Pay Lidl Veghel Nr …", "Bea Google Pay Jumbo Veghel …" at €0.00, "1 purchase · last 1 Jun", separate from "Lidl" | (a) Rows keyed before the card-line fix (commits 130b455, 852d5ca) keep keys like `name:BEA GOOGLE PAY LIDL VEGHEL NR …`; migration 0022 reopened only `source = 'camt'` rows and skipped owner-filed, commitment, income-, receipt- and purchase-linked rows. (b) The row amount is `cycleCents` (`src/hooks/useStores.ts:45`), the current pay cycle only, while count and last visit are 12-month figures. |
| B4 | Albert Heijn login never returns / never connected | `src/screens/settings/WebViewLogin.tsx:75-85` passes no `originWhitelist`; react-native-webview 13.16.1 (`lib/WebViewShared.js`) sends any URL outside `http(s)://*` to `Linking.openURL` **before** calling `onShouldStartLoadWithRequest`, so `appie://login-exit?code=…` never reaches `finish()`. The same applies to Lidl's `com.lidlplus.app://callback` (Lidl reportedly connects; why is to be confirmed live). |
| B5 | Jumbo always "wrong password" | Every failure becomes the one toast `connecting-failed-try-again`; `jumboLogin` (`src/integrations/receipts/jumbo/client.ts:36-42`) throws on any non-OK status or a missing `x-jumbo-token` header. The real reply is unknown (endpoint, header or app version may have changed); to be captured live. |
| B6 | Items are Dutch in every language | Only `trName` (a fixed word list) translates; the item prompt (`src/integrations/llm/prompts/itemProducts.ts:7-8`) is Dutch-in, Dutch-out; `products` has only `canonical_name` (Dutch). |
| B7 | (Performance B finding) | `classifyPending` reads product/subcategory per item (~51 statements for 200 rows). |

## 3. Design

Five parts plus the Performance B follow-ups (Part 6), built in this order, each its own commits and test cycle. Screen changes follow AGENTS.md: prototype →
spec → code; English text in the prototype, Dutch and Arabic in `prototype/parts/10-extra-i18n.html`; `routes.json`
entries; `check-drift`; re-captured references for changed screens only.

### Part 1 — Receipt import is exact

1. **Real fixtures.** A temporary debug log (removed before the part ends) writes the raw `htmlPrintedReceipt` of one
   Lidl ticket, and the raw receipt bodies of one AH and one Jumbo receipt, while the owner signs in on the emulator.
   Each becomes a test fixture with prices kept and personal lines (card digits, loyalty number, address) removed.
2. **Lidl normaliser groups spans by printed line.** Consecutive article spans with the same `data-art-id` (and
   description) are one printed line and give one item. A weighed article's "kg ×" line and a discount label + amount
   still attach to the line above. Two genuinely identical purchases (two separate printed lines) stay two items. The
   exact rule is fixed against the real fixture; the current fixture stays as a second case.
3. **Sanity check.** A parsed receipt whose item lines minus discounts differ from the receipt total by more than
   €0.05 (or 1 %, whichever is larger) is stored with `status = 'needs_review'` and logged; it never silently stores
   inflated lines. (Lidl bottle deposit and coupon lines count as lines.)
4. **AH and Jumbo normalisers** are checked against their real fixtures the same way; any mismatch is fixed at its
   cause with a test.
5. **Raw data kept.** `receipts.raw_json` keeps the normalised result as today; a new nullable column
   `receipts.raw_source` holds the store's raw response (HTML or JSON) for store receipts, so the next parsing problem
   can be read from the database. Backups and the reset screen treat it like `raw_json`.
6. **Repair of stored receipts.** A one-time sync step (`repairStoreReceipts`, marker in `settings`) re-fetches every
   stored Lidl receipt (and AH / Jumbo receipts if their normaliser changed), replaces its `receipt_items`, refreshes
   total and `raw_source`, and keeps the receipt row, its bank link and match confidence. A receipt the owner edited
   (any item with `kind_source = 'manual'` or edited in Review) is not replaced; it is set to `needs_review`, so it shows in Today's "to confirm" count and the receipt review.
   Items are re-classified afterwards (Part 5 pipeline). Running it a second time changes nothing.

### Part 2 — Store connections work and say why when they don't

1. **Redirect reaches the app.** The login `WebView` gets `originWhitelist={['*']}` so `appie://login-exit` (AH) and
   `com.lidlplus.app://callback` (Lidl) reach `onShouldStartLoadWithRequest` and `finish()`. Test: the WebView mock runs
   react-native-webview's real `createOnShouldStartLoadWithRequest` and fires the redirect; `webviewLogin.resolve` is
   called.
2. **Jumbo login.** The debug log records the login reply's status and header names (never the password or token).
   The client is fixed to what Jumbo returns (endpoint, token header, app version / user agent); a fixture of the real
   reply shape backs the test.
3. **Errors by cause.** Store logins throw typed errors — wrong credentials (401/403 with a credentials reason), store
   changed its login (unexpected status or shape), no network — and Settings → Receipts shows one message per cause
   instead of `connecting-failed-try-again` for all. New strings in all three languages.
4. **Connected state.** Settings → Receipts reads "connected" from the saved login (`keeper.health`) and shows the
   last successful sync per store; a failing store shows its last error cause.

### Part 3 — Shops list and shop identity

1. **Re-key old rows.** A one-time step (`rekeyCardRows`, marker in `settings`) recomputes `merchant_key` and
   `display_name` with today's normaliser for every transaction whose key has the old card-line shape (contains
   `GOOGLE PAY`, `APPLE PAY`, `BEA `, `BETAALPAS` or ends in an `NR …` token), from any source (camt, statement
   imports, enablebanking). It keeps `category_id` / `category_source`, and moves every reference to the old key to the
   new one: `merchant_aliases`, `store_variants`, `store_pair_decisions`, `rules`, commitments / income sources keyed by
   merchant. Afterwards a Lidl card row has key `name:LIDL`, the same store as Lidl receipts. Running it twice changes
   nothing.
2. **List row.** Prototype first. Each row: shop name; main amount = all-time total; beside it this period's amount
   ("€12.40 this period", or "—" when none); the meta line keeps purchase count and last visit, the count now over all
   time so it matches the amount. "Spending" sorts by
   the all-time total; "Recent" and "A–Z" as today. `unlinkedTotals` / `buildLedgers` gain an all-time sum (one extra
   column, same indexed read).
3. **Shop detail period filter.** Prototype first. A period chip on the shop page opens the existing Transactions
   period sheet (`src/components/sheets/TxFilter.tsx`, `periodRange()` in `src/engine/cycle.ts`): this period, last
   period, last 3 months, this year, everything, and each of the last 24 calendar months by name (the "any period" the
   owner asked for, in the sheet that already exists; no new date-range picker). The page's totals, receipts, purchases and items follow the
   chosen period; it opens on "All time".
4. **Totals count each purchase once.** A purchase seen as a receipt and as its bank row is one purchase in counts
   and totals, for every source (bank, Lidl, AH, Jumbo, photo, mail order).

### Part 4 — Receipt screen lists every item

Prototype first (`prototype/parts/3-scan-plan.html` receipt detail). Every item is listed — no "… N more" row.
Identical lines (same printed name and unit price, no discount) merge into one row "2 × Kinder jurk  €13.98";
discounts stay under the item they lower. Each row shows the app-language name with the printed line small underneath
(Part 5). Row keys are item ids. The `VISIBLE_ROWS` constant and the `moreItems` string are removed.

### Part 5 — Item names in the app language; categories and prices reviewed

1. **Translations per product.** A small model request of its own (`productNames@v1`, through the existing model
   layer `src/integrations/model/`, on the `itemKinds` task's model) takes up to 50 products that have no translation
   yet — their Dutch canonical name and one printed line each — and returns `name_en` and `name_ar`; brand names are
   kept as printed. New nullable columns `products.name_en`, `products.name_ar` (Dutch stays `canonical_name`). Each
   product is translated once; later receipts reuse it. (Plan ruling, 3 Oct: a separate request rather than extending
   the item-product request, because products are named on two engines — Jev and the model — and through aliases; one
   step after classification covers every product, new and old, the same way.)
2. **Backfill.** The same step runs after each receipt classification and on every sync until no product is left
   untranslated, 50 per request; nothing is sent while no model is set up for `itemKinds`.
3. **Display rule** (receipt screen, shop detail items, product/price views): item with a product → product name in the
   app language (Dutch: the canonical name, title-cased), printed line small underneath; no product or no translation →
   `trName` word list, then the printed line. Works with no AI configured.
4. **Categories.** Every item gets its kind and category; `classifyPending` reads products and subcategories in one
   batched read (B7).
5. **Prices.** Line total = quantity × unit price − discount; weighed items show price per kg; receipts failing the
   Part 1 sanity check are flagged, not hidden.
6. **Shop category.** A shop's category is consistent across its bank rows and receipts, and moves with a merge or
   split (checked with tests over the existing merge/split code).

### Part 6 — Performance B review follow-ups (owner, 3 Oct: "add all the review findings")

The six minor findings of the Performance B final review (Opus, 3 Oct), each with a test where it changes behaviour:

1. **Fonts shipped twice on Android (~2.2 MB).** `src/lib/fonts.ts` requires the 16 TTFs as Metro assets on every
   platform while the expo-font plugin also embeds them. A `src/lib/fonts.android.ts` exports `FONTS = {}` and
   `fontsToLoad() → {}`; `tools/bundle-check.mjs` expects 0 theme TTF assets on Android (the icon font aside) and the
   16 embedded files in `android/app/src/main/assets/fonts` after prebuild.
2. **Redundant index.** `transactions_merchant_key_idx` is a prefix of `transactions_store_totals_idx`. Dropped in this
   part's migration once the perf suite's plan guard shows no statement loses its index.
3. **Unordered pick in `services/stores/manual.ts:21`.** The `limit 1` read gains an `ORDER BY` (the newest row by
   booking date, then id) so a store's manual display name is stable.
4. **Backup tamper tests.** `crypto.test.ts` adds an appended chunk, a cut in the middle of a chunk and a short tail;
   each must fail as `wrong-passphrase` (the reviewer verified the behaviour; the tests pin it).
5. **Commit wording.** Commit 76b1bbb says "off the JS thread"; the backup yields on the JS thread. Not rewritten
   (history stays); the PR description states it correctly and `crypto.ts` already says so.
6. **Dead full scan.** The `1 = 1 /* stores: every row */` branch of `buildLedgers` (`purchases.ts`) has no caller and
   is removed, so no unguarded transactions scan can come back through it.

## 4. Data changes

One migration: `receipts.raw_source text`, `products.name_en text`, `products.name_ar text` (all nullable), and the
drop of `transactions_merchant_key_idx` (Part 6). Two
one-time repair steps (`repairStoreReceipts`, `rekeyCardRows`) run from the sync orchestrator, each guarded by a
`settings` marker and idempotent. No data is deleted except receipt items replaced by the repair.

## 5. Testing and verification

- A failing test first for every bug B1–B7 (real Lidl fixture → exact lines; AH redirect reaches the handler; Jumbo
  real reply parsed; error cause → its own message; a 1 Jun purchase shows its all-time amount; a 40-line receipt
  lists every line with merged duplicates; an item shows "Fresh figs" with "Vijgen vers" under it in English).
- Each repair step: a test runs it twice; the second run changes nothing.
- Perf suite: the changed store reads and the batched item reads stay within AGENTS §7 budgets.
- Web visual gate: no new failures beyond the changed screens, whose references are re-captured.
- Live, on kompas-p8 with the owner: sign in to Lidl, AH and Jumbo (each shows connected); after the repair, the
  €49.93 and €86.83 Lidl receipts show their real lines and add up; Shops list shows Lidl once with its bank rows.

## 6. Delivery

Branch `shops-repair`, one PR. Opus 5.5 plans, reviews and does the hard parts (Lidl parser, AH redirect, repair
steps); Sonnet 5.5 subagents take well-specified tasks (prototype screens, strings, fixture tests), each checked before
it counts. An Opus final review of the whole branch; merge on the owner's word.

## 7. Risks

- Store APIs are unofficial and change without notice; the raw-source column and typed errors make the next break
  diagnosable rather than silent.
- The live checks need the owner's accounts and time; fixtures remove the need after one capture.
- The repair re-fetches up to ~90 days of receipts per store once; it runs in the background sync and survives being
  interrupted (it resumes by receipt id).
