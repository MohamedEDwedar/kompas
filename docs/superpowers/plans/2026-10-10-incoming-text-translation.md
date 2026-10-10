# Incoming text in the app language Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Every descriptive text that arrives from outside (the free-text part of a bank description, order and invoice lines from mail, agenda items read from mail, receipt lines with no product) shows in the app language, the original is never changed and can always be shown (a small line under it, an "Original" toggle per screen, a global "As received" setting), and nothing leaves the phone unmasked.

**Architecture:** A new module `src/integrations/translate/` (neutral interface `Engine`, one adapter `providers/google.ts`, chosen in `config/translate.json`, AGENTS section 6) holds masking, the Google client, the quality rules, the Jev meaning check and the flow (cache, same-language check, machine translation, checks, AI polish, store). The flow writes one new table `text_translations` (unique `(kind, source, lang)`), runs as a bounded sync step (`src/services/translate/step.ts`, at most 3 batches per sync) and lazily for a text that is shown without a row yet. Detail screens read their translations in the same query as their data (one indexed statement), lists add no per-row query, and `translateProducts` moves onto the same flow and still writes `products.name_en` / `name_ar`.

**Tech Stack:** Expo SDK 57, React Native 0.86, drizzle + expo-sqlite (better-sqlite3 in Jest), zod, TanStack Query, the model layer (`src/integrations/model`), the classifier layer (`src/integrations/classifier`), Jest, Playwright visual suite, the prototype build (`python prototype/build.py`).

**Spec:** `docs/superpowers/specs/2026-10-10-incoming-text-translation-design.md` (decisions D1 to D11) and `docs/superpowers/specs/2026-10-05-clarity-design.md` section 8 "Incoming text in the app language". Follows `AGENTS.md` (prototype first) and `CLAUDE.md`.

## Map of what exists (read at plan time, branch `clarity-c3`)

| Concern | Where it lives today | What this plan does |
|---|---|---|
| Model calls | `src/integrations/model/index.ts` `generate(db, req, { fetchImpl })`, `modelReady(db, task)`; `ModelTask` union in `model/types.ts`; `getTaskConfig` reads `ai.<task>` else `ai.default` (`model/config.ts`) | adds task `'translate'` to the union; it takes the owner's default model (Settings → Assistant), no preset change |
| Keys | `src/integrations/llm/secrets.ts` `getApiKey(id)` / `setApiKey(id, key)` store under `secretKey.llm(id)` = `llm.key.<id>` (`src/integrations/secrets/keys.ts`, pinned by `__tests__/keys.test.ts`) | the Google key is `getApiKey('google-translate')`, i.e. `llm.key.google-translate`; no new `secretKey` entry, no new storage name |
| Jev | `src/integrations/classifier/index.ts` `classifyBatched(db, { task, promptVersion }, items, pathOf, { fetch })`, `classifierReady(db)`, `band(task, confidence)` (`engine/bands.ts`), fakes in `classifier/testing.ts` (`fakeClassifierFetch`) | a Choice question per text (topic of the original, topic of the translation) in `src/integrations/ai/translateQuestions.ts`, banded with `band('translateCheck', confidence)` |
| Product names | `src/integrations/receipts/productNames.ts` `translateProducts(db, { fetchImpl })` on task `itemKinds`, prompt `llm/prompts/productNames.ts`, called from `services/sync/syncReceipts.ts` and `services/sync/steps/repairs.ts` | the function keeps its name and result (a count), runs on the shared flow, still writes `products.name_en` / `name_ar` |
| Schema and migrations | `src/data/schema.ts`; `src/data/migrations/0000..0040_*.sql`, registered by hand in `migrations.js` (`mNNNN` import and entry) and `meta/_journal.json`; `src/data/__tests__/testDb.ts` applies every journal entry in order | one new migration, the next free number (0041 at plan time) |
| Sync | `src/services/sync/SyncOrchestrator.ts` (`SyncDeps.steps`, `SyncChanges`), wired in `appSync.ts`; one-time repairs in `steps/repairs.ts` | one new step `translateIncoming` after `refineStores`, before `alerts` |
| Received text shown | `src/screens/TransactionDetail.tsx` (`CopyBlock` of `descriptionRaw`), `src/screens/ReceiptDetail.tsx` (`itemName` from `src/i18n/itemName.ts`), `src/components/sheets/Task.tsx` (`task.title`, `task.summary` from `src/hooks/useTasks.ts` `taskView`) | translation plus the original line and the toggle |
| Perf pins | `src/hooks/queryKeys.ts` (`QUERY_READS`, `WRITE_AREAS`), `src/hooks/__tests__/hooks.perf.test.ts` (`BUDGET.screenStmts = 15`, `sqlLog`) | new area `translations`; a pin per changed read |
| Backup | `src/integrations/backup/*` backs up the whole SQLite file (`db`) plus photos | a new table is in the backup automatically; the key (keystore) is not |
| Reset | `src/services/reset.ts` `resetEverything` | also deletes `text_translations` |
| Search | `src/data/repos/transactions.ts` `txSearchWhere` (display name and `description_raw`) | also matches the translation in the app language |

## Preconditions

This plan runs after C3 (`docs/superpowers/plans/2026-10-05-clarity-C3-app-structure.md`) is merged. Check before Task 1:

- `git branch --show-current` shows a branch cut from a `main` that contains the C3 merge (`git log --oneline main | grep -i "clarity c3"`).
- Settings → Assistant exists at `/settings/assistant`: `ls "app/(tabs)/settings"` shows `assistant.tsx` (C3 Task 12 renames the AI screen; the code file may still be `src/screens/settings/Ai.tsx`, `ls src/screens/settings | grep -i "^Ai\|Assistant"`).
- Settings → Language exists at `/settings/language` (`ls "app/(tabs)/settings"` shows `language.tsx`).
- If C3 named a file differently, use the new name everywhere this plan says `Ai.tsx` / `settings/ai.tsx`; the frame ids `settings-ai` and `settings-language` are unchanged (`grep -n "settings-ai\|settings-language" tools/design-sync/tests/routes.json`).
- `ls src/data/migrations | tail -3` : take the number after the highest as `NNNN` below (0041 at plan time; C-plans that ran before this one may have used it).

## Rulings

- Ruling: **the stored `text` keeps its `⟦n⟧` placeholders; the occurrence restores them** (design D2 says "with the masks restored") — one row serves every text with the same masked source ("Huur september ⟦1⟧" arrives with fifty different dates and amounts), so restoring into the row would show the first occurrence's date everywhere. The display restores from the occurrence's own text. A `user` edit is stored re-masked with the occurrence's own tokens. Cost if wrong: the `text` column reads differently from D2's table; one `restore()` call per display.
- Ruling: **`source` is the text after masking, before HTML wrapping** (placeholders `⟦n⟧`, names left plain) — the cache key must not change when the household gains a member; the `<span translate="no">` wrapping and HTML escaping happen only on the wire (`toWire`). Cost if wrong: a new member name would re-translate texts already stored; no other effect.
- Ruling: **`checked` gets a third value `flagged`** (D2 lists `ok`, `polished`) — a machine result the rules or Jev doubted, stored because no AI model was set up. A later step polishes up to 50 such rows when a model appears, instead of caching a poor result forever. Cost if wrong: one enum value and `repolishFlagged`.
- Ruling (controller review): **the free text of a bank description is the `Omschrijving:` field of a statement line, and for a row from the live bank link (Enable Banking) the unstructured remittance text the adapter stores** — research in Task 3 where that adapter keeps it (`src/integrations/bank/`) and extract it the same way; never the name, IBAN or card fields. Original ruling text follows. The free text of a statement line is the `Omschrijving:` field only — card lines (BEA, ECOM, GEA) and fields like `Naam:` carry the shop and person, which D3 never translates; an unlabelled line is left alone rather than risk sending a shop or a person. Cost if wrong: some rent-like lines without the label stay Dutch; widening is one regex.
- Ruling: **`transactions.text_source` (nullable text) holds the masked free text of a bank row** — D7 wants search to match the translation and the list query to join without a per-row query; the masked source is only known after extraction, so it is stored once on the row by the sync step (`''` = nothing to translate). A partial index serves the step's "not done yet" read. Cost if wrong: one column and one index; search by translation then needs a per-row recompute.
- Ruling: **the step translates into the app language only; a language switch is lazy** (D5) — receipt lines and agenda items use a per-kind, per-language cursor setting `translate.cursor.<kind>.<lang>`; a bank row is done once its `text_source` is set. A switched language fills as texts are shown (`useTranslateMissing`). Cost if wrong: texts not yet shown stay in their original until opened.
- Ruling: **a text that arrives already in the target language is stored with origin `same` and displays as received, with no original line** — Google's `detectedSourceLanguage` equal to the target. Cost if wrong: one extra row per Dutch text in the Dutch app.
- Ruling: **Google counts bytes sent as `wire.length`** (markup included, as Google bills) — the monthly counter `translate.chars.<yyyy-mm>` (Amsterdam month) is incremented after a successful request only. The stop is at 450,000 (`config/translate.json`). Cost if wrong: the counter is a little high.
- Ruling (controller review): **there is no `mail_subject` kind** — no screen shows a mail subject today (`grep -rn "\.subject" src` finds only the triage read in `data/repos/tasks.ts`), so the kind would be dead schema (YAGNI). The kinds are `tx_text`, `order_line`, `agenda_title`, `receipt_line`. Every task below that lists `mail_subject` drops it. Cost if wrong: one kind added when a screen shows a subject.
- Ruling (controller review): **the step translates `tasks` read from mail (`source = 'mail'`) and tasks shared by a partner (created by another household member)** — design D9: partners exchange originals and each phone translates into its own language, so a partner writing in Arabic is read in Dutch on the other phone. The owner's own typed to-dos are not incoming text. Text already in the app language costs one row with origin `same`. Cost if wrong: one `where` clause.
- Ruling: **a receipt line is translated only when it has no product** (`receipt_items.product_id is null`) — lines with a product show `products.name_en/name_ar` (and the printed line under it, as today). Kind is `order_line` for a mail receipt (`receipts.source = 'mail'`), else `receipt_line`.
- Ruling: **products go through the flow as kind `receipt_line`, so their short names reach the AI polish** (rule 4 flags receipt lines of three words or fewer) — this keeps today's behaviour (the model names the product and keeps brands) while Google does the first pass. With a Google key and no model, the machine result is written to the columns. Cost if wrong: a plainer product name until a model is set.
- Ruling: **when Google is over its monthly stop or has no key, the AI-only path translates** (D6): the `translate` task is asked with `machine: null`. With neither, nothing is stored and the original shows.
- Ruling: **the Original toggle is local screen state, not persisted** — D7 says "per screen". The global "As received" setting is the persisted choice (`translate.mode` = `mine` | `original`). Cost if wrong: one `useState`.
- Ruling: **the transaction frame that shows the block is `tx-detail-commit` (rent, `Omschrijving: Huur september`)**, not `tx-detail` (D11 names `tx-detail`): the demo row of `tx-detail` is a card payment with no free text, so a translated line cannot appear there without changing its reference image. `tx-detail` stays as it is. Cost if wrong: one more demo row and reference.
- Ruling: **a sheet `sh-translation-edit` is added to the prototype** (D8 needs somewhere to edit; D11's list does not name it) — title, text field, Save, and "Restore automatic" (only for a `user` row). Cost if wrong: one sheet.
- Ruling (controller review): **the Google key travels in the `x-goog-api-key` request header, never in the URL** — a URL ends up in proxies, crash reports and logs; Google's v2 REST API accepts the header. `providers/google.ts` sets it; its test asserts the URL has no `key=`. Cost if wrong: one header line.

## Global Constraints

- No regex lookbehind (`(?<=`, `(?<!`) and no Unicode property escapes (`\p{…}`) in app code: Hermes support is not verified in this repo, and Jest runs on Node, so a test would not catch a Hermes failure. Use explicit character classes and capture groups (controller review). This replaces the lookbehind and `\p{L}` uses in Task 3's masking code.

- No inline user-facing strings: every string is a dictionary id (`t('…')`, composed sentences in `src/i18n/compose.ts` with a rule in the prototype). New text is written in English in the prototype; Dutch and Arabic at the anchors in `prototype/parts/10-extra-i18n.html`.
- No hex or rgb literals outside `theme/` and `design/`; logical RTL props only (`marginStart`, `paddingEnd`, `start`/`end`, `textAlign: 'auto'`, never left/right); icons and the chevron mirror as the existing components do.
- Never hand-edit `theme/`, `i18n/`, `design/`; regenerate (`node tools/design-sync/extract.mjs && node tools/design-sync/gen-theme.mjs && node tools/design-sync/gen-strings.mjs`).
- A translated text is Arabic and mirrors normally; a kept original or a `translate="no"` name inside it is wrapped in `⁨` and `⁩` (the dictionary's rule in AGENTS section 3).
- Never log or store in `llm_calls` a key, a URL carrying the key, a raw bank description, a receipt line or a translated text. Errors carry a code only (`TranslateError.code`).
- The Google key lives only in the OS keystore through `src/integrations/llm/secrets.ts` (`getApiKey('google-translate')`), never in `settings`, logs or a backup.
- Privacy (D4): amounts, IBANs, card numbers, long digit runs, e-mail addresses and dates are replaced by `⟦n⟧` before anything leaves the phone; shop names and household member names are wrapped `<span translate="no">`; a text that is only placeholders, or longer than 500 characters after masking, is not sent; mail bodies never reach this path.
- `text_translations` is never shared; sharing code is not touched.
- Providers and adapters (AGENTS section 6): feature code imports `@/integrations/translate` only; only `providers/google.ts` knows the wire format (pinned by `translate/__tests__/boundary.test.ts`).
- Performance (AGENTS section 7): a detail screen reads its translations in one indexed statement (perf pin, Task 9); the list queries add no per-row query; the sync step does one read and returns when nothing is set up; no translation call runs on the start path or is awaited on a tap.
- Jest caches `.sql` migrations: run `npx jest --clearCache` once after adding the migration, before any DB test.
- Commits end with `Co-Authored-By: Claude Sonnet 5.5 <noreply@anthropic.com>`.

## Review Focus

1. **A private value reaches Google.** An amount, IBAN, date, e-mail or long digit run in a bank line or a receipt line must be a `⟦n⟧` placeholder in the request body, in Latin and Arabic-Indic digits, and the request for a text that is only tokens must not exist (Task 3, Task 7). Pinned by: `mask.test.ts` ("prepare: what leaves the phone") and `flow.test.ts` ("masked, sent once", "only placeholders is never sent"); the step test greps the request for the IBAN, date and shop name.
2. **A cached row serves the wrong occurrence.** Fifty "Huur september" rows share one row but each shows its own date and amount; a lost or duplicated placeholder in Google's answer rejects the row instead of storing it (Task 3, Task 7). Pinned by: `flow.test.ts` ("restored per occurrence", "a placeholder lost in the answer is rejected") and `read.test.ts` ("the same row serves another date").
3. **The owner's edit is overwritten.** A `user` row is never replaced by a sync, a lazy run, a polish or a second batch; "Restore automatic" deletes only a `user` row (Task 2, Task 11). Pinned by: `textTranslations.test.ts` ("a user row wins"), `flow.test.ts` ("a user row is never overwritten") and `edit.test.ts` ("the edit wins everywhere", "Restore automatic never touches an automatic row").
4. **A failure that silently eats a quota or a text.** 429, 401/403, network down and the 450,000 stop store nothing and keep the original on screen; the monthly counter counts only requests that succeeded; a 401/403 raises the quiet Settings note (Task 4, Task 7, Task 10). Pinned by: `flow.test.ts` ("failures store nothing", "the cost guard"), `google.test.ts` (coded errors, no key in the message) and `Ai.test.tsx` ("a refused key shows the quiet note").
5. **A screen flashes or goes slow.** A missing translation shows the original with no placeholder, a detail screen adds exactly one translation statement, a list adds none, and "As received" sends nothing and shows originals everywhere (Task 9, Task 10, Task 12). Pinned by: `read.test.ts` ("not translated yet", "As received", one statement per kind), `incomingText.test.ts` (one translation statement per detail screen, none for a card line), `transactionsTranslationSearch.test.ts` ("without a search the list reads no translation") and `step.perf.test.ts`.

## Lanes and order

| Lane | Tasks | Starts after | Notes |
|---|---|---|---|
| A prototype | 1 | Preconditions | frames, dictionaries, references; every code task that shows UI waits for it |
| B data | 2 | Preconditions | schema, migration, repo; independent of A |
| C pure core | 3 (masking and extraction), 4 (client, key, cost guard), 5 (quality and Jev), 6 (AI task) | Preconditions; 5 and 6 need the types file from Task 3 | 3 first within the lane (it creates `types.ts`); 4, 5, 6 then run in parallel |
| D flow | 7 (flow and sync step), 8 (products) | 2, 3, 4, 5, 6 | 8 after 7 |
| E display | 9 (read service, hooks, components, screens), 11 (corrections) | 1, 2, 3, 7 | 11 after 9 |
| F settings | 10 (Language row, Translation row and sheet, usage) | 1, 4 | parallel with D and E |
| G close | 12 (search, reset, gate) | all | last |

Merge order is the task order. Within a lane tasks run in parallel where the table says so; the main session reviews each diff against the Review Focus before a merge.

---

## Preflight

- [ ] **P1: Baseline.** `git status` shows only your branch's files; `npx tsc --noEmit`, `npm test -- --ci`, `node tools/design-sync/check-drift.mjs` all green. Record any pre-existing red.
- [ ] **P2: Confirm what the plan relies on.**
  `grep -n "export async function generate\|export async function modelReady" src/integrations/model/index.ts`;
  `grep -n "export async function classifyBatched" src/integrations/classifier/index.ts`;
  `grep -n "export const getApiKey\|export async function getApiKey" src/integrations/llm/secrets.ts`;
  `grep -n "export function txSearchWhere" src/data/repos/transactions.ts`;
  `grep -n "export function amsterdamDay" src/lib/dates.ts`;
  `grep -n "export function sourceNumber" src/lib/format.ts`;
  `grep -n "refineStores" src/services/sync/appSync.ts`.
  If any was renamed by C0 to C3, use the new name in the tasks below.
- [ ] **P3: Clear the Jest cache.** `npx jest --clearCache` (migrations are cached as text).

---

### Task 1: Prototype frames, dictionaries, references

Lane A. Prototype first (AGENTS section 5). Frames: `tx-detail-commit`, `receipt-detail`, `receipt-detail-mail`, `sh-task`, `settings-language`, `settings-ai`, and two new sheets `sh-translation` and `sh-translation-edit`.

**Files:**
- Modify: `prototype/parts/areas/money-screens.html`, `prototype/parts/areas/agenda-sheets.html`, `prototype/parts/areas/settings-screens.html`, `prototype/parts/areas/settings-sheets.html`, `prototype/parts/1-head.html` (CSS), `prototype/parts/7-js.html` (the toggle), `prototype/parts/10-extra-i18n.html` (NL, AR, RULES, AR_RULES), `tools/design-sync/tests/routes.json` (two sheet entries), `kompas-ui-spec.md` (the relevant section 5.x), then regenerated `design/`, `i18n/`, `prototype/kompas.html`
- Test: `node tools/design-sync/check-drift.mjs`, `node tools/clarity/audit.mjs names`, `node tools/clarity/audit.mjs structure`, `node tools/clarity/audit.mjs i18n`

**Interfaces:**
- Produces (prototype `data-component` names the code components copy): `OriginalToggle` (a header text button, `aria-pressed`), `OriginalLine` (the translated text with the received text small underneath), `TranslationSheet` (`Sheet/Translation`), `TranslationEditSheet` (`Sheet/TranslationEdit`), `IncomingTextPicker` (two rows on Language).
- Produces (English source strings, each needs NL and AR at the anchors): `Original`, `Translated`, `Description`, `Incoming text`, `In my language`, `As received`, `Bank lines, receipts and mail are shown in your language.`, `Nothing is sent for translation. Texts show as they were received.`, `Translation`, `Google Translate key`, `Test translation`, `Translation works`, `Translation key not accepted`, `Used this month`, `Edit translation`, `Restore automatic`, `Save`, `Google Translate`, `Short descriptions, item names and mail subjects, with amounts, IBANs and dates removed`, `Translation is off`, `Translation is on`, and the composed sentence `12.400 of 500.000 characters used this month`.

- [ ] **Step 1: Read the references and the surrounding markup.** Open `design/reference/en/tx-detail-commit.png`, `receipt-detail.png`, `receipt-detail-mail.png`, `sh-task.png`, `settings-language.png`, `settings-ai.png`, and read `prototype/parts/areas/money-screens.html` (the three screens, `id="s-tx-detail-commit"`, `s-receipt-detail`, `s-receipt-detail-mail`), `agenda-sheets.html` (`id="sh-task"`), `settings-screens.html` (`s-settings-language` line 422, `s-settings-ai` line 91). Find how the prototype switches language for CSS: `grep -n "documentElement.lang\|data-lang\|setLang" prototype/parts/9-i18n.html prototype/parts/7-js.html | head`.

- [ ] **Step 2: The toggle behaviour and its CSS.** In `prototype/parts/1-head.html` add (next to the other component CSS):

```css
/* Incoming text: the translated text shows by default, the received text small under it; the header toggle shows the received text only. */
.screen:not([data-original="1"]) [data-or], .sheet:not([data-original="1"]) [data-or]{display:none}
.screen[data-original="1"] [data-tr], .sheet[data-original="1"] [data-tr]{display:none}
.orig{display:block}
html[lang="nl"] .orig[lang="nl"]{display:none}
/* A toggle whose original is Dutch has nothing to show in the Dutch app (the app hides it the same way: no printed difference). */
html[lang="nl"] .dutch[data-component="OriginalToggle"]{display:none}
```

In `prototype/parts/7-js.html` add:

```js
function originalToggle(btn){
  var host = btn.closest('.screen, .sheet');
  var on = host.getAttribute('data-original') !== '1';
  host.setAttribute('data-original', on ? '1' : '0');
  btn.setAttribute('aria-pressed', on ? 'true' : 'false');
  btn.textContent = on ? 'Translated' : 'Original';
}
```

(Keep the prototype's own function style; if `7-js.html` wraps functions in an IIFE or registers them on `window`, do the same.)

- [ ] **Step 3: `tx-detail-commit` (the rent row).** In `s-tx-detail-commit`, give the header the toggle and add the Description block above "Bank description":

```html
<div class="header sub"><button class="back" onclick="back()"><svg class="i"><use href="#i-chev-l"/></svg>Transactions</button><div class="spacer" style="flex:1"></div><button class="btn text dutch" data-component="OriginalToggle" aria-pressed="false" onclick="originalToggle(this)">Original</button></div>
```

```html
<div class="section-header"><span class="t-section">Description</span></div>
<button class="row" data-component="OriginalLine" onclick="openSheet('sh-translation-edit')" style="border-top:1px solid var(--color-rule);border-bottom:1px solid var(--color-rule)">
  <div class="main"><div class="l1"><span class="name" data-tr>Rent September</span><span class="name" data-or translate="no" lang="nl">Huur september</span></div><div class="l2 orig" data-tr translate="no" lang="nl">Huur september</div></div>
</button>
```

- [ ] **Step 4: `receipt-detail`.** Add the same header toggle button, without the `dutch` class (a shop print differs from the product name in Dutch too), to the header of `s-receipt-detail` (before the `Edit` button, after the spacer). In its item rows that show a printed line under a translated name (`Chicken fillet 500g` over `AH Kipfilet 500g`), wrap the two lines so the toggle swaps them:

```html
<span class="name"><span data-tr>Chicken fillet 500g</span><span data-or translate="no" lang="nl">AH Kipfilet 500g</span><br><span class="t-meta ink-2" data-tr translate="no" lang="nl">AH Kipfilet 500g</span></span>
```

Do this for every row whose name differs from its printed line (those rows carry a second `t-meta` line today; rows with the same name stay untouched).

- [ ] **Step 5: `receipt-detail-mail`.** Same header toggle, with the `dutch` class (in Dutch the received line equals the shown one); make the two bol.com lines show a translated name over the received Dutch line:

```html
<button class="item-row" data-component="ReceiptItemRow" onclick="openSheet('sh-item-edit')"><span class="name"><span data-tr>Desk lamp</span><span data-or translate="no" lang="nl">Bureaulamp</span><br><span class="t-meta ink-2" data-tr translate="no" lang="nl">Bureaulamp</span></span><span class="t-amount">€ 46,50</span></button>
<button class="item-row" data-component="ReceiptItemRow" onclick="openSheet('sh-item-edit')"><span class="name"><span data-tr>Batteries AA 8-pack</span><span data-or translate="no" lang="nl">Batterijen AA 8 stuks</span><br><span class="t-meta ink-2" data-tr translate="no" lang="nl">Batterijen AA 8 stuks</span></span><span class="t-amount">€ 15,00</span></button>
```

- [ ] **Step 6: `sh-task`.** The sheet's title and summary were typed as Dutch with `translate="no"`; make them the translation with the received text under them, and a toggle chip next to the title:

```html
<div class="sheet" id="sh-task" hidden data-component="Sheet/Task">
  <div class="handle"></div>
  <div class="sheet-body">
    <div style="display:flex;align-items:flex-start;gap:8px"><div class="t-title" style="flex:1"><span data-tr>Dentist: check-up</span><span data-or translate="no" lang="nl">Tandarts — controle</span></div><button class="btn text dutch" data-component="OriginalToggle" aria-pressed="false" onclick="originalToggle(this)">Original</button></div>
    <div class="t-meta ink-2 orig" data-tr translate="no" lang="nl" style="margin-top:2px">Tandarts — controle</div>
    <div class="t-meta ink-2" style="margin-top:4px"><span data-tr>Half-yearly check-up; bring your care pass.</span><span data-or translate="no" lang="nl">Halfjaarlijkse controle; neem je zorgpas mee.</span></div>
```

Keep the rest of the sheet (the list of `kv` rows, the sticky buttons) exactly as it is.

- [ ] **Step 7: `settings-language`.** After the Theme picker and before the Digits field (so Arabic keeps its Digits section last), add:

```html
<div class="section-header"><span class="t-section">Incoming text</span></div>
<div class="list card lang-list" data-component="IncomingTextPicker">
  <button class="row" data-incoming="mine" aria-pressed="true" onclick="digitsPress(this)"><div class="main"><div class="l1"><span class="name">In my language</span></div><div class="l2">Bank lines, receipts and mail are shown in your language.</div></div><span class="pick"><svg class="i"><use href="#i-check"/></svg></span></button>
  <button class="row" data-incoming="original" aria-pressed="false" onclick="digitsPress(this)"><div class="main"><div class="l1"><span class="name">As received</span></div><div class="l2">Nothing is sent for translation. Texts show as they were received.</div></div><span class="pick"></span></button>
</div>
```

(Reuse whatever pressed-state handler the digits rows use; `digitsPress` is the digits one, so copy its body into a sibling `incomingPress(btn)` if it reads `data-digits`.)

- [ ] **Step 8: `settings-ai` and the two sheets.** In `s-settings-ai` add a "Translation" section after the Answers section (before "What is sent"):

```html
<div class="section-header"><span class="t-section">Translation</span></div>
<div class="list card">
  <button class="row two" onclick="openSheet('sh-translation')"><div class="main"><div class="l1"><span class="name">Google Translate key</span></div><div class="l2">Translation is off</div></div><svg class="i chev"><use href="#i-chev-r"/></svg></button>
</div>
<div class="t-meta c-over" hidden style="margin-top:8px">Translation key not accepted</div>
```

and a third row in "What is sent":

```html
<div class="row two"><div class="main"><div class="l1"><span class="name">Google Translate</span></div><div class="l2">Short descriptions, item names and mail subjects, with amounts, IBANs and dates removed</div></div></div>
```

In `prototype/parts/areas/settings-sheets.html` add two sheets following the markup of `sh-ai-test` (handle, `sheet-body`, `sticky`):

```html
<div class="sheet" id="sh-translation" hidden data-component="Sheet/Translation">
  <div class="handle"></div>
  <div class="sheet-body">
    <div class="t-title">Translation</div>
    <div class="list card" style="margin-top:12px">
      <div class="row"><div class="main"><div class="l1"><span class="name">Google Translate key</span></div></div><span class="val">not set</span><button class="btn text">Paste</button><button class="btn text" hidden>Forget</button></div>
      <button class="row" onclick="toast('Paste a key first')"><div class="main"><div class="l1"><span class="name c-action">Test translation</span></div></div></button>
      <div class="row"><div class="main"><div class="l1"><span class="name">Used this month</span></div></div><span class="val">12.400 of 500.000 characters used this month</span></div>
    </div>
    <p class="t-meta ink-2" style="margin:8px 4px 0">Your own key from Google Cloud. Kompas stops at 450.000 characters a month.</p>
  </div>
</div>
<div class="sheet" id="sh-translation-edit" hidden data-component="Sheet/TranslationEdit">
  <div class="handle"></div>
  <div class="sheet-body">
    <div class="t-title">Edit translation</div>
    <div class="t-meta ink-2 orig" translate="no" lang="nl" style="margin-top:4px">Huur september</div>
    <input class="input" value="Rent September" style="margin-top:12px">
    <button class="btn text" style="margin-top:8px;padding:0" hidden>Restore automatic</button>
  </div>
  <div class="sticky"><div class="btn-row" style="margin-top:0"><button class="btn primary" onclick="closeSheet()">Save</button></div></div>
</div>
```

Copy the exact input and row classes from a sibling sheet that has a text field (`grep -n 'class="input' prototype/parts/areas/*-sheets.html | head -3`); the markup above is the shape, the class names come from there. The amounts and counts in the usage row are written in the source notation (`12.400`).

- [ ] **Step 9: Dictionaries.** At the anchors in `prototype/parts/10-extra-i18n.html` add (above `/* NL anchor … */` in `Object.assign(NL, {`):

```js
  'Original': 'Origineel',
  'Translated': 'Vertaald',
  'Description': 'Omschrijving',
  'Incoming text': 'Binnenkomende tekst',
  'In my language': 'In mijn taal',
  'As received': 'Zoals ontvangen',
  'Bank lines, receipts and mail are shown in your language.': 'Bankregels, bonnen en e-mail worden in jouw taal getoond.',
  'Nothing is sent for translation. Texts show as they were received.': 'Er wordt niets ter vertaling verstuurd. Teksten staan er zoals ze binnenkwamen.',
  'Translation': 'Vertaling',
  'Google Translate key': 'Google Translate-sleutel',
  'Test translation': 'Vertaling testen',
  'Translation works': 'Vertaling werkt',
  'Translation key not accepted': 'Vertaalsleutel niet geaccepteerd',
  'Used this month': 'Deze maand gebruikt',
  'Edit translation': 'Vertaling aanpassen',
  'Restore automatic': 'Automatisch herstellen',
  'Google Translate': 'Google Translate',
  'Short descriptions, item names and mail subjects, with amounts, IBANs and dates removed': 'Korte omschrijvingen, productnamen en e-mailonderwerpen, zonder bedragen, IBAN\'s en datums',
  'Translation is off': 'Vertaling staat uit',
  'Translation is on': 'Vertaling staat aan',
  'Your own key from Google Cloud. Kompas stops at 450.000 characters a month.': 'Je eigen sleutel van Google Cloud. Kompas stopt bij 450.000 tekens per maand.',
  'Dentist: check-up': 'Tandarts — controle',
  'Half-yearly check-up; bring your care pass.': 'Halfjaarlijkse controle; neem je zorgpas mee.',
  'Rent September': 'Huur september',
  'Desk lamp': 'Bureaulamp',
  'Batteries AA 8-pack': 'Batterijen AA 8 stuks',
```

and in `Object.assign(AR, {` above `/* AR anchor … */`:

```js
  'Original': 'الأصل',
  'Translated': 'المترجَم',
  'Description': 'الوصف',
  'Incoming text': 'النص الوارد',
  'In my language': 'بلغتي',
  'As received': 'كما ورد',
  'Bank lines, receipts and mail are shown in your language.': 'تُعرض أسطر البنك والإيصالات والبريد بلغتك.',
  'Nothing is sent for translation. Texts show as they were received.': 'لا يُرسل شيء للترجمة. تظهر النصوص كما وردت.',
  'Translation': 'الترجمة',
  'Google Translate key': 'مفتاح Google Translate',
  'Test translation': 'اختبار الترجمة',
  'Translation works': 'الترجمة تعمل',
  'Translation key not accepted': 'مفتاح الترجمة غير مقبول',
  'Used this month': 'المستخدم هذا الشهر',
  'Edit translation': 'تعديل الترجمة',
  'Restore automatic': 'استعادة التلقائي',
  'Google Translate': 'Google Translate',
  'Short descriptions, item names and mail subjects, with amounts, IBANs and dates removed': 'أوصاف قصيرة وأسماء أصناف وعناوين بريد، بعد حذف المبالغ وأرقام IBAN والتواريخ',
  'Translation is off': 'الترجمة متوقفة',
  'Translation is on': 'الترجمة مفعّلة',
  'Your own key from Google Cloud. Kompas stops at 450.000 characters a month.': 'مفتاحك الخاص من Google Cloud. يتوقف Kompas عند 450.000 حرف شهريًا.',
  'Dentist: check-up': 'طبيب الأسنان: فحص',
  'Half-yearly check-up; bring your care pass.': 'فحص نصف سنوي؛ أحضر بطاقة الرعاية.',
  'Rent September': 'إيجار سبتمبر',
  'Desk lamp': 'مصباح مكتب',
  'Batteries AA 8-pack': 'بطاريات AA عبوة من 8',
```

If any of these English keys already exists in `NL` (a duplicate key silently wins the last one), `grep -n "'Description':\|'Original':\|'Translation':\|'Save':" prototype/parts/10-extra-i18n.html prototype/parts/9-i18n.html` first and drop the duplicates. The composed usage sentence is a rule pair; add above `/* RULES anchor … */` in `RULES.push(`:

```js
  [/^([\d.]+) of ([\d.]+) characters used this month$/, '$1 van $2 tekens deze maand gebruikt'],
```

and its partner at the same index above `/* AR_RULES anchor … */`:

```js
  [/^([\d.]+) of ([\d.]+) characters used this month$/, 'تم استخدام $1 من $2 حرفًا هذا الشهر'],
```

- [ ] **Step 10: Routes for the two new sheets.** In `tools/design-sync/tests/routes.json` add next to `sh-ai-test`:

```json
    "sh-translation": { "route": "/?sheet=sh-translation", "status": "done", "label": "Translation" },
    "sh-translation-edit": { "route": "/?sheet=sh-translation-edit", "status": "done", "label": "TranslationEdit" },
```

(Match the file's own formatting: the existing entries are multi-line objects. Set `done` only when Task 9 and Task 10 land; until then leave `"planned"` locally and run the drift check with `KOMPAS_ALL=1` unset. The PR that merges Task 9 and 10 must show `done`.)

- [ ] **Step 11: Rebuild, audit, regenerate.**
  `python prototype/build.py`
  `node tools/clarity/audit.mjs names && node tools/clarity/audit.mjs structure && node tools/clarity/audit.mjs i18n`
  Expected: no new findings (a finding names the frame and rule; fix the markup).
  `node tools/design-sync/extract.mjs && node tools/design-sync/capture-run.mjs && node tools/design-sync/gen-theme.mjs && node tools/design-sync/gen-strings.mjs && node tools/design-sync/gen-icons.mjs`
  `node tools/design-sync/check-drift.mjs` -> clean except the two new sheets still `planned`.
  Open the rebuilt `prototype/kompas.html` in the three languages for the seven frames; the Original toggle swaps the lines; in Dutch the Dutch original line is hidden; in Arabic nothing mirrors wrongly (the Dutch lines sit in their own isolate because of `translate="no" lang="nl"`).

- [ ] **Step 12: UI spec.** In `kompas-ui-spec.md` add to the section 5.x of each of the six frames one line each: "Received text shows translated, the received text small under it; header toggle Original/Translated" and the new sections on Settings → Language and Assistant. Do not touch section 12.2 of `kompas-build-spec.md`.

- [ ] **Step 13: Commit.**

```bash
git add prototype kompas-ui-spec.md design i18n tools/design-sync/tests/routes.json
git commit -m "Incoming text: prototype frames (original line, Original toggle, Incoming text, Translation row and sheets), three languages" -m "Co-Authored-By: Claude Sonnet 5.5 <noreply@anthropic.com>"
```

---

### Task 2: Migration, schema and repo for `text_translations`

Lane B. Parallel with Task 1.

**Files:**
- Create: `src/data/migrations/NNNN_incoming_text_translation.sql` (generated), `src/data/migrations/meta/NNNN_snapshot.json` (generated), `src/data/repos/textTranslations.ts`
- Modify: `src/data/schema.ts` (new table and `transactions.textSource`), `src/data/migrations/migrations.js` (register `mNNNN`), `src/data/migrations/meta/_journal.json` (generated entry), `src/data/repos/index.ts` (export), `src/data/demo/seed.ts` (`ORDER` gains `'textTranslations'`: a test asserts it covers every schema table exactly once)
- Test: `src/data/repos/__tests__/textTranslations.test.ts`

**Interfaces:**
- Produces:
  - `type TextKind = 'tx_text' | 'order_line' | 'agenda_title' | 'receipt_line'`; `type Origin = 'machine' | 'ai' | 'user' | 'same'`; `type Checked = 'ok' | 'polished' | 'flagged'`; `type TranslationRow = typeof textTranslations.$inferSelect`; `type NewTranslation = { kind: TextKind; source: string; sourceLang: string | null; lang: string; text: string; origin: Origin; checked: Checked }`
  - `getTranslations(db: Db, kind: TextKind, sources: string[], lang: string): Promise<Map<string, TranslationRow>>` (chunks of 200 sources, one statement per chunk)
  - `putTranslations(db: Db, rows: NewTranslation[], now: Date): Promise<number>` (insert, existing `(kind, source, lang)` untouched, returns rows inserted)
  - `setUserTranslation(db: Db, v: { kind: TextKind; source: string; lang: string; text: string; sourceLang?: string | null }, now: Date): Promise<void>` (upsert, origin `user`, checked `ok`)
  - `restoreAutomatic(db: Db, kind: TextKind, source: string, lang: string): Promise<void>` (deletes only an `origin = 'user'` row)
  - `flaggedRows(db: Db, lang: string, limit: number): Promise<TranslationRow[]>` (`checked = 'flagged'` and `origin = 'machine'`, oldest first)
  - `polishRow(db: Db, id: number, text: string, now: Date): Promise<void>` (sets `origin = 'ai'`, `checked = 'polished'`, only where `origin <> 'user'`)
  - `memberNames(db: Db): Promise<string[]>` (names of household members not removed)
- Consumes: `Db` from `src/data/db`; `shareMembers` from `src/data/schema`.

- [ ] **Step 1: Write the failing test** `src/data/repos/__tests__/textTranslations.test.ts`

```ts
import { makeTestDb } from '@/data/__tests__/testDb';
import { shareMembers } from '@/data/schema';
import { flaggedRows, getTranslations, memberNames, polishRow, putTranslations, restoreAutomatic, setUserTranslation, type NewTranslation } from '../textTranslations';

const NOW = new Date('2026-10-10T09:00:00Z');
const row = (over: Partial<NewTranslation> = {}): NewTranslation => ({ kind: 'tx_text', source: 'Huur september', sourceLang: 'nl', lang: 'en', text: 'Rent September', origin: 'machine', checked: 'ok', ...over });

test('a distinct text is stored once; a second insert of the same (kind, source, lang) changes nothing', async () => {
  const { db } = makeTestDb();
  expect(await putTranslations(db, [row()], NOW)).toBe(1);
  expect(await putTranslations(db, [row({ text: 'Something else' })], NOW)).toBe(0);
  const got = await getTranslations(db, 'tx_text', ['Huur september', 'unknown'], 'en');
  expect([...got.keys()]).toEqual(['Huur september']);
  expect(got.get('Huur september')!.text).toBe('Rent September');
});

test('the same source in another kind or language is another row', async () => {
  const { db } = makeTestDb();
  await putTranslations(db, [row(), row({ lang: 'ar', text: 'إيجار سبتمبر' }), row({ kind: 'receipt_line', text: 'Rent Sept.' })], NOW);
  expect((await getTranslations(db, 'tx_text', ['Huur september'], 'ar')).get('Huur september')!.text).toBe('إيجار سبتمبر');
  expect((await getTranslations(db, 'receipt_line', ['Huur september'], 'en')).get('Huur september')!.text).toBe('Rent Sept.');
});

test('a user row wins: it replaces the automatic row, no later insert or polish touches it, restore deletes only it', async () => {
  const { db } = makeTestDb();
  await putTranslations(db, [row({ checked: 'flagged' })], NOW);
  const id = (await getTranslations(db, 'tx_text', ['Huur september'], 'en')).get('Huur september')!.id;
  await setUserTranslation(db, { kind: 'tx_text', source: 'Huur september', lang: 'en', text: 'Rent for September' }, NOW);
  expect(await putTranslations(db, [row({ text: 'Machine again' })], NOW)).toBe(0);
  await polishRow(db, id, 'AI text', NOW);
  const mine = (await getTranslations(db, 'tx_text', ['Huur september'], 'en')).get('Huur september')!;
  expect([mine.text, mine.origin]).toEqual(['Rent for September', 'user']);
  await restoreAutomatic(db, 'tx_text', 'Huur september', 'en');
  expect((await getTranslations(db, 'tx_text', ['Huur september'], 'en')).size).toBe(0);
  await putTranslations(db, [row()], NOW);
  await restoreAutomatic(db, 'tx_text', 'Huur september', 'en'); // an automatic row is not a user row: it stays
  expect((await getTranslations(db, 'tx_text', ['Huur september'], 'en')).size).toBe(1);
});

test('flagged machine rows are listed oldest first and polishing marks them polished', async () => {
  const { db } = makeTestDb();
  await putTranslations(db, [row({ source: 'a', checked: 'flagged' }), row({ source: 'b', checked: 'ok' }), row({ source: 'c', checked: 'flagged' })], NOW);
  const flagged = await flaggedRows(db, 'en', 10);
  expect(flagged.map((r) => r.source)).toEqual(['a', 'c']);
  await polishRow(db, flagged[0].id, 'Polished', NOW);
  expect((await flaggedRows(db, 'en', 10)).map((r) => r.source)).toEqual(['c']);
  const p = (await getTranslations(db, 'tx_text', ['a'], 'en')).get('a')!;
  expect([p.text, p.origin, p.checked]).toEqual(['Polished', 'ai', 'polished']);
});

test('more than 200 sources are read in chunks and all come back', async () => {
  const { db } = makeTestDb();
  const rows = Array.from({ length: 450 }, (_, i) => row({ source: `s${i}`, text: `t${i}` }));
  await putTranslations(db, rows, NOW);
  const got = await getTranslations(db, 'tx_text', rows.map((r) => r.source), 'en');
  expect(got.size).toBe(450);
});

test('memberNames lists the household members that are not removed', async () => {
  const { db } = makeTestDb();
  const base = { color: 'vers', publicKey: 'k', joinedAt: 't' };
  await db.insert(shareMembers).values([{ id: 'a', name: 'Sara', ...base }, { id: 'b', name: 'Omar', removedAt: 't', ...base }]);
  expect(await memberNames(db)).toEqual(['Sara']);
});
```

- [ ] **Step 2: Run it to see it fail.** `npx jest --clearCache && npx jest src/data/repos/__tests__/textTranslations.test.ts` -> FAIL `Cannot find module '../textTranslations'`.

- [ ] **Step 3: Schema.** In `src/data/schema.ts` add the table (after `priceVerdicts`, before the sharing tables) and the column on `transactions`:

```ts
// Incoming text in the app language (design 2026-10-10): one translation per distinct masked source text, kind and
// target language. `source` is the masked text (placeholders ⟦n⟧, no names wrapped); `text` keeps the placeholders and
// is restored from the occurrence at display. A `user` row is the owner's edit and is never replaced. Never shared.
export const textTranslations = sqliteTable('text_translations', {
  id: integer('id').primaryKey({ autoIncrement: true }),
  kind: text('kind', { enum: ['tx_text', 'order_line', 'agenda_title', 'receipt_line'] }).notNull(),
  source: text('source').notNull(),
  sourceLang: text('source_lang'),
  lang: text('lang').notNull(),
  text: text('text').notNull(),
  origin: text('origin', { enum: ['machine', 'ai', 'user', 'same'] }).notNull(),
  checked: text('checked', { enum: ['ok', 'polished', 'flagged'] }).notNull(),
  createdAt: text('created_at').notNull(),
  updatedAt: text('updated_at').notNull(),
}, (t) => [uniqueIndex('text_translations_key_idx').on(t.kind, t.source, t.lang)]);
```

Add to the `transactions` table definition, next to its other nullable text columns:

```ts
  // The masked free text of the bank description (the "Omschrijving:" field), set by the translation step; '' = nothing to translate, null = not looked at yet.
  textSource: text('text_source'),
```

and in the table's index list: `index('transactions_text_source_idx').on(t.id).where(sql\`text_source is null\`)` (copy the `sql` import and the style from the `mailMessages` partial index). Add `textTranslations` to the exported `schema` object at the bottom of the file.

- [ ] **Step 4: Generate and register the migration.**
  `npx drizzle-kit generate --name incoming_text_translation`
  Open `src/data/migrations/NNNN_incoming_text_translation.sql`: it must contain exactly `CREATE TABLE text_translations`, `CREATE UNIQUE INDEX text_translations_key_idx`, `ALTER TABLE transactions ADD text_source text` and the partial index `transactions_text_source_idx ... WHERE text_source is null`, nothing else. Register it in `src/data/migrations/migrations.js` exactly like the lines above it: `import mNNNN from './NNNN_incoming_text_translation.sql';` after the last import and `mNNNN` as the last entry of the exported `migrations` object (check the file's tail with `tail -12 src/data/migrations/migrations.js`). `meta/_journal.json` and the snapshot are written by drizzle-kit; `git diff --stat` shows both.

- [ ] **Step 5: Implement the repo** `src/data/repos/textTranslations.ts`

```ts
import { and, asc, eq, inArray, isNull, ne, sql } from 'drizzle-orm';
import type { Db } from '../db';
import { shareMembers, textTranslations } from '../schema';

export type TranslationRow = typeof textTranslations.$inferSelect;
export type TextKind = TranslationRow['kind'];
export type Origin = TranslationRow['origin'];
export type Checked = TranslationRow['checked'];
export interface NewTranslation { kind: TextKind; source: string; sourceLang: string | null; lang: string; text: string; origin: Origin; checked: Checked }

const CHUNK = 200;

/** The rows for these masked sources: one indexed statement per 200 (the unique key is (kind, source, lang)). */
export async function getTranslations(db: Db, kind: TextKind, sources: string[], lang: string): Promise<Map<string, TranslationRow>> {
  const out = new Map<string, TranslationRow>();
  const distinct = [...new Set(sources)];
  for (let i = 0; i < distinct.length; i += CHUNK) {
    const rows = await db.select().from(textTranslations)
      .where(and(eq(textTranslations.kind, kind), eq(textTranslations.lang, lang), inArray(textTranslations.source, distinct.slice(i, i + CHUNK))));
    for (const r of rows) out.set(r.source, r);
  }
  return out;
}

/** New rows only: an existing (kind, source, lang), a user row included, is left as it is. Returns how many were inserted. */
export async function putTranslations(db: Db, rows: NewTranslation[], now: Date): Promise<number> {
  const at = now.toISOString();
  let n = 0;
  for (let i = 0; i < rows.length; i += 50) {
    const res = await db.insert(textTranslations).values(rows.slice(i, i + 50).map((r) => ({ ...r, createdAt: at, updatedAt: at }))).onConflictDoNothing().returning({ id: textTranslations.id });
    n += res.length;
  }
  return n;
}

/** The owner's edit: replaces the automatic row (the key is unique) and wins from then on. */
export async function setUserTranslation(db: Db, v: { kind: TextKind; source: string; lang: string; text: string; sourceLang?: string | null }, now: Date): Promise<void> {
  const at = now.toISOString();
  await db.insert(textTranslations).values({ kind: v.kind, source: v.source, sourceLang: v.sourceLang ?? null, lang: v.lang, text: v.text, origin: 'user', checked: 'ok', createdAt: at, updatedAt: at })
    .onConflictDoUpdate({ target: [textTranslations.kind, textTranslations.source, textTranslations.lang], set: { text: v.text, origin: 'user', checked: 'ok', updatedAt: at } });
}

/** "Restore automatic": deletes the user row only, so the flow runs again for that text. */
export async function restoreAutomatic(db: Db, kind: TextKind, source: string, lang: string): Promise<void> {
  await db.delete(textTranslations).where(and(eq(textTranslations.kind, kind), eq(textTranslations.source, source), eq(textTranslations.lang, lang), eq(textTranslations.origin, 'user')));
}

/** Machine results a check doubted, kept because no model was set up; oldest first. */
export async function flaggedRows(db: Db, lang: string, limit: number): Promise<TranslationRow[]> {
  return db.select().from(textTranslations)
    .where(and(eq(textTranslations.lang, lang), eq(textTranslations.checked, 'flagged'), eq(textTranslations.origin, 'machine')))
    .orderBy(asc(textTranslations.id)).limit(limit);
}

/** An AI result for a stored row; a user row is never touched. */
export async function polishRow(db: Db, id: number, text: string, now: Date): Promise<void> {
  await db.update(textTranslations).set({ text, origin: 'ai', checked: 'polished', updatedAt: now.toISOString() })
    .where(and(eq(textTranslations.id, id), ne(textTranslations.origin, 'user')));
}

/** The household members' names (masking wraps them so Google keeps them as written). */
export async function memberNames(db: Db): Promise<string[]> {
  const rows = await db.select({ name: shareMembers.name }).from(shareMembers).where(isNull(shareMembers.removedAt));
  return rows.map((r) => r.name);
}
```

Remove the unused `sql` import if the linter flags it. In `src/data/demo/seed.ts` add `'textTranslations'` to `ORDER` after `'transactions'` (the table has no foreign key; the demo rows arrive in Task 9). Export from `src/data/repos/index.ts` the same way the file exports its siblings (`export * from './textTranslations';`) only if the index re-exports every repo (`grep -n "export \*" src/data/repos/index.ts | head -3`).

- [ ] **Step 6: Run to pass.** `npx jest src/data/repos/__tests__/textTranslations.test.ts` -> 6 passed. `npx tsc --noEmit` -> PASS. `npx jest src/data` -> PASS (the new migration applies in `makeTestDb`).

- [ ] **Step 7: Commit.**

```bash
git add src/data
git commit -m "Incoming text: text_translations table, transactions.text_source and the repo (unique key, user rows win)" -m "Co-Authored-By: Claude Sonnet 5.5 <noreply@anthropic.com>"
```

---

### Task 3: Masking, unmasking and the bank free-text extraction

Lane C, first. Pure functions; the heavily tested privacy core.

**Files:**
- Create: `src/integrations/translate/types.ts`, `src/integrations/translate/mask.ts`, `src/integrations/translate/extract.ts`
- Test: `src/integrations/translate/__tests__/mask.test.ts`, `src/integrations/translate/__tests__/extract.test.ts`

**Interfaces:**
- Produces:
  - `type Target = 'en' | 'nl' | 'ar'`; `TextKind`, `Origin`, `Checked` re-exported from `@/data/repos/textTranslations`; `class TranslateError extends Error { constructor(readonly code: 'auth' | 'rate-limit' | 'network' | 'bad-reply') }` (message is the code only); `interface MachineResult { text: string; detected: string | null }`; `interface Engine { id: string; maxPerRequest: number; translate(texts: string[], target: Target, key: string, fetchImpl?: typeof fetch): Promise<MachineResult[]> }`
  - `prepare(raw: string): { source: string; tokens: string[]; sendable: boolean }`
  - `toWire(source: string, names: string[]): string`
  - `fromWire(out: string, source: string, target: Target): string | null` (null when a placeholder is lost, duplicated or invented)
  - `restore(text: string, tokens: string[], target: Target): string`
  - `remask(edited: string, tokens: string[]): string`
  - `placeholders(s: string): string[]`; `decodeEntities(s: string): string`; `PLACEHOLDER: RegExp`
  - `bankFreeText(descriptionRaw: string): string` (`''` when there is none)

- [ ] **Step 1: Write the failing tests.** `src/integrations/translate/__tests__/mask.test.ts`

```ts
import { decodeEntities, fromWire, placeholders, prepare, remask, restore, toWire } from '../mask';

describe('prepare: what leaves the phone', () => {
  test('an amount, an IBAN, a date and an e-mail address become numbered placeholders', () => {
    const p = prepare('Factuur 2024-001 € 12,50 NL91ABNA0417164300 op 12-09-2026 naar jan@example.com');
    expect(p.source).not.toMatch(/12,50|NL91|12-09|example\.com/);
    expect(p.tokens).toEqual(expect.arrayContaining(['€ 12,50', 'NL91ABNA0417164300', '12-09-2026', 'jan@example.com']));
    expect(placeholders(p.source)).toHaveLength(p.tokens.length);
  });
  test('Arabic-Indic digits are masked like Latin ones', () => {
    const p = prepare('دفعة ١٢٫٥٠ € بتاريخ ١٢-٠٩-٢٠٢٦ رقم ١٢٣٤٥٦٧٨');
    expect(p.source).not.toMatch(/[٠-٩]/);
    expect(p.tokens.length).toBeGreaterThanOrEqual(3);
  });
  test('a long digit run (a reference or card number) is masked, a short quantity and a unit stay', () => {
    const p = prepare('Kaart 4111 1111 1111 1111 kenmerk 123456789 melk 2L 500G');
    expect(p.source).toContain('2L');
    expect(p.source).toContain('500G');
    expect(p.source).not.toMatch(/4111|123456789/);
  });
  test('only placeholders is not sendable; so is a text over 500 characters; ordinary words are', () => {
    expect(prepare('€ 12,50').sendable).toBe(false);
    expect(prepare('12-09-2026 NL91ABNA0417164300').sendable).toBe(false);
    expect(prepare('x'.repeat(501)).sendable).toBe(false);
    expect(prepare('Huur september').sendable).toBe(true);
  });
  test('the same masked source for the same words with different amounts (one cache row for fifty rents)', () => {
    expect(prepare('Huur september 12-09-2026').source).toBe(prepare('Huur september 12-10-2026').source);
  });
});

describe('the wire form', () => {
  test('placeholders and household names are wrapped translate="no" and the text is HTML-escaped', () => {
    const w = toWire('Betaling aan Sara voor AT&T <3 ⟦1⟧', ['Sara']);
    expect(w).toContain('<span translate="no">Sara</span>');
    expect(w).toContain('<span translate="no">⟦1⟧</span>');
    expect(w).toContain('AT&amp;T &lt;3');
  });
  test('names match whole words only, longest first, once', () => {
    const w = toWire('Albert Heijn en Heijnen', ['Heijn', 'Albert Heijn']);
    expect(w).toBe('<span translate="no">Albert Heijn</span> en Heijnen');
  });
  test('a name that is not in the text changes nothing; a one-letter name is ignored', () => {
    expect(toWire('Huur', ['Sara', 'A'])).toBe('Huur');
  });
});

describe('fromWire and restore', () => {
  const source = 'Huur september ⟦1⟧';
  test('the answer is unwrapped, entities decoded, and every placeholder must come back exactly once', () => {
    expect(fromWire('Rent September <span translate="no">⟦1⟧</span>', source, 'en')).toBe('Rent September ⟦1⟧');
    expect(fromWire('Rent &amp; September <span translate="no">⟦1⟧</span>', source, 'en')).toBe('Rent & September ⟦1⟧');
    expect(fromWire('Rent September', source, 'en')).toBeNull(); // lost
    expect(fromWire('Rent ⟦1⟧ ⟦1⟧', source, 'en')).toBeNull(); // duplicated
    expect(fromWire('Rent ⟦1⟧ ⟦2⟧', source, 'en')).toBeNull(); // invented
  });
  test('a kept name is isolated in Arabic only', () => {
    expect(fromWire('دفعة <span translate="no">Sara</span>', 'Betaling Sara', 'ar')).toBe('دفعة ⁨Sara⁩');
    expect(fromWire('Payment <span translate="no">Sara</span>', 'Betaling Sara', 'en')).toBe('Payment Sara');
  });
  test('restore puts this occurrence back (isolated in Arabic) and drops an unknown placeholder', () => {
    expect(restore('Rent September ⟦1⟧', ['12-09-2026'], 'en')).toBe('Rent September 12-09-2026');
    expect(restore('إيجار ⟦1⟧', ['12-09-2026'], 'ar')).toBe('إيجار ⁨12-09-2026⁩');
    expect(restore('Rent ⟦2⟧', ['x'], 'en')).toBe('Rent');
  });
  test('remask turns an edit that contains this occurrence\'s values back into placeholders', () => {
    expect(remask('Rent for September 12-09-2026', ['12-09-2026'])).toBe('Rent for September ⟦1⟧');
    expect(remask('Rent for September', ['12-09-2026'])).toBe('Rent for September');
  });
  test('decodeEntities handles named, decimal and hex entities and leaves an unknown one', () => {
    expect(decodeEntities('a&nbsp;b &#39;c&#x27; &quot;d&quot; &foo; &#99999999;')).toBe("a b 'c' \"d\" &foo; &#99999999;");
  });
});
```

`src/integrations/translate/__tests__/extract.test.ts`

```ts
import { bankFreeText } from '../extract';

test('the Omschrijving field is the free text', () => {
  expect(bankFreeText('SEPA Overboeking · IBAN: NL•• •••• 9876 · Naam: Woningstichting · Omschrijving: Huur september')).toBe('Huur september');
  expect(bankFreeText('Naam: Woningstichting   Omschrijving: Huur september Kenmerk: 12345')).toBe('Huur september');
  expect(bankFreeText('Omschrijving: Huur september · Kenmerk: 12345')).toBe('Huur september');
});
test('a card line has none, nor a line without the field', () => {
  expect(bankFreeText('BEA, Betaalpas   ALBERT HEIJN 1633 VEGHEL,PAS123   NR:8H2K3L, 12.09.26/14:31   VEGHEL')).toBe('');
  expect(bankFreeText('Naam: Jan Jansen   IBAN: NL91ABNA0417164300')).toBe('');
  expect(bankFreeText('')).toBe('');
});
```

- [ ] **Step 2: Run to fail.** `npx jest src/integrations/translate/__tests__` -> FAIL `Cannot find module '../mask'`.

- [ ] **Step 3: Implement** `src/integrations/translate/types.ts`

```ts
export type { TextKind, Origin, Checked } from '@/data/repos/textTranslations';

export type Target = 'en' | 'nl' | 'ar';

export type TranslateErrorCode = 'auth' | 'rate-limit' | 'network' | 'bad-reply';
/** Every failure of a translation request. The message is the code only: no URL (it carries the key), no text. */
export class TranslateError extends Error {
  constructor(readonly code: TranslateErrorCode) { super(code); }
}

export interface MachineResult { text: string; detected: string | null }

/** One translation vendor (providers/); the flow talks to this only. */
export interface Engine {
  id: string;
  /** Most texts one request may carry. */
  maxPerRequest: number;
  /** `texts` are HTML (spans with translate="no" are kept). Throws TranslateError. */
  translate(texts: string[], target: Target, key: string, fetchImpl?: typeof fetch): Promise<MachineResult[]>;
}
```

`src/integrations/translate/mask.ts`

```ts
import { ibanRegex } from '@/lib/iban';
import type { Target } from './types';

// Masking before anything leaves the phone (design D4). Amounts, IBANs, card numbers, long digit runs, e-mail addresses
// and dates become numbered placeholders ⟦n⟧; the stored `source` and `text` keep them, the occurrence restores them.
// Shop and household names are wrapped translate="no" on the wire only (toWire).

export const PLACEHOLDER = /⟦(\d+)⟧/g;
const FSI = '⁨';
const PDI = '⁩';
const DIG = '0-9\\u0660-\\u0669\\u06F0-\\u06F9';
const SEP = '.,\\u066B\\u066C';
const noDigitBefore = `(?<![${DIG}])`;
const noDigitAfter = `(?![${DIG}])`;

// Order matters: an e-mail address and an IBAN go before the digit patterns would cut them.
const PATTERNS: (() => RegExp)[] = [
  () => /[\w.+-]+@[\w-]+(?:\.[\w-]+)+/g,
  () => ibanRegex(),
  () => new RegExp(`${noDigitBefore}[${DIG}]{1,2}[-./][${DIG}]{1,2}[-./](?:[${DIG}]{4}|[${DIG}]{2})${noDigitAfter}`, 'g'),
  () => new RegExp(`${noDigitBefore}[${DIG}]{4}-[${DIG}]{2}-[${DIG}]{2}${noDigitAfter}`, 'g'),
  () => new RegExp(`(?:€|EUR)\\s?[${DIG}][${DIG}${SEP}]*|${noDigitBefore}[${DIG}][${DIG}${SEP}]*\\s?(?:€|EUR\\b|euro\\b|يورو)`, 'giu'),
  () => new RegExp(`${noDigitBefore}[${DIG}]{1,3}(?:[.\\u066C][${DIG}]{3})*[,\\u066B][${DIG}]{2}${noDigitAfter}`, 'g'),
  () => new RegExp(`${noDigitBefore}(?:[${DIG}][ -]?){11,}[${DIG}]${noDigitAfter}`, 'g'),
  () => new RegExp(`${noDigitBefore}[${DIG}]{6,}${noDigitAfter}`, 'g'),
];

const MAX_CHARS = 500;
const HAS_LETTER = /[A-Za-zÀ-ÿ؀-ۿ]/;

export function prepare(raw: string): { source: string; tokens: string[]; sendable: boolean } {
  const tokens: string[] = [];
  let source = raw.replace(/\s+/g, ' ').trim();
  for (const make of PATTERNS) {
    source = source.replace(make(), (m) => { tokens.push(m); return `⟦${tokens.length}⟧`; });
  }
  const sendable = source.length <= MAX_CHARS && HAS_LETTER.test(source.replace(PLACEHOLDER, ''));
  return { source, tokens, sendable };
}

const esc = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
const escRe = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

/** The HTML sent to Google: escaped, names and placeholders wrapped so they are kept as written. */
export function toWire(source: string, names: string[]): string {
  let s = esc(source);
  const usable = [...new Set(names.map((n) => n.trim()).filter((n) => n.length >= 2))].sort((a, b) => b.length - a.length);
  if (usable.length) {
    const re = new RegExp(`(?<![\\p{L}\\p{N}])(?:${usable.map((n) => escRe(esc(n))).join('|')})(?![\\p{L}\\p{N}])`, 'giu');
    s = s.replace(re, (m) => `<span translate="no">${m}</span>`);
  }
  return s.replace(PLACEHOLDER, (m) => `<span translate="no">${m}</span>`);
}

const NAMED: Record<string, string> = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ' };
export function decodeEntities(s: string): string {
  return s.replace(/&(#x[0-9a-f]+|#\d+|[a-z]+);/gi, (m, e: string) => {
    if (e[0] !== '#') return NAMED[e.toLowerCase()] ?? m;
    const cp = e[1].toLowerCase() === 'x' ? parseInt(e.slice(2), 16) : parseInt(e.slice(1), 10);
    return cp > 0 && cp <= 0x10ffff ? String.fromCodePoint(cp) : m;
  });
}

export const placeholders = (s: string): string[] => [...s.matchAll(PLACEHOLDER)].map((m) => m[0]);

/** Google's answer back to a stored text, or null when a placeholder is lost, repeated or invented. */
export function fromWire(out: string, source: string, target: Target): string | null {
  const keep = (name: string) => (target === 'ar' ? `${FSI}${name}${PDI}` : name);
  const unwrapped = out.replace(/<span\b[^>]*translate=["']no["'][^>]*>([\s\S]*?)<\/span>/gi, (_m, inner: string) => (/^\s*⟦\d+⟧\s*$/.test(inner) ? inner.trim() : keep(inner)));
  const text = decodeEntities(unwrapped).replace(/\s+/g, ' ').trim();
  const want = placeholders(source).sort().join();
  const got = placeholders(text).sort().join();
  return text && want === got ? text : null;
}

/** A stored text for one occurrence: its own values back in place (isolated in Arabic); an unknown placeholder goes. */
export function restore(text: string, tokens: string[], target: Target): string {
  return text
    .replace(PLACEHOLDER, (_m, n: string) => {
      const v = tokens[Number(n) - 1];
      return v === undefined ? '' : target === 'ar' ? `${FSI}${v}${PDI}` : v;
    })
    .replace(/\s+/g, ' ').trim();
}

/** The owner's edit, with this occurrence's values turned back into placeholders (longest value first). */
export function remask(edited: string, tokens: string[]): string {
  let s = edited;
  tokens.map((v, i) => [v, i] as const).sort((a, b) => b[0].length - a[0].length).forEach(([v, i]) => { s = s.replace(v, `⟦${i + 1}⟧`); });
  return s;
}
```

`src/integrations/translate/extract.ts`

```ts
import { cardLine } from '@/normalise/merchant';

// The descriptive part of a bank line (design D3): the "Omschrijving:" field. A card line (BEA, ECOM, GEA) and the
// Naam / IBAN / Kenmerk fields carry the shop, a person and references: they are never translated.
const OMSCHRIJVING = /Omschrijving:\s*(.+?)(?=\s(?:·\s)?(?:Kenmerk|Machtiging|IBAN|BIC|Incassant|Naam|Datum|Referentie|Betalingskenmerk|Valutadatum):|$)/i;

export function bankFreeText(descriptionRaw: string): string {
  const d = descriptionRaw.replace(/\s+/g, ' ').trim();
  if (!d || cardLine(d)) return '';
  return OMSCHRIJVING.exec(d)?.[1]?.replace(/\s·\s*$/, '').trim() ?? '';
}
```

- [ ] **Step 4: Run to pass.** `npx jest src/integrations/translate/__tests__` -> all pass. If the Arabic-digit test fails on the date pattern, read the failing token in the Jest diff and widen the pattern in `PATTERNS`, never the test. `npx tsc --noEmit` -> PASS.

- [ ] **Step 5: Commit.**

```bash
git add src/integrations/translate
git commit -m "Incoming text: masking, wire form, restore and the bank free-text extraction" -m "Co-Authored-By: Claude Sonnet 5.5 <noreply@anthropic.com>"
```

---

### Task 4: The Google client, the key, the cost guard

Lane C, parallel with Tasks 5 and 6 once `types.ts` exists.

**Files:**
- Create: `config/translate.json`, `src/integrations/translate/config.ts`, `src/integrations/translate/providers/google.ts`, `src/integrations/translate/registry.ts`, `src/integrations/translate/usage.ts`, `src/integrations/translate/keys.ts`, `src/integrations/translate/index.ts`
- Test: `src/integrations/translate/__tests__/google.test.ts`, `src/integrations/translate/__tests__/usage.test.ts`, `src/integrations/translate/__tests__/keys.test.ts`, `src/integrations/translate/__tests__/boundary.test.ts`

**Interfaces:**
- Consumes: `Engine`, `TranslateError`, `Target` (Task 3); `getApiKey`/`setApiKey` from `@/integrations/llm/secrets`; `getSetting`/`setSetting`; `amsterdamDay` from `@/lib/dates`.
- Produces:
  - `translateConfig(): { provider: string; keyId: string; monthlyStopChars: number; monthlyFreeChars: number; maxBatchesPerSync: number }`
  - `engine(): Engine` (registry; `registerEngine(e: Engine)` for tests)
  - `charsThisMonth(db, now): Promise<number>`, `addChars(db, now, n): Promise<void>`, `canSpend(db, now, n): Promise<boolean>`, `monthKey(now): string`
  - `usableKey(db): Promise<string | null>` (stored and not refused), `saveKey(db, raw: string): Promise<boolean>` (false when the text is not a key), `forgetKey(db)`, `keyRefused(db)`, `setKeyRefused(db, v)`, `maskedKey(): Promise<string | null>`
  - `testKey(db, opts?: { fetchImpl?: typeof fetch; now?: Date }): Promise<'ok' | 'auth' | 'rate-limit' | 'network'>` (translates one sample, counts its characters)
  - the module barrel `index.ts` exporting the above plus the flow of Task 7 later.

- [ ] **Step 1: Write the failing tests.** `src/integrations/translate/__tests__/google.test.ts`

```ts
import { TranslateError } from '../types';
import { google } from '../providers/google';

const reply = (status: number, body: unknown) => (async () => ({ ok: status >= 200 && status < 300, status, json: async () => body })) as unknown as typeof fetch;

test('one request carries the batch as JSON html and returns text with the detected language, in order', async () => {
  const calls: { url: string; body: any }[] = [];
  const f = (async (url: string, init: any) => { calls.push({ url, body: JSON.parse(init.body) }); return { ok: true, status: 200, json: async () => ({ data: { translations: [{ translatedText: 'Rent', detectedSourceLanguage: 'nl' }, { translatedText: 'Milk', detectedSourceLanguage: 'nl' }] } }) }; }) as unknown as typeof fetch;
  const out = await google.translate(['Huur', 'Melk'], 'en', 'K3Y', f);
  expect(out).toEqual([{ text: 'Rent', detected: 'nl' }, { text: 'Milk', detected: 'nl' }]);
  expect(calls).toHaveLength(1);
  expect(calls[0].url).toBe('https://translation.googleapis.com/language/translate/v2?key=K3Y');
  expect(calls[0].body).toEqual({ q: ['Huur', 'Melk'], target: 'en', format: 'html' });
});

test.each([[401, 'auth'], [403, 'auth'], [429, 'rate-limit'], [500, 'network'], [503, 'network']])('HTTP %s is %s', async (status, code) => {
  await expect(google.translate(['x'], 'en', 'k', reply(status, {}))).rejects.toMatchObject({ code });
});

test('a 400 about the API key is auth; any other 400 is a bad reply', async () => {
  await expect(google.translate(['x'], 'en', 'k', reply(400, { error: { message: 'API key not valid. Please pass a valid API key.' } }))).rejects.toMatchObject({ code: 'auth' });
  await expect(google.translate(['x'], 'en', 'k', reply(400, { error: { message: 'Invalid value' } }))).rejects.toMatchObject({ code: 'bad-reply' });
});

test('a network failure and a reply of the wrong shape are coded errors; the message never holds the key or the text', async () => {
  const boom = (async () => { throw new TypeError('Network request failed https://x?key=SECRET'); }) as unknown as typeof fetch;
  const e1 = await google.translate(['Huur'], 'en', 'SECRET', boom).catch((e) => e);
  expect(e1).toBeInstanceOf(TranslateError);
  expect([e1.code, e1.message]).toEqual(['network', 'network']);
  const e2 = await google.translate(['a', 'b'], 'en', 'SECRET', reply(200, { data: { translations: [{ translatedText: 'one' }] } })).catch((e) => e);
  expect([e2.code, String(e2)]).toEqual(['bad-reply', 'Error: bad-reply']);
});

test('the key is encoded in the query', async () => {
  let url = '';
  const f = (async (u: string) => { url = u; return { ok: true, status: 200, json: async () => ({ data: { translations: [{ translatedText: 'a' }] } }) }; }) as unknown as typeof fetch;
  await google.translate(['x'], 'ar', 'a b&c', f);
  expect(url.endsWith('?key=a%20b%26c')).toBe(true);
});
```

`src/integrations/translate/__tests__/usage.test.ts`

```ts
import { makeTestDb } from '@/data/__tests__/testDb';
import { addChars, canSpend, charsThisMonth, monthKey } from '../usage';

test('characters are counted per Amsterdam calendar month and the stop is at 450,000', async () => {
  const { db } = makeTestDb();
  const oct = new Date('2026-10-10T09:00:00Z');
  expect(monthKey(oct)).toBe('translate.chars.2026-10');
  expect(await charsThisMonth(db, oct)).toBe(0);
  await addChars(db, oct, 449_000);
  expect(await canSpend(db, oct, 1000)).toBe(true);
  expect(await canSpend(db, oct, 1001)).toBe(false);
  expect(await charsThisMonth(db, new Date('2026-11-01T12:00:00Z'))).toBe(0); // a new month starts at zero
});
test('the last evening of a month in UTC is already the next month in Amsterdam', async () => {
  const { db } = makeTestDb();
  await addChars(db, new Date('2026-10-31T23:30:00Z'), 10);
  expect(await charsThisMonth(db, new Date('2026-11-01T00:30:00Z'))).toBe(10);
});
```

`src/integrations/translate/__tests__/keys.test.ts`

```ts
import { makeTestDb } from '@/data/__tests__/testDb';
import { getSetting } from '@/data/repos/settings';

const mockStore = new Map<string, string>();
jest.mock('@/integrations/llm/secrets', () => ({
  getApiKey: async (id: string) => mockStore.get(id) ?? null,
  setApiKey: async (id: string, key: string | null) => { if (key) mockStore.set(id, key); else mockStore.delete(id); },
}));
import { forgetKey, keyRefused, saveKey, setKeyRefused, testKey, usableKey } from '../keys';
import { charsThisMonth } from '../usage';

beforeEach(() => mockStore.clear());

test('the key is stored under llm.key.google-translate\'s id only, never in settings', async () => {
  const { db } = makeTestDb();
  expect(await saveKey(db, '  AIza-test_key  ')).toBe(true);
  expect(mockStore.get('google-translate')).toBe('AIza-test_key');
  expect(await getSetting(db, 'google-translate')).toBeNull();
  expect(await usableKey(db)).toBe('AIza-test_key');
});
test('text that is not a key is refused and stores nothing', async () => {
  const { db } = makeTestDb();
  expect(await saveKey(db, 'two words')).toBe(false);
  expect(await saveKey(db, '')).toBe(false);
  expect(mockStore.size).toBe(0);
});
test('a refused key is not usable until a new key is saved; forgetting clears both', async () => {
  const { db } = makeTestDb();
  await saveKey(db, 'k1');
  await setKeyRefused(db, true);
  expect(await keyRefused(db)).toBe(true);
  expect(await usableKey(db)).toBeNull();
  await saveKey(db, 'k2');
  expect(await usableKey(db)).toBe('k2');
  await forgetKey(db);
  expect([await usableKey(db), await keyRefused(db)]).toEqual([null, false]);
});
test('Test translates one sample, counts its characters, and a 403 marks the key refused', async () => {
  const { db } = makeTestDb();
  await saveKey(db, 'k1');
  const ok = (async () => ({ ok: true, status: 200, json: async () => ({ data: { translations: [{ translatedText: 'Rent', detectedSourceLanguage: 'nl' }] } }) })) as unknown as typeof fetch;
  expect(await testKey(db, { fetchImpl: ok, now: new Date('2026-10-10T09:00:00Z') })).toBe('ok');
  expect(await charsThisMonth(db, new Date('2026-10-10T09:00:00Z'))).toBeGreaterThan(0);
  const denied = (async () => ({ ok: false, status: 403, json: async () => ({}) })) as unknown as typeof fetch;
  expect(await testKey(db, { fetchImpl: denied })).toBe('auth');
  expect(await keyRefused(db)).toBe(true);
});
test('Test without a key makes no request', async () => {
  const { db } = makeTestDb();
  const f = jest.fn() as unknown as typeof fetch;
  expect(await testKey(db, { fetchImpl: f })).toBe('auth');
  expect(f).not.toHaveBeenCalled();
});
```

`src/integrations/translate/__tests__/boundary.test.ts`

```ts
import fs from 'node:fs';
import path from 'node:path';

// Only translate/providers/ knows the vendor's address and wire; everything else talks to the neutral Engine.
const ROOT = path.join(__dirname, '..', '..', '..', '..');
const PROVIDERS = path.join(ROOT, 'src', 'integrations', 'translate', 'providers') + path.sep;
const WIRE = [new RegExp('translation' + '\\.googleapis'), new RegExp('detectedSource' + 'Language'), new RegExp('translated' + 'Text')];

function sources(dir: string, out: string[] = []): string[] {
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    if (e.name === 'node_modules' || e.name.startsWith('.')) continue;
    const p = path.join(dir, e.name);
    if (e.isDirectory()) sources(p, out);
    else if (/\.(ts|tsx|js|mjs)$/.test(e.name)) out.push(p);
  }
  return out;
}

test('no file outside providers/ uses the vendor wire (tests of the adapter itself excepted)', () => {
  const bad = sources(path.join(ROOT, 'src')).filter((f) => !f.startsWith(PROVIDERS) && !f.endsWith(path.join('translate', '__tests__', 'google.test.ts')) && !f.endsWith(path.join('translate', '__tests__', 'boundary.test.ts')))
    .filter((f) => { const text = fs.readFileSync(f, 'utf8'); return WIRE.some((re) => re.test(text)); });
  expect(bad).toEqual([]);
});
test('feature code imports @/integrations/translate, never the adapter', () => {
  const bad = sources(path.join(ROOT, 'src')).filter((f) => !f.startsWith(path.join(ROOT, 'src', 'integrations', 'translate') + path.sep))
    .filter((f) => /integrations\/translate\/providers/.test(fs.readFileSync(f, 'utf8')));
  expect(bad).toEqual([]);
});
```

Note the flow tests of Task 7 use fake `fetch` bodies that mention `translatedText`; they name the field through a helper in `src/test-utils/translateFetch.ts` (Task 7) which is excluded from the boundary scan by living outside `src/integrations`... the scan covers all of `src`, so that helper builds the key with a split string like the model boundary test does (`'translated' + 'Text'`).

- [ ] **Step 2: Run to fail.** `npx jest src/integrations/translate/__tests__/google.test.ts` -> FAIL `Cannot find module '../providers/google'`.

- [ ] **Step 3: Implement.** `config/translate.json`

```json
{
  "provider": "google",
  "keyId": "google-translate",
  "monthlyFreeChars": 500000,
  "monthlyStopChars": 450000,
  "maxBatchesPerSync": 3,
  "providers": {
    "google": { "baseUrl": "https://translation.googleapis.com/language/translate/v2", "maxPerRequest": 100 }
  }
}
```

`src/integrations/translate/config.ts`

```ts
import raw from '../../../config/translate.json';

// config/translate.json, typed: the one place the vendor is chosen, the key's name in the keystore and the cost guard.
export interface TranslateConfig {
  provider: string;
  keyId: string;
  monthlyFreeChars: number;
  monthlyStopChars: number;
  maxBatchesPerSync: number;
  providers: Record<string, Record<string, unknown>>;
}
export const translateConfig = (): TranslateConfig => raw as TranslateConfig;
export const providerSettings = (id: string): Record<string, unknown> => translateConfig().providers[id] ?? {};
```

`src/integrations/translate/providers/google.ts`

```ts
import { providerSettings } from '../config';
import { TranslateError, type Engine, type MachineResult } from '../types';

// Google Cloud Translation, Basic (v2): POST { q: string[], target, format: 'html' }. HTML mode honours
// <span translate="no">. The key is the owner's own and travels in the query; this URL is never logged.
const s = providerSettings('google') as { baseUrl: string; maxPerRequest: number };

export const google: Engine = {
  id: 'google',
  maxPerRequest: s.maxPerRequest,
  async translate(texts, target, key, fetchImpl = fetch): Promise<MachineResult[]> {
    let res: Response;
    try {
      res = await fetchImpl(`${s.baseUrl}?key=${encodeURIComponent(key)}`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ q: texts, target, format: 'html' }),
      });
    } catch {
      throw new TranslateError('network');
    }
    if (res.status === 401 || res.status === 403) throw new TranslateError('auth');
    if (res.status === 429) throw new TranslateError('rate-limit');
    if (res.status === 400) {
      const body = (await res.json().catch(() => null)) as { error?: { message?: string } } | null;
      throw new TranslateError(/API key/i.test(body?.error?.message ?? '') ? 'auth' : 'bad-reply');
    }
    if (!res.ok) throw new TranslateError('network');
    const body = (await res.json().catch(() => null)) as { data?: { translations?: { translatedText?: string; detectedSourceLanguage?: string }[] } } | null;
    const list = body?.data?.translations;
    if (!Array.isArray(list) || list.length !== texts.length) throw new TranslateError('bad-reply');
    return list.map((x) => ({ text: String(x.translatedText ?? ''), detected: x.detectedSourceLanguage ?? null }));
  },
};
```

`src/integrations/translate/registry.ts`

```ts
import { translateConfig } from './config';
import { google } from './providers/google';
import type { Engine } from './types';

// Which adapter translates: config/translate.json `provider`, among the shipped adapters and any registered at run time.
const registry = new Map<string, Engine>([[google.id, google]]);
export function registerEngine(e: Engine): void { registry.set(e.id, e); }
export function engine(): Engine {
  const e = registry.get(translateConfig().provider);
  if (!e) throw new Error(`translate: no provider "${translateConfig().provider}" (config/translate.json); known: ${[...registry.keys()].join(', ')}`);
  return e;
}
```

`src/integrations/translate/usage.ts`

```ts
import type { Db } from '@/data/db';
import { getSetting, setSetting } from '@/data/repos/settings';
import { amsterdamDay } from '@/lib/dates';
import { translateConfig } from './config';

// The cost guard (design D6): characters sent per Amsterdam calendar month, and the stop below Google's free tier.
export const monthKey = (now: Date): string => `translate.chars.${amsterdamDay(now).slice(0, 7)}`;
export const charsThisMonth = async (db: Db, now: Date): Promise<number> => (await getSetting<number>(db, monthKey(now))) ?? 0;
export async function addChars(db: Db, now: Date, n: number): Promise<void> {
  await setSetting(db, monthKey(now), (await charsThisMonth(db, now)) + n);
}
export const canSpend = async (db: Db, now: Date, n: number): Promise<boolean> => (await charsThisMonth(db, now)) + n <= translateConfig().monthlyStopChars;
```

`src/integrations/translate/keys.ts`

```ts
import type { Db } from '@/data/db';
import { getSetting, setSetting } from '@/data/repos/settings';
import { getApiKey, setApiKey } from '@/integrations/llm/secrets';
import { readSecretOrNull } from '@/integrations/secrets/readOrNull';
import { translateConfig } from './config';
import { engine } from './registry';
import { addChars } from './usage';
import { TranslateError } from './types';

// The owner's Google key: in the OS keystore only (llm/secrets.ts, name `llm.key.<keyId>`), never in settings, logs or a
// backup. A 401/403 sets the "refused" flag (a quiet note in Settings) until the key changes.
export const KEY_REFUSED = 'translate.keyRefused';

const keyId = () => translateConfig().keyId;
const storedKey = (): Promise<string | null> => readSecretOrNull('translate key', () => getApiKey(keyId()));

export const keyRefused = async (db: Db): Promise<boolean> => !!(await getSetting<boolean>(db, KEY_REFUSED));
export const setKeyRefused = (db: Db, v: boolean): Promise<void> => setSetting(db, KEY_REFUSED, v);

/** The stored key unless the provider refused it. */
export async function usableKey(db: Db): Promise<string | null> {
  const k = await storedKey();
  return k && !(await keyRefused(db)) ? k : null;
}

/** Trims and checks a pasted key (printable ASCII, no spaces) before storing; false stores nothing. A new key gets a new chance. */
export async function saveKey(db: Db, raw: string): Promise<boolean> {
  const k = raw.trim();
  if (!k || !/^[\x21-\x7e]+$/.test(k)) return false;
  await setApiKey(keyId(), k);
  await setKeyRefused(db, false);
  return true;
}

export async function forgetKey(db: Db): Promise<void> {
  await setApiKey(keyId(), null);
  await setKeyRefused(db, false);
}

/** "•••• 1a2b": enough to recognise the key, nothing that helps use it. */
export async function maskedKey(): Promise<string | null> {
  const k = await storedKey();
  return k ? `•••• ${k.slice(-4)}` : null;
}

/** Translates one sample. A refused key is remembered; the characters count against the month. */
export async function testKey(db: Db, opts: { fetchImpl?: typeof fetch; now?: Date } = {}): Promise<'ok' | 'auth' | 'rate-limit' | 'network'> {
  const k = await storedKey();
  if (!k) return 'auth';
  const sample = 'Huur september';
  try {
    await engine().translate([sample], 'en', k, opts.fetchImpl);
  } catch (e) {
    const code = e instanceof TranslateError && e.code !== 'bad-reply' ? e.code : 'network';
    if (code === 'auth') await setKeyRefused(db, true);
    return code;
  }
  await setKeyRefused(db, false);
  await addChars(db, opts.now ?? new Date(), sample.length);
  return 'ok';
}
```

`src/integrations/translate/index.ts` (the barrel; Tasks 5 to 7 append to it)

```ts
export * from './types';
export { translateConfig } from './config';
export { engine, registerEngine } from './registry';
export { addChars, canSpend, charsThisMonth, monthKey } from './usage';
export { forgetKey, keyRefused, maskedKey, saveKey, setKeyRefused, testKey, usableKey } from './keys';
export { bankFreeText } from './extract';
export { decodeEntities, fromWire, placeholders, prepare, remask, restore, toWire } from './mask';
```

- [ ] **Step 4: Run to pass.** `npx jest src/integrations/translate` -> all pass (the Task 3 suites too). `grep -n "export" src/integrations/secrets/readOrNull.ts | head -3` confirms `readSecretOrNull(label, fn)`; if its signature differs, adapt the one call in `keys.ts`. `npx tsc --noEmit` -> PASS.

- [ ] **Step 5: Commit.**

```bash
git add config/translate.json src/integrations/translate
git commit -m "Incoming text: Google client behind the translate module, the keystore key, the monthly cost guard" -m "Co-Authored-By: Claude Sonnet 5.5 <noreply@anthropic.com>"
```

---

### Task 5: Quality rules and the Jev meaning check

Lane C, parallel with Tasks 4 and 6 after Task 3.

**Files:**
- Create: `src/integrations/translate/quality.ts`, `src/integrations/translate/meaning.ts`, `src/integrations/ai/translateQuestions.ts`
- Modify: `src/integrations/ai/route.ts` (add `'translateCheck'` to `CLASSIFIER_TASKS`), `src/integrations/translate/index.ts` (export)
- Test: `src/integrations/translate/__tests__/quality.test.ts`, `src/integrations/translate/__tests__/meaning.test.ts`

**Interfaces:**
- Consumes: `TextKind` (Task 3); `classifyBatched`, `classifierReady`, `band`, `ChoiceAnswer`, `ChoiceQuestion`, `OptionSpec` from `@/integrations/classifier`; `fakeClassifierFetch` (tests).
- Produces:
  - `type Flag = 'unchanged' | 'code' | 'cut' | 'short'`; `flagsOf(i: QualityInput): Flag[]`; `borderline(i: QualityInput): boolean`; `interface QualityInput { kind: TextKind; source: string; output: string; names: string[] }`
  - `MEANING_TASK = 'translateCheck'`; `agree(a: ChoiceAnswer, b: ChoiceAnswer): boolean`; `checkMeaning(db: Db, pairs: { original: string; translated: string }[], opts?: { fetch?: typeof fetch }): Promise<boolean[] | null>` (`null`: Jev not set up, refused or unreachable; the caller then treats a borderline text as flagged)
  - `TRANSLATE_CHECK_VERSION = 'translateCheck.jev@v1'`; `TOPICS`; `topicQuestion(path: string): ChoiceQuestion<string>`

- [ ] **Step 1: Write the failing tests.** `src/integrations/translate/__tests__/quality.test.ts`

```ts
import { borderline, flagsOf } from '../quality';

const base = { names: [] as string[] };

test('a clean translation raises no flag', () => {
  expect(flagsOf({ ...base, kind: 'tx_text', source: 'Huur van september ⟦1⟧', output: 'Rent for September ⟦1⟧' })).toEqual([]);
});
test('output equal to input is flagged', () => {
  expect(flagsOf({ ...base, kind: 'tx_text', source: 'Hotel', output: 'Hotel' })).toEqual(['unchanged']);
  expect(flagsOf({ ...base, kind: 'tx_text', source: 'Hotel ⟦1⟧', output: 'hotel ⟦1⟧' })).toEqual(['unchanged']);
});
test('a code or unit that survives untranslated is flagged', () => {
  expect(flagsOf({ ...base, kind: 'order_line', source: 'Melk halfvol 2L', output: 'Milk semi-skimmed 2L' })).toEqual(['code']);
  expect(flagsOf({ ...base, kind: 'order_line', source: 'Kaas 500G', output: 'Cheese 500G' })).toEqual(['code']);
  expect(flagsOf({ ...base, kind: 'order_line', source: 'Bestelling XYZ', output: 'Order XYZ' })).toEqual(['code']);
});
test('a name the owner keeps is not a code', () => {
  expect(flagsOf({ names: ['AH'], kind: 'tx_text', source: 'Betaling bij AH voor boodschappen', output: 'Payment at AH for groceries' })).toEqual([]);
});
test('a till-printing cut-off token is flagged on a receipt line only', () => {
  expect(flagsOf({ ...base, kind: 'receipt_line', source: 'AH HALFV MELK VERSE', output: 'AH SEMI-S MILK FRESH' })).toEqual(expect.arrayContaining(['cut']));
  expect(flagsOf({ ...base, kind: 'tx_text', source: 'HALFV melk verse boter', output: 'semi milk fresh butter' })).not.toContain('cut');
  expect(flagsOf({ ...base, kind: 'receipt_line', source: 'APPELSAP VERSE GEPERST BIO', output: 'Orange juice fresh pressed organic' })).not.toContain('cut');
});
test('a receipt line of three words or fewer is flagged, four is not', () => {
  expect(flagsOf({ ...base, kind: 'receipt_line', source: 'Verse volle melk', output: 'Fresh whole milk' })).toEqual(['short']);
  expect(flagsOf({ ...base, kind: 'receipt_line', source: 'Verse volle melk uit Friesland', output: 'Fresh whole milk from Friesland' })).toEqual([]);
  expect(flagsOf({ ...base, kind: 'tx_text', source: 'Verse volle melk', output: 'Fresh whole milk' })).toEqual([]);
});
test('borderline: two words or fewer, or most of the output shared with the input', () => {
  expect(borderline({ ...base, kind: 'tx_text', source: 'Huur september', output: 'Rent September' })).toBe(true);
  expect(borderline({ ...base, kind: 'tx_text', source: 'Maandelijkse bijdrage voor de sportschool', output: 'Monthly contribution for the gym' })).toBe(false);
  expect(borderline({ ...base, kind: 'tx_text', source: 'Bol.com bestelling retour ontvangen', output: 'Bol.com order retour received' })).toBe(true);
});
```

`src/integrations/translate/__tests__/meaning.test.ts`

```ts
import { makeTestDb } from '@/data/__tests__/testDb';
import { failingClassifierFetch, fakeClassifierFetch, type Respond } from '@/integrations/classifier/testing';
import type { ChoiceAnswer } from '@/integrations/classifier';

let mockTypesafe: string | null = 'ts-key';
jest.mock('@/integrations/llm/secrets', () => ({ getApiKey: async (id: string) => (id === 'typesafe' ? mockTypesafe : null) }));
import { agree, checkMeaning } from '../meaning';

const ans = (choice: string, confidence: number): ChoiceAnswer => ({ kind: 'choice', choice, confidence, probabilities: { [choice]: confidence } });

describe('agree', () => {
  test('same topic, both confident: the meaning survived', () => expect(agree(ans('housing', 0.95), ans('housing', 0.9))).toBe(true));
  test('different topics: flagged', () => expect(agree(ans('housing', 0.95), ans('food', 0.95))).toBe(false));
  test('either side unconfident (below the act band): flagged', () => {
    expect(agree(ans('housing', 0.95), ans('housing', 0.6))).toBe(false);
    expect(agree(ans('housing', 0.4), ans('housing', 0.95))).toBe(false);
  });
  test('both "other" proves nothing: flagged', () => expect(agree(ans('other', 0.99), ans('other', 0.99))).toBe(false));
});

const topicOf = (s: string) => (/huur|rent/i.test(s) ? 'housing' : /melk|milk/i.test(s) ? 'food' : 'other');
const bySide: Respond = (req) =>
  Object.fromEntries(Object.keys(req.questions).map((id) => {
    const path = id.slice(0, -1);
    const side = id.endsWith('o') ? 'original' : 'translated';
    return [id, { choice: topicOf(req.state[path][side]), confidence: 0.95 }];
  }));

beforeEach(() => { mockTypesafe = 'ts-key'; });

test('checkMeaning answers per pair, in order, from the topic of each side', async () => {
  const { db } = makeTestDb();
  const out = await checkMeaning(db, [
    { original: 'Huur september', translated: 'Rent September' },
    { original: 'Melk', translated: 'Rent' },
    { original: 'Hmm', translated: 'Hmm' },
  ], { fetch: fakeClassifierFetch(bySide) });
  expect(out).toEqual([true, false, false]);
});
test('no Jev key: null and no request', async () => {
  mockTypesafe = null;
  const { db } = makeTestDb();
  const f = jest.fn() as unknown as typeof fetch;
  expect(await checkMeaning(db, [{ original: 'a', translated: 'b' }], { fetch: f })).toBeNull();
  expect(f).not.toHaveBeenCalled();
});
test('Jev unreachable: null, never a throw', async () => {
  const { db } = makeTestDb();
  expect(await checkMeaning(db, [{ original: 'Huur', translated: 'Rent' }], { fetch: failingClassifierFetch('unavailable') })).toBeNull();
});
test('an empty list asks nothing', async () => {
  const { db } = makeTestDb();
  expect(await checkMeaning(db, [])).toEqual([]);
});
```

- [ ] **Step 2: Run to fail.** `npx jest src/integrations/translate/__tests__/quality.test.ts src/integrations/translate/__tests__/meaning.test.ts` -> FAIL `Cannot find module '../quality'`.

- [ ] **Step 3: Implement.** `src/integrations/translate/quality.ts`

```ts
import type { TextKind } from './types';

// The free quality rules (design D5 step 4). A flagged result goes to the AI polish; a clean one goes to the Jev meaning
// check. Words are read without placeholders and isolation marks.
export interface QualityInput { kind: TextKind; source: string; output: string; names: string[] }
export type Flag = 'unchanged' | 'code' | 'cut' | 'short';

const clean = (s: string) => s.replace(/⟦\d+⟧/g, ' ').replace(/[⁨⁩]/g, '').replace(/\s+/g, ' ').trim();
const wordsOf = (s: string) => clean(s).split(/[\s,;:()/]+/).filter(Boolean);
// An all-caps abbreviation, or a word that mixes digits and letters (2L, 500G, A4X).
const CODE = /^(?:[A-Z]{2,}|\d+[A-Za-z]+|[A-Za-z]+\d+[A-Za-z\d]*)$/;
const TILL = /^[A-Z]{5,}$/;
// Endings of two consonants that real words have; anything else at the end of a printed token is a cut-off.
const GOOD_ENDINGS = new Set(['ST', 'CH', 'NG', 'ND', 'NT', 'RK', 'LK', 'RT', 'LD', 'MP', 'SH', 'TH', 'CK', 'NK', 'RS', 'RD', 'LS', 'TS', 'NS', 'PS', 'KS', 'MS', 'LT', 'RN', 'LM', 'RM', 'FT', 'XT', 'CT', 'PT', 'SS']);
const isCut = (w: string) => TILL.test(w) && /[^AEIOUY]{2}$/.test(w) && !GOOD_ENDINGS.has(w.slice(-2));

export function flagsOf(i: QualityInput): Flag[] {
  const src = wordsOf(i.source);
  const out = wordsOf(i.output);
  const kept = new Set(i.names.flatMap((n) => n.split(/\s+/)).map((w) => w.toLowerCase()));
  const flags: Flag[] = [];
  if (clean(i.output).toLowerCase() === clean(i.source).toLowerCase()) flags.push('unchanged');
  if (src.some((w) => CODE.test(w) && !/^\d+$/.test(w) && !kept.has(w.toLowerCase()) && out.includes(w))) flags.push('code');
  if (i.kind === 'receipt_line' && src.some((w) => !kept.has(w.toLowerCase()) && isCut(w))) flags.push('cut');
  if (i.kind === 'receipt_line' && src.length <= 3) flags.push('short');
  return flags;
}

/** A clean result that nearly was flagged: without Jev to confirm its meaning it counts as flagged. */
export function borderline(i: QualityInput): boolean {
  const src = wordsOf(i.source).map((w) => w.toLowerCase());
  const out = wordsOf(i.output).map((w) => w.toLowerCase());
  const shared = out.filter((w) => src.includes(w)).length;
  return src.length <= 2 || (out.length > 0 && shared / out.length >= 0.5);
}
```

`src/integrations/ai/translateQuestions.ts`

```ts
import type { ChoiceQuestion, OptionSpec } from '@/integrations/classifier';

// The meaning check of an incoming-text translation (design D5 step 5): Jev says what the original is about and what
// the translation is about; the same topic, both confidently, means the meaning survived. English prompts, the state
// as the text is (placeholders removed). Bump the version when a wording changes.
export const TRANSLATE_CHECK_VERSION = 'translateCheck.jev@v1';

export const TOPICS: Record<string, OptionSpec> = {
  housing: { what: 'Rent, mortgage, service costs, repairs, furniture and household goods.' },
  food: { what: 'Groceries, restaurants, snacks and drinks.' },
  transport: { what: 'Fuel, car costs, public transport, parking and taxis.' },
  health: { what: 'Doctor, dentist, pharmacy, therapy and health insurance.' },
  personal: { what: 'Clothes, shoes, hairdresser and cosmetics.' },
  leisure: { what: 'Cinema, events, games, hobbies and sports.' },
  bills: { what: 'Energy, water, internet, phone and insurance.' },
  work: { what: 'Salary, invoices for work and business costs.' },
  family: { what: 'Childcare, school, presents and gifts.' },
  travel: { what: 'Trips, hotels and flights.' },
  government: { what: 'Taxes, fines, municipal charges and benefits.' },
  appointment: { what: 'A meeting or visit: a booking, a delivery, a check-up.' },
  other: 'Fits none of these, or the text is too short to tell what it is about.',
};

export const topicQuestion = (path: string): ChoiceQuestion<string> => ({ kind: 'choice', prompt: `What is the text at \`${path}\` about?`, options: TOPICS });
```

`src/integrations/translate/meaning.ts`

```ts
import type { Db } from '@/data/db';
import { band, classifierReady, classifyBatched, type ChoiceAnswer } from '@/integrations/classifier';
import { TRANSLATE_CHECK_VERSION, topicQuestion } from '@/integrations/ai/translateQuestions';
import { log } from '@/lib/log';

export const MEANING_TASK = 'translateCheck';

/** The meaning survived: the same topic, both answers in the confident band, and a topic that says something. */
export function agree(a: ChoiceAnswer, b: ChoiceAnswer): boolean {
  return a.choice !== 'other' && a.choice === b.choice && band(MEANING_TASK, a.confidence) === 'act' && band(MEANING_TASK, b.confidence) === 'act';
}

/**
 * Whether each pair keeps its meaning, in order. null when Jev is not set up, refused or unreachable (the caller
 * then treats a borderline text as flagged); a pair Jev did not answer is false. Only the texts go, placeholders gone.
 */
export async function checkMeaning(db: Db, pairs: { original: string; translated: string }[], opts: { fetch?: typeof fetch } = {}): Promise<boolean[] | null> {
  if (!pairs.length) return [];
  if (!(await classifierReady(db))) return null;
  const strip = (s: string) => s.replace(/⟦\d+⟧/g, ' ').replace(/\s+/g, ' ').trim();
  const items = pairs.map((p) => ({
    state: { original: strip(p.original), translated: strip(p.translated) },
    questions: (path: string) => ({ [`${path}o`]: topicQuestion(`${path}.original`), [`${path}t`]: topicQuestion(`${path}.translated`) }),
  }));
  try {
    const answers = await classifyBatched(db, { task: MEANING_TASK, promptVersion: TRANSLATE_CHECK_VERSION }, items, (_it, i) => `t${i}`, { fetch: opts.fetch });
    return pairs.map((_p, i) => {
      const o = answers[`t${i}o`];
      const t = answers[`t${i}t`];
      return !!o && !!t && o.kind === 'choice' && t.kind === 'choice' && agree(o, t);
    });
  } catch (e) {
    log.warn('translate.meaning unavailable', e instanceof Error ? e.name : 'error'); // the class only, never the texts
    return null;
  }
}
```

In `src/integrations/ai/route.ts` add `'translateCheck'` at the end of the `CLASSIFIER_TASKS` array (it has no model prompt, so without a classifier key `engineFor` answers `rules`, which is what the flow expects). Append to `src/integrations/translate/index.ts`:

```ts
export { borderline, flagsOf, type Flag, type QualityInput } from './quality';
export { agree, checkMeaning, MEANING_TASK } from './meaning';
```

- [ ] **Step 4: Run to pass.** `npx jest src/integrations/translate src/integrations/ai` -> pass. If `route.test.ts` enumerates the task list, add `'translateCheck'` to its expectation. If `bySide`'s `req.state[path]` is shaped differently by the Jev wire, print `req.state` once in the failing test and adapt the one accessor in the test (the fake returns the neutral state the adapter was built from). `npx tsc --noEmit` -> PASS.

- [ ] **Step 5: Commit.**

```bash
git add src/integrations
git commit -m "Incoming text: quality rules and the Jev meaning check (topic of original vs translation)" -m "Co-Authored-By: Claude Sonnet 5.5 <noreply@anthropic.com>"
```

---

### Task 6: The AI polish task `translate`

Lane C, parallel with Tasks 4 and 5 after Task 3.

**Files:**
- Create: `src/integrations/llm/prompts/translate.ts`, `src/integrations/translate/polish.ts`
- Modify: `src/integrations/model/types.ts` (add `'translate'` to `ModelTask`), `src/i18n/compose.ts` (`TASK_ORDER`: group `translate` and `translateCheck` under the label id `translation`), `src/integrations/translate/index.ts`
- Test: `src/integrations/translate/__tests__/polish.test.ts`

**Interfaces:**
- Consumes: `generate`, `modelReady` from `@/integrations/model`; `placeholders` (Task 3).
- Produces:
  - `TRANSLATE_PROMPT = { version: 'translate@v1', system }`; `buildTranslateMessages(target: Target, items: TranslateAsk[]): ModelMessage[]`; `TranslateSchema`, `TranslateRow`; `interface TranslateAsk { id: number; original: string; machine: string | null; kind: string; shop?: string | null; category?: string | null; hint?: string | null; keep: string[] }`
  - `interface PolishInput { id: number; source: string; machine: string | null; kind: TextKind; shop?: string | null; category?: string | null; hint?: string | null; names: string[] }`
  - `acceptPolished(input: PolishInput, text: string, target: Target): string | null`
  - `polish(db: Db, target: Target, inputs: PolishInput[], opts?: { fetchImpl?: typeof fetch }): Promise<Map<number, string>>` (accepted rows only; empty on no model, an error or garbage)

- [ ] **Step 1: Write the failing test** `src/integrations/translate/__tests__/polish.test.ts`

```ts
import { makeTestDb } from '@/data/__tests__/testDb';
import { llmCalls } from '@/data/schema';
import { setTaskConfig } from '@/integrations/model';
jest.mock('@/integrations/llm/secrets', () => ({ getApiKey: async () => 'sk' }));
import { acceptPolished, polish, type PolishInput } from '../polish';

const seen: any[] = [];
const input = (over: Partial<PolishInput> = {}): PolishInput => ({ id: 1, source: 'Huur van september ⟦1⟧', machine: 'Rent of September ⟦1⟧', kind: 'tx_text', names: [], ...over });
const reply = (rows: unknown) => (async (_u: string, init: any) => { seen.push(JSON.parse(init.body)); return { ok: true, status: 200, json: async () => ({ choices: [{ message: { content: JSON.stringify(rows) } }] }) }; }) as unknown as typeof fetch;
beforeEach(() => { seen.length = 0; });
const MODEL = { providerId: 'deepseek', baseUrl: 'https://x/v1', model: 'm' };

describe('acceptPolished', () => {
  test('keeps every placeholder exactly once', () => {
    expect(acceptPolished(input(), 'Rent for September ⟦1⟧', 'en')).toBe('Rent for September ⟦1⟧');
    expect(acceptPolished(input(), 'Rent for September', 'en')).toBeNull();
    expect(acceptPolished(input(), 'Rent ⟦1⟧ ⟦1⟧', 'en')).toBeNull();
    expect(acceptPolished(input(), 'Rent ⟦2⟧', 'en')).toBeNull();
  });
  test('keeps a name that was in the source, and isolates it in Arabic', () => {
    const i = input({ source: 'Betaling aan Sara', machine: 'Payment to Sara', names: ['Sara'] });
    expect(acceptPolished(i, 'Payment to Sara', 'en')).toBe('Payment to Sara');
    expect(acceptPolished(i, 'Payment to Sarah', 'en')).toBeNull();
    expect(acceptPolished(i, 'دفعة إلى Sara', 'ar')).toBe('دفعة إلى ⁨Sara⁩');
  });
  test('refuses an empty or very long answer', () => {
    expect(acceptPolished(input({ source: 'Huur', machine: null }), '   ', 'en')).toBeNull();
    expect(acceptPolished(input({ source: 'Huur', machine: null }), 'x'.repeat(601), 'en')).toBeNull();
  });
});

test('one request for the batch on the translate task; only the masked source, kind and context are sent', async () => {
  const { db } = makeTestDb();
  await setTaskConfig(db, 'default', MODEL);
  const out = await polish(db, 'en', [input({ shop: 'Woningstichting', category: 'wonen', names: ['Woningstichting'] })], { fetchImpl: reply([{ id: 1, text: 'Rent for September ⟦1⟧' }]) });
  expect(out).toEqual(new Map([[1, 'Rent for September ⟦1⟧']]));
  expect(seen).toHaveLength(1);
  const sent = JSON.parse(seen[0].messages[1].content.split('\n')[0]);
  expect(sent.TARGET).toBe('English');
  expect(sent.ITEMS).toEqual([{ id: 1, ORIGINAL: 'Huur van september ⟦1⟧', MACHINE: 'Rent of September ⟦1⟧', KIND: 'tx_text', SHOP: 'Woningstichting', CATEGORY: 'wonen', KEEP: ['Woningstichting'] }]);
  expect(seen[0].messages[0].content).toContain('Keep brand and product-line names exactly as printed');
  expect((await db.select().from(llmCalls))[0]).toMatchObject({ task: 'translate', promptVersion: 'translate@v1', ok: 1 });
});

test('a row that breaks the rules is dropped, the others count; a bad row never costs the batch', async () => {
  const { db } = makeTestDb();
  await setTaskConfig(db, 'default', MODEL);
  const f = reply([{ id: 1, text: 'Rent' }, { id: 2, text: 'Milk ⟦1⟧' }, { id: 3 }, 'junk']);
  const out = await polish(db, 'en', [input(), input({ id: 2, source: 'Melk ⟦1⟧', machine: null }), input({ id: 3, source: 'Kaas', machine: null })], { fetchImpl: f });
  expect([...out.keys()]).toEqual([2]);
});

test('no model set up, or a model error: an empty map and (without a model) no request', async () => {
  const { db } = makeTestDb();
  const f = jest.fn() as unknown as typeof fetch;
  expect((await polish(db, 'en', [input()], { fetchImpl: f })).size).toBe(0);
  expect(f).not.toHaveBeenCalled();
  await setTaskConfig(db, 'default', MODEL);
  const boom = (async () => { throw new TypeError('offline'); }) as unknown as typeof fetch;
  expect((await polish(db, 'en', [input()], { fetchImpl: boom })).size).toBe(0);
});
```

- [ ] **Step 2: Run to fail.** `npx jest src/integrations/translate/__tests__/polish.test.ts` -> FAIL `Cannot find module '../polish'`.

- [ ] **Step 3: Implement.** In `src/integrations/model/types.ts` extend the union:

```ts
export type ModelTask = 'categorise' | 'itemKinds' | 'receiptVision' | 'chat' | 'explain' | 'mailClassify' | 'mailExtract' | 'mailTask' | 'storeInsight' | 'translate';
```

`src/integrations/llm/prompts/translate.ts`

```ts
import { z } from 'zod';
import { system, user, type ModelMessage } from '@/integrations/model/types';

// Incoming text in the app language (design D5 step 6): the AI polish of a result Google got wrong, or the whole
// translation when Google is over its monthly stop. Bump `version` when the wording changes.
export const TRANSLATE_PROMPT = {
  version: 'translate@v1',
  system: `You translate short texts from Dutch bank lines, receipts, order e-mails and agendas into the TARGET language for a money app.
- Input: ITEMS, each an id, the ORIGINAL text, a MACHINE translation (or null), a KIND, and sometimes a SHOP, a CATEGORY and a HINT (a printed line).
- Return one clear, natural, short text in the TARGET language for each item: a product name, a payment description, an appointment title. Not a word-by-word rendering.
- Keep tokens like ⟦1⟧ exactly as given, once each, in a sensible place. Never invent or change a token, a number, an amount or a date.
- Keep every name in KEEP exactly as written (shops, people).
- Keep brand and product-line names exactly as printed (Coca-Cola, Milka, Lidl, AH, Jumbo, Hak); translate only the generic words.
- If the MACHINE translation is already clear and natural, return it unchanged.
- One answer per input, the same "id" number. Return only JSON matching SCHEMA.`,
} as const;
const SCHEMA = '[{"id":number,"text":string}]';
// The reply array is checked loosely; each row is checked alone, so one bad row never costs the batch.
export const TranslateSchema = z.array(z.unknown());
export const TranslateRow = z.object({ id: z.number(), text: z.string().min(1).max(600) });

const LANG = { en: 'English', nl: 'Dutch', ar: 'Modern Standard Arabic' } as const;
export interface TranslateAsk { id: number; original: string; machine: string | null; kind: string; shop?: string | null; category?: string | null; hint?: string | null; keep: string[] }

// Data minimisation: the masked text (placeholders, never an amount, IBAN, date or address), the kind, the shop name and the category.
export const buildTranslateMessages = (target: keyof typeof LANG, items: TranslateAsk[]): ModelMessage[] => [
  system(TRANSLATE_PROMPT.system),
  user(JSON.stringify({
    TARGET: LANG[target],
    ITEMS: items.map((i) => ({ id: i.id, ORIGINAL: i.original, MACHINE: i.machine, KIND: i.kind, ...(i.shop ? { SHOP: i.shop } : {}), ...(i.category ? { CATEGORY: i.category } : {}), ...(i.hint ? { HINT: i.hint } : {}), KEEP: i.keep })),
    SCHEMA,
  })),
];
```

`src/integrations/translate/polish.ts`

```ts
import type { Db } from '@/data/db';
import { generate, modelReady } from '@/integrations/model';
import { buildTranslateMessages, TRANSLATE_PROMPT, TranslateRow, TranslateSchema } from '@/integrations/llm/prompts/translate';
import { log } from '@/lib/log';
import { placeholders } from './mask';
import type { Target, TextKind } from './types';

export interface PolishInput { id: number; source: string; machine: string | null; kind: TextKind; shop?: string | null; category?: string | null; hint?: string | null; names: string[] }

const FSI = '⁨';
const PDI = '⁩';
const BATCH = 50;

/** The model's answer, or null when it dropped or invented a placeholder, lost a name, or is empty or long. Names are isolated in Arabic. */
export function acceptPolished(input: PolishInput, text: string, target: Target): string | null {
  const t = text.replace(/\s+/g, ' ').trim();
  if (!t || t.length > 600) return null;
  if (placeholders(input.source).sort().join() !== placeholders(t).sort().join()) return null;
  const present = input.names.filter((n) => n.trim().length >= 2 && input.source.toLowerCase().includes(n.toLowerCase()));
  if (present.some((n) => !t.toLowerCase().includes(n.toLowerCase()))) return null;
  if (target !== 'ar') return t;
  return present.reduce((s, n) => s.replace(new RegExp(n.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'i'), (m) => `${FSI}${m}${PDI}`), t);
}

/** Accepted polished texts by input id. Nothing without a model; any model error gives the empty map (the machine result stands). */
export async function polish(db: Db, target: Target, inputs: PolishInput[], opts: { fetchImpl?: typeof fetch } = {}): Promise<Map<number, string>> {
  const out = new Map<number, string>();
  if (!inputs.length || !(await modelReady(db, 'translate'))) return out;
  for (let i = 0; i < inputs.length; i += BATCH) {
    const part = inputs.slice(i, i + BATCH);
    let rows: unknown[];
    try {
      const messages = buildTranslateMessages(target, part.map((p) => ({ id: p.id, original: p.source, machine: p.machine, kind: p.kind, shop: p.shop, category: p.category, hint: p.hint, keep: p.names })));
      rows = (await generate(db, { task: 'translate', promptVersion: TRANSLATE_PROMPT.version, messages, output: { json: TranslateSchema }, maxTokens: 80 * part.length + 200 }, { fetchImpl: opts.fetchImpl })).data;
    } catch (e) {
      log.warn('translate.polish failed', e instanceof Error ? e.message : 'error'); // the neutral code only
      continue;
    }
    const byId = new Map(part.map((p) => [p.id, p]));
    for (const raw of rows) {
      const r = TranslateRow.safeParse(raw);
      const p = r.success ? byId.get(r.data.id) : undefined;
      const ok = r.success && p ? acceptPolished(p, r.data.text, target) : null;
      if (p && ok && !out.has(p.id)) out.set(p.id, ok);
    }
  }
  return out;
}
```

In `src/i18n/compose.ts` extend `TASK_ORDER` (the line starting `const TASK_ORDER`) by adding `[['translate', 'translateCheck'], 'translation']` before its last entry; the id `translation` exists after Task 1. Append to `src/integrations/translate/index.ts`:

```ts
export { acceptPolished, polish, type PolishInput } from './polish';
```

- [ ] **Step 4: Run to pass.** `npx jest src/integrations/translate/__tests__/polish.test.ts src/hooks/__tests__/settingsModels.test.ts src/integrations/model` -> pass. Any test that lists every `ModelTask` or every task group (`grep -rln "storeInsight" src --include=*.test.ts*`) gets `'translate'` / `'translateCheck'`. `npx tsc --noEmit` -> PASS.

- [ ] **Step 5: Commit.**

```bash
git add src
git commit -m "Incoming text: the translate AI task (prompt translate@v1, schema, placeholder and name checks)" -m "Co-Authored-By: Claude Sonnet 5.5 <noreply@anthropic.com>"
```

---

### Task 7: The flow and the sync step

Lane D. After Tasks 2 to 6.

**Files:**
- Create: `src/integrations/translate/flow.ts`, `src/services/translate/mode.ts`, `src/services/translate/step.ts`, `src/test-utils/translateFetch.ts`
- Modify: `src/data/repos/textTranslations.ts` (`settleRows`), `src/data/repos/__tests__/textTranslations.test.ts`, `src/integrations/translate/index.ts`, `src/services/sync/SyncOrchestrator.ts` (`SyncChanges.translations`, `noChanges`, new dep and call), `src/services/sync/appSync.ts` (wire), `src/hooks/queryKeys.ts` (area `translations`, `syncAreas`; the reads and writes arrive in Task 9)
- Test: `src/integrations/translate/__tests__/flow.test.ts`, `src/services/translate/__tests__/step.test.ts`, `src/services/translate/__tests__/step.perf.test.ts`, `src/services/sync/__tests__/SyncOrchestrator.test.ts`

**Interfaces:**
- Consumes: Tasks 2 to 6; the `receipts`, `receiptItems`, `tasks`, `transactions` tables; `getSetting`/`setSetting`; `memberNames`.
- Produces:
  - `interface FlowItem { kind: TextKind; raw: string; shop?: string | null; category?: string | null; hint?: string | null }`; `type StopReason = 'no-engine' | 'auth' | 'rate-limit' | 'network' | 'quota'`; `interface FlowOpts { target: Target; names: string[]; maxBatches: number; now: Date; fetchImpl?: typeof fetch; classifyFetch?: typeof fetch }`; `interface Stored { text: string; origin: Origin }`; `interface FlowResult { handled: number; stored: number; batches: number; stop: StopReason | null; results: Map<string, Stored> }`; `keyOf(kind, source): string`
  - `translateTexts(db: Db, items: FlowItem[], o: FlowOpts): Promise<FlowResult>` (`handled` = the leading items fully resolved, in input order)
  - `repolishFlagged(db: Db, o: { target: Target; names: string[]; now: Date; fetchImpl?: typeof fetch }): Promise<number>`
  - `settleRows(db: Db, ids: number[], now: Date): Promise<void>` in the repo (sets `checked = 'ok'` on rows still `flagged`)
  - `type IncomingMode = 'mine' | 'original'`; `incomingMode(db: Db): Promise<IncomingMode>`; `MODE_KEY = 'translate.mode'`
  - `translateIncoming(db: Db, now: Date, opts?: { fetchImpl?: typeof fetch }): Promise<{ stored: number }>`
  - `SyncDeps.steps.translateIncoming?: (db: Db, now: Date) => Promise<unknown>`; `SyncChanges.translations: boolean`
  - test support `translateFetch(f: Fakes, calls?: Calls, other?: typeof fetch): typeof fetch` and `newCalls()`

- [ ] **Step 1: Test support.** `src/test-utils/translateFetch.ts`

```ts
// Test support: one fetch that plays Google Translate and the owner's model (an OpenAI-compatible endpoint), recording what each was sent.
const TEXT = ['translated', 'Text'].join('');
const DETECTED = ['detectedSource', 'Language'].join('');

export interface Fakes {
  /** Google: the HTML in, the HTML out. `detect` is the detected source language (default 'nl'); `status` fails the request. */
  google?: { translate?: (html: string) => string; detect?: (html: string) => string; status?: number };
  /** The model: the ITEMS in, the rows out (or 'garbage'). */
  model?: (items: { id: number; ORIGINAL: string; MACHINE: string | null; KIND: string; KEEP: string[] }[], target: string) => { id: number; text: string }[] | 'garbage';
}
export interface Calls { google: { url: string; q: string[]; target: string }[]; model: { TARGET: string; ITEMS: any[] }[] }
export const newCalls = (): Calls => ({ google: [], model: [] });

export function translateFetch(f: Fakes, calls: Calls = newCalls(), other?: typeof fetch): typeof fetch {
  return (async (url: string, init: any) => {
    if (String(url).includes(['google', 'apis'].join(''))) {
      const body = JSON.parse(init.body);
      calls.google.push({ url: String(url), q: body.q, target: body.target });
      const status = f.google?.status ?? 200;
      if (status !== 200) return { ok: false, status, json: async () => ({}) };
      const out = f.google?.translate ?? ((x: string) => x);
      return { ok: true, status, json: async () => ({ data: { translations: body.q.map((h: string) => ({ [TEXT]: out(h), [DETECTED]: f.google?.detect?.(h) ?? 'nl' })) } }) };
    }
    if (other && !String(url).includes('/chat/completions')) return other(url, init);
    const sent = JSON.parse(JSON.parse(init.body).messages[1].content.split('\n')[0]);
    calls.model.push(sent);
    const rows = f.model ? f.model(sent.ITEMS, sent.TARGET) : [];
    return { ok: true, status: 200, json: async () => ({ choices: [{ message: { content: rows === 'garbage' ? 'not json' : JSON.stringify(rows) } }] }) };
  }) as unknown as typeof fetch;
}
```

(Any URL that is not Google's goes to the model branch unless an `other` fetch is passed for a third peer. The flow tests combine this with `fakeClassifierFetch(respond, translateFetch(...))`: the classifier fake claims its own URL and forwards the rest here.)

- [ ] **Step 2: Repo addition (test first).** Append to `src/data/repos/__tests__/textTranslations.test.ts`:

```ts
import { settleRows } from '../textTranslations';
test('settleRows turns flagged rows into ok and leaves other rows alone', async () => {
  const { db } = makeTestDb();
  await putTranslations(db, [row({ source: 'a', checked: 'flagged' }), row({ source: 'b', checked: 'polished', origin: 'ai' })], NOW);
  const ids = [...(await getTranslations(db, 'tx_text', ['a', 'b'], 'en')).values()].map((r) => r.id);
  await settleRows(db, ids, NOW);
  const got = await getTranslations(db, 'tx_text', ['a', 'b'], 'en');
  expect([got.get('a')!.checked, got.get('b')!.checked]).toEqual(['ok', 'polished']);
});
```

Run `npx jest src/data/repos/__tests__/textTranslations.test.ts` -> FAIL (`settleRows` is not exported). Add to `src/data/repos/textTranslations.ts`:

```ts
/** Rows an AI pass could not improve stop being offered again: flagged becomes ok. */
export async function settleRows(db: Db, ids: number[], now: Date): Promise<void> {
  for (let i = 0; i < ids.length; i += 200) {
    await db.update(textTranslations).set({ checked: 'ok', updatedAt: now.toISOString() })
      .where(and(inArray(textTranslations.id, ids.slice(i, i + 200)), eq(textTranslations.checked, 'flagged')));
  }
}
```

Run again -> PASS.

- [ ] **Step 3: Write the failing flow test** `src/integrations/translate/__tests__/flow.test.ts`

```ts
import { makeTestDb } from '@/data/__tests__/testDb';
import { getSetting } from '@/data/repos/settings';
import { getTranslations, setUserTranslation } from '@/data/repos/textTranslations';
import { setTaskConfig } from '@/integrations/model';
import { fakeClassifierFetch, type Respond } from '@/integrations/classifier/testing';
import { newCalls, translateFetch } from '@/test-utils/translateFetch';

const mockKeys = new Map<string, string>();
jest.mock('@/integrations/llm/secrets', () => ({
  getApiKey: async (id: string) => mockKeys.get(id) ?? null,
  setApiKey: async (id: string, k: string | null) => { if (k) mockKeys.set(id, k); else mockKeys.delete(id); },
}));
import { keyOf, translateTexts, type FlowOpts } from '../flow';
import { prepare, restore } from '../mask';
import { addChars, charsThisMonth } from '../usage';
import { keyRefused } from '../keys';

const NOW = new Date('2026-10-10T09:00:00Z');
const OPTS: Omit<FlowOpts, 'fetchImpl'> = { target: 'en', names: [], maxBatches: 3, now: NOW };
const RENT = 'Huur van september 12-09-2026 NL91ABNA0417164300 € 12,50';
const rent = (h: string) => h.replace('Huur van september', 'Rent for September');

async function setup(o: { google?: boolean; model?: boolean; jev?: boolean } = {}) {
  mockKeys.clear();
  const { db } = makeTestDb();
  if (o.google !== false) mockKeys.set('google-translate', 'G-KEY');
  if (o.jev) mockKeys.set('typesafe', 'ts-key');
  if (o.model) { mockKeys.set('deepseek', 'sk'); await setTaskConfig(db, 'default', { providerId: 'deepseek', baseUrl: 'https://x/v1', model: 'm' }); }
  return db;
}
const stored = async (db: any, raw: string) => { const p = prepare(raw); return (await getTranslations(db, 'tx_text', [p.source], 'en')).get(p.source); };

test('a Dutch text is masked, sent once, stored with its placeholders and restored per occurrence', async () => {
  const db = await setup();
  const calls = newCalls();
  const f = translateFetch({ google: { translate: rent } }, calls);
  const r = await translateTexts(db, [{ kind: 'tx_text', raw: RENT }], { ...OPTS, fetchImpl: f });
  const p = prepare(RENT);
  expect(calls.google).toHaveLength(1);
  expect(JSON.stringify(calls.google[0])).not.toMatch(/12-09-2026|NL91|12,50/);
  expect(calls.google[0].q[0]).toContain('<span translate="no">⟦');
  expect(r).toMatchObject({ handled: 1, stored: 1, stop: null });
  const row = await stored(db, RENT);
  expect([row!.origin, row!.checked, row!.sourceLang]).toEqual(['machine', 'ok', 'nl']);
  expect(restore(row!.text, p.tokens, 'en')).toBe('Rent for September 12-09-2026 NL91ABNA0417164300 € 12,50');
  // The same words with another date are one row: no second request.
  const r2 = await translateTexts(db, [{ kind: 'tx_text', raw: RENT.replace('12-09-2026', '12-10-2026') }], { ...OPTS, fetchImpl: f });
  expect(calls.google).toHaveLength(1);
  expect(r2).toMatchObject({ handled: 1, stored: 0 });
});

test('text already in the target language is stored as same and shows as received', async () => {
  const db = await setup();
  const f = translateFetch({ google: { detect: () => 'en' } });
  await translateTexts(db, [{ kind: 'tx_text', raw: 'Monthly contribution gym' }], { ...OPTS, fetchImpl: f });
  expect((await stored(db, 'Monthly contribution gym'))!.origin).toBe('same');
});

test('a text that is only placeholders is never sent and counts as handled', async () => {
  const db = await setup();
  const calls = newCalls();
  const r = await translateTexts(db, [{ kind: 'tx_text', raw: '€ 12,50' }], { ...OPTS, fetchImpl: translateFetch({}, calls) });
  expect(calls.google).toHaveLength(0);
  expect(r).toMatchObject({ handled: 1, stored: 0, stop: null });
});

test('a user row is never overwritten and is not sent again', async () => {
  const db = await setup();
  const p = prepare(RENT);
  await setUserTranslation(db, { kind: 'tx_text', source: p.source, lang: 'en', text: 'My rent ⟦2⟧' }, NOW);
  const calls = newCalls();
  const r = await translateTexts(db, [{ kind: 'tx_text', raw: RENT }], { ...OPTS, fetchImpl: translateFetch({ google: { translate: rent } }, calls) });
  expect(calls.google).toHaveLength(0);
  expect(r.results.get(keyOf('tx_text', p.source))).toEqual({ text: 'My rent ⟦2⟧', origin: 'user' });
});

describe('failures store nothing and keep the original', () => {
  test.each([[429, 'rate-limit'], [403, 'auth'], [503, 'network']] as const)('HTTP %s stops with %s', async (status, stop) => {
    const db = await setup();
    const r = await translateTexts(db, [{ kind: 'tx_text', raw: RENT }], { ...OPTS, fetchImpl: translateFetch({ google: { status } }) });
    expect(r).toMatchObject({ handled: 0, stored: 0, stop });
    expect(await stored(db, RENT)).toBeUndefined();
    expect(await charsThisMonth(db, NOW)).toBe(0); // a failed request is not counted
    expect(await keyRefused(db)).toBe(status === 403);
  });
  test('no key and no model: no request at all', async () => {
    const db = await setup({ google: false });
    const calls = newCalls();
    const r = await translateTexts(db, [{ kind: 'tx_text', raw: RENT }], { ...OPTS, fetchImpl: translateFetch({}, calls) });
    expect(r).toMatchObject({ handled: 0, stop: 'no-engine' });
    expect(calls.google).toHaveLength(0);
  });
  test('a placeholder lost in the answer is rejected, not stored, and not retried forever', async () => {
    const db = await setup();
    const r = await translateTexts(db, [{ kind: 'tx_text', raw: RENT }], { ...OPTS, fetchImpl: translateFetch({ google: { translate: (h) => rent(h).replace(/<span[^>]*>⟦\d+⟧<\/span>/g, '') } }) });
    expect(r).toMatchObject({ handled: 1, stored: 0 });
    expect(await stored(db, RENT)).toBeUndefined();
  });
});

describe('the cost guard', () => {
  test('at the monthly stop Google is not called: no model means the original shows', async () => {
    const db = await setup();
    await addChars(db, NOW, 449_999);
    const calls = newCalls();
    const r = await translateTexts(db, [{ kind: 'tx_text', raw: RENT }], { ...OPTS, fetchImpl: translateFetch({}, calls) });
    expect(r.stop).toBe('quota');
    expect(calls.google).toHaveLength(0);
  });
  test('at the monthly stop the AI-only path translates when a model is set up', async () => {
    const db = await setup({ model: true });
    await addChars(db, NOW, 449_999);
    const calls = newCalls();
    const f = translateFetch({ model: (items) => items.map((i) => ({ id: i.id, text: i.ORIGINAL.replace('Huur van september', 'Rent for September') })) }, calls);
    const r = await translateTexts(db, [{ kind: 'tx_text', raw: RENT }], { ...OPTS, fetchImpl: f });
    expect(calls.google).toHaveLength(0);
    expect(calls.model[0].ITEMS[0].MACHINE).toBeNull();
    expect(r.stored).toBe(1);
    const row = await stored(db, RENT);
    expect([row!.origin, row!.checked, row!.sourceLang]).toEqual(['ai', 'polished', null]);
  });
  test('characters sent are counted after a successful request', async () => {
    const db = await setup();
    await translateTexts(db, [{ kind: 'tx_text', raw: RENT }], { ...OPTS, fetchImpl: translateFetch({ google: { translate: rent } }) });
    expect(await charsThisMonth(db, NOW)).toBeGreaterThan(20);
  });
});

describe('quality and meaning', () => {
  test('an unchanged result is flagged and polished by the model', async () => {
    const db = await setup({ model: true });
    const calls = newCalls();
    const f = translateFetch({ google: { translate: (h) => h }, model: (items) => items.map((i) => ({ id: i.id, text: 'Rent for September' })) }, calls);
    await translateTexts(db, [{ kind: 'tx_text', raw: 'Huur van september' }], { ...OPTS, fetchImpl: f });
    expect(calls.model[0].ITEMS[0]).toMatchObject({ ORIGINAL: 'Huur van september', MACHINE: 'Huur van september', KIND: 'tx_text' });
    const row = await stored(db, 'Huur van september');
    expect([row!.text, row!.origin, row!.checked]).toEqual(['Rent for September', 'ai', 'polished']);
  });
  test('an unchanged result with no model is kept as machine and flagged for a later polish', async () => {
    const db = await setup();
    await translateTexts(db, [{ kind: 'tx_text', raw: 'Huur van september' }], { ...OPTS, fetchImpl: translateFetch({ google: { translate: (h) => h } }) });
    const row = await stored(db, 'Huur van september');
    expect([row!.origin, row!.checked]).toEqual(['machine', 'flagged']);
  });
  test('without Jev a borderline result counts as flagged, a clear one as ok', async () => {
    const db = await setup();
    const f = translateFetch({ google: { translate: (h) => h.replace('Huur september', 'Rent September').replace('Maandelijkse bijdrage voor de sportschool', 'Monthly contribution for the gym') } });
    await translateTexts(db, [{ kind: 'tx_text', raw: 'Huur september' }, { kind: 'tx_text', raw: 'Maandelijkse bijdrage voor de sportschool' }], { ...OPTS, fetchImpl: f });
    expect((await stored(db, 'Huur september'))!.checked).toBe('flagged');
    expect((await stored(db, 'Maandelijkse bijdrage voor de sportschool'))!.checked).toBe('ok');
  });
  const jev = (translatedTopic: string): Respond => (req) => Object.fromEntries(Object.keys(req.questions).map((id) => [id, { choice: id.endsWith('o') ? 'housing' : translatedTopic, confidence: 0.95 }]));
  test('with Jev agreeing, even a borderline result is ok', async () => {
    const db = await setup({ jev: true });
    const f = fakeClassifierFetch(jev('housing'), translateFetch({ google: { translate: (h) => h.replace('Huur september', 'Rent September') } }));
    await translateTexts(db, [{ kind: 'tx_text', raw: 'Huur september' }], { ...OPTS, fetchImpl: f });
    expect((await stored(db, 'Huur september'))!.checked).toBe('ok');
  });
  test('with Jev disagreeing the model polishes', async () => {
    const db = await setup({ jev: true, model: true });
    const calls = newCalls();
    const f = fakeClassifierFetch(jev('food'), translateFetch({ google: { translate: (h) => h.replace('Huur september', 'Rent September') }, model: (items) => items.map((i) => ({ id: i.id, text: 'Rent for September' })) }, calls));
    await translateTexts(db, [{ kind: 'tx_text', raw: 'Huur september' }], { ...OPTS, fetchImpl: f });
    const row = await stored(db, 'Huur september');
    expect([row!.text, row!.origin, row!.checked]).toEqual(['Rent for September', 'ai', 'polished']);
  });
});

test('a batch is at most 100 texts and maxBatches bounds a run; handled is the resolved prefix', async () => {
  const db = await setup();
  const calls = newCalls();
  const items = Array.from({ length: 250 }, (_v, i) => ({ kind: 'tx_text' as const, raw: `Huur woning deel ${i} lange omschrijving hier` }));
  const f = translateFetch({ google: { translate: (h) => h.replace('Huur woning deel', 'Rent home part').replace('lange omschrijving hier', 'long description here') } }, calls);
  const r = await translateTexts(db, items, { ...OPTS, maxBatches: 1, fetchImpl: f });
  expect(calls.google.map((c) => c.q.length)).toEqual([100]);
  expect(r).toMatchObject({ handled: 100, stored: 100, batches: 1, stop: null });
  expect(await getSetting(db, 'translate.keyRefused')).toBeNull();
});
```

- [ ] **Step 4: Run to fail.** `npx jest src/integrations/translate/__tests__/flow.test.ts` -> FAIL `Cannot find module '../flow'`.

- [ ] **Step 5: Implement the flow** `src/integrations/translate/flow.ts`

```ts
import type { Db } from '@/data/db';
import { flaggedRows, getTranslations, polishRow, putTranslations, settleRows, type NewTranslation } from '@/data/repos/textTranslations';
import { modelReady } from '@/integrations/model';
import { log } from '@/lib/log';
import { setKeyRefused, usableKey } from './keys';
import { fromWire, prepare, toWire } from './mask';
import { checkMeaning } from './meaning';
import { polish, type PolishInput } from './polish';
import { borderline, flagsOf } from './quality';
import { engine } from './registry';
import { TranslateError, type MachineResult, type Origin, type Target, type TextKind } from './types';
import { addChars, canSpend } from './usage';

// The flow of design D5: cache, same-language check, machine translation (Google), free quality rules, the Jev meaning
// check, AI polish for what is flagged, store. Pure of any screen. Nothing is stored on a failure; a `user` row is never
// replaced (putTranslations keeps existing keys); only masked text leaves the phone.
export interface FlowItem { kind: TextKind; raw: string; shop?: string | null; category?: string | null; hint?: string | null }
export type StopReason = 'no-engine' | 'auth' | 'rate-limit' | 'network' | 'quota';
export interface FlowOpts { target: Target; names: string[]; maxBatches: number; now: Date; fetchImpl?: typeof fetch; classifyFetch?: typeof fetch }
export interface Stored { text: string; origin: Origin }
export interface FlowResult {
  /** The leading items (input order) that are resolved: cached, stored, rejected for good, or not sendable. */
  handled: number;
  stored: number;
  batches: number;
  stop: StopReason | null;
  results: Map<string, Stored>;
}

export const keyOf = (kind: TextKind, source: string): string => `${kind}\u0000${source}`;

interface Pending { item: FlowItem; kind: TextKind; source: string; wire: string }
interface Cand { b: Pending; text: string | null; lang: string | null }

export async function translateTexts(db: Db, items: FlowItem[], o: FlowOpts): Promise<FlowResult> {
  const prep = items.map((item) => ({ item, p: prepare(item.raw) }));
  const results = new Map<string, Stored>();
  const skipped = new Set<string>();

  const wanted = new Map<TextKind, Set<string>>();
  for (const { item, p } of prep) if (p.sendable) wanted.set(item.kind, (wanted.get(item.kind) ?? new Set<string>()).add(p.source));
  for (const [kind, set] of wanted) {
    for (const [src, row] of await getTranslations(db, kind, [...set], o.target)) results.set(keyOf(kind, src), { text: row.text, origin: row.origin });
  }
  const handled = () => {
    let n = 0;
    for (const { item, p } of prep) {
      const k = keyOf(item.kind, p.source);
      if (!p.sendable || results.has(k) || skipped.has(k)) n++;
      else break;
    }
    return n;
  };

  const todo: Pending[] = [];
  const queued = new Set<string>();
  for (const { item, p } of prep) {
    const k = keyOf(item.kind, p.source);
    if (!p.sendable || results.has(k) || queued.has(k)) continue;
    queued.add(k);
    todo.push({ item, kind: item.kind, source: p.source, wire: toWire(p.source, o.names) });
  }
  if (!todo.length) return { handled: prep.length, stored: 0, batches: 0, stop: null, results };

  const key = await usableKey(db);
  const ai = await modelReady(db, 'translate');
  if (!key && !ai) return { handled: handled(), stored: 0, batches: 0, stop: 'no-engine', results };

  let stored = 0;
  let batches = 0;
  let stop: StopReason | null = null;
  const per = engine().maxPerRequest;
  while (todo.length && batches < o.maxBatches) {
    const batch = todo.splice(0, per);
    const r = await runBatch(db, batch, { key, ai }, o);
    if (r.stop) { stop = r.stop; break; }
    batches++;
    stored += await putTranslations(db, r.rows, o.now);
    for (const row of r.rows) results.set(keyOf(row.kind, row.source), { text: row.text, origin: row.origin });
    for (const b of r.skipped) skipped.add(keyOf(b.kind, b.source));
  }
  return { handled: handled(), stored, batches, stop, results };
}

const row = (b: Pending, lang: string | null, text: string, origin: Origin, checked: NewTranslation['checked'], o: FlowOpts): NewTranslation =>
  ({ kind: b.kind, source: b.source, sourceLang: lang, lang: o.target, text, origin, checked });

async function runBatch(db: Db, batch: Pending[], eng: { key: string | null; ai: boolean }, o: FlowOpts): Promise<{ rows: NewTranslation[]; skipped: Pending[]; stop: StopReason | null }> {
  const chars = batch.reduce((n, b) => n + b.wire.length, 0);
  const useGoogle = eng.key !== null && (await canSpend(db, o.now, chars));
  if (!useGoogle && !eng.ai) return { rows: [], skipped: [], stop: eng.key ? 'quota' : 'no-engine' };

  let machine: MachineResult[] | null = null;
  if (useGoogle) {
    try {
      machine = await engine().translate(batch.map((b) => b.wire), o.target, eng.key as string, o.fetchImpl);
    } catch (e) {
      const code = e instanceof TranslateError ? e.code : 'network';
      if (code === 'auth') await setKeyRefused(db, true); // a quiet note in Settings
      log.warn('translate.request failed', code); // the code only: no URL (it carries the key), no text
      return { rows: [], skipped: [], stop: code === 'bad-reply' ? 'network' : code };
    }
    await addChars(db, o.now, chars);
  }

  const rows: NewTranslation[] = [];
  const skipped: Pending[] = [];
  const sure: Cand[] = [];
  const doubt: Cand[] = [];
  batch.forEach((b, i) => {
    if (!machine) { doubt.push({ b, text: null, lang: null }); return; } // the AI-only path
    const m = machine[i];
    if (m.detected === o.target) { rows.push(row(b, m.detected, b.source, 'same', 'ok', o)); return; }
    const text = fromWire(m.text, b.source, o.target);
    if (text === null) { skipped.push(b); return; }
    (flagsOf({ kind: b.kind, source: b.source, output: text, names: o.names }).length ? doubt : sure).push({ b, text, lang: m.detected });
  });

  if (sure.length) {
    const verdict = await checkMeaning(db, sure.map((c) => ({ original: c.b.source, translated: c.text as string })), { fetch: o.classifyFetch ?? o.fetchImpl });
    sure.forEach((c, i) => {
      const ok = verdict ? verdict[i] : !borderline({ kind: c.b.kind, source: c.b.source, output: c.text as string, names: o.names });
      if (ok) rows.push(row(c.b, c.lang, c.text as string, 'machine', 'ok', o));
      else doubt.push(c);
    });
  }
  if (doubt.length) {
    const polished = eng.ai
      ? await polish(db, o.target, doubt.map((c, i) => ({ id: i, source: c.b.source, machine: c.text, kind: c.b.kind, shop: c.b.item.shop, category: c.b.item.category, hint: c.b.item.hint, names: o.names })), { fetchImpl: o.fetchImpl })
      : new Map<number, string>();
    doubt.forEach((c, i) => {
      const p = polished.get(i);
      if (p) rows.push(row(c.b, c.lang, p, 'ai', 'polished', o));
      else if (c.text !== null) rows.push(row(c.b, c.lang, c.text, 'machine', 'flagged', o));
      else skipped.push(c.b);
    });
  }
  return { rows, skipped, stop: null };
}

/** Machine results kept as flagged because no model was set up: when one is, up to 50 are polished; the rest stop being offered. */
export async function repolishFlagged(db: Db, o: { target: Target; names: string[]; now: Date; fetchImpl?: typeof fetch }): Promise<number> {
  if (!(await modelReady(db, 'translate'))) return 0;
  const rows = await flaggedRows(db, o.target, 50);
  if (!rows.length) return 0;
  const inputs: PolishInput[] = rows.map((r) => ({ id: r.id, source: r.source, machine: r.text, kind: r.kind, names: o.names }));
  const out = await polish(db, o.target, inputs, { fetchImpl: o.fetchImpl });
  for (const [id, text] of out) await polishRow(db, id, text, o.now);
  await settleRows(db, rows.map((r) => r.id).filter((id) => !out.has(id)), o.now);
  return out.size;
}
```

Append to `src/integrations/translate/index.ts`: `export { keyOf, repolishFlagged, translateTexts, type FlowItem, type FlowOpts, type FlowResult, type StopReason, type Stored } from './flow';`

- [ ] **Step 6: Run to pass.** `npx jest src/integrations/translate` -> pass. If a masking assertion fails on the real token numbering, fix the pattern order in `mask.ts`, not the test. `npx tsc --noEmit` -> PASS.

- [ ] **Step 7: Write the failing step test** `src/services/translate/__tests__/step.test.ts`

```ts
import { eq } from 'drizzle-orm';
import { makeTestDb } from '@/data/__tests__/testDb';
import { insertTransactions, upsertAccount } from '@/data/repos/import';
import { insertReceipt } from '@/data/repos/receipts';
import { getSetting, setSetting } from '@/data/repos/settings';
import { tasks, textTranslations, transactions } from '@/data/schema';
import { newCalls, translateFetch } from '@/test-utils/translateFetch';

const mockKeys = new Map<string, string>();
jest.mock('@/integrations/llm/secrets', () => ({ getApiKey: async (id: string) => mockKeys.get(id) ?? null, setApiKey: async () => undefined }));
import { translateIncoming } from '../step';

const NOW = new Date('2026-10-10T09:00:00Z');
const RENT = 'SEPA Overboeking · IBAN: NL91ABNA0417164300 · Naam: Woningstichting · Omschrijving: Huur van september 12-09-2026';
const CARD = 'BEA, Betaalpas   ALBERT HEIJN 1633 VEGHEL,PAS123   NR:8H2K3L, 12.09.26/14:31   VEGHEL';
const tr = (h: string) => h.replace('Huur van september', 'Rent for September').replace('Verse volle melk uit Friesland', 'Fresh whole milk from Friesland').replace('Tandarts — controle', 'Dentist: check-up').replace('Halfjaarlijkse controle', 'Half-yearly check-up');

async function setup(o: { google?: boolean } = {}) {
  mockKeys.clear();
  if (o.google !== false) mockKeys.set('google-translate', 'G-KEY');
  const { db } = makeTestDb();
  const acc = await upsertAccount(db, { iban: 'NL00ABNA0000001234', provider: 'camt', currency: 'EUR' });
  await insertTransactions(db, [RENT, CARD].map((d, i) => ({ accountId: acc, bookingDate: '2026-09-12', amountCents: -1000, currency: 'EUR', descriptionRaw: d, merchantKey: `k${i}`, displayName: `n${i}`, source: 'camt' as const, dedupeHash: `h${i}`, needsReview: 0, createdAt: 't' })));
  return { db };
}

test('a bank row\'s Omschrijving is translated once, the row remembers its masked source, a card line has none', async () => {
  const { db } = await setup();
  const calls = newCalls();
  const f = translateFetch({ google: { translate: tr } }, calls);
  expect(await translateIncoming(db, NOW, { fetchImpl: f })).toEqual({ stored: 1 });
  expect(calls.google).toHaveLength(1);
  expect(JSON.stringify(calls.google[0])).not.toMatch(/12-09-2026|NL91|Woningstichting/);
  const rows = await db.select({ id: transactions.id, s: transactions.textSource }).from(transactions).orderBy(transactions.id);
  expect(rows.map((r) => r.s)).toEqual(['Huur van september ⟦1⟧', '']);
  expect(await translateIncoming(db, NOW, { fetchImpl: f })).toEqual({ stored: 0 });
  expect(calls.google).toHaveLength(1); // nothing new: nothing sent
});

test('"As received" sends nothing and leaves the rows for later', async () => {
  const { db } = await setup();
  await setSetting(db, 'translate.mode', 'original');
  const calls = newCalls();
  await translateIncoming(db, NOW, { fetchImpl: translateFetch({ google: { translate: tr } }, calls) });
  expect(calls.google).toHaveLength(0);
  expect((await db.select({ s: transactions.textSource }).from(transactions)).map((r) => r.s)).toEqual([null, null]);
});

test('no key and no model: nothing happens', async () => {
  const { db } = await setup({ google: false });
  const calls = newCalls();
  expect(await translateIncoming(db, NOW, { fetchImpl: translateFetch({}, calls) })).toEqual({ stored: 0 });
  expect(calls.google).toHaveLength(0);
});

test('the app language is read once: Arabic is the target', async () => {
  const { db } = await setup();
  await setSetting(db, 'lang', 'ar');
  const calls = newCalls();
  await translateIncoming(db, NOW, { fetchImpl: translateFetch({ google: { translate: tr } }, calls) });
  expect(calls.google[0].target).toBe('ar');
  expect((await db.select().from(textTranslations))[0].lang).toBe('ar');
});

test('a failing request leaves the rows to the next sync', async () => {
  const { db } = await setup();
  await translateIncoming(db, NOW, { fetchImpl: translateFetch({ google: { status: 429 } }) });
  expect((await db.select({ s: transactions.textSource }).from(transactions).orderBy(transactions.id)).map((r) => r.s)).toEqual([null, '']);
  expect(await db.select().from(textTranslations)).toHaveLength(0);
});

test('receipt lines with no product are translated (the cursor moves on), lines with a product are not', async () => {
  const { db } = await setup();
  await insertReceipt(db, { source: 'ah', externalId: 'r1', merchant: 'Albert Heijn', store: null, purchasedAt: '2026-09-10', totalCents: 500, imagePath: null, rawJson: null, rawSource: null, checkNote: null }, [
    { name: 'Verse volle melk uit Friesland', qty: 1, unitPriceCents: 250, lineTotalCents: 250, discountCents: 0 },
    { name: 'Kaas jong belegen', qty: 1, unitPriceCents: 250, lineTotalCents: 250, discountCents: 0 },
  ]);
  const calls = newCalls();
  await translateIncoming(db, NOW, { fetchImpl: translateFetch({ google: { translate: tr } }, calls) });
  const kinds = (await db.select().from(textTranslations)).map((r) => [r.kind, r.source]);
  expect(kinds).toEqual(expect.arrayContaining([['receipt_line', 'Verse volle melk uit Friesland']]));
  expect(await getSetting<number>(db, 'translate.cursor.line.en')).toBeGreaterThan(0);
  const before = calls.google.length;
  await translateIncoming(db, NOW, { fetchImpl: translateFetch({ google: { translate: tr } }, calls) });
  expect(calls.google.length).toBe(before);
});

test('agenda items read from mail: title and summary are translated, a typed to-do is not', async () => {
  const { db } = await setup();
  const base = { sender: 'a@b.nl', confidence: 1, createdAt: 't' };
  await db.insert(tasks).values([
    { ...base, source: 'mail', kind: 'appointment', title: 'Tandarts — controle', summary: 'Halfjaarlijkse controle' },
    { ...base, source: 'manual', kind: 'action', title: 'Verse volle melk uit Friesland', summary: null },
  ]);
  await translateIncoming(db, NOW, { fetchImpl: translateFetch({ google: { translate: tr } }) });
  const got = (await db.select().from(textTranslations).where(eq(textTranslations.kind, 'agenda_title'))).map((r) => r.source).sort();
  expect(got).toEqual(['Halfjaarlijkse controle', 'Tandarts — controle']);
});
```

Check `insertReceipt`'s real signature (`grep -n "export async function insertReceipt" -A6 src/data/repos/receipts.ts`) and the `NewReceipt` required fields and adapt the object literal in the test, nothing else. `upsertAccount` / `insertTransactions` are used exactly as in `src/integrations/ai/__tests__/classifiers.test.ts`.

`src/services/translate/__tests__/step.perf.test.ts`

```ts
import { makeTestDb } from '@/data/__tests__/testDb';
import { newCalls, translateFetch } from '@/test-utils/translateFetch';

const mockKeys = new Map<string, string>();
jest.mock('@/integrations/llm/secrets', () => ({ getApiKey: async (id: string) => mockKeys.get(id) ?? null, setApiKey: async () => undefined }));
import { translateIncoming } from '../step';

const NOW = new Date('2026-10-10T09:00:00Z');

test('steady state with a key and nothing new: a handful of statements and no request', async () => {
  mockKeys.set('google-translate', 'G-KEY');
  const { db, raw } = makeTestDb();
  await translateIncoming(db, NOW); // warm: nothing pending
  const spy = jest.spyOn(raw, 'prepare');
  const calls = newCalls();
  await translateIncoming(db, NOW, { fetchImpl: translateFetch({}, calls) });
  expect(spy.mock.calls.length).toBeLessThanOrEqual(14); // 11 today: mode, language, refusal flag, member names, bank rows, two cursors and two selects, the polish check
  expect(calls.google).toHaveLength(0);
});

test('without a key and without a model the step reads settings only', async () => {
  mockKeys.clear();
  const { db, raw } = makeTestDb();
  const spy = jest.spyOn(raw, 'prepare');
  await translateIncoming(db, NOW);
  expect(spy.mock.calls.length).toBeLessThanOrEqual(5);
});
```

Add to `src/services/sync/__tests__/SyncOrchestrator.test.ts` (it already has the `deps(db, calls)` factory):

```ts
test('the translate step runs after post-processing and before alerts, and a stored translation refreshes the translation screens', async () => {
  const { db } = makeTestDb();
  const calls: string[] = [];
  const d = deps(db, calls);
  d.steps.translateIncoming = async () => { calls.push('translate'); return { stored: 2 }; };
  const s = await createOrchestrator(d).runSync('open');
  expect(s.steps.map((x) => x.name)).toEqual(['rollover', 'bank', 'postProcess', 'translate', 'alerts', 'backup']);
  expect(s.changes?.translations).toBe(true);
});
```

- [ ] **Step 8: Run to fail.** `npx jest src/services/translate src/services/sync/__tests__/SyncOrchestrator.test.ts` -> FAIL `Cannot find module '../step'`.

- [ ] **Step 9: Implement the step.** `src/services/translate/mode.ts`

```ts
import type { Db } from '@/data/db';
import { getSetting } from '@/data/repos/settings';

/** Settings → Language → Incoming text: "In my language" (default) or "As received" (originals everywhere, nothing sent). */
export type IncomingMode = 'mine' | 'original';
export const MODE_KEY = 'translate.mode';
export async function incomingMode(db: Db): Promise<IncomingMode> {
  return (await getSetting<string>(db, MODE_KEY)) === 'original' ? 'original' : 'mine';
}
```

`src/services/translate/step.ts`

```ts
import { and, asc, eq, gt, inArray, isNull, max } from 'drizzle-orm';
import type { Db } from '@/data/db';
import { getSetting, setSetting } from '@/data/repos/settings';
import { memberNames } from '@/data/repos/textTranslations';
import { receiptItems, receipts, tasks, transactions } from '@/data/schema';
import { modelReady } from '@/integrations/model';
import { bankFreeText, prepare, repolishFlagged, translateConfig, translateTexts, usableKey, type FlowItem, type Target } from '@/integrations/translate';
import { log } from '@/lib/log';
import { incomingMode } from './mode';

// The sync step of design D5: after receipts and mail are read, translate what is new into the app language, oldest first,
// at most `maxBatchesPerSync` Google requests in all (config/translate.json), so a backlog never holds a sync. It reads the
// language once. A bank row is done when its masked free text is stored on the row (`text_source`); receipt lines and
// agenda items move a cursor per kind and language. Nothing happens in "As received" mode or with no key and no model.
const TARGETS: Target[] = ['en', 'nl', 'ar'];
const cursorKey = (kind: 'line' | 'agenda', lang: Target) => `translate.cursor.${kind}.${lang}`;

type Flow = (items: FlowItem[]) => Promise<{ handled: number }>;

export async function translateIncoming(db: Db, now: Date, opts: { fetchImpl?: typeof fetch } = {}): Promise<{ stored: number }> {
  if ((await incomingMode(db)) === 'original') return { stored: 0 };
  const saved = await getSetting<string>(db, 'lang');
  const lang: Target = TARGETS.includes(saved as Target) ? (saved as Target) : 'en';
  if (!(await usableKey(db)) && !(await modelReady(db, 'translate'))) return { stored: 0 };
  const names = await memberNames(db);
  let budget = translateConfig().maxBatchesPerSync;
  let stored = 0;
  let stopped = false;
  const flow: Flow = async (items) => {
    const r = await translateTexts(db, items, { target: lang, names, maxBatches: budget, now, fetchImpl: opts.fetchImpl });
    budget = Math.max(0, budget - r.batches);
    stored += r.stored;
    if (r.stop) stopped = true;
    return r;
  };

  await bankRows(db, flow);
  if (!stopped && budget > 0) await receiptLines(db, lang, flow);
  if (!stopped && budget > 0) await agendaItems(db, lang, flow);
  if (!stopped) await repolishFlagged(db, { target: lang, names, now, fetchImpl: opts.fetchImpl }).catch((e) => log.warn('translate.repolish failed', String(e).slice(0, 80)));
  return { stored };
}

async function bankRows(db: Db, flow: Flow): Promise<void> {
  const rows = await db.select({ id: transactions.id, desc: transactions.descriptionRaw }).from(transactions)
    .where(isNull(transactions.textSource)).orderBy(asc(transactions.id)).limit(100);
  if (!rows.length) return;
  const none: number[] = [];
  const todo: { id: number; free: string; source: string }[] = [];
  for (const r of rows) {
    const free = bankFreeText(r.desc);
    const p = free ? prepare(free) : null;
    if (p?.sendable) todo.push({ id: r.id, free, source: p.source });
    else none.push(r.id);
  }
  if (none.length) await db.update(transactions).set({ textSource: '' }).where(inArray(transactions.id, none));
  if (!todo.length) return;
  const { handled } = await flow(todo.map((t) => ({ kind: 'tx_text' as const, raw: t.free })));
  const bySource = new Map<string, number[]>();
  for (const t of todo.slice(0, handled)) bySource.set(t.source, [...(bySource.get(t.source) ?? []), t.id]);
  for (const [source, ids] of bySource) await db.update(transactions).set({ textSource: source }).where(inArray(transactions.id, ids));
}

async function receiptLines(db: Db, lang: Target, flow: Flow): Promise<void> {
  const cur = (await getSetting<number>(db, cursorKey('line', lang))) ?? 0;
  const rows = await db.select({ id: receiptItems.id, name: receiptItems.name, source: receipts.source, shop: receipts.merchant }).from(receiptItems)
    .innerJoin(receipts, eq(receipts.id, receiptItems.receiptId))
    .where(and(gt(receiptItems.id, cur), isNull(receiptItems.productId))).orderBy(asc(receiptItems.id)).limit(100);
  if (!rows.length) return;
  const { handled } = await flow(rows.map((r) => ({ kind: r.source === 'mail' ? ('order_line' as const) : ('receipt_line' as const), raw: r.name, shop: r.shop })));
  if (handled === 0) return;
  if (handled === rows.length && rows.length < 100) {
    // The end of the lines: skip past the lines that have a product too, so the next sync does not scan them again.
    const [m] = await db.select({ top: max(receiptItems.id) }).from(receiptItems);
    await setSetting(db, cursorKey('line', lang), m?.top ?? rows[rows.length - 1].id);
  } else {
    await setSetting(db, cursorKey('line', lang), rows[handled - 1].id);
  }
}

async function agendaItems(db: Db, lang: Target, flow: Flow): Promise<void> {
  const cur = (await getSetting<number>(db, cursorKey('agenda', lang))) ?? 0;
  const rows = await db.select({ id: tasks.id, title: tasks.title, summary: tasks.summary }).from(tasks)
    .where(and(gt(tasks.id, cur), eq(tasks.source, 'mail'))).orderBy(asc(tasks.id)).limit(50);
  if (!rows.length) return;
  const items: FlowItem[] = [];
  const upto = new Map<number, number>(); // task id -> how many items the tasks up to and including it use
  for (const r of rows) {
    items.push({ kind: 'agenda_title', raw: r.title });
    if (r.summary) items.push({ kind: 'agenda_title', raw: r.summary });
    upto.set(r.id, items.length);
  }
  const { handled } = await flow(items);
  // The cursor moves past the last task whose items are all handled.
  let last = 0;
  for (const r of rows) {
    if ((upto.get(r.id) as number) <= handled) last = r.id;
    else break;
  }
  if (last) await setSetting(db, cursorKey('agenda', lang), last);
}
```

Wire it:
- `src/hooks/queryKeys.ts`: add `| 'translations' // received text translated into the app language (text_translations)` to `DataArea`; in `syncAreas` add `if (c.translations) areas.push('translations');`.
- `src/services/sync/SyncOrchestrator.ts`: add `translations: boolean; // received text translated (text_translations)` to `SyncChanges` and `translations: false` to `noChanges`; in `SyncDeps.steps` add `/** Incoming text in the app language: translates what the sync brought in (bounded, never blocks). */ translateIncoming?: (db: Db, now: Date) => Promise<unknown>;`; after the `refineStores` block and before the `evaluateAlerts` line add:

```ts
      if (deps.steps.translateIncoming) {
        const tr = await run('translate', () => deps.steps.translateIncoming!(db, deps.now()));
        if (num(field(tr, 'stored'))) changes.translations = true;
      }
```
- `src/services/sync/appSync.ts`: in the `steps` object next to `refineStores`: `translateIncoming: (db, now) => translateIncoming(db, now),` and `import { translateIncoming } from '@/services/translate/step';`.

- [ ] **Step 10: Run to pass.** `npx jest src/services/translate src/services/sync src/hooks/__tests__/queryKeys.test.ts` -> pass. `npx tsc --noEmit` -> fix any test that builds a `SyncChanges` literal by using `noChanges()` or adding `translations: false`. If `queryKeys.test.ts` requires every `DataArea` to be read by some root, that arrives in Task 9: until then run only the other files.

- [ ] **Step 11: Commit.**

```bash
git add src
git commit -m "Incoming text: the flow (cache, Google, quality, Jev, AI polish, store) and the bounded sync step" -m "Co-Authored-By: Claude Sonnet 5.5 <noreply@anthropic.com>"
```

---

### Task 8: Products move onto the flow

Lane D. After Task 7.

**Files:**
- Modify: `src/integrations/receipts/productNames.ts` (rewrite), `src/integrations/receipts/__tests__/productNames.test.ts` (rewrite)
- Delete (when unused): `src/integrations/llm/prompts/productNames.ts` (`grep -rn "prompts/productNames\|PRODUCT_NAMES_PROMPT\|buildProductNameMessages\|ProductNamesSchema\|ProductNameRow" src tools` must show no other user before deleting; if an eval tool uses it, keep the file and only remove the import from `productNames.ts`)
- Test: `src/integrations/receipts/__tests__/productNames.test.ts`, and the callers' tests (`src/services/sync/__tests__/syncReceipts.test.ts`, `repairStoreReceipts.test.ts`, `src/services/receipts/__tests__/pipeline.test.ts`)

**Interfaces:**
- Consumes: `translateTexts`, `keyOf`, `prepare`, `restore` (Tasks 3, 7); `NEW_PRODUCT` from `./productQuestions`.
- Produces: `translateProducts(db: Db, opts?: { fetchImpl?: typeof fetch; now?: Date }): Promise<number>`: same name, same meaning (how many products were named), same batch numbers (50 a batch, at most 3 batches a call). English and Arabic are two flows per batch (one per target language). A product is named only when both columns have a result. Existing names are never redone.

- [ ] **Step 1: Rewrite the test first** `src/integrations/receipts/__tests__/productNames.test.ts`

```ts
import { eq } from 'drizzle-orm';
import { makeTestDb } from '@/data/__tests__/testDb';
import { seedTaxonomy } from '@/data/seed';
import { products, subcategories } from '@/data/schema';
import { setTaskConfig } from '@/integrations/model';
import { newCalls, translateFetch } from '@/test-utils/translateFetch';

const mockKeys = new Map<string, string>();
jest.mock('@/integrations/llm/secrets', () => ({ getApiKey: async (id: string) => mockKeys.get(id) ?? null, setApiKey: async () => undefined }));
import { translateProducts } from '../productNames';

const MODEL = { providerId: 'deepseek', baseUrl: 'https://x/v1', model: 'm' };
async function withProducts(names: string[], o: { model?: boolean; google?: boolean } = {}) {
  mockKeys.clear();
  if (o.google) mockKeys.set('google-translate', 'G-KEY');
  const { db } = makeTestDb(); await seedTaxonomy(db);
  const [sub] = await db.select().from(subcategories).limit(1);
  await db.insert(products).values(names.map((c) => ({ subcategoryId: sub.id, canonicalName: c, unit: 'pc' as const, createdAt: 't' })));
  if (o.model !== false) { mockKeys.set('deepseek', 'sk'); await setTaskConfig(db, 'default', MODEL); }
  return db;
}
// The model names every item in the language asked for.
const naming = { model: (items: { id: number; ORIGINAL: string }[], target: string) => items.map((i) => ({ id: i.id, text: `${target === 'English' ? 'E' : 'A'}-${i.ORIGINAL}` })) };

test('untranslated products get their English and Arabic names from the model (one request per language); the prompt carries the brand rule', async () => {
  const db = await withProducts(['vijg']);
  const calls = newCalls();
  expect(await translateProducts(db, { fetchImpl: translateFetch(naming, calls) })).toBe(1);
  expect((await db.select().from(products)).map((p) => [p.nameEn, p.nameAr])).toEqual([['E-vijg', 'A-vijg']]);
  expect(calls.model.map((c) => c.TARGET)).toEqual(['English', 'Modern Standard Arabic']);
  expect(await translateProducts(db, { fetchImpl: translateFetch(naming, calls) })).toBe(0);
  expect(calls.model).toHaveLength(2);
});

test('with a Google key and no model the machine translation is written', async () => {
  const db = await withProducts(['vijg'], { model: false, google: true });
  const f = translateFetch({ google: { translate: (h) => (h === 'vijg' ? 'fig' : h) } });
  const n = await translateProducts(db, { fetchImpl: f });
  expect(n).toBe(1);
  expect((await db.select().from(products))[0].nameEn).toBe('Fig');
});

test('nothing set up: nothing is sent and nothing is named', async () => {
  const db = await withProducts(['vijg'], { model: false });
  const f = jest.fn() as unknown as typeof fetch;
  expect(await translateProducts(db, { fetchImpl: f })).toBe(0);
  expect(f).not.toHaveBeenCalled();
});

test('a reply that omits one product still names the others, and the loop ends', async () => {
  const db = await withProducts(['a', 'b', 'c']);
  const f = translateFetch({ model: (items) => items.filter((i) => i.ORIGINAL !== 'b').map((i) => ({ id: i.id, text: `T-${i.ORIGINAL}` })) });
  expect(await translateProducts(db, { fetchImpl: f })).toBe(2);
  expect((await db.select().from(products).where(eq(products.canonicalName, 'b')))[0].nameEn).toBeNull();
});

test('51 products: 50 in the first batch, the last one in the second; 200: at most three batches a call', async () => {
  const db51 = await withProducts(Array.from({ length: 51 }, (_v, i) => `p${i}`));
  const c51 = newCalls();
  expect(await translateProducts(db51, { fetchImpl: translateFetch(naming, c51) })).toBe(51);
  expect(c51.model.filter((c) => c.TARGET === 'English').map((c) => c.ITEMS.length)).toEqual([50, 1]);
  const db200 = await withProducts(Array.from({ length: 200 }, (_v, i) => `p${i}`));
  expect(await translateProducts(db200, { fetchImpl: translateFetch(naming) })).toBe(150);
  expect(await translateProducts(db200, { fetchImpl: translateFetch(naming) })).toBe(50);
});
```

(With no Google key the flow takes the AI-only path: the model is asked with `MACHINE: null`, and the `id` it sees is the item's index in the batch, which is why the fakes key on `ORIGINAL`.)

- [ ] **Step 2: Run to fail.** `npx jest src/integrations/receipts/__tests__/productNames.test.ts` -> FAIL (the old implementation sends on `itemKinds`, never calls Google, and the call shapes differ).

- [ ] **Step 3: Rewrite** `src/integrations/receipts/productNames.ts`

```ts
import { and, asc, gt, inArray, isNull, ne, sql } from 'drizzle-orm';
import type { Db } from '@/data/db';
import { products, receiptItems } from '@/data/schema';
import { keyOf, prepare, restore, translateTexts, type Target } from '@/integrations/translate';
import { NEW_PRODUCT } from './productQuestions';

const BATCH = 50;
const MAX_BATCHES = 3; // per call: the rest waits for the next sync, so a huge catalogue never holds the step
const cap = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);

/**
 * Products with no English/Arabic name get one, 50 per batch and at most 3 batches per call; returns how many were
 * named. Since the incoming-text work this is the shared flow (Google, then the quality checks and the model's polish)
 * writing `products.name_en` / `name_ar`, not its own model prompt. A product is named when both languages have a result.
 */
export async function translateProducts(db: Db, opts: { fetchImpl?: typeof fetch; now?: Date } = {}): Promise<number> {
  const now = opts.now ?? new Date();
  let named = 0;
  let lastId = 0; // products go by id, so one the flow skipped is not asked again in this run and never blocks the rest
  for (let b = 0; b < MAX_BATCHES; b++) {
    const todo = await db.select({ id: products.id, canonical: products.canonicalName }).from(products)
      .where(and(isNull(products.nameEn), ne(products.canonicalName, NEW_PRODUCT), gt(products.id, lastId)))
      .orderBy(asc(products.id)).limit(BATCH);
    if (!todo.length) return named;
    lastId = todo[todo.length - 1].id;
    // One printed line per product of the batch: the first one (context for the polish).
    const lines = await db.select({ productId: receiptItems.productId, name: receiptItems.name }).from(receiptItems)
      .where(inArray(receiptItems.id, db.select({ id: sql<number>`min(${receiptItems.id})` }).from(receiptItems).where(inArray(receiptItems.productId, todo.map((p) => p.id))).groupBy(receiptItems.productId)));
    const printed = new Map(lines.map((l) => [l.productId, l.name]));
    const items = todo.map((p) => ({ kind: 'receipt_line' as const, raw: p.canonical, hint: printed.get(p.id) ?? null }));
    const names = new Map<Target, Map<number, string>>();
    for (const target of ['en', 'ar'] as const) {
      const r = await translateTexts(db, items, { target, names: [], maxBatches: 1, now, fetchImpl: opts.fetchImpl });
      if (r.stop) return named; // key refused, quota, offline, nothing set up: the next sync tries again
      const got = new Map<number, string>();
      for (const p of todo) {
        const prep = prepare(p.canonical);
        const hit = prep.sendable ? r.results.get(keyOf('receipt_line', prep.source)) : undefined;
        if (hit) got.set(p.id, target === 'en' ? cap(restore(hit.text, prep.tokens, target)) : restore(hit.text, prep.tokens, target));
      }
      names.set(target, got);
    }
    const good = todo.flatMap((p) => {
      const en = names.get('en')!.get(p.id);
      const ar = names.get('ar')!.get(p.id);
      return en && ar ? [[p.id, en, ar] as [number, string, string]] : [];
    });
    // One statement per batch (the postProcess pattern), not one write per product.
    if (good.length) await db.run(sql`UPDATE products SET name_en = json_extract(j.value, '$[1]'), name_ar = json_extract(j.value, '$[2]')
      FROM json_each(${JSON.stringify(good)}) j WHERE products.id = json_extract(j.value, '$[0]')`);
    named += good.length;
  }
  return named;
}
```

A product whose result was `same` (a name already in English) is stored by the flow with the source as text and is written as the English name: correct.

- [ ] **Step 4: Run to pass.** `npx jest src/integrations/receipts src/services/sync src/services/receipts` -> pass. The callers' tests that set `ai.itemKinds` to see products named switch to `setTaskConfig(db, 'default', …)`; where a fake fetch returned `[{id, name_en, name_ar}]`, make it answer through `translateFetch` (change only the task name and the fake). `npx tsc --noEmit` -> PASS. Delete `src/integrations/llm/prompts/productNames.ts` if the grep shows no other user.

- [ ] **Step 5: Commit.**

```bash
git add src
git commit -m "Incoming text: product names move onto the shared flow (still name_en / name_ar, 50 a batch, 3 batches a call)" -m "Co-Authored-By: Claude Sonnet 5.5 <noreply@anthropic.com>"
```

---

### Task 9: Showing it: the read service, the hooks and the detail screens

Lane E. After Tasks 1, 2, 3 and 7. Frames: `tx-detail-commit`, `receipt-detail`, `receipt-detail-mail`, `sh-task` (read the references first: `design/reference/{en,nl,ar}/<id>.png`).

**Files:**
- Create: `src/services/translate/read.ts`, `src/services/translate/lazy.ts`, `src/hooks/useTranslateMissing.ts`, `src/components/OriginalLine.tsx`, `src/components/OriginalToggle.tsx`
- Modify: `src/hooks/queryKeys.ts`, `src/hooks/useTransaction.ts`, `src/hooks/useReceipt.ts`, `src/hooks/useTasks.ts`, `src/screens/TransactionDetail.tsx`, `src/screens/ReceiptDetail.tsx`, `src/components/sheets/Task.tsx`, `src/i18n/itemName.ts`, `src/data/demo/tasks.ts`, `src/data/demo/fixture.ts` (demo translations and the two mail lines in Dutch), `src/data/demo/seed.ts` is already updated by Task 2
- Test: `src/services/translate/__tests__/read.test.ts`, `src/services/translate/__tests__/lazy.test.ts`, `src/hooks/__tests__/incomingText.test.ts`, `src/components/__tests__/OriginalLine.test.tsx`, `src/i18n/__tests__/itemName.test.ts`, `src/screens/__tests__/TransactionDetail.test.tsx`, `src/screens/__tests__/ReceiptDetail.test.tsx`, `src/components/sheets/__tests__/Task.translation.test.tsx`, `src/hooks/__tests__/queryKeys.test.ts`

**Interfaces:**
- Consumes: `getTranslations` (Task 2), `prepare`, `restore`, `bankFreeText`, `translateTexts`, `Target` (Tasks 3, 7), `incomingMode` (Task 7).
- Produces:
  - `interface ReadItem { key: string | number; kind: TextKind; raw: string }`; `interface ShownText { text: string; original: string | null; origin: Origin | null; edit: { kind: TextKind; source: string; tokens: string[] } | null }`; `asReceived(raw: string): ShownText`
  - `readShown(db: Db, items: ReadItem[], lang: Target): Promise<{ shown: Map<string | number, ShownText>; missing: ReadItem[] }>`: one `getTranslations` statement per kind present, plus one settings read; "As received" mode returns every text as received and nothing missing; a text not translated yet comes back as received (no placeholder, no flash) and in `missing`
  - `requestLazy(db: Db, items: ReadItem[], o: { target: Target; now?: Date; fetchImpl?: typeof fetch }): Promise<number>` and `resetLazy(): void`
  - `useTranslateMissing(missing: ReadItem[] | undefined): void`
  - `loadTransactionDetail(db: Db, idOrHash: string | number, now: Date, lang: Lang): Promise<TxDetailModel | null>`; `TxDetailModel.description?: ShownText | null`; `TxDetailModel.missing?: ReadItem[]`
  - `loadReceiptDetail(db: Db, id: number, lang: Lang)`: the `getReceipt` result plus `shown: Map<string | number, ShownText>` (item id to text, items with no product only) and `missing`
  - `TaskSource.texts?: { title: ShownText; summary: ShownText | null }`, `TaskView.texts` (the same), `withTranslations(db, lists, lang)`, `demoTexts(src: TaskSource, lang: Lang): TaskSource`
  - `itemName(i, lang, o?: { shown?: ShownText | null; original?: boolean }): { main: string; printed: string | null }` (backward compatible)
  - `OriginalLine({ shown, raw, style?, onPress?, testID? })`, `OriginalToggle({ on, onPress })`
  - query areas: `QUERY_READS.transaction/receipt/tasks/tasksDone` read `translations` and `settings`; `transactions` reads `translations`; `WRITE_AREAS.translationEdit = ['translations']`, `WRITE_AREAS.incomingMode = ['settings', 'translations']`

- [ ] **Step 1: Write the failing tests.** `src/services/translate/__tests__/read.test.ts`

```ts
import { makeTestDb } from '@/data/__tests__/testDb';
import { setSetting } from '@/data/repos/settings';
import { putTranslations, setUserTranslation } from '@/data/repos/textTranslations';
import { prepare } from '@/integrations/translate';
import { asReceived, readShown } from '../read';

const NOW = new Date('2026-10-10T09:00:00Z');
const RAW = 'Huur van september 12-09-2026';
const SRC = prepare(RAW).source; // 'Huur van september ⟦1⟧'

async function withRow(over: Partial<Parameters<typeof putTranslations>[1][number]> = {}) {
  const { db, raw } = makeTestDb();
  await putTranslations(db, [{ kind: 'tx_text', source: SRC, sourceLang: 'nl', lang: 'en', text: 'Rent for September ⟦1⟧', origin: 'machine', checked: 'ok', ...over }], NOW);
  return { db, raw };
}

test('a translated text shows restored for this occurrence, with the received text kept', async () => {
  const { db } = await withRow();
  const { shown, missing } = await readShown(db, [{ key: 'd', kind: 'tx_text', raw: RAW }], 'en');
  expect(shown.get('d')).toMatchObject({ text: 'Rent for September 12-09-2026', original: RAW, origin: 'machine', edit: { kind: 'tx_text', source: SRC, tokens: ['12-09-2026'] } });
  expect(missing).toEqual([]);
});
test('the same row serves another date', async () => {
  const { db } = await withRow();
  const { shown } = await readShown(db, [{ key: 'd', kind: 'tx_text', raw: 'Huur van september 12-10-2026' }], 'en');
  expect(shown.get('d')!.text).toBe('Rent for September 12-10-2026');
});
test('not translated yet: the text as received, no placeholder, and it is reported missing', async () => {
  const { db } = makeTestDb();
  const { shown, missing } = await readShown(db, [{ key: 'd', kind: 'tx_text', raw: RAW }], 'en');
  expect(shown.get('d')).toEqual(asReceived(RAW));
  expect(missing).toEqual([{ key: 'd', kind: 'tx_text', raw: RAW }]);
});
test('a text already in the app language shows as received with no original line', async () => {
  const { db } = await withRow({ origin: 'same', text: SRC });
  const { shown, missing } = await readShown(db, [{ key: 'd', kind: 'tx_text', raw: RAW }], 'en');
  expect(shown.get('d')).toEqual(asReceived(RAW));
  expect(missing).toEqual([]);
});
test('a text that is only placeholders is shown as received and never reported missing', async () => {
  const { db } = makeTestDb();
  const { shown, missing } = await readShown(db, [{ key: 'a', kind: 'tx_text', raw: '€ 12,50' }], 'en');
  expect(shown.get('a')).toEqual(asReceived('€ 12,50'));
  expect(missing).toEqual([]);
});
test('"As received" shows every text as received, reads no translation and reports nothing missing', async () => {
  const { db, raw } = await withRow();
  await setSetting(db, 'translate.mode', 'original');
  const spy = jest.spyOn(raw, 'prepare');
  const { shown, missing } = await readShown(db, [{ key: 'd', kind: 'tx_text', raw: RAW }], 'en');
  expect(shown.get('d')).toEqual(asReceived(RAW));
  expect(missing).toEqual([]);
  expect(spy.mock.calls.map((c) => String(c[0])).filter((s) => s.includes('text_translations'))).toHaveLength(0);
});
test('a user edit is shown and marked user; one kind is one statement however many texts', async () => {
  const { db, raw } = await withRow();
  await setUserTranslation(db, { kind: 'tx_text', source: SRC, lang: 'en', text: 'My rent ⟦1⟧' }, NOW);
  const spy = jest.spyOn(raw, 'prepare');
  const items = Array.from({ length: 30 }, (_v, i) => ({ key: i, kind: 'tx_text' as const, raw: i === 0 ? RAW : `Betaling nummer ${i} vandaag` }));
  const { shown } = await readShown(db, items, 'en');
  expect(shown.get(0)).toMatchObject({ text: 'My rent 12-09-2026', origin: 'user' });
  expect(spy.mock.calls.map((c) => String(c[0])).filter((s) => s.includes('text_translations'))).toHaveLength(1);
});
test('in Arabic a restored value is isolated', async () => {
  const { db } = await withRow({ lang: 'ar', text: 'إيجار ⟦1⟧' });
  const { shown } = await readShown(db, [{ key: 'd', kind: 'tx_text', raw: RAW }], 'ar');
  expect(shown.get('d')!.text).toBe('إيجار ⁨12-09-2026⁩');
});
```

`src/services/translate/__tests__/lazy.test.ts`

```ts
import { makeTestDb } from '@/data/__tests__/testDb';
import { setSetting } from '@/data/repos/settings';
import { newCalls, translateFetch } from '@/test-utils/translateFetch';

const mockKeys = new Map<string, string>();
jest.mock('@/integrations/llm/secrets', () => ({ getApiKey: async (id: string) => mockKeys.get(id) ?? null, setApiKey: async () => undefined }));
import { requestLazy, resetLazy } from '../lazy';

const NOW = new Date('2026-10-10T09:00:00Z');
const ITEM = { key: 1, kind: 'tx_text' as const, raw: 'Maandelijkse bijdrage voor de sportschool' };
const tr = (h: string) => h.replace('Maandelijkse bijdrage voor de sportschool', 'Monthly contribution for the gym');
beforeEach(() => { resetLazy(); mockKeys.clear(); mockKeys.set('google-translate', 'G-KEY'); });

test('a missing text is translated once and the stored count is returned', async () => {
  const { db } = makeTestDb();
  const calls = newCalls();
  const f = translateFetch({ google: { translate: tr } }, calls);
  expect(await requestLazy(db, [ITEM], { target: 'en', now: NOW, fetchImpl: f })).toBe(1);
  expect(await requestLazy(db, [ITEM], { target: 'en', now: NOW, fetchImpl: f })).toBe(0); // asked before: not again in this session
  expect(calls.google).toHaveLength(1);
});
test('"As received" asks nothing', async () => {
  const { db } = makeTestDb();
  await setSetting(db, 'translate.mode', 'original');
  const calls = newCalls();
  expect(await requestLazy(db, [ITEM], { target: 'en', now: NOW, fetchImpl: translateFetch({}, calls) })).toBe(0);
  expect(calls.google).toHaveLength(0);
});
test('a failing request pauses lazy requests for five minutes, then they are tried again', async () => {
  const { db } = makeTestDb();
  const calls = newCalls();
  expect(await requestLazy(db, [ITEM], { target: 'en', now: NOW, fetchImpl: translateFetch({ google: { status: 429 } }, calls) })).toBe(0);
  expect(await requestLazy(db, [ITEM], { target: 'en', now: new Date(NOW.getTime() + 60_000), fetchImpl: translateFetch({ google: { translate: tr } }, calls) })).toBe(0);
  expect(calls.google).toHaveLength(1); // paused: no second request
  expect(await requestLazy(db, [ITEM], { target: 'en', now: new Date(NOW.getTime() + 6 * 60_000), fetchImpl: translateFetch({ google: { translate: tr } }, calls) })).toBe(1);
});
```

`src/hooks/__tests__/incomingText.test.ts`

```ts
import { makeTestDb } from '@/data/__tests__/testDb';
import { insertTransactions, upsertAccount } from '@/data/repos/import';
import { setSetting } from '@/data/repos/settings';
import { putTranslations } from '@/data/repos/textTranslations';
import { prepare } from '@/integrations/translate';
import { loadTransactionDetail } from '../useTransaction';
import { demoTexts, withTranslations, type TaskSource } from '../useTasks';
import { DEMO_TASKS } from '@/data/demo/tasks';

const NOW = new Date('2026-10-10T09:00:00Z');
const RENT = 'SEPA Overboeking · IBAN: NL91ABNA0417164300 · Naam: Woningstichting · Omschrijving: Huur van september 12-09-2026';
const CARD = 'BEA, Betaalpas   ALBERT HEIJN 1633 VEGHEL,PAS123   NR:8H2K3L, 12.09.26/14:31   VEGHEL';
const SRC = prepare('Huur van september 12-09-2026').source;

async function setup() {
  const { db, raw } = makeTestDb();
  const acc = await upsertAccount(db, { iban: 'NL00ABNA0000001234', provider: 'camt', currency: 'EUR' });
  const { inserted } = await insertTransactions(db, [RENT, CARD].map((d, i) => ({ accountId: acc, bookingDate: '2026-09-12', amountCents: -1000, currency: 'EUR', descriptionRaw: d, merchantKey: `k${i}`, displayName: `n${i}`, source: 'camt' as const, dedupeHash: `h${i}`, needsReview: 0, createdAt: 't' })));
  await putTranslations(db, [{ kind: 'tx_text', source: SRC, sourceLang: 'nl', lang: 'en', text: 'Rent for September ⟦1⟧', origin: 'machine', checked: 'ok' }], NOW);
  return { db, raw, rentId: inserted[0], cardId: inserted[1] };
}

test('the transaction detail reads its translation with one statement and restores this occurrence', async () => {
  const { db, raw, rentId } = await setup();
  const spy = jest.spyOn(raw, 'prepare');
  const m = await loadTransactionDetail(db, rentId, NOW, 'en');
  expect(spy.mock.calls.map((c) => String(c[0])).filter((s) => s.includes('text_translations'))).toHaveLength(1);
  expect(m!.description).toMatchObject({ text: 'Rent for September 12-09-2026', original: 'Huur van september 12-09-2026', origin: 'machine' });
  expect(m!.descriptionRaw).toBe(RENT); // the bank description block still shows what was received
  expect(m!.missing).toEqual([]);
});
test('no translation yet: the received text, nothing placeholder-like, and the text is offered for a lazy translation', async () => {
  const { db, rentId } = await setup();
  const m = await loadTransactionDetail(db, rentId, NOW, 'nl');
  expect(m!.description).toMatchObject({ text: 'Huur van september 12-09-2026', original: null });
  expect(m!.missing).toEqual([{ key: 'description', kind: 'tx_text', raw: 'Huur van september 12-09-2026' }]);
});
test('a card line has no description block and no statement for translations', async () => {
  const { db, raw, cardId } = await setup();
  const spy = jest.spyOn(raw, 'prepare');
  const m = await loadTransactionDetail(db, cardId, NOW, 'en');
  expect(m!.description).toBeNull();
  expect(spy.mock.calls.map((c) => String(c[0])).filter((s) => s.includes('text_translations'))).toHaveLength(0);
});
test('"As received": the received text and nothing to translate', async () => {
  const { db, rentId } = await setup();
  await setSetting(db, 'translate.mode', 'original');
  const m = await loadTransactionDetail(db, rentId, NOW, 'en');
  expect(m!.description).toMatchObject({ text: 'Huur van september 12-09-2026', original: null });
  expect(m!.missing).toEqual([]);
});

test('agenda items from mail get their translation in one statement; a typed to-do is left alone', async () => {
  const { db, raw } = makeTestDb();
  await putTranslations(db, [{ kind: 'agenda_title', source: 'Tandarts — controle', sourceLang: 'nl', lang: 'en', text: 'Dentist: check-up', origin: 'machine', checked: 'ok' }], NOW);
  const base = { sender: 'a@b.nl', confidence: 1, createdAt: 't', urgency: 0, needsCheck: 0, change: null, startsAt: null, endsAt: null, dueAt: null, place: null, mail: null } as const;
  const mail: TaskSource = { id: 1, kind: 'appointment', title: 'Tandarts — controle', summary: null, ...base };
  const typed: TaskSource = { id: 2, kind: 'action', title: 'Boodschappen doen', summary: null, manual: true, ...base };
  const spy = jest.spyOn(raw, 'prepare');
  const out = await withTranslations(db, { open: [mail, typed], done: [] }, 'en');
  expect(spy.mock.calls.map((c) => String(c[0])).filter((s) => s.includes('text_translations'))).toHaveLength(1);
  expect(out.open[0].texts!.title).toMatchObject({ text: 'Dentist: check-up', original: 'Tandarts — controle' });
  expect(out.open[1].texts).toBeUndefined();
  expect(out.missing).toEqual([]);
});

test('the demo appointment shows its translation in English and Arabic, and stays Dutch in Dutch', () => {
  const src = DEMO_TASKS.open[1];
  expect(demoTexts(src, 'en').texts!.title).toMatchObject({ text: 'Dentist: check-up', original: 'Tandarts — controle' });
  expect(demoTexts(src, 'ar').texts!.title.original).toBe('Tandarts — controle');
  expect(demoTexts(src, 'nl').texts).toBeUndefined();
});
```

`src/components/__tests__/OriginalLine.test.tsx`

```tsx
import { fireEvent, render } from '@testing-library/react-native';
import { useSession } from '@/state/session';
import type { ShownText } from '@/services/translate/read';
import { OriginalLine } from '../OriginalLine';
import { OriginalToggle } from '../OriginalToggle';

const shown: ShownText = { text: 'Rent for September', original: 'Huur van september', origin: 'machine', edit: { kind: 'tx_text', source: 'Huur van september', tokens: [] } };
beforeEach(() => useSession.setState({ lang: 'en', demo: false, theme: 'light' }));

test('the translation is the text, the received text sits small under it', async () => {
  const r = await render(<OriginalLine shown={shown} raw={false} />);
  expect(r.getByText('Rent for September')).toBeTruthy();
  expect(r.getByText('Huur van september')).toBeTruthy();
});
test('raw: only what was received', async () => {
  const r = await render(<OriginalLine shown={shown} raw />);
  expect(r.getByText('Huur van september')).toBeTruthy();
  expect(r.queryByText('Rent for September')).toBeNull();
});
test('a text with no translation shows once', async () => {
  const r = await render(<OriginalLine shown={{ text: 'Huur', original: null, origin: null, edit: null }} raw={false} />);
  expect(r.getAllByText('Huur')).toHaveLength(1);
});
test('in Arabic the received Dutch text is isolated', async () => {
  useSession.setState({ lang: 'ar' });
  const r = await render(<OriginalLine shown={{ ...shown, text: 'إيجار سبتمبر' }} raw={false} />);
  expect(r.getByText('⁨Huur van september⁩')).toBeTruthy();
});
test('pressing a correctable line calls onPress; the toggle reads Original and then Translated', async () => {
  const onPress = jest.fn();
  const r = await render(<OriginalLine shown={shown} raw={false} onPress={onPress} testID="line" />);
  await fireEvent.press(r.getByTestId('line'));
  expect(onPress).toHaveBeenCalledTimes(1);
  const t1 = await render(<OriginalToggle on={false} onPress={() => undefined} />);
  expect(t1.getByText('Original')).toBeTruthy();
  const t2 = await render(<OriginalToggle on onPress={() => undefined} />);
  expect(t2.getByText('Translated')).toBeTruthy();
});
```

`src/i18n/__tests__/itemName.test.ts` (append or create; if the file exists, add the cases)

```ts
import { itemName } from '../itemName';
import { asReceived } from '@/services/translate/read';

const line = { name: 'AH Kipfilet 500g', canonicalName: 'kipfilet', nameEn: 'Chicken fillet', nameAr: 'فيليه دجاج' };

test('a product keeps its name with the printed line under it (unchanged)', () => {
  expect(itemName(line, 'en')).toEqual({ main: 'Chicken fillet', printed: 'AH Kipfilet 500g' });
});
test('the Original toggle shows what was printed, for a product line too', () => {
  expect(itemName(line, 'en', { original: true })).toEqual({ main: 'AH Kipfilet 500g', printed: null });
});
test('a line with no product shows its translation with the printed line under it', () => {
  const noProduct = { name: 'Bureaulamp', canonicalName: null, nameEn: null, nameAr: null };
  const shown = { ...asReceived('Bureaulamp'), text: 'Desk lamp', original: 'Bureaulamp', origin: 'machine' as const };
  expect(itemName(noProduct, 'en', { shown })).toEqual({ main: 'Desk lamp', printed: 'Bureaulamp' });
  expect(itemName(noProduct, 'en', { shown, original: true })).toEqual({ main: 'Bureaulamp', printed: null });
});
test('no translation: the old word list, then the print', () => {
  expect(itemName({ name: 'Banaan', canonicalName: null, nameEn: null, nameAr: null }, 'en').main).toBe('Banana');
});
```

Screen tests: add to `src/screens/__tests__/TransactionDetail.test.tsx` (near its other `jest.mock` lines add `jest.mock('@/hooks/useTranslateMissing', () => ({ useTranslateMissing: jest.fn() }));`):

```tsx
test('a translated description shows with the received text under it, the header toggle swaps them, a tap opens the correction sheet', async () => {
  const description = { text: 'Rent for September', original: 'Huur van september', origin: 'machine' as const, edit: { kind: 'tx_text' as const, source: 'Huur van september', tokens: [] } };
  const { getByText, queryByText } = await renderScreen(base({ description }));
  expect(getByText('Description')).toBeTruthy();
  expect(getByText('Rent for September')).toBeTruthy();
  expect(getByText('Huur van september')).toBeTruthy();
  await fireEvent.press(getByText('Original'));
  expect(queryByText('Rent for September')).toBeNull();
  expect(getByText('Translated')).toBeTruthy();
  await fireEvent.press(getByText('Translated'));
  await fireEvent.press(getByText('Rent for September'));
  expect(useOverlay.getState().sheet?.id).toBe('translation-edit');
});
test('a row with no translated text has no Description section and no toggle', async () => {
  const { queryByText } = await renderScreen(base());
  expect(queryByText('Description')).toBeNull();
  expect(queryByText('Original')).toBeNull();
});
```

`ReceiptDetail.test.tsx` (the file mocks `useReceipt`; copy the fixture its first test passes and add `shown`): the case: a mail receipt with item `Bureaulamp` (no product) and `shown: new Map([[46, { text: 'Desk lamp', original: 'Bureaulamp', origin: 'machine', edit: null }]])` shows `Desk lamp` and `Bureaulamp`, the header toggle `Original` swaps to only `Bureaulamp`. Find the fixture with `grep -n "source: 'mail'" src/screens/__tests__/ReceiptDetail.test.tsx | head -3` and extend it the same way as the transaction test above (the assertions are the same four lines).

`src/components/sheets/__tests__/Task.translation.test.tsx`

```tsx
import { fireEvent, render } from '@testing-library/react-native';
import { useSession } from '@/state/session';
import { useOverlay } from '@/state/overlay';
import { taskView, type TaskSource } from '@/hooks/useTasks';
import { Task } from '../Task';

jest.mock('@/hooks/useTasks', () => ({ ...jest.requireActual('@/hooks/useTasks'), useTaskAction: () => ({ mutateAsync: jest.fn() }) }));
jest.mock('@/hooks/useTranslateMissing', () => ({ useTranslateMissing: jest.fn() }));

const src: TaskSource = {
  id: 2, kind: 'appointment', title: 'Tandarts — controle', summary: 'Halfjaarlijkse controle', sender: 'info@tandarts.nl', startsAt: '2026-09-14T10:30', endsAt: '2026-09-14T11:00', dueAt: null, place: null, urgency: 0, needsCheck: 0, change: null, mail: null,
  texts: {
    title: { text: 'Dentist: check-up', original: 'Tandarts — controle', origin: 'machine', edit: { kind: 'agenda_title', source: 'Tandarts — controle', tokens: [] } },
    summary: { text: 'Half-yearly check-up', original: 'Halfjaarlijkse controle', origin: 'machine', edit: null },
  },
};
beforeEach(() => { useSession.setState({ lang: 'en', demo: false }); useOverlay.setState({ sheet: null, dialog: null, toast: null }); });

test('the sheet shows the translated title and summary with the received lines, and the toggle shows only the received text', async () => {
  const task = taskView(src, '2026-09-13', 'en');
  const r = await render(<Task task={task} />);
  expect(r.getByText('Dentist: check-up')).toBeTruthy();
  expect(r.getByText('Tandarts — controle')).toBeTruthy();
  expect(r.getByText('Half-yearly check-up')).toBeTruthy();
  await fireEvent.press(r.getByText('Original'));
  expect(r.queryByText('Dentist: check-up')).toBeNull();
  expect(r.getByText('Halfjaarlijkse controle')).toBeTruthy();
});
```

`src/hooks/__tests__/queryKeys.test.ts`: it already checks consistency; add:

```ts
test('the translation screens refresh when translations or the incoming-text setting change', () => {
  expect(rootsReading(['translations'])).toEqual(expect.arrayContaining(['transaction', 'receipt', 'tasks', 'tasksDone', 'transactions']));
  expect(rootsReading(WRITE_AREAS.incomingMode)).toEqual(expect.arrayContaining(['transaction', 'receipt', 'tasks']));
});
```
(import `rootsReading` and `WRITE_AREAS` from `../queryKeys` if the file does not already).

- [ ] **Step 2: Run to fail.** `npx jest src/services/translate src/hooks/__tests__/incomingText.test.ts src/components/__tests__/OriginalLine.test.tsx src/i18n/__tests__/itemName.test.ts` -> FAIL (`Cannot find module '../read'` first).

- [ ] **Step 3: The read service and the lazy runner.** `src/services/translate/read.ts`

```ts
import type { Db } from '@/data/db';
import { getTranslations, type Origin, type TextKind, type TranslationRow } from '@/data/repos/textTranslations';
import { prepare, restore, type Target } from '@/integrations/translate';
import { incomingMode } from './mode';

// What a screen shows for a received text (design D7). The translation when there is one, the text as received when there
// is not (no placeholder, no flash: the translation appears on the next render after it is stored), always the original
// alongside. One `getTranslations` statement per kind present, however many texts.
export interface ReadItem { key: string | number; kind: TextKind; raw: string }
export interface ShownText {
  /** What shows by default: the translation, or the text as received. */
  text: string;
  /** The text as received, when a translation is shown in its place; null otherwise. */
  original: string | null;
  origin: Origin | null;
  /** What the correction sheet needs; null when there is no translation to correct. */
  edit: { kind: TextKind; source: string; tokens: string[] } | null;
}
export const asReceived = (raw: string): ShownText => ({ text: raw, original: null, origin: null, edit: null });

const plain = (s: string) => s.replace(/[⁨⁩]/g, '').replace(/\s+/g, ' ').trim().toLowerCase();

export async function readShown(db: Db, items: ReadItem[], lang: Target): Promise<{ shown: Map<string | number, ShownText>; missing: ReadItem[] }> {
  const shown = new Map<string | number, ShownText>();
  const missing: ReadItem[] = [];
  if (!items.length) return { shown, missing };
  if ((await incomingMode(db)) === 'original') {
    for (const it of items) shown.set(it.key, asReceived(it.raw));
    return { shown, missing };
  }
  const prep = items.map((it) => ({ it, p: prepare(it.raw) }));
  const sources = new Map<TextKind, string[]>();
  for (const { it, p } of prep) if (p.sendable) sources.set(it.kind, [...(sources.get(it.kind) ?? []), p.source]);
  const rows = new Map<string, TranslationRow>();
  for (const [kind, list] of sources) for (const [src, row] of await getTranslations(db, kind, list, lang)) rows.set(`${kind}\u0000${src}`, row);
  for (const { it, p } of prep) {
    const row = p.sendable ? rows.get(`${it.kind}\u0000${p.source}`) : undefined;
    if (!row) {
      shown.set(it.key, asReceived(it.raw));
      if (p.sendable) missing.push(it);
      continue;
    }
    if (row.origin === 'same') { shown.set(it.key, asReceived(it.raw)); continue; }
    const text = restore(row.text, p.tokens, lang);
    const unchanged = plain(text) === plain(it.raw);
    shown.set(it.key, { text: unchanged ? it.raw : text, original: unchanged ? null : it.raw, origin: row.origin, edit: { kind: it.kind, source: p.source, tokens: p.tokens } });
  }
  return { shown, missing };
}
```

`src/services/translate/lazy.ts`

```ts
import type { Db } from '@/data/db';
import { memberNames } from '@/data/repos/textTranslations';
import { translateTexts, type Target } from '@/integrations/translate';
import { incomingMode } from './mode';
import type { ReadItem } from './read';

// Design D5: a text shown in a language that has no row yet is translated when it is shown, one batch at a time, never
// all at once. A text is asked for once per session; a failed request (offline, quota, a refused key) pauses lazy requests for
// five minutes so a screen of untranslated texts cannot hammer the service. Never awaited by a screen.
const PAUSE_MS = 5 * 60_000;
const MAX_ASKED = 2000;
const asked = new Set<string>();
let pausedUntil = 0;

/** The owner changed the key or the mode: ask again. */
export function resetLazy(): void { asked.clear(); pausedUntil = 0; }

export async function requestLazy(db: Db, items: ReadItem[], o: { target: Target; now?: Date; fetchImpl?: typeof fetch }): Promise<number> {
  const now = o.now ?? new Date();
  if (now.getTime() < pausedUntil) return 0;
  if (asked.size > MAX_ASKED) asked.clear();
  const fresh = items.filter((it) => {
    const k = `${it.kind}|${o.target}|${it.raw}`;
    if (asked.has(k)) return false;
    asked.add(k);
    return true;
  }).slice(0, 100);
  if (!fresh.length || (await incomingMode(db)) === 'original') return 0;
  const r = await translateTexts(db, fresh.map((it) => ({ kind: it.kind, raw: it.raw })), { target: o.target, names: await memberNames(db), maxBatches: 1, now, fetchImpl: o.fetchImpl });
  if (r.stop) {
    pausedUntil = now.getTime() + PAUSE_MS;
    for (const it of fresh) asked.delete(`${it.kind}|${o.target}|${it.raw}`);
  }
  return r.stored;
}
```

`src/hooks/useTranslateMissing.ts`

```ts
import { useEffect } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { getDb } from '@/data/db';
import { log } from '@/lib/log';
import { requestLazy } from '@/services/translate/lazy';
import type { ReadItem } from '@/services/translate/read';
import { useSession } from '@/state/session';
import { invalidate } from './queryKeys';

/** Texts shown without a translation yet are translated in the background; the screen refreshes when one is stored. */
export function useTranslateMissing(missing: ReadItem[] | undefined): void {
  const client = useQueryClient();
  const lang = useSession((s) => s.lang);
  const demo = useSession((s) => s.demo);
  useEffect(() => {
    if (demo || !missing?.length) return;
    let live = true;
    requestLazy(getDb(), missing, { target: lang })
      .then((stored) => { if (stored && live) void invalidate(client, ['translations']); })
      .catch((e) => log.warn('translate.lazy failed', String(e).slice(0, 80)));
    return () => { live = false; };
  }, [missing, lang, demo, client]);
}
```

- [ ] **Step 4: The query areas.** In `src/hooks/queryKeys.ts`: `transactions: [..., 'translations']` (search matches translations); `transaction: [..., 'settings', 'translations']`; `receipt: ['receipts', 'transactions', 'settings', 'translations']`; `tasks: [..., 'settings', 'translations']`; `tasksDone: [..., 'settings', 'translations']`; add roots `incomingMode: ['settings']` and `translation: ['ai', 'settings']` (used in Task 10); in `WRITE_AREAS` add `translationEdit: ['translations']`, `incomingMode: ['settings', 'translations']`, `translationKey: ['ai', 'settings']`.

- [ ] **Step 5: The detail data.** `src/hooks/useTransaction.ts`: add `import { bankFreeText } from '@/integrations/translate'; import { readShown, type ReadItem, type ShownText } from '@/services/translate/read'; import { useTranslateMissing } from './useTranslateMissing'; import type { Db } from '@/data/db';`, extend the model with

```ts
  /** The free text of the bank description in the app language, with the received text kept (design D7); null when the line has none (a card payment). */
  description?: ShownText | null;
  /** Texts shown as received that a lazy translation can still fill. */
  missing?: ReadItem[];
```

and move the query body into an exported function:

```ts
export async function loadTransactionDetail(db: Db, idOrHash: string | number, now: Date, lang: Lang): Promise<TxDetailModel | null> {
  const asNumber = Number(idOrHash);
  const raw = Number.isFinite(asNumber) && String(idOrHash).trim() !== ''
    ? await getTransaction(db, asNumber)
    : await getTransactionByHash(db, String(idOrHash));
  if (!raw) return null;
  const row = mapTxRow(raw, now, lang);
  const back = raw.commitmentId == null ? await unlinkedCommitment(db, raw.id) : null;
  const free = bankFreeText(raw.descriptionRaw);
  const read = free ? await readShown(db, [{ key: 'description', kind: 'tx_text', raw: free }], lang) : null;
  return {
    ...row,
    initials: DETAIL_AVATAR_INITIALS[raw.merchantKey] ?? row.initials,
    accountRoleLabel: t(raw.accountRole === 'savings' ? 'savings-account' : 'current-account', lang),
    accountIbanMasked: raw.accountIbanMasked,
    method: methodLabel(paymentMethod(raw.descriptionRaw, raw.counterpartyName), lang),
    counterpartyName: raw.counterpartyName,
    counterpartyIban: raw.counterpartyIban,
    valueDate: raw.valueDate,
    descriptionRaw: raw.descriptionRaw,
    unlinkedCommitmentLabel: back?.label ?? null,
    description: read?.shown.get('description') ?? null,
    missing: read?.missing ?? [],
  };
}
```

and the hook becomes `const q = useQuery({ queryKey: [qk.transaction, demo, state, lang, idOrHash], meta: FORMATTED, queryFn: () => loadTransactionDetail(getDb(), idOrHash, now, lang) }); useTranslateMissing(q.data?.missing); return q;`.

`src/hooks/useReceipt.ts`:

```ts
import { useQuery } from '@tanstack/react-query';
import type { Db } from '@/data/db';
import { getDb } from '@/data/db';
import { getReceipt } from '@/data/repos/receipts';
import { readShown, type ReadItem, type ShownText } from '@/services/translate/read';
import { useSession, type Lang } from '@/state/session';
import { qk } from './queryKeys';
import { useTranslateMissing } from './useTranslateMissing';
import { FORMATTED } from '@/lib/queryMeta';

/** The receipt plus the app-language text of its lines that have no product (a product line shows the product's name). */
export async function loadReceiptDetail(db: Db, id: number, lang: Lang) {
  const r = await getReceipt(db, id);
  if (!r) return r;
  const kind = r.source === 'mail' ? ('order_line' as const) : ('receipt_line' as const);
  const read = await readShown(db, r.items.filter((i) => i.productId == null).map((i) => ({ key: i.id, kind, raw: i.name })), lang);
  return { ...r, shown: read.shown as Map<string | number, ShownText>, missing: read.missing as ReadItem[] };
}

// id is nullable so a caller that doesn't yet know a transaction's receiptId (or has none) can pass
// it straight through without an extra conditional — the query simply doesn't run until it has one.
export function useReceipt(id: number | null | undefined) {
  const lang = useSession((s) => s.lang);
  const demo = useSession((s) => s.demo);
  const state = useSession((s) => s.state);
  const q = useQuery({
    queryKey: [qk.receipt, demo, state, lang, id], meta: FORMATTED,
    queryFn: () => loadReceiptDetail(getDb(), id as number, lang),
    enabled: id != null,
  });
  useTranslateMissing(q.data?.missing);
  return q;
}
```

Add a test to `incomingText.test.ts` for `loadReceiptDetail` in the same style as the transaction ones (one statement for the lines' translations, a line with a product gets no entry, a mail receipt reads kind `order_line`): insert a mail receipt with `insertReceipt` and one `order_line` row, call `loadReceiptDetail(db, id, 'en')`, assert `shown.get(itemId)` and `spy` count 1.

`src/hooks/useTasks.ts`: add to `TaskSource` the optional `texts?: { title: ShownText; summary: ShownText | null }`, to `TaskView` the same field `texts?`, and in `taskView` use them:

```ts
    title: taskTitle(t.texts?.title.text ?? t.title, from, lang),
    summary: t.texts?.summary?.text ?? t.summary,
    ...(t.texts ? { texts: t.texts } : {}),
```

Add:

```ts
/** Mail-made items with their app-language title and summary (one statement); a to-do the owner typed is not incoming text. */
export async function withTranslations(db: Db, lists: { open: TaskSource[]; done: TaskSource[] }, lang: Lang): Promise<{ open: TaskSource[]; done: TaskSource[]; missing: ReadItem[] }> {
  const items: ReadItem[] = [...lists.open, ...lists.done].filter((r) => !r.manual).flatMap((r) => [
    { key: `t${r.id}`, kind: 'agenda_title' as const, raw: r.title },
    ...(r.summary ? [{ key: `s${r.id}`, kind: 'agenda_title' as const, raw: r.summary }] : []),
  ]);
  const { shown, missing } = await readShown(db, items, lang);
  const apply = (r: TaskSource): TaskSource => (r.manual ? r : { ...r, texts: { title: shown.get(`t${r.id}`) as ShownText, summary: r.summary ? (shown.get(`s${r.id}`) as ShownText) : null } });
  return { open: lists.open.map(apply), done: lists.done.map(apply), missing };
}

/** The demo appointment's translation (the demo has no database rows for tasks): English and Arabic, Dutch stays as received. */
export function demoTexts(src: TaskSource, lang: Lang): TaskSource {
  const tr = DEMO_TASK_TEXTS[lang]?.[src.id];
  if (!tr) return src;
  const shown = (text: string, original: string): ShownText => ({ text, original, origin: 'machine', edit: null });
  return { ...src, texts: { title: shown(tr.title, src.title), summary: src.summary ? shown(tr.summary, src.summary) : null } };
}
```

Wire the hook: in `useTasks` the key is `[qk.tasks, demo, lang]` and the query `queryFn: async () => { const db = getDb(); const base = await loadTaskSources(db); const t = await withTranslations(db, base, lang); return { ...base, open: t.open, done: t.done, missing: t.missing }; }`, then `useTranslateMissing(q.data?.missing);` and the demo branch maps `DEMO_TASKS.open.map((r) => demoTexts(r, lang))`; `useDoneTasks` gets the same: key `[qk.tasksDone, demo, lang]`, each page `const t = await withTranslations(db, { open: [], done: rows }, lang)` returning `{ rows: t.done..., next, missing }`, and `useTranslateMissing(q.data?.pages.flatMap((p) => p.missing))`. In `src/data/demo/tasks.ts` add the plain data:

```ts
// The demo appointment as a translation would give it (English and Arabic); Dutch stays as received.
export const DEMO_TASK_TEXTS: Partial<Record<'en' | 'nl' | 'ar', Record<number, { title: string; summary: string }>>> = {
  en: { 2: { title: 'Dentist: check-up', summary: 'Half-yearly check-up; bring your care pass.' } },
  ar: { 2: { title: 'طبيب الأسنان: فحص', summary: 'فحص نصف سنوي؛ أحضر بطاقة الرعاية.' } },
};
```

and import it in `useTasks.ts`. In `Task.tsx`, `demoTask` becomes `taskView(demoTexts(DEMO_TASKS.open[1], lang), amsterdamDay(demoClock()), lang)`.

`src/i18n/itemName.ts`:

```ts
import type { Lang } from '@/state/session';
import type { ShownText } from '@/services/translate/read';
import { trName } from './index';

// Shops repair Part 5 (spec 5.3): a receipt line in the app language. A product shows its name in the language (Dutch: the
// canonical name, first letter upper), the printed line small under it when it differs (it still matches the paper);
// no product: its translation (incoming text, design D7) with the printed line under it, else the word list (trName), then
// the print as it is. `original` (the screen's Original toggle) shows exactly what was printed.
const cap = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);
export function itemName(i: { name: string; canonicalName: string | null; nameEn: string | null; nameAr: string | null }, lang: Lang, o: { shown?: ShownText | null; original?: boolean } = {}): { main: string; printed: string | null } {
  if (o.original) return { main: i.name, printed: null };
  const main = lang === 'en' ? i.nameEn : lang === 'ar' ? i.nameAr : i.canonicalName ? cap(i.canonicalName) : null;
  if (main) return { main, printed: main.toLowerCase() === i.name.trim().toLowerCase() ? null : i.name };
  if (o.shown?.original) return { main: o.shown.text, printed: o.shown.original };
  return { main: trName(i.name, lang), printed: null };
}
```

- [ ] **Step 6: The components.** `src/components/OriginalLine.tsx`

```tsx
import { View } from 'react-native';
import { Press } from './primitives/Pressable';
import { Txt } from './primitives/Txt';
import { useTheme } from '@/lib/theme';
import { useSession } from '@/state/session';
import type { ShownText } from '@/services/translate/read';

// prototype Screen/TransactionDetail-Commitment `OriginalLine` (design D7): the translated text, the text as received small
// under it (the meta style). `raw` is the screen's Original toggle: only what was received. A received text inside an
// Arabic screen is isolated, as trName does for names.
const isolate = (s: string, lang: string) => (lang === 'ar' ? `⁨${s}⁩` : s);

export function OriginalLine({ shown, raw, style, onPress, testID }: { shown: ShownText; raw: boolean; style?: 'title' | 'meta'; onPress?: () => void; testID?: string }) {
  const { color } = useTheme();
  const lang = useSession((s) => s.lang);
  const main = raw && shown.original != null ? isolate(shown.original, lang) : shown.text;
  const sub = !raw && shown.original != null ? isolate(shown.original, lang) : null;
  const body = (
    <View>
      <Txt style={style}>{main}</Txt>
      {sub != null && <Txt style="meta" color={color['ink-2']} textStyle={{ marginTop: 2 }}>{sub}</Txt>}
    </View>
  );
  return onPress ? <Press testID={testID} onPress={onPress} accessibilityRole="button">{body}</Press> : <View testID={testID}>{body}</View>;
}
```

`src/components/OriginalToggle.tsx`

```tsx
import { Button } from './Button';
import { useSession } from '@/state/session';
import { t } from '@/i18n';

// prototype `OriginalToggle` (design D7): a header text button that swaps the whole screen's received content between the
// translation and exactly what was received. Local screen state, not a setting.
export function OriginalToggle({ on, onPress }: { on: boolean; onPress: () => void }) {
  const lang = useSession((s) => s.lang);
  return <Button label={t(on ? 'translated' : 'original', lang)} variant="text" onPress={onPress} testID="original-toggle" />;
}
```

If `Txt` has no `style={undefined}` default for body, check `sed -n 1,40p src/components/primitives/Txt.tsx` and pass the default style name it uses for body text.

- [ ] **Step 7: The screens.**

`src/screens/TransactionDetail.tsx`: add `const [rawText, setRawText] = useState(false);` (and the `useState` import), the header

```tsx
      <ScreenHeader back={back} right={tx.description?.original ? <OriginalToggle on={rawText} onPress={() => setRawText((v) => !v)} /> : undefined} />
```

and, immediately above the "Bank description" `SectionHeader`, the block (prototype `Description`):

```tsx
        {tx.description && (
          <>
            <SectionHeader title={t('description', lang)} />
            <OriginalLine shown={tx.description} raw={rawText} testID="tx-description"
              onPress={tx.description.edit && !demo ? () => openSheet('translation-edit', { ...tx.description!.edit!, shownText: tx.description!.text, original: tx.description!.original, origin: tx.description!.origin }) : undefined} />
          </>
        )}
```

The header is currently written before `tx` is known to be non-null? It sits after the `if (!tx) return …` guard (the not-found return); put the `right` prop on that line.

`src/screens/ReceiptDetail.tsx`: add `const [rawText, setRawText] = useState(false);` before the early returns (hooks order), compute after the guards

```tsx
  const shownOf = (item: (typeof receipt.items)[number]) => receipt.shown?.get(item.id) ?? null;
  const hasOriginal = receipt.items.some((i) => itemName(i, lang, { shown: shownOf(i) }).printed != null);
```

pass `{ shown: shownOf(g.item), original: rawText }` as the third argument of both `itemName` calls (the `itemSheet` one and the list one), and make the header right slot

```tsx
        right={(
          <View style={{ flexDirection: 'row', alignItems: 'center' }}>
            {hasOriginal && <OriginalToggle on={rawText} onPress={() => setRawText((v) => !v)} />}
            <Button label={t('edit', lang)} variant="text" onPress={() => openSheet('receipt-store', demo ? {} : { receiptId: receipt.id, merchant: receipt.merchant, store: receipt.store })} />
          </View>
        )}
```

- [ ] **Step 8: The Task sheet.** In `src/components/sheets/Task.tsx` add `const [raw, setRaw] = useState(false);`, import `OriginalLine`, `OriginalToggle`, and replace the title and summary lines of the body with

```tsx
      <View style={{ flexDirection: 'row', alignItems: 'flex-start', gap: 8 }}>
        <View style={{ flex: 1 }}>
          {task.texts ? (
            <OriginalLine shown={task.texts.title} raw={raw} style="title" testID="task-title"
              onPress={writes && task.texts.title.edit ? () => useOverlay.getState().openSheet('translation-edit', { ...task.texts!.title.edit!, shownText: task.texts!.title.text, original: task.texts!.title.original, origin: task.texts!.title.origin }) : undefined} />
          ) : <Txt style="title">{task.title}</Txt>}
        </View>
        {task.texts?.title.original != null && <OriginalToggle on={raw} onPress={() => setRaw((v) => !v)} />}
      </View>
      {task.texts?.summary ? <View style={{ marginTop: 4 }}><OriginalLine shown={task.texts.summary} raw={raw} style="meta" /></View>
        : task.summary && <Txt style="meta" color={color['ink-2']} textStyle={{ marginTop: 4 }}>{task.summary}</Txt>}
```

(`useOverlay`'s hook form is already in the file: use its `openSheet` from the existing `closeSheet` selector pattern if you prefer.)

- [ ] **Step 9: Demo rows.** In `src/data/demo/fixture.ts` give the two bol.com lines of receipt 6 their Dutch print (`Bureaulamp`, `Batterijen AA 8 stuks`) and add to the fixture object

```ts
  textTranslations: [
    // Incoming text (design 2026-10-10): the translations the prototype frames show. Dutch is the received language: `same`.
    { id: 1, kind: 'tx_text', source: 'Huur september', sourceLang: 'nl', lang: 'en', text: 'Rent September', origin: 'machine', checked: 'ok', createdAt: T, updatedAt: T },
    { id: 2, kind: 'tx_text', source: 'Huur september', sourceLang: 'nl', lang: 'ar', text: 'إيجار سبتمبر', origin: 'machine', checked: 'ok', createdAt: T, updatedAt: T },
    { id: 3, kind: 'tx_text', source: 'Huur september', sourceLang: 'nl', lang: 'nl', text: 'Huur september', origin: 'same', checked: 'ok', createdAt: T, updatedAt: T },
    { id: 4, kind: 'order_line', source: 'Bureaulamp', sourceLang: 'nl', lang: 'en', text: 'Desk lamp', origin: 'machine', checked: 'ok', createdAt: T, updatedAt: T },
    { id: 5, kind: 'order_line', source: 'Bureaulamp', sourceLang: 'nl', lang: 'ar', text: 'مصباح مكتب', origin: 'machine', checked: 'ok', createdAt: T, updatedAt: T },
    { id: 6, kind: 'order_line', source: 'Batterijen AA 8 stuks', sourceLang: 'nl', lang: 'en', text: 'Batteries AA 8-pack', origin: 'machine', checked: 'ok', createdAt: T, updatedAt: T },
    { id: 7, kind: 'order_line', source: 'Batterijen AA 8 stuks', sourceLang: 'nl', lang: 'ar', text: 'بطاريات AA عبوة من 8', origin: 'machine', checked: 'ok', createdAt: T, updatedAt: T },
  ],
```

Dutch lines for the Dutch app need no rows (the app treats a missing row as received, and `missing` is never requested in demo). Any test or reference that read the English `Desk lamp` from the fixture now reads it through the translation (`grep -rn "Desk lamp\|Batteries AA" src --include=*.ts*` and update).

- [ ] **Step 10: Run to pass.**
  `npx jest src/services/translate src/hooks/__tests__/incomingText.test.ts src/hooks/__tests__/queryKeys.test.ts src/components src/i18n src/screens src/data` -> pass.
  `npx tsc --noEmit` -> PASS.
  `npx jest src/hooks/__tests__/hooks.perf.test.ts` -> pass (the `useTransaction`, `useReceipt` and `useTasks` cases stay under `BUDGET.screenStmts`; if one is over by the two new statements, read which statements the case printed and fold nothing; raise nothing: report it).

- [ ] **Step 11: Look at it.** `npm run web`, open `/?demo=1&lang=en#/transactions/…` for the rent row, a bol.com receipt and the Agenda sheet in English, Dutch and Arabic. English: the translated line, the Dutch line small under it, the header toggle; Dutch: the Dutch line once; Arabic: the Dutch line isolated and left-to-right. Compare with the references.

- [ ] **Step 12: Commit.**

```bash
git add src
git commit -m "Incoming text: translated text with the original line and the Original toggle on the transaction, receipt and agenda screens" -m "Co-Authored-By: Claude Sonnet 5.5 <noreply@anthropic.com>"
```

---

### Task 10: Settings: Incoming text under Language, Translation under Assistant

Lane F. After Tasks 1 and 4; parallel with Tasks 7 to 9. Frames: `settings-language`, `settings-ai`, `sh-translation` (read `design/reference/{en,nl,ar}/` for the three).

**Files:**
- Create: `src/hooks/useIncomingMode.ts`, `src/hooks/useTranslationSettings.ts`, `src/components/sheets/Translation.tsx`
- Modify: `src/screens/settings/Language.tsx`, `src/screens/settings/Ai.tsx` (the file C3 left under that name; see Preconditions), `src/components/sheets/index.ts`, `src/state/overlay.ts` (`SheetId` and `SHEET_IDS`: `'translation'` and `'translation-edit'`), `src/i18n/compose.ts` (`charsUsed`), `src/hooks/queryKeys.ts` (roots `incomingMode: ['settings']`, `translation: ['ai', 'settings']` if Task 9 did not add them), `tools/design-sync/tests/routes.json` (`sh-translation`: `done`)
- Test: `src/screens/settings/__tests__/Language.test.tsx`, `src/screens/settings/__tests__/Ai.test.tsx`, `src/components/sheets/__tests__/Translation.test.tsx`, `src/hooks/__tests__/translationSettings.test.ts`, `src/i18n/__tests__/compose.test.ts`

**Interfaces:**
- Consumes: `incomingMode`, `MODE_KEY` (Task 7); `maskedKey`, `saveKey`, `forgetKey`, `keyRefused`, `testKey`, `charsThisMonth`, `translateConfig` (Task 4); `useSettingWrite`; `clipboard()` from `@/platform/registry`.
- Produces:
  - `useIncomingMode(): { mode: IncomingMode; set(mode: IncomingMode): Promise<void> }` (the write names kind `incomingMode`)
  - `loadTranslationState(db: Db, now: Date): Promise<{ masked: string | null; refused: boolean; used: number }>`; `useTranslationSettings(): { hasKey: boolean; masked: string | null; refused: boolean; usedChars: number; limitChars: number; saveKey(raw: string): Promise<boolean>; forgetKey(): Promise<void>; test(): Promise<'ok' | 'auth' | 'rate-limit' | 'network'> }` (in demo mode: no key, 12.400 characters used, every action a no-op)
  - `charsUsed(used: number, limit: number, lang?: Lang): string` ("12.400 of 500.000 characters used this month" through `tr`)
  - sheets `'translation'` (`Translation`) and `'translation-edit'` (Task 11)

- [ ] **Step 1: Write the failing tests.** Add to `src/screens/settings/__tests__/Language.test.tsx` (and add `getSetting: jest.fn(async () => null)` to its `@/data/repos/settings` mock so the new mode query has something to read):

```tsx
test('Incoming text: "In my language" is the default and "As received" is saved as translate.mode', async () => {
  const { getByTestId, getByText } = await renderScreen();
  expect(getByText('Incoming text')).toBeTruthy();
  expect(getByText('Bank lines, receipts and mail are shown in your language.')).toBeTruthy();
  expect(getByTestId('incoming-mine').props.accessibilityState).toMatchObject({ selected: true });
  await fireEvent.press(getByTestId('incoming-original'));
  expect(mockSetSetting).toHaveBeenCalledWith('fake-db', 'translate.mode', 'original');
});
```

Add to `src/screens/settings/__tests__/Ai.test.tsx` (it already has a real test database, `mockKeys`, `show()`):

```tsx
test('Translation: the row says off without a Google key and opens the sheet; with a key it says on', async () => {
  let r = await show();
  expect(r.getByText('Translation')).toBeTruthy();
  expect(r.getByText('Google Translate key')).toBeTruthy();
  expect(r.getByText('Translation is off')).toBeTruthy();
  await act(async () => { fireEvent.press(r.getByText('Google Translate key')); });
  expect(useOverlay.getState().sheet?.id).toBe('translation');
  r.unmount();
  mockKeys.set('google-translate', 'AIza-live-key-1234');
  r = await show();
  expect(r.getByText('Translation is on')).toBeTruthy();
  expect(r.queryByText('Translation key not accepted')).toBeNull();
});
test('Translation: a refused key shows the quiet note', async () => {
  mockKeys.set('google-translate', 'AIza-live-key-1234');
  await setSetting(mockDb, 'translate.keyRefused', true);
  const r = await show();
  expect(r.getByText('Translation key not accepted')).toBeTruthy();
});
test('What is sent names Google Translate and says what is removed first', async () => {
  const r = await show();
  expect(r.getByText('Google Translate')).toBeTruthy();
  expect(r.getByText('Short descriptions, item names and mail subjects, with amounts, IBANs and dates removed')).toBeTruthy();
});
```

`src/components/sheets/__tests__/Translation.test.tsx`

```tsx
import { act, fireEvent, render } from '@testing-library/react-native';
import { makeTestDb } from '@/data/__tests__/testDb';
import { getSetting } from '@/data/repos/settings';
import { useOverlay } from '@/state/overlay';
import { useSession } from '@/state/session';
import { withQueryClient } from '@/test-utils/query';
import type { Db } from '@/data/db';

let mockDb: Db;
jest.mock('@/data/db', () => ({ getDb: () => mockDb }));
const mockKeys = new Map<string, string>();
jest.mock('@/integrations/llm/secrets', () => ({
  getApiKey: async (id: string) => mockKeys.get(id) ?? null,
  setApiKey: async (id: string, k: string | null) => { if (k) mockKeys.set(id, k); else mockKeys.delete(id); },
}));
const mockClipboard = jest.fn(async () => '');
jest.mock('expo-clipboard', () => ({ getStringAsync: () => mockClipboard() }));
import { Translation } from '../Translation';

const KEY = 'AIza-live-key-1234';
const ok = (async () => ({ ok: true, status: 200, json: async () => ({ data: { translations: [{ translatedText: 'Rent', detectedSourceLanguage: 'nl' }] } }) })) as unknown as typeof fetch;
const denied = (async () => ({ ok: false, status: 403, json: async () => ({}) })) as unknown as typeof fetch;
const realFetch = global.fetch;

beforeEach(() => {
  mockDb = makeTestDb().db;
  mockKeys.clear();
  mockClipboard.mockReset();
  global.fetch = ok;
  useSession.setState({ lang: 'en', demo: false, state: null });
  useOverlay.setState({ sheet: null, dialog: null, toast: null });
});
afterAll(() => { global.fetch = realFetch; });

async function show() {
  let r!: Awaited<ReturnType<typeof render>>;
  await act(async () => { r = await render(withQueryClient(<Translation />)); });
  return r;
}

test('no key yet: "not set" and the usage line at zero', async () => {
  const r = await show();
  expect(r.getByText('Google Translate key')).toBeTruthy();
  expect(r.getByText('not set')).toBeTruthy();
  expect(r.getByText('0 of 500,000 characters used this month')).toBeTruthy();
});
test('Paste stores a valid key (masked on screen), keeps it out of settings, and shows Forget', async () => {
  mockClipboard.mockResolvedValue(`  ${KEY}  `);
  const r = await show();
  await act(async () => { fireEvent.press(r.getByText('Paste')); });
  expect(mockKeys.get('google-translate')).toBe(KEY);
  expect(await getSetting(mockDb, 'google-translate')).toBeNull();
  expect(r.getByText('•••• 1234')).toBeTruthy();
  expect(r.getByText('Forget')).toBeTruthy();
});
test('Paste of something that is not a key stores nothing and says so', async () => {
  mockClipboard.mockResolvedValue('two words');
  const r = await show();
  await act(async () => { fireEvent.press(r.getByText('Paste')); });
  expect(mockKeys.size).toBe(0);
  expect(r.getByText('This key is not valid')).toBeTruthy();
});
test('Test without a key asks for one and sends nothing', async () => {
  const f = jest.fn(); global.fetch = f as unknown as typeof fetch;
  const r = await show();
  await act(async () => { fireEvent.press(r.getByText('Test translation')); });
  expect(useOverlay.getState().toast?.text).toBe('Paste a key first');
  expect(f).not.toHaveBeenCalled();
});
test('Test with a working key says it works and counts the sample in the usage line', async () => {
  mockKeys.set('google-translate', KEY);
  const r = await show();
  await act(async () => { fireEvent.press(r.getByText('Test translation')); });
  expect(useOverlay.getState().toast?.text).toBe('Translation works');
  expect(await getSetting(mockDb, 'translate.keyRefused')).toBe(false);
});
test('Test with a refused key says so and shows the quiet note', async () => {
  mockKeys.set('google-translate', KEY);
  global.fetch = denied;
  const r = await show();
  await act(async () => { fireEvent.press(r.getByText('Test translation')); });
  expect(useOverlay.getState().toast?.text).toBe('Key refused');
  expect(await getSetting(mockDb, 'translate.keyRefused')).toBe(true);
  expect(r.getByText('Translation key not accepted')).toBeTruthy();
});
test('Forget removes the key', async () => {
  mockKeys.set('google-translate', KEY);
  const r = await show();
  await act(async () => { fireEvent.press(r.getByText('Forget')); });
  expect(mockKeys.size).toBe(0);
  expect(r.getByText('not set')).toBeTruthy();
});
```

`src/hooks/__tests__/translationSettings.test.ts`

```ts
import { makeTestDb } from '@/data/__tests__/testDb';
import { setSetting } from '@/data/repos/settings';
import { translateConfig } from '@/integrations/translate';

const mockKeys = new Map<string, string>();
jest.mock('@/integrations/llm/secrets', () => ({ getApiKey: async (id: string) => mockKeys.get(id) ?? null, setApiKey: async () => undefined }));
import { loadTranslationState } from '../useTranslationSettings';

const NOW = new Date('2026-10-10T09:00:00Z');
beforeEach(() => mockKeys.clear());

test('no key: nothing masked, not refused, nothing used', async () => {
  const { db } = makeTestDb();
  expect(await loadTranslationState(db, NOW)).toEqual({ masked: null, refused: false, used: 0 });
});
test('a key shows only its last four characters; the month\'s characters and a refusal are read back', async () => {
  const { db } = makeTestDb();
  mockKeys.set('google-translate', 'AIza-live-key-1234');
  await setSetting(db, 'translate.chars.2026-10', 12_400);
  await setSetting(db, 'translate.keyRefused', true);
  expect(await loadTranslationState(db, NOW)).toEqual({ masked: '•••• 1234', refused: true, used: 12_400 });
});
test('the stop the dictionary sentence names is the stop the code uses', () => {
  // prototype: "Kompas stops at 450.000 characters a month." (Sheet/Translation)
  expect(translateConfig().monthlyStopChars).toBe(450_000);
  expect(translateConfig().monthlyFreeChars).toBe(500_000);
});
```

Append to `src/i18n/__tests__/compose.test.ts` (or the composer test file next to it; `ls src/i18n/__tests__`):

```ts
import { charsUsed } from '../compose';
test('charsUsed reads in the three languages with each language\'s digits', () => {
  expect(charsUsed(12400, 500000, 'en')).toBe('12,400 of 500,000 characters used this month');
  expect(charsUsed(12400, 500000, 'nl')).toBe('12.400 van 500.000 tekens deze maand gebruikt');
  expect(charsUsed(12400, 500000, 'ar')).toContain('حرفًا هذا الشهر');
});
```

- [ ] **Step 2: Run to fail.** `npx jest src/screens/settings/__tests__/Language.test.tsx src/screens/settings/__tests__/Ai.test.tsx src/components/sheets/__tests__/Translation.test.tsx src/hooks/__tests__/translationSettings.test.ts` -> FAIL (`Cannot find module '../Translation'`, missing rows).

- [ ] **Step 3: The hooks.** `src/hooks/useIncomingMode.ts`

```ts
import { useQuery } from '@tanstack/react-query';
import { getDb } from '@/data/db';
import { resetLazy } from '@/services/translate/lazy';
import { incomingMode, MODE_KEY, type IncomingMode } from '@/services/translate/mode';
import { useSession } from '@/state/session';
import { qk } from './queryKeys';
import { useSettingWrite } from './useSettingWrite';

/** Settings → Language → Incoming text: "In my language" (default) or "As received" (originals everywhere, nothing sent). */
export function useIncomingMode(): { mode: IncomingMode; set(mode: IncomingMode): Promise<void> } {
  const demo = useSession((s) => s.demo);
  const write = useSettingWrite();
  const q = useQuery({ queryKey: [qk.incomingMode, demo], queryFn: () => incomingMode(getDb()) });
  return {
    mode: q.data ?? 'mine',
    set: async (mode) => {
      await write(MODE_KEY, mode, { kind: 'incomingMode' });
      resetLazy(); // texts that were left as received may be translated now
    },
  };
}
```

`src/hooks/useTranslationSettings.ts`

```ts
import { useQuery, useQueryClient } from '@tanstack/react-query';
import type { Db } from '@/data/db';
import { getDb } from '@/data/db';
import { charsThisMonth, forgetKey, keyRefused, maskedKey, saveKey, testKey, translateConfig } from '@/integrations/translate';
import { resetLazy } from '@/services/translate/lazy';
import { useSession } from '@/state/session';
import { invalidate, qk } from './queryKeys';

export async function loadTranslationState(db: Db, now: Date): Promise<{ masked: string | null; refused: boolean; used: number }> {
  return { masked: await maskedKey(), refused: await keyRefused(db), used: await charsThisMonth(db, now) };
}

export interface TranslationSettings {
  hasKey: boolean;
  masked: string | null;
  refused: boolean;
  usedChars: number;
  limitChars: number;
  saveKey(raw: string): Promise<boolean>;
  forgetKey(): Promise<void>;
  test(): Promise<'ok' | 'auth' | 'rate-limit' | 'network'>;
}

const DEMO_USED = 12_400; // the prototype's usage line

/** Settings → Assistant → Translation: the owner's Google key (keystore only), its test, the month's characters. */
export function useTranslationSettings(): TranslationSettings {
  const client = useQueryClient();
  const demo = useSession((s) => s.demo);
  const q = useQuery({ queryKey: [qk.translation, demo], enabled: !demo, queryFn: () => loadTranslationState(getDb(), new Date()) });
  const limitChars = translateConfig().monthlyFreeChars;
  const refresh = async () => { resetLazy(); await invalidate(client, 'translationKey'); };
  if (demo) return { hasKey: false, masked: null, refused: false, usedChars: DEMO_USED, limitChars, saveKey: async () => false, forgetKey: async () => undefined, test: async () => 'ok' };
  return {
    hasKey: !!q.data?.masked,
    masked: q.data?.masked ?? null,
    refused: q.data?.refused ?? false,
    usedChars: q.data?.used ?? 0,
    limitChars,
    saveKey: async (raw) => { const ok = await saveKey(getDb(), raw); await refresh(); return ok; },
    forgetKey: async () => { await forgetKey(getDb()); await refresh(); },
    test: async () => { const r = await testKey(getDb()); await refresh(); return r; },
  };
}
```

- [ ] **Step 4: The composer, the sheet registration, the sheet.** `src/i18n/compose.ts`: add near `fastSorting`: `export const charsUsed = (used: number, limit: number, lang?: Lang) => tr(\`${sourceNumber(used)} of ${sourceNumber(limit)} characters used this month\`, lang);` (`sourceNumber` is already imported there).

`src/state/overlay.ts`: append `| 'translation' | 'translation-edit'` to `SheetId` and `'translation', 'translation-edit'` to `SHEET_IDS`. `src/components/sheets/index.ts`: add

```ts
  'translation': () => require('./Translation').Translation,
  'translation-edit': () => require('./TranslationEdit').TranslationEdit,
```

(`TranslationEdit` arrives in Task 11; until then register only `'translation'` and add the other with its task.) `src/components/sheets/Translation.tsx`

```tsx
import { useState } from 'react';
import { View } from 'react-native';
import { Txt } from '../primitives/Txt';
import { Button } from '../Button';
import { List } from '../List';
import { ListRow, RowValue } from '../ListRow';
import { useTheme } from '@/lib/theme';
import { useSession } from '@/state/session';
import { useOverlay } from '@/state/overlay';
import { useTranslationSettings } from '@/hooks/useTranslationSettings';
import { clipboard } from '@/platform/registry';
import { log } from '@/lib/log';
import { t } from '@/i18n';
import { charsUsed } from '@/i18n/compose';

// prototype Sheet/Translation (design D10): the owner's Google key (keystore only), a one-sample test and the month's
// characters. The key is never shown, only its last four characters.
export function Translation() {
  const lang = useSession((s) => s.lang);
  const { color } = useTheme();
  const showToast = useOverlay((s) => s.showToast);
  const s = useTranslationSettings();
  const [bad, setBad] = useState(false);
  const fail = (what: string) => (e: unknown) => log.error(`settings.translation ${what} failed`, String(e));

  async function onPaste() {
    const text = await clipboard().getText().catch(() => '');
    setBad(!(await s.saveKey(text)));
  }
  async function onTest() {
    if (!s.hasKey) return showToast(t('paste-a-key-first', lang));
    const r = await s.test();
    showToast(t(r === 'ok' ? 'translation-works' : r === 'auth' ? 'key-refused' : 'no-connection', lang));
  }

  return (
    <>
      <Txt style="title">{t('translation', lang)}</Txt>
      <View style={{ marginTop: 12 }}>
        <List card>
          <ListRow
            title={t('google-translate-key', lang)}
            right={
              <>
                {s.masked ? <RowValue ltr>{s.masked}</RowValue> : <RowValue>{t('not-set', lang)}</RowValue>}
                {s.hasKey
                  ? <Button label={t('forget', lang)} variant="text" onPress={() => { setBad(false); s.forgetKey().catch(fail('forget')); }} />
                  : <Button label={t('paste', lang)} variant="text" onPress={() => { onPaste().catch(fail('paste')); }} />}
              </>
            }
          />
          <ListRow title={t('test-translation', lang)} titleColor={color.brand} onPress={() => { onTest().catch(fail('test')); }} />
          <ListRow title={t('used-this-month', lang)} right={<RowValue>{charsUsed(s.usedChars, s.limitChars, lang)}</RowValue>} />
        </List>
      </View>
      {s.refused && s.hasKey && <Txt style="meta" color={color.over} textStyle={{ marginTop: 8 }}>{t('translation-key-not-accepted', lang)}</Txt>}
      {bad && <Txt style="meta" color={color.over} textStyle={{ marginTop: 8 }}>{t('this-key-is-not-valid', lang)}</Txt>}
      <Txt style="meta" color={color['ink-2']} textStyle={{ marginTop: 8 }}>{t('your-own-key-from-google-cloud-kompas-stops-at-450-000-characters-a-month', lang)}</Txt>
    </>
  );
}
```

(The last id is the slug `gen-strings.mjs` wrote for the sentence; `grep -n "your-own-key" i18n/en.json` gives the exact id. `Forget` and `Paste` are `t('forget')` and `t('paste')` as in the Assistant screen.)

- [ ] **Step 5: The two screens.** `src/screens/settings/Language.tsx`: add `import { useIncomingMode } from '@/hooks/useIncomingMode';`, `const incoming = useIncomingMode();` after `write`, and between the Theme picker and the Digits block:

```tsx
        <SectionHeader title={t('incoming-text', lang)} />
        <List card>
          <PickRow testID="incoming-mine" selected={incoming.mode === 'mine'} onPress={() => { void incoming.set('mine').catch((e) => log.error('incoming mode save failed', String(e))); }}
            title={<Txt weight="500" color={incoming.mode === 'mine' ? color.brand : color.ink} textStyle={{ fontSize: 16, lineHeight: 22 }}>{t('in-my-language', lang)}</Txt>}
            sub={t('bank-lines-receipts-and-mail-are-shown-in-your-language', lang)} />
          <PickRow testID="incoming-original" selected={incoming.mode === 'original'} onPress={() => { void incoming.set('original').catch((e) => log.error('incoming mode save failed', String(e))); }}
            title={<Txt weight="500" color={incoming.mode === 'original' ? color.brand : color.ink} textStyle={{ fontSize: 16, lineHeight: 22 }}>{t('as-received', lang)}</Txt>}
            sub={t('nothing-is-sent-for-translation-texts-show-as-they-were-received', lang)} />
        </List>
```

(`grep -n "bank-lines\|nothing-is-sent" i18n/en.json` gives the two ids `gen-strings.mjs` wrote.) `src/screens/settings/Ai.tsx`: import `useTranslationSettings`, `const translation = useTranslationSettings();`, and after the Answers block and before `What is sent`:

```tsx
        <SectionHeader title={t('translation', lang)} />
        <List card>
          <ListRow two title={t('google-translate-key', lang)} sub={translation.hasKey ? t('translation-is-on', lang) : t('translation-is-off', lang)} chevron onPress={() => openSheet('translation')} />
        </List>
        {translation.refused && translation.hasKey && <Txt style="meta" color={color.over} textStyle={{ marginTop: 8 }}>{t('translation-key-not-accepted', lang)}</Txt>}
```

and, as the third row of the `What is sent` list: `<ListRow two title={t('google-translate', lang)} sub={t('short-descriptions-item-names-and-mail-subjects-with-amounts-ibans-and-dates-removed', lang)} />`.

- [ ] **Step 6: Run to pass.** `npx jest src/screens/settings src/components/sheets/__tests__/Translation.test.tsx src/hooks/__tests__/translationSettings.test.ts src/i18n src/hooks/__tests__/queryKeys.test.ts` -> pass. `npx tsc --noEmit` -> PASS. `node tools/design-sync/gen-strings.mjs --check` -> clean (every new id has Dutch and Arabic).

- [ ] **Step 7: Look at it.** `npm run web`; `/settings/language` and `/settings/assistant` and `/?sheet=sh-translation` with `?demo=1&lang=en|nl|ar`: the Incoming text rows, the Translation row, the sheet; compare with `design/reference`. In Arabic the key mask `•••• 1234` stays left-to-right, the usage sentence's numbers are Arabic-Indic.

- [ ] **Step 8: Commit.**

```bash
git add src tools/design-sync/tests/routes.json
git commit -m "Incoming text: Settings (Incoming text under Language; Translation row, sheet, test and usage under Assistant)" -m "Co-Authored-By: Claude Sonnet 5.5 <noreply@anthropic.com>"
```

---

### Task 11: Corrections: edit a translation, restore the automatic one

Lane E, after Tasks 9 and 10. Frame: `sh-translation-edit`.

**Files:**
- Create: `src/services/translate/edit.ts`, `src/components/sheets/TranslationEdit.tsx`
- Modify: `src/components/sheets/index.ts` (register `'translation-edit'`), `tools/design-sync/tests/routes.json` (`sh-translation-edit`: `done`)
- Test: `src/services/translate/__tests__/edit.test.ts`, `src/components/sheets/__tests__/TranslationEdit.test.tsx`

**Interfaces:**
- Consumes: `setUserTranslation`, `restoreAutomatic` (Task 2); `remask`, `translateTexts`, `prepare` (Tasks 3, 7); `memberNames`.
- Produces:
  - `saveEdit(db: Db, v: { kind: TextKind; source: string; tokens: string[]; text: string; lang: Target }, now?: Date): Promise<void>`: stores origin `user`, the edit re-masked with this occurrence's values; an empty text stores nothing
  - `restoreAuto(db: Db, v: { kind: TextKind; source: string; lang: Target }, original: string, o?: { fetchImpl?: typeof fetch; now?: Date }): Promise<void>`: deletes the `user` row only and runs the flow once for that text
  - sheet `TranslationEdit({ kind, source, tokens, shownText, original, origin })`; the demo (no props) is the prototype's "Rent September" over "Huur september"

- [ ] **Step 1: Write the failing tests.** `src/services/translate/__tests__/edit.test.ts`

```ts
import { makeTestDb } from '@/data/__tests__/testDb';
import { getTranslations } from '@/data/repos/textTranslations';
import { newCalls, translateFetch } from '@/test-utils/translateFetch';

const mockKeys = new Map<string, string>();
jest.mock('@/integrations/llm/secrets', () => ({ getApiKey: async (id: string) => mockKeys.get(id) ?? null, setApiKey: async () => undefined }));
import { prepare, translateTexts } from '@/integrations/translate';
import { restoreAuto, saveEdit } from '../edit';

const NOW = new Date('2026-10-10T09:00:00Z');
const RAW = 'Huur van september 12-09-2026';
const P = prepare(RAW);
const rent = (h: string) => h.replace('Huur van september', 'Rent for September');
const row = async (db: any) => (await getTranslations(db, 'tx_text', [P.source], 'en')).get(P.source);
beforeEach(() => { mockKeys.clear(); mockKeys.set('google-translate', 'G-KEY'); });

test('an edit is stored as the owner\'s, with this occurrence\'s values turned back into placeholders', async () => {
  const { db } = makeTestDb();
  await saveEdit(db, { kind: 'tx_text', source: P.source, tokens: P.tokens, text: ' Rent for September 12-09-2026 ', lang: 'en' }, NOW);
  const r = await row(db);
  expect([r!.text, r!.origin, r!.checked]).toEqual(['Rent for September ⟦1⟧', 'user', 'ok']);
});
test('an empty edit stores nothing', async () => {
  const { db } = makeTestDb();
  await saveEdit(db, { kind: 'tx_text', source: P.source, tokens: P.tokens, text: '   ', lang: 'en' }, NOW);
  expect(await row(db)).toBeUndefined();
});
test('the edit wins everywhere for that text and language: a later flow neither sends it nor replaces it', async () => {
  const { db } = makeTestDb();
  await saveEdit(db, { kind: 'tx_text', source: P.source, tokens: P.tokens, text: 'My rent 12-09-2026', lang: 'en' }, NOW);
  const calls = newCalls();
  await translateTexts(db, [{ kind: 'tx_text', raw: 'Huur van september 12-10-2026' }], { target: 'en', names: [], maxBatches: 1, now: NOW, fetchImpl: translateFetch({ google: { translate: rent } }, calls) });
  expect(calls.google).toHaveLength(0);
  expect((await row(db))!.text).toBe('My rent ⟦1⟧');
});
test('Restore automatic deletes the user row and runs the flow again for that text', async () => {
  const { db } = makeTestDb();
  await saveEdit(db, { kind: 'tx_text', source: P.source, tokens: P.tokens, text: 'My rent 12-09-2026', lang: 'en' }, NOW);
  const calls = newCalls();
  await restoreAuto(db, { kind: 'tx_text', source: P.source, lang: 'en' }, RAW, { now: NOW, fetchImpl: translateFetch({ google: { translate: rent } }, calls) });
  expect(calls.google).toHaveLength(1);
  const r = await row(db);
  expect([r!.text, r!.origin]).toEqual(['Rent for September ⟦1⟧', 'machine']);
});
test('Restore automatic offline leaves no row: the received text shows until the next translation', async () => {
  const { db } = makeTestDb();
  await saveEdit(db, { kind: 'tx_text', source: P.source, tokens: P.tokens, text: 'My rent 12-09-2026', lang: 'en' }, NOW);
  await restoreAuto(db, { kind: 'tx_text', source: P.source, lang: 'en' }, RAW, { now: NOW, fetchImpl: translateFetch({ google: { status: 503 } }) });
  expect(await row(db)).toBeUndefined();
});
test('Restore automatic never touches an automatic row', async () => {
  const { db } = makeTestDb();
  await translateTexts(db, [{ kind: 'tx_text', raw: RAW }], { target: 'en', names: [], maxBatches: 1, now: NOW, fetchImpl: translateFetch({ google: { translate: rent } }) });
  const before = await row(db);
  const calls = newCalls();
  await restoreAuto(db, { kind: 'tx_text', source: P.source, lang: 'en' }, RAW, { now: NOW, fetchImpl: translateFetch({ google: { translate: rent } }, calls) });
  expect((await row(db))!.id).toBe(before!.id);
  expect(calls.google).toHaveLength(0);
});
```

`src/components/sheets/__tests__/TranslationEdit.test.tsx`

```tsx
import { act, fireEvent, render } from '@testing-library/react-native';
import { useOverlay } from '@/state/overlay';
import { useSession } from '@/state/session';
import { withQueryClient } from '@/test-utils/query';

const mockSave = jest.fn(async (..._a: unknown[]) => undefined);
const mockRestore = jest.fn(async (..._a: unknown[]) => undefined);
jest.mock('@/services/translate/edit', () => ({ saveEdit: (...a: unknown[]) => mockSave(...a), restoreAuto: (...a: unknown[]) => mockRestore(...a) }));
jest.mock('@/data/db', () => ({ getDb: () => 'fake-db' }));
import { TranslationEdit } from '../TranslationEdit';

const props = { kind: 'tx_text' as const, source: 'Huur van september ⟦1⟧', tokens: ['12-09-2026'], shownText: 'Rent for September 12-09-2026', original: 'Huur van september 12-09-2026' };
beforeEach(() => { mockSave.mockClear(); mockRestore.mockClear(); useSession.setState({ lang: 'en', demo: false }); useOverlay.setState({ sheet: null, dialog: null, toast: null }); });

test('the field starts as the shown text, the received text sits under the title, Save stores the edit and closes', async () => {
  const r = await render(withQueryClient(<TranslationEdit {...props} origin="machine" />));
  expect(r.getByText('Huur van september 12-09-2026')).toBeTruthy();
  expect(r.getByDisplayValue('Rent for September 12-09-2026')).toBeTruthy();
  expect(r.queryByText('Restore automatic')).toBeNull(); // only for the owner's own edit
  await fireEvent.changeText(r.getByDisplayValue('Rent for September 12-09-2026'), 'Rent Sept 12-09-2026');
  await act(async () => { fireEvent.press(r.getByText('Save')); });
  expect(mockSave).toHaveBeenCalledWith('fake-db', { kind: 'tx_text', source: 'Huur van september ⟦1⟧', tokens: ['12-09-2026'], text: 'Rent Sept 12-09-2026', lang: 'en' });
});
test('an empty field cannot be saved', async () => {
  const r = await render(withQueryClient(<TranslationEdit {...props} origin="machine" />));
  await fireEvent.changeText(r.getByDisplayValue('Rent for September 12-09-2026'), '  ');
  await act(async () => { fireEvent.press(r.getByText('Save')); });
  expect(mockSave).not.toHaveBeenCalled();
});
test('an edited text offers Restore automatic', async () => {
  const r = await render(withQueryClient(<TranslationEdit {...props} origin="user" />));
  await act(async () => { fireEvent.press(r.getByText('Restore automatic')); });
  expect(mockRestore).toHaveBeenCalledWith('fake-db', { kind: 'tx_text', source: 'Huur van september ⟦1⟧', lang: 'en' }, 'Huur van september 12-09-2026');
});
test('the demo (no props) is the prototype\'s frame and writes nothing', async () => {
  useSession.setState({ demo: true });
  const r = await render(withQueryClient(<TranslationEdit />));
  expect(r.getByDisplayValue('Rent September')).toBeTruthy();
  expect(r.getByText('Huur september')).toBeTruthy();
  await act(async () => { fireEvent.press(r.getByText('Save')); });
  expect(mockSave).not.toHaveBeenCalled();
});
```

- [ ] **Step 2: Run to fail.** `npx jest src/services/translate/__tests__/edit.test.ts src/components/sheets/__tests__/TranslationEdit.test.tsx` -> FAIL `Cannot find module '../edit'`.

- [ ] **Step 3: Implement.** `src/services/translate/edit.ts`

```ts
import type { Db } from '@/data/db';
import { memberNames, restoreAutomatic, setUserTranslation, type TextKind } from '@/data/repos/textTranslations';
import { remask, translateTexts, type Target } from '@/integrations/translate';

// Design D8: the owner can correct a translation. The edit is stored as origin `user`, for that source text and language,
// and wins everywhere from then on. "Restore automatic" deletes only the user row and lets the flow run again. The original
// never changes.
export async function saveEdit(db: Db, v: { kind: TextKind; source: string; tokens: string[]; text: string; lang: Target }, now: Date = new Date()): Promise<void> {
  const text = remask(v.text.trim(), v.tokens);
  if (!text) return;
  await setUserTranslation(db, { kind: v.kind, source: v.source, lang: v.lang, text }, now);
}

export async function restoreAuto(db: Db, v: { kind: TextKind; source: string; lang: Target }, original: string, o: { fetchImpl?: typeof fetch; now?: Date } = {}): Promise<void> {
  await restoreAutomatic(db, v.kind, v.source, v.lang);
  // Offline, no key, quota: no row is stored and the received text shows until the next translation.
  await translateTexts(db, [{ kind: v.kind, raw: original }], { target: v.lang, names: await memberNames(db), maxBatches: 1, now: o.now ?? new Date(), fetchImpl: o.fetchImpl });
}
```

`src/components/sheets/TranslationEdit.tsx`

```tsx
import { useState } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { Txt } from '../primitives/Txt';
import { TextField } from '../primitives/Field';
import { Button } from '../Button';
import { useSheetSticky } from '../Sheet';
import { useTheme } from '@/lib/theme';
import { useSession } from '@/state/session';
import { useOverlay } from '@/state/overlay';
import { getDb } from '@/data/db';
import { invalidate } from '@/hooks/queryKeys';
import { restoreAuto, saveEdit } from '@/services/translate/edit';
import type { TextKind } from '@/data/repos/textTranslations';
import { log } from '@/lib/log';
import { t } from '@/i18n';

// prototype Sheet/TranslationEdit (design D8): the translated text in a field, the received text small under the title,
// Save, and Restore automatic for the owner's own edit. Bare, the demo's rent line.
interface Props { kind: TextKind; source: string; tokens: string[]; shownText: string; original: string | null; origin: 'machine' | 'ai' | 'user' | 'same' | null }
const DEMO: Props = { kind: 'tx_text', source: 'Huur september', tokens: [], shownText: 'Rent September', original: 'Huur september', origin: 'machine' };

export function TranslationEdit(p: Partial<Props> = {}) {
  const { kind, source, tokens, shownText, original, origin } = { ...DEMO, ...p };
  const lang = useSession((s) => s.lang);
  const demo = useSession((s) => s.demo);
  const { color } = useTheme();
  const { closeSheet, showToast } = useOverlay();
  const client = useQueryClient();
  const [value, setValue] = useState(shownText);
  const ready = value.trim().length > 0;

  async function run(what: 'save' | 'restore') {
    closeSheet();
    if (demo) return;
    try {
      if (what === 'save') await saveEdit(getDb(), { kind, source, tokens, text: value, lang });
      else await restoreAuto(getDb(), { kind, source, lang }, original ?? shownText);
      await invalidate(client, 'translationEdit');
    } catch (e) {
      log.error(`translation.${what} failed`, String(e));
      showToast(t('couldn-t-save-try-again', lang));
    }
  }

  useSheetSticky(<Button label={t('save', lang)} variant="primary" disabled={!ready} onPress={() => { void run('save'); }} />);

  return (
    <>
      <Txt style="title">{t('edit-translation', lang)}</Txt>
      {original != null && <Txt style="meta" color={color['ink-2']} textStyle={{ marginTop: 4 }}>{lang === 'ar' ? `⁨${original}⁩` : original}</Txt>}
      <TextField label={t('translation', lang)} value={value} onChangeText={setValue} />
      {origin === 'user' && <Button label={t('restore-automatic', lang)} variant="text" padding={0} style={{ marginTop: 8 }} onPress={() => { void run('restore'); }} />}
    </>
  );
}
```

Register `'translation-edit'` in `src/components/sheets/index.ts` (the line from Task 10 Step 4) and set `sh-translation-edit` to `"done"` in `routes.json`. The `useSheetSticky` button of an `ready === false` sheet is disabled; the "empty field" test relies on that.

- [ ] **Step 4: Run to pass.** `npx jest src/services/translate src/components/sheets` -> pass (the `sheets.test.tsx` registry test lists every `SheetId` and now sees the two new ones; add them there if it enumerates ids). `npx tsc --noEmit` -> PASS.

- [ ] **Step 5: Commit.**

```bash
git add src tools/design-sync/tests/routes.json
git commit -m "Incoming text: edit a translation (the owner's version wins) and Restore automatic" -m "Co-Authored-By: Claude Sonnet 5.5 <noreply@anthropic.com>"
```

---

### Task 12: Search, reset, backup check, and the gate

Lane G. Last.

**Files:**
- Modify: `src/data/repos/transactions.ts` (`txSearchWhere`), `src/services/reset.ts` (`resetEverything`), `docs/model.md` and `docs/classifier.md` (the task tables, if they list tasks: `grep -n "storeInsight" docs/*.md`)
- Test: `src/data/repos/__tests__/transactionsTranslationSearch.test.ts`, `src/services/__tests__/reset.translations.test.ts`

**Interfaces:**
- Consumes: `transactions.textSource` (Task 2), `listTransactionsPage(db, filter, cursor)` and `TxListFilter` (`lang` selects the translation language).
- Produces: a transaction search that matches the shown name, the raw bank text and the translation in the app language; `resetEverything` also empties `text_translations` and keeps the month's character counters.

- [ ] **Step 1: Write the failing tests.** `src/data/repos/__tests__/transactionsTranslationSearch.test.ts`

```ts
import { makeTestDb } from '@/data/__tests__/testDb';
import { insertTransactions, upsertAccount } from '@/data/repos/import';
import { putTranslations } from '@/data/repos/textTranslations';
import { transactions } from '@/data/schema';
import { eq } from 'drizzle-orm';
import { listTransactionsPage } from '../transactions';

const NOW = new Date('2026-10-10T09:00:00Z');
const RENT = 'SEPA Overboeking · Naam: Woningstichting · Omschrijving: Huur van september';
const CARD = 'BEA, Betaalpas   ALBERT HEIJN 1633 VEGHEL,PAS123   NR:8H2K3L, 12.09.26/14:31   VEGHEL';

async function setup() {
  const { db, raw } = makeTestDb();
  const acc = await upsertAccount(db, { iban: 'NL00ABNA0000001234', provider: 'camt', currency: 'EUR' });
  const { inserted } = await insertTransactions(db, [RENT, CARD].map((d, i) => ({ accountId: acc, bookingDate: '2026-09-12', amountCents: -1000, currency: 'EUR', descriptionRaw: d, merchantKey: `k${i}`, displayName: `Shop ${i}`, source: 'camt' as const, dedupeHash: `h${i}`, needsReview: 0, createdAt: 't' })));
  await db.update(transactions).set({ textSource: 'Huur van september' }).where(eq(transactions.id, inserted[0]));
  await putTranslations(db, [
    { kind: 'tx_text', source: 'Huur van september', sourceLang: 'nl', lang: 'en', text: 'Rent for September', origin: 'machine', checked: 'ok' },
    { kind: 'tx_text', source: 'Huur van september', sourceLang: 'nl', lang: 'ar', text: 'إيجار سبتمبر', origin: 'machine', checked: 'ok' },
  ], NOW);
  return { db, raw, rentId: inserted[0] };
}
const ids = async (db: any, search: string, lang: 'en' | 'nl' | 'ar') => (await listTransactionsPage(db, { search, lang }, null)).rows.map((r) => r.id);

test('the search matches the translation in the app language, the raw bank text and the shown name', async () => {
  const { db, rentId } = await setup();
  expect(await ids(db, 'rent for sep', 'en')).toEqual([rentId]); // the translation
  expect(await ids(db, 'huur van', 'en')).toEqual([rentId]); // the received text
  expect(await ids(db, 'shop 1', 'en')).toHaveLength(1); // the shown name
});
test('a translation in another language does not match', async () => {
  const { db } = await setup();
  expect(await ids(db, 'rent for sep', 'nl')).toEqual([]);
  expect(await ids(db, 'إيجار', 'ar')).toHaveLength(1);
});
test('without a search the list reads no translation at all', async () => {
  const { db, raw } = await setup();
  const spy = jest.spyOn(raw, 'prepare');
  await listTransactionsPage(db, {}, null);
  expect(spy.mock.calls.map((c) => String(c[0])).filter((s) => s.includes('text_translations'))).toHaveLength(0);
});
test('a search is one statement for the page, however many rows it filters', async () => {
  const { db, raw } = await setup();
  const spy = jest.spyOn(raw, 'prepare');
  await listTransactionsPage(db, { search: 'rent', lang: 'en' }, null);
  expect(spy.mock.calls.map((c) => String(c[0])).filter((s) => s.includes('text_translations')).length).toBeLessThanOrEqual(2); // the page and, when it is short, the look further back
});
```

`src/services/__tests__/reset.translations.test.ts`

```ts
import { makeTestDb } from '@/data/__tests__/testDb';
import { getSetting, setSetting } from '@/data/repos/settings';
import { putTranslations } from '@/data/repos/textTranslations';
import { textTranslations } from '@/data/schema';

jest.mock('@/integrations/secrets/registry', () => ({ secretStore: () => ({ get: async () => null, set: async () => undefined, delete: async () => undefined }), largeSecretStore: () => ({ get: async () => null, set: async () => undefined, delete: async () => undefined }) }));
import { resetEverything } from '../reset';

test('Reset everything empties the translations, forgets the mode and cursors, and keeps the month\'s character counters (they are Google\'s bill)', async () => {
  const { db } = makeTestDb();
  await putTranslations(db, [{ kind: 'tx_text', source: 'Huur', sourceLang: 'nl', lang: 'en', text: 'Rent', origin: 'user', checked: 'ok' }], new Date());
  await setSetting(db, 'translate.mode', 'original');
  await setSetting(db, 'translate.cursor.line.en', 40);
  await setSetting(db, 'translate.chars.2026-10', 12_400);
  await resetEverything(db);
  expect(await db.select().from(textTranslations)).toHaveLength(0);
  expect(await getSetting(db, 'translate.mode')).toBeNull();
  expect(await getSetting(db, 'translate.cursor.line.en')).toBeNull();
  expect(await getSetting(db, 'translate.chars.2026-10')).toBe(12_400);
});
```

If `reset.test.ts` already mocks more modules for `resetEverything` (bank, mail, sharing), copy its mock block into this file instead of the single `secrets/registry` mock above.

- [ ] **Step 2: Run to fail.** `npx jest src/data/repos/__tests__/transactionsTranslationSearch.test.ts src/services/__tests__/reset.translations.test.ts` -> FAIL (the translation search finds nothing; the table is not emptied).

- [ ] **Step 3: Implement.** In `src/data/repos/transactions.ts` `txSearchWhere`, extend the `text` clause (`lang` is already a parameter):

```ts
  const text = sql`(coalesce(t.display_name, t.description_raw) like ${pattern} escape '\\' or t.description_raw like ${pattern} escape '\\'
    or exists (select 1 from text_translations x where x.kind = 'tx_text' and x.lang = ${lang} and x.source = t.text_source and lower(x.text) like ${pattern} escape '\\'))`;
```

(The subquery is the last term of the OR, so it runs only for rows the first two terms did not take, and it is one probe of the unique index `(kind, source, lang)`.) Update the doc comment above the function: "the shown name, the raw bank text or its translation in the app language".

In `src/services/reset.ts` `resetEverything`, add `sql\`delete from text_translations\`,` to its statement list, and change the settings delete to keep the counters: `` sql`delete from settings where key not like 'ai.%' and key not like 'translate.chars.%' and key not in ('lang', 'themeMode', 'digits')` ``. The Google key is in the keystore like the other AI keys and stays, as the doc comment of `resetEverything` says ("the AI keys and settings stay").

- [ ] **Step 4: Run to pass.** `npx jest src/data src/services/__tests__ src/hooks` -> pass.

- [ ] **Step 5: Backup check (no code expected).** `grep -n "db\b\|sqlite\|serialize\|copy" src/integrations/backup/BackupService.ts | head -20` shows the backup writes the whole database file: `text_translations` and `transactions.text_source` are in it and in a restore; the key (keystore) is not. If the backup lists tables by name instead, add `text_translations` there and a test in `src/integrations/backup/__tests__`. Add one line to `docs/model.md` and `docs/classifier.md` under their task tables for `translate` and `translateCheck` (what each sends: masked text only).

- [ ] **Step 6: The gate.**
  `npx tsc --noEmit` -> PASS.
  `npx jest --clearCache && npm test -- --ci` -> PASS (include `hooks.perf.test.ts`; a perf budget over is a real failure, report it, never raise a budget).
  `node tools/design-sync/gen-strings.mjs --check && node tools/design-sync/check-drift.mjs` -> clean; `tools/design-sync/tests/routes.json` has `sh-translation` and `sh-translation-edit` as `done`.
  `node tools/clarity/audit.mjs names && node tools/clarity/audit.mjs structure && node tools/clarity/audit.mjs i18n` -> no findings.
  Visual regression for the changed frames in three languages (static export, not Metro):

```bash
npm run visual:static
# in another terminal
KOMPAS_APP_URL=http://localhost:8090 npx playwright test -c tools/design-sync/playwright.config.ts -g "tx-detail-commit|receipt-detail|receipt-detail-mail|sh-task|settings-language|settings-ai|sh-translation|sh-translation-edit"
```

  Expected: every listed id passes in en, nl and ar. A difference above the threshold means the screen is wrong, not the reference; fix the screen (or the prototype first, then regenerate).
  Emulator pass (owner rule): install on the `kompas-p8` AVD, set a Google test key in Settings → Assistant → Translation, pull to refresh with a bank row whose description has `Omschrijving:` and a mail receipt; the Description block, the Original toggle, "As received" and the usage line behave as in the frames. No real key is committed anywhere.

- [ ] **Step 7: Commit and PR text.**

```bash
git add src docs
git commit -m "Incoming text: search matches the translation, Reset everything clears it, backup check" -m "Co-Authored-By: Claude Sonnet 5.5 <noreply@anthropic.com>"
```

PR description: name the screen ids (`tx-detail-commit`, `receipt-detail`, `receipt-detail-mail`, `sh-task`, `settings-language`, `settings-ai`, `sh-translation`, `sh-translation-edit`), paste each reference next to the implementation, list the Rulings that deviate from the design (stored `text` keeps placeholders; `checked = flagged`; `transactions.text_source`; frame `tx-detail-commit` for the description block; `sh-translation-edit` added) and the owner's open point (Google's data terms, design "Open points for the owner").

---

## Spec coverage

| Decision | Where |
|---|---|
| D1 originals stay | no task changes `description_raw`, `receipt_items.name`, `tasks.title`; Task 9 reads them alongside |
| D2 one store, unique key | Task 2; the placeholder ruling above |
| D3 what is translated | Task 3 (`bankFreeText`), Task 7 (collectors) |
| D4 masking | Task 3, pinned again by the flow test in Task 7 |
| D5 flow | Tasks 4 to 7 |
| D6 cost guard | Task 4 (`usage.ts`), Task 7 (quota paths), Task 10 (usage line) |
| D7 showing it | Task 9 (lists none, details one statement, toggle, line), Task 10 (the global setting), Task 12 (search) |
| D8 corrections | Task 11 |
| D9 sharing | untouched: no sharing file is modified |
| D10 settings | Task 10 |
| D11 prototype first | Task 1 |
