# Kompas — instructions for any AI agent or developer working in this repo

Read this before touching UI code; §6 and §7 apply to all code. It is short on purpose; every rule here exists because breaking it makes the app drift from the approved design.

## 1. Source of truth, in order
1. **`prototype/kompas.html`** (built from `prototype/parts/`) — the approved, clickable design of every screen, sheet, dialog and state, in English, Dutch and Arabic, light and dark. If code and prototype disagree, the prototype is right.
2. **`kompas-ui-spec.md`** (v2) — words for what the prototype shows: tokens, components, screens §5.1–§5.55, flows, copy rules, states, accessibility, decisions §12.
3. **`docs/brand-guidelines.md`** — name, mark, colour names, voice per language.
4. **`kompas-build-spec.md`** — architecture and features. Its §12.2 design guide is **superseded** by the UI spec; never take colours or fonts from it.
5. **Figma file** https://www.figma.com/design/TL771MO76d1ChdfWqCPMop — a human review copy pushed from the prototype by `prototype/figma-plugin/`. Never the source for code.

## 2. Generated files you must use and must not edit
| Use this | Generated from | Never |
|---|---|---|
| `theme/tokens.ts` / `theme/tokens.css` | `design/tokens.json` | type a colour, radius, spacing or font size by hand |
| `i18n/en.json`, `nl.json`, `ar.json`, `patterns.json` | `design/strings.json` | write a user-facing string inline in code |
| `design/screens.json` + `design/reference/<lang>/<id>.png` | the prototype | invent a screen or state that has no reference image |

Regenerate with `node tools/design-sync/extract.mjs && node tools/design-sync/gen-theme.mjs && node tools/design-sync/gen-strings.mjs` after a prototype change. Check with `node tools/design-sync/check-drift.mjs`.

## 3. Hard rules
- **No hex or rgb literals** outside `theme/` and `design/`. Import from `theme/tokens.ts`.
- **No inline user-facing text.** Every string comes from `i18n/<lang>.json` by its id; composed sentences (amounts, dates, "seen 3×, last 11 Sep") use `i18n/patterns.json`.
- **Three languages always. English is the source.** New text is written in English in the prototype; its Dutch goes in the `NL` dictionary and its Arabic in `AR`, both keyed by the English, then regenerate. Anchors, in `prototype/parts/10-extra-i18n.html`: a new `'English':'Dutch'` entry goes above the `/* NL anchor … */` line in `Object.assign(NL, {`, the `'English':'Arabic'` entry above the `/* AR anchor … */` line in `Object.assign(AR, {`; a composed sentence gets an English-anchored rule producing Dutch above the `/* RULES anchor … */` line in `RULES.push(` and its Arabic partner at the same place above the `/* AR_RULES anchor … */` line in `AR_RULES.push(` (extract pairs them by index). When a second Dutch or Arabic wording of the same English is needed, its key is `'<English>@2'` (English shows it without the marker; the id gets `-2`). Arabic mirrors the layout (`dir="rtl"`); amounts, dates, IBANs and the logo never mirror. Numbers, amounts, dates and times are written in the prototype in one source notation (`€ 1.234,56`); each language shows its own (English `€1,234.56`, Dutch `€ 1.234,56`, Arabic `١٬٢٣٤٫٥٦ يورو` with Arabic-Indic digits unless the owner chose Latin) from the table in `prototype/parts/9-i18n.html` (`NUMBER_FORMATS` → `i18n/numbers.json`). In code, format through `src/lib/money.ts` / `src/lib/dates.ts` with the language, never by hand. Identifiers keep their notation and Latin digits (an IBAN, `PSD2`, `CAMT.053`, `#88213`, `•••• 1234`, a version); a run in a translation that must stay exactly as written goes between `\u2068` and `\u2069` (the dictionary's `translate="no"`). Data (a name or label the owner typed, a bank line) is shown as written through `trStored` / `trName`: never through `tr()`, which reads numbers as the source notation.
- **One code component per prototype component.** Names are the `data-component` values in the prototype (`HeroNumber`, `PaceRuler`, `Chip`, `TransactionRow`, `ConfirmCard`, `AlertRow`, `Banner`, `AreaHeader`, `Tile`, `Avatar`, `Card`, `Dialog`, `RankedRow`, …). Screens compose these; they do not restyle them.
- **Screens are named by prototype id** (`today`, `plan-liabilities`, `insights-groceries`, …). A route serves one id. The route accepts `?lang=en|nl|ar` and `?demo=1` (renders the demo dataset from UI spec §11.2) so the visual test can run.
  An old route is never deleted without a row in `src/navigation/legacyTable.json` and a run of `node tools/clarity/gen-legacy-stubs.mjs`.
- **Colour has three jobs**: brand, category, status. Status colours (`fine`, `tight`, `over`) never mean anything but budget status. Category hues come from `category.*` tokens and are used consistently across chips, avatars, rulers and charts.
- **Voice**: calm, factual, numbers first, no exclamation marks, no praise or blame. Buttons are verbs. Errors say what happened and what to do.
- **Empty states are instructions with one button. Destructive actions use `Dialog` with the safe choice as default focus.**

## 4. Workflow for a UI task
1. Open the reference: `design/screens.json` → find the id → look at `design/reference/en/<id>.png` (and `nl`, `ar`). Read the matching §5.x in `kompas-ui-spec.md`.
2. Check which components the screen uses (the prototype's `data-component` attributes in `prototype/parts/areas/<area>-screens.html` and `<area>-sheets.html`; the side menu and the + sheets are in `shell-sheets.html`). Reuse existing code components; create a missing one first, as its own unit, before the screen.
3. Build the screen with tokens and string ids only.
4. In `tools/design-sync/tests/routes.json` the screen already has an entry with `"status": "planned"` and its intended route. Implement that route (or change the path if the plan says otherwise) and set `"status": "done"`. Never delete an entry; the drift check requires every prototype screen and sheet to be listed, and CI fails on any entry that is not `done`, so a new prototype screen is added to `routes.json` and implemented in the same PR. `done` means: renders the demo dataset with `?demo=1`, switches language with `?lang=`, and matches its reference image.
5. Run `node tools/design-sync/check-drift.mjs` and the visual test (`npx playwright test -c tools/design-sync/playwright.config.ts`). A difference above the threshold means the screen is wrong, not the reference.
6. In the PR description, name the screen id and paste the reference next to the implementation.

## 5. Changing the design (the only allowed direction)
prototype → UI spec → Figma → code.
1. Edit `prototype/parts/*.html` (screens and sheets in `prototype/parts/areas/<area>-screens.html` / `<area>-sheets.html`), run `python prototype/build.py`, review in a browser, then run `node tools/clarity/audit.mjs names` and `node tools/clarity/audit.mjs structure` (rules in `tools/clarity/menu-rules.mjs`).
2. Update `kompas-ui-spec.md` (the relevant §5.x, §4 component, or §2 token).
3. Re-push the frame with the Figma plugin so reviewers see the same thing.
4. Regenerate `design/`, `theme/`, `i18n/` and the reference screenshots (`tools/design-sync/README.md`), commit them with the change.
5. Only then change the code. Never "fix" a design in code and leave the prototype behind.

## 6. Architecture: providers and adapters (owner rule, 28 Sep 2026)
Every external dependency — an AI classifier or model, a bank, a mailbox, a receipt or pay-later source, a price
source, storage or cloud, notifications, secrets, a platform API — sits behind a **provider-neutral interface**:
- **One module per concern** (e.g. `src/integrations/classifier/`, `src/integrations/model/`) owns the interface, the
  neutral types, the shared rules (thresholds, limits, retries, error kinds, logging) and one config file.
- **One adapter per vendor or implementation** under that module's `providers/`, chosen by config or a registry.
  Only the adapter knows the vendor's endpoints, wire field names, SDK and HTTP errors; it maps them to the neutral
  types and errors.
- **Feature code talks to the interface only.** It never imports an adapter, builds a vendor payload or reads a vendor
  response. A boundary test in each module fails when it does.
- **Adding or swapping a vendor is one adapter file plus config.** Changing behaviour needs no feature edits.
- New integrations are born this way. A plan that adds one names its interface, its adapters and its boundary test.
- **Layering for data access.** Repos depend on nothing above them (no imports from services, hooks or integrations for
  constants or SQL fragments); hooks call repo functions and write no queries. Services and integrations may run SQL
  themselves (accepted); new shared lookups still go in a repo (`categoryIdByKey`, `CATEGORY_KEY`).

## 7. Performance (owner rule, 28 Sep 2026)
A slow or laggy screen is a bug. Every change keeps these budgets on a mid-range Android phone with five years of data
(the perf seeds: ~20 000 transactions, ~1 500 receipts):
- **Cold start** to the first real screen: under 2 s. Nothing heavy runs before first paint: no migrations beyond the
  pending ones, no sync, and no AI calls on the start path.
- **Interaction:** a tap, a sheet opening or a tab switch shows within 100 ms. Data a screen needs comes from one indexed
  query per view (under 50 ms on the perf seed), never from N+1 loops or a scan in JS.
- **Lists** are virtualised (FlatList/FlashList with stable keys and fixed or estimated item heights), page or cap
  long histories, and do no formatting, translating or sorting work per render that could be done once per data change.
- **Rendering:** no work in render that belongs in a query or a memo. Translations and number formatting are cheap
  (dictionary lookups are O(1); rule matching is cached). Animations use the native driver / Reanimated worklets.
- **Background work** (sync, AI, backups, price checks) never blocks input. It runs off the render path, is throttled
  and bounded (time budgets, batch caps), and updates screens by invalidating their queries.
- **Network and AI calls** are batched, cached where the answer is stable, and never awaited on a tap unless the tap
  asks for them.
- **Invalidation** goes through `src/hooks/queryKeys.ts`: a write names its kind (`invalidate(client, 'setCategory')`)
  and only the queries that read what it changed refetch; a new hook takes its key from `qk` and a new write kind is
  added to `WRITE_AREAS`. A sync invalidates only what it changed, nothing when nothing changed.
- **Proof:** a feature with a data path adds a perf test on the perf seed (`src/data/__tests__/perfSeed.ts`) with its
  budget. `src/hooks/__tests__/hooks.perf.test.ts` times every screen hook (en/nl/ar where it translates), every list
  page and the sync steps against the budgets there (screen query ≤ 10 ms and ≤ 15 statements, Insights ≤ 25 ms, Winkels
  store screens ≤ 50 ms and ≤ 30 statements, list
  page ≤ 5 ms and ≤ 200 rows, sync steady state ≤ 20 ms, rollover catch-up ≤ 200 ms), and fails on any statement that
  scans transactions, receipts, receipt_items or alerts without an index (its `PLAN_ALLOWLIST` names the few deliberate
  scans, each with its reason). `src/screens/__tests__/lists.perf.test.tsx`
  guards the lists (500 rows mount at most 2× the cost of 20; opening a sheet re-renders no row). Both run in `npm test` after the main jest run, serially (tools/run-tests.mjs; a plain `npx jest` skips them, run one alone with `npx jest --runInBand --testPathIgnorePatterns=/node_modules/ <file>`);
  `KOMPAS_PERF_REPORT=1` prints the table, `KOMPAS_PERF_SCALE=2` doubles the time budgets
  on a slow machine. A change that makes an existing perf test slower than its budget is not done.

## 8. When unsure
Do not guess a colour, spacing, string or state. Look at the reference image and the spec section. If the spec and prototype are silent, ask the owner and record the answer in `kompas-ui-spec.md` §12 before building.
