# Kompas — application design (phone-only)

Date: 2026-09-17. Status: approved by the owner in conversation; this file is the written form.

This document turns the approved prototype (`prototype/kompas.html`, 61 screens, EN/NL/AR, light/dark) and the phone-only build spec (`kompas-phone-spec.md`) into one application design and a stage plan. It does not repeat what those files already say; it says how they fit together and what was decided where they were silent or in conflict.

Reading order for an implementer: `AGENTS.md` → this file → the stage plan in `docs/superpowers/plans/` → the referenced sections of `kompas-phone-spec.md` and `kompas-ui-spec.md`.

## 1. Decisions

| # | Decision | Why |
|---|---|---|
| 1 | Variant: **phone-only** (`kompas-phone-spec.md`). `kompas-build-spec.md` is consulted only for feature text shared between the two (F31–F37, §24–§28). | Zero ops, one user, data stays on the device. |
| 2 | Build order: **design first, then features**. Stage 0 scaffolds; stages D1–D3 build all 61 screens on the demo dataset until the visual test is green; phases 1–10 of the phone spec then wire real data behind screens that already exist. | Locks the design early; every later phase is measured against the reference images; demo mode is required by `AGENTS.md` anyway. |
| 3 | Phase numbering of the phone spec (§17) is kept unchanged. The screen stages are named D1–D3 so the two do not collide. | The owner and the specs already refer to phases by number. |
| 4 | Demo mode is a **first-class runtime**, not a test hack: same repositories, same engine, same screens, fed by a seeded SQLite database and a fixed clock. | One data path; the demo hero figure becomes an engine test assertion. |
| 5 | The two server-only prototype screens (`settings-server`, `settings-telegram`) are built as UI in demo mode and kept in the route map, but are not linked from Settings in the phone build. | The drift check requires all 61 screens; the phone variant has no server or Telegram. |
| 6 | Charts are drawn with `react-native-svg`; no chart library. | The prototype fixes exact shapes and the visual test compares pixels. |
| 7 | Screens are addressed by URL on every platform (`expo-router`), including `?lang`, `?demo`, `?state`. | The Playwright visual test drives Expo web with those parameters. |
| 8 | Composed strings (amounts, counts, dates) come from `i18n/patterns.json`; ids in `i18n/<lang>.json` that contain demo numbers are treated as demo literals and never rendered from code. Stage 0 audits the 802 ids and adds missing patterns through the prototype (design-change path), not in code. | The generated dictionaries were extracted from the prototype text, so many ids carry demo values ("14-artikelen"). |
| 9 | Payday is an app setting (default 24); weekend shifts use the phone spec §11.1 actual-credit rule. Nibud household type and income band are an app setting (default single, € 2.000–2.750). | Owner answers of 2026-09-17, `docs/DECISIONS.md` #1 and #7. |
| 10 | Hero per-day allowance = safe-to-spend ÷ days left, floored to whole euros; the prototype's "€ 23 per dag" is corrected to "€ 37" in Stage 0. | `docs/DECISIONS.md` #15; one rule, matches the explain sheet. |
| 11 | Pre-purchase check uses phone spec §11.5; the prototype's `runCheck()` is corrected in Stage 0. | `docs/DECISIONS.md` #16. |
| 12 | Buffer target = 1 × monthly fixed costs, stepping to 3 × after 6 closed cycles. | `docs/DECISIONS.md` #17; Nibud BufferBerekenaar is not reproducible offline. |
| 13 | Tokens `--color-camera` and `--color-hero-negative-1` are added to the prototype in Stage 0. | `docs/DECISIONS.md` #18; no hex outside `theme/`. |
| 14 | Phase 9 is in scope; Phase 10 starts only once the owner has Apple Developer and Expo accounts. | `docs/DECISIONS.md` #19. |

## 2. Architecture

Layers exactly as `kompas-phone-spec.md` §3, read top to bottom:

```
app/               expo-router screens and layouts (one file per route in routes.json)
src/components/    one component per prototype data-component (§4 below)
src/hooks/         TanStack Query hooks: useToday(), useTransactions(), usePlan(), …
src/app/           SyncOrchestrator (§7), NotificationScheduler (§12), BackupService (§16)
src/engine/        pure TypeScript, no I/O, takes `now` as a parameter (§11)
src/normalise/ src/match/
src/data/          Drizzle schema (§6), migrations, repositories, db.ts, demo/ (§3 below)
src/integrations/  camt, bank, receipts, mail, llm, notifications, secrets, files
src/i18n/ theme/   generated; see AGENTS.md §2
```

Rules that bind every stage:

- `src/engine/` and `src/normalise/` import nothing from `data/`, `integrations/` or React. Every function that depends on the date takes `now: Date` (or a `Clock`) explicitly.
- Screens never call repositories; they call hooks. Hooks never contain arithmetic; they call the engine with repository results.
- Money is integer cents end to end. `MoneyText` and `lib/money.ts` are the only formatters.
- Colours, spacing, radii, type: `theme/tokens.ts` only. Two helpers resolve semantic colour: `categoryColor(categoryId)` and `statusColor(status)`; nothing else maps names to colours.
- Strings: `t(id)` for static text, `tr(nl)` through a named composer in `src/i18n/compose.ts` for composed text (the only file with Dutch literals). No inline text.

## 3. Demo mode and the fixture

`src/data/demo/` holds one fixture module per table (`accounts.ts`, `transactions.ts`, … for every table in `kompas-phone-spec.md` §6, §24, §25, §26) whose rows reproduce the UI spec §11.2 dataset exactly, plus `clock.ts` (today = 2026-09-13, payday 24th, cycle 24 Aug–23 Sep).

- **Seeding.** `openDemoDb()` opens `kompas-demo.db`, runs migrations, truncates, inserts the fixture. The real database is never touched.
- **Selection.** Web: `?demo=1` on any route. Phone: Settings → Diagnostics → "Demo data" toggle. Selection lives in a small Zustand store read by `db.ts` and by the `Clock` provider.
- **States.** `?state=` picks an overlay applied after the base fixture: `setup` (empty tables, no payday), `payday` (today = 24 Sep, Sunday), `negative` (balance below zero, last sync 3 days old), `nopayday` (payday unset), `empty` (that screen's table empty), `processing` / `failed` (Scan). Overlays are small functions in `demo/states.ts`; each is named after the prototype id it serves.
- **Clock.** `useClock()` returns the fixed date in demo mode, `new Date()` otherwise. The engine receives it as an argument; nothing reads `Date.now()` directly outside `lib/clock.ts`.
- **Web SQLite.** expo-sqlite on web is alpha (wasm; Metro `wasm` asset config and COOP/COEP headers on the dev server). Stage 0's spike (2026-09-18) found the SDK 57 dev server ignores Metro's `enhanceMiddleware` and that drizzle's expo driver is sync-only while web expo-sqlite is async-only. Ruling: on web the database is sql.js (SQLite compiled to wasm, in-memory, synchronous API) behind `drizzle-orm/sqlite-proxy`, opened by `src/data/db.web.ts` with the same migrations; `Db` is typed as the async base type so one repository implementation serves native and web. The fixture modules and repos do not change between platforms.
- **Assertion.** `src/engine/__tests__/demo.test.ts` runs the budget engine over the fixture and asserts safe-to-spend € 412,30, € 37,48 per day, 11 days left, and every per-category pace value the prototype shows. Demo salary is € 3.300 from 24 Aug 2026 (ruling A of 2026-09-18, `docs/DECISIONS.md`): 3.300 − 1.830 − 165 − 250 − 642,70 = 412,30; the UI spec §11.2 line with 2.450 was arithmetically wrong.

## 4. Screens, routes and components

- **Routes**: the 61 entries in `tools/design-sync/tests/routes.json` are the route map. Each becomes an expo-router file; `?state=` variants share the file. Tabs: `(tabs)/index` (Today), `transactions`, `scan` (centre FAB, opens the camera stack), `plan`, `insights`. `chat` and `inbox` are stack screens reached from Today's header. `settings/*` is a stack. Dynamic segments: `transactions/[id]`, `receipts/[id]`, `purchases/[id]`, `scan/review/[id]`, `plan/fixed/[id]`, `insights/category/[id]`, `insights/groceries/[sub]`, `insights/groceries/[sub]/[product]`, `settings/banks/[id]`, `settings/receipts/login/[source]`.
- **Route parameters** are read in the root layout: `lang` (sets i18n bundle, `dir`, and on native `I18nManager.forceRTL` with one reload), `demo`, `state`. They are stored in the Zustand store so nested screens do not re-parse them.
- **Components**: one per non-`Screen/` `data-component` value in the prototype. Inventory from `prototype/parts/*.html`:
  - Layout and chrome: `TabBar`, `SyncStatus`, `Brand`, `AboutLockup`, `Banner`, `EmptyState`, `Dialog`, `Sheet` (container), `Segmented`, `SearchField`, `ListRow`, `QuickAction`.
  - Money and budget: `HeroNumber`, `MoneyText`, `PaceRuler`, `ProgressBar`, `BudgetTable`, `Chip`, `Avatar`, `Tile`, `Card`.
  - Rows and cards: `TransactionRow`, `ReceiptItemRow`, `AlertRow`, `NotificationCard`, `ConfirmCard`, `SenderCard`, `SenderRow`, `RankedRow`, `MoverRow`, `ReviewCard`, `LiabilityCard`, `PurchasePlan`, `OnlineShare`, `Verdict`, `WhatIfResult`, `Narration`, `HealthBlock`, `HealthFigure`, `AmountInput`, `AspspPicker`, `LogViewer`, `CycleSelector`.
  - Charts (react-native-svg): `Donut`, `CycleBars`, `BarPair`, `CoverageBar`, `MonthStrip`, `BasketCompare`.
  - Sheets (`Sheet/*`, 19): `Accounts`, `AiTest`, `CandidateEdit`, `Cash`, `CategoryPicker`, `Check`, `ContractEdit`, `GoalEdit`, `HeroExplain`, `IncomeEdit`, `ItemEdit`, `LiabilityEdit`, `LinkReceipt`, `ProviderPicker`, `ProvisionEdit`, `PurchaseAdd`, `QuietHours`, `Wish`, `WishDecide`. Each is a content component rendered inside the one `Sheet` container.
- **Variants and states** are props named as in `kompas-ui-spec.md` §4 (e.g. `PaceRuler` `state: fine | tight | over`, `TransactionRow` `variant: default | needsReview | commitment | income | pending | refunded`).
- **Done** for a screen means what `AGENTS.md` §4.4 says: renders `?demo=1`, switches `?lang=`, matches its reference image in three languages, and its `routes.json` status is `done`.

## 5. Data, engine and integrations

Unchanged from `kompas-phone-spec.md`; the plans cite the sections directly:

- Data model §6 (plus §24.1 bank connections, §25.5 mail and purchases, §26.1 subcategories and products). Drizzle schema in `src/data/schema.ts`, migrations checked in.
- Sync-on-open §7. Bank §8. Receipts §9. Normalisation, categorisation, recurring §10. Engine §11. Alerts and local notifications §12. AI layer §13, provider presets §4.2a, accuracy playbook §27 of the build spec (identical text). Backup and secrets §16. Extensibility registries §24. Mail §25. Spend hierarchy §26. iOS §28.

Two additions:

- **Repository interfaces** are typed by what hooks need, not by table. A repository method returns plain objects; the engine consumes them. This is what lets the in-memory fallback of §3 exist without a second engine.
- **Every integration has a recorded fixture** under `tests/fixtures/` before it is wired: CAMT files, receipt images with expected JSON, LLM request/response pairs, Enable Banking mock responses, Gmail and Graph message samples. Integration tests run against fixtures; live calls run only through `tools/llm-eval.ts` and the Settings test buttons.

## 6. Stages

| Stage | Content | Done when |
|---|---|---|
| 0 Scaffold | Expo dev build (Android APK), expo-router skeleton with all 61 routes as stubs, `theme/tokens.ts` and `i18n` wiring with `t()`/`tr()`, Drizzle schema §6 and first migration, logger, Zustand store for lang/demo/state, `Clock`, demo database seeding with the full §11.2 fixture, web SQLite spike, Playwright visual test running against Expo web, CI running `check-drift.mjs` and the engine tests, string audit (decision 8), prototype corrections (decisions 10, 11, 13: hero € 37, check verdict, two tokens) with regenerated references. Owner answers are already in `docs/DECISIONS.md`. | APK installs; `http://localhost:8081/?demo=1&lang=ar` renders the Today stub in RTL; visual test executes (and fails on every planned screen); demo engine test passes. |
| D1 Today, Transactions, Scan | Components used by these groups (most of the inventory) and 20 screens: the 10 Vandaag ids, 6 Transacties ids, 4 Scan ids. Chat and Inbox screens are included here because they are in the Vandaag group. | Those 20 routes `done`, visual test green for them in EN/NL/AR. |
| D2 Plan and Insights | Remaining components and 24 screens: 15 Plan ids, 9 Inzicht ids. | 44 routes `done`. |
| D3 Settings | 17 Instellingen ids including the WebView login and log viewer screens, the server-only pair per decision 5. | All 61 `done`; `check-drift.mjs` clean. |
| 1 | Phone spec Phase 1: CAMT import, normalisation, seed rules, LLM categorisation, manual backup export/restore (F1, F2, F29-export). | Spec §17 Phase 1 acceptance; visual test still green. |
| 2 | Phase 2: recurring detection, confirm queue, plan inputs CRUD, Buffer goal, calendar (F3, F4, F21, F22). | Spec acceptance. |
| 3 | Phase 3: cycle and budget engine, leaks, Nibud reference; Today and Insights on real data (F5, F6, F17, F18, F35-category). | Spec acceptance; Today's figure matches a hand calculation on the owner's data. |
| 4 | Phase 4: receipt photos and vision, item taxonomy and analytics, liabilities, auto-backup (F7, F23, F29-auto, F35-items). | Spec acceptance. |
| 5 | Phase 5: Enable Banking sync-on-open, multi-bank registries, SyncOrchestrator wired to open/foreground/pull (F8, F31). | Spec acceptance. |
| 6 | Phase 6: alerts, local notifications, inbox, pre-purchase check, pay-yourself-first, wishlist, weekly review, contracts, cash, Klarna, mail (F9, F15, F16, F19, F20, F24, F28, F33, F34). This is the largest phase; its plan is split into 6a (alerts and notifications), 6b (behavioural loop), 6c (Klarna and mail). | Spec acceptance. |
| 7 | Phase 7: Lidl Plus and AH clients, receipt source registry (F10, F11, F32). | Spec acceptance. |
| 8 | Phase 8: chat with on-device tools, plan generator, health score, what-if, narration (F12, F13, F25, F26, F35-narration). | Spec acceptance. |
| 9 | Phase 9, optional: Jumbo, basket comparison, best-effort background fetch (F14, F27, F30). | Spec acceptance. |
| 10 | Phase 10: iOS build and TestFlight (F37). | Spec §28.3 checklist. |

Each stage gets one plan file `docs/superpowers/plans/2026-09-17-kompas-<stage>.md` (Phase 6 gets three). A plan is executable by an agent started with `docs/agent-kickoff-prompt.md`.

## 7. Testing and guards

- **Engine and normalisation**: unit tests (Jest via `jest-expo`) on fixtures, including the demo fixture assertion of §3. Target: every function in `src/engine/` covered; the spec's edge cases (weekend paydays, February, yearly commitments, no payday) each have a test.
- **Screens**: the existing Playwright visual test (`tools/design-sync/playwright.config.ts`) against `design/reference/<lang>/<id>.png`. A diff above threshold means the screen is wrong; references are regenerated only through the prototype path.
- **Integrations**: fixture-driven tests per §5. `tools/llm-eval.ts` measures categorisation and receipt accuracy against the golden set (phone spec §18, build spec §27).
- **Guards**: `node tools/design-sync/check-drift.mjs` in CI and at the end of every plan; `theme/`, `i18n/`, `design/` are never edited by hand; a design change follows `AGENTS.md` §5 before any code changes.

## 8. Out of scope for this design

The server variant, Telegram delivery, the MCP server (F29 of the server spec), Expo push, any store or web distribution beyond a sideloaded APK and TestFlight internal testing.
