# Kompas decisions

Answers from the owner and design rulings that the specs leave open. Each entry names the plan that binds it. Later phases append under a new dated heading; an entry is never edited, only superseded by a newer one that says so.

## 2026-09-17 — owner answers before Stage 0

Questions 1–14 are `kompas-phone-spec.md` §20; 15–19 were raised by the implementation plans.

| # | Question | Decision | Binds |
|---|---|---|---|
| 1 | Payday day, weekend behaviour | Payday is an **app setting** (IncomeEdit → "Dag"), default **24**. Weekend shifts follow phone spec §11.1: if a primary-income credit exists within `D−3..D`, the cycle starts on its actual date; otherwise on `D`. No separate weekend toggle. | Stage 0 Task 8 (cycle), Phase 2 (payday setting), Phase 3 (actual-credit rule) |
| 2 | Savings account for Buffer | ABN AMRO savings account exists; it is **included in the Enable Banking consent** and linked to the Buffer goal. Until Phase 5 the Buffer balance is entered manually in Goals. | Phase 2 (manual balance), Phase 5 (consent + link) |
| 3 | Credit card / ICS | **None.** No card liability, no card importer. | Phase 4, Phase 5 |
| 4 | Shared household costs | **None.** Every commitment and budget is 100 % the owner's; no share factor, no joint account. | Phase 2. Superseded 4 Oct 2026, see below |
| 5 | AI provider | **DeepSeek**, key available, sending merchant names, item names and receipt photos is acceptable. Presets for Gemini/OpenAI/custom stay in the picker. | Phase 1 (default preset), Phase 4 (vision on DeepSeek Flash) |
| 6 | Backup destination | **Google Drive folder** chosen once via the Android folder picker, **without images**. Passphrase remembered in SecureStore. | Phase 1 (export), Phase 4 (auto backup) |
| 7 | Nibud profile | Household type and income band are an **app setting** (sheet opened from Plan → Budgets), default **single, € 2.000–2.750 net**. | Phase 3 (new Sheet/NibudProfile + setting) |
| 8 | BNPL / credit balances to seed | **None seeded**; the owner enters them in Plan → Openstaand. | Phase 4 |
| 9 | Contracts to seed | **None seeded**; entered in Plan → Contracten. The health-insurance switch window is always shown. | Phase 6a |
| 10 | Jumbo usage | **Both online and in store.** Phase 9 builds the online-orders client; in-store receipts use the photo path. | Phase 9 (F14 kept) |
| 11 | Payday notification tap | **Opens the ABN AMRO app** (`abnamro://`, Play Store fallback) from the notification action and the Today banner. | Phase 6b |
| 12 | Other banks | **ABN AMRO only now**, others later through the generic multi-bank flow. No Enable Banking application exists yet: the owner registers a Restricted Production application at the start of Phase 5 (owner action, ~1 day). No joint accounts. | Phase 5 |
| 13 | Mail | **Both Gmail and Outlook/Microsoft 365**, read-only, Gmail first. No senders blocked up front. The owner creates the Google OAuth client (consent screen in production) and the Azure app registration at the start of Phase 6c. | Phase 6c |
| 14 | Other stores | **bol.com and Amazon** through the mail integration (default proposed senders); **Plus and Aldi** through the photo path only. | Phase 6c (sender defaults), Phase 7 (no extra clients) |
| 15 | Hero per-day rule | **Safe-to-spend ÷ days left, floored to whole euros** (phone spec §11.2). The prototype's "€ 23 per dag" is corrected to "€ 37 per dag" in Stage 0; references regenerated. No `heroPerDayEuros` shortcut. | Stage 0 Task 8 and Task 14, D1 Task 6, Phase 3 |
| 16 | Pre-purchase check thresholds | **Phone spec §11.5 rule.** € 80 Kleding against € 412,30 is `tight` ("Krap."); the prototype's `runCheck()` is corrected in Stage 0 Task 14. | D1 Task 8 (test), Phase 6b Task 1 |
| 17 | Buffer target rule | **1 × monthly fixed costs first, 3 × after 6 closed cycles**; editable in Goals. Nibud BufferBerekenaar is not reproduced. | Phase 2, Phase 3 (step-up at cycle close) |
| 18 | Missing tokens | Add `--color-camera: #0B0F17` and `--color-hero-negative-1: #8E1F1A` to the prototype `:root` blocks (light and dark) in Stage 0 Task 14; `theme/tokens.ts` regenerated; D1 uses `color.camera` and `color['hero-negative-1']`. | Stage 0 Task 14, D1 Tasks 3 and 10 |
| 19 | Optional phases | **Phase 9 runs in order. Phase 10 (iOS) starts only after the owner has an Apple Developer membership and an Expo account**; until then it stays a plan and the Phase 0 iOS-readiness rules still apply. | Phase 9, Phase 10 |

Defaults implied by the answers, so no plan has to ask again: language follows the device with English default; theme light; notifications on with quiet hours 22:00–07:00; demo mode off on the phone.

## 2026-09-24 — light-mode redesign of Today, Transactions, Insights, Chat (proposed)

| # | Question | Decision | Binds |
|---|---|---|---|
| 20 | Visual upgrade of the four key screens | **Prototype and UI spec updated first** (v2 after owner feedback: full-bleed sky header, CompassRing, CategoryTile grid, DayBars, Breakdown donut, charts inside chat answers; v3: shorter sky, allowance line, tracks; **v4: new identity through type and shape — Fraunces + Manrope, pill chips, new radii; the owner ruled that the blue palette stays (a plum/cream palette was tried and reverted) and, later the same day, that categories use **blues only** (status, income and outstanding keep their colours) — spec §1.3, §2.2–2.3, §12 item 13, `docs/brand-guidelines.md` §4**) (`kompas-ui-spec.md` §1.3, §2.2–2.3, §4, §5.2/5.3/5.18/5.19a/5.23, §12 item 12; findings in `docs/design-audit-2026-09-24.md`). Tokens regenerated (`text/hero` 52/56, `text/amount` 600, `radius/hero` 24; new `amount-xl`, `figure`, `kicker`). **Awaiting owner review**: reference screenshots are not regenerated and no screen code changed yet — `capture-run.mjs` and the component/screen re-implementation follow the review, in one PR per screen family, per AGENTS.md §5. | Next UI PRs |

## To be recorded during execution (facts, not decisions)

- Stage 0: Expo SDK version installed; web-SQLite spike outcome; schema additions (`transactions.displayName`, `categories.key`, `accounts.inBudget`); pending-purchase placement until Phase 6c; APK signing keystore location (outside the repo).
- Stage 0: schema additions beyond §6: `accounts.balanceCents`, `accounts.balanceAsOf` (Today balance row), plus the three from the brief.
- Phase 1: provider base URLs verified against vendor docs; acceptance numbers from the owner's 18 months of CAMT.
- Phase 3: Nibud amounts entered per profile and their source date.
- Phase 4: receipt eval summary.
- Phase 5: Enable Banking application id (never the key), endpoint deviations from the docs.
- Phase 6c: OAuth client ids, rate limits and refresh-token behaviour observed.
- Phase 9: `expo-background-task` substitution for the deprecated `expo-background-fetch`; each deferred item closed with a commit hash.
- Phase 10: Apple team id, App Store Connect app id, TestFlight group, checklist results.

## 2026-09-17 — Stage 0 execution facts (Task 7: demo fixture, state overlays and seeding)

**Web SQLite spike — fallback taken.** `expo start --web` + `?demo=1`:

- Metro's `config.server.enhanceMiddleware` (metro.config.js) is **not applied** by the Expo SDK 57 dev server, so
  `http://localhost:8081/` answers without `Cross-Origin-Embedder-Policy` / `Cross-Origin-Opener-Policy`;
  `crossOriginIsolated` is `false` and `SharedArrayBuffer` is undefined. The `expo-router` `headers` plugin option in
  `app.json` covers EAS Hosting and the static export, not `expo start`.
- Behind a proxy that adds those two headers, `crossOriginIsolated` is `true` and `SharedArrayBuffer` exists — the wasm
  side of the Expo "Web setup" section works — but `openDatabaseSync` then throws **`Sync operation timeout`**:
  expo-sqlite's web build blocks the main thread on `Atomics.wait` for a worker that needs that same thread.
  `drizzle-orm/expo-sqlite` is sync-only, so no async route around it exists.
- Therefore the design-spec §3 fallback is in place: `src/data/demo/memoryRepos.ts` serves the fixture arrays from
  memory and `DemoGate` (app/_layout.tsx) skips the database entirely when `Platform.OS === 'web' && demo`. Android
  keeps the real SQLite database and `seedDemo`. Web with `?demo=1` renders with no `db-error` and no console error.
- Proof that the seeding SQL itself is correct: `src/data/demo/__tests__/fixture.test.ts` runs the real `seedDemo`
  against the real migration in `better-sqlite3` (added as a devDependency, with `@types/better-sqlite3`) with
  `PRAGMA foreign_keys = ON`, for every state, and asserts `PRAGMA foreign_key_check` is empty. `PRAGMA
  defer_foreign_keys = ON` is accepted as the first statement inside the seeding transaction, which is what lets
  `transactions` and `receipts` reference each other.

**Pending purchase.** §25.5 `purchases` is not in the first migration, so the bol.com purchase (€ 103, 3 × € 34,33,
next 5 Oct) is a `transactions` row with `source: 'manual'`, `dedupeHash: 'demo-bol-103'`, `needsReview: 0` and
`categoryId: null` — null so it stays out of `variable_spent` and Kleding keeps the prototype's € 96. Phase 6c moves it.

**Fixture facts that later tasks depend on.** Income € 3.300 from 24 Aug 2026 (ruling A, 2026-09-18), fixed due
€ 1.830 over 14 commitments (the ten on
Screen/PlanFixed plus Disney+ € 8,99, Waterschap Aa en Maas € 17,67, Inboedel- & aansprakelijkheidsverzekering
€ 43,34 and Brabant Water € 29,00, which close the € 99 gap the prototype leaves), fixed paid € 680 / remaining
€ 1.150 (August's rent is dated 23 Aug so September's is still open), provisions € 165, Buffer € 250 of € 3.000 with
€ 960 saved, variable spend € 642,70 (Overig carries the 70 cents, ruling K).
Balances: ABN betaalrekening € 1.812,40, bunq € 240,15 (together the Today row's € 2.052,55; §11.2's € 214,10 for
bunq would not add up), spaarrekening € 960,00.

**Open conflict for Task 8.** § 11.2 of the phone spec computes
`safe_to_spend = income_expected − fixed_due − provisions_monthly − savings_target − variable_spent`
= 245000 − 183000 − 16500 − 25000 − 64270 = **−43770**, not the € 412,30 the prototype's hero and the UI spec state
(the UI spec's own line, "2.450 − 1.830 − 165 − 250 − 642 = € 412,30", evaluates to −437,00). With fixed due € 1.830,
provisions € 165 and savings € 250 fixed by the screens, € 412,30 is unreachable for any non-negative variable spend
— the maximum is € 205,00. The closest figure the data does produce is balance − fixed_remaining − savings_target
= 1812,40 − 1150 − 250 = € 412,40. The fixture is built to the prototype's data, and the `negative` overlay adds one
€ 496,40 debit so that the gap between the two hero screens (€ 412,30 → − € 84,10) is exact whatever base Task 8
settles on. An owner decision is needed on which of the two the hero shows.

## 2026-09-18 — Stage 0 controller rulings (Task 7)

| Ruling | Decision | Why | Cost if wrong |
|---|---|---|---|
| A | The demo salary is **€ 3.300 per month from 24 Aug 2026** (a raise; the closed cycles before it keep € 2.450). Fixture income 330000; Task 14 changes the prototype literals and regenerates references; UI spec §11.2 corrected. | UI spec §11.2's line "2.450 − 1.830 − 165 − 250 − 642 = 412,30" evaluates to −437,00; with income 2.450 and fixed 1.830 no positive hero exists. 3.300 − 1.830 − 165 − 250 − 642,70 = 412,30 exactly and every other visible number stays. | One find-and-replace in the prototype and one fixture constant. |
| B | The `negative` demo state adds one 496,40 debit so the hero reads − € 84,10 (the prototype's gap between the two screens). | Follows from A. | One number. |
| C | A commitment due on the payday (Huur, 24th) counts as *still to pay* in the cycle that ends the day before, i.e. `fixed_due` for cycle 24 Aug–23 Sep includes the 24 Sep rent; the 24 Aug rent belongs to the previous cycle. Engine rule for Phase 3; until then the fixture stores each commitment's amount due this cycle explicitly. | The prototype's Today shows "Vaste lasten nog te betalen € 1.150 · Huur, 24 sep" and plan-fixed "betaald € 680, nog € 1.150"; salary and rent move on the same day, so rent is reserved from the incoming salary's cycle. | Phase 3 changes one boundary predicate. |
| D | Web database = **sql.js behind `drizzle-orm/sqlite-proxy`** (`src/data/db.web.ts`), same migrations, `Db` typed as the async base type; the design spec's `memoryRepos` fallback is withdrawn. | The spike showed the SDK 57 dev server ignores Metro `enhanceMiddleware` (no COOP/COEP → no SharedArrayBuffer) and drizzle's expo driver is sync-only while web expo-sqlite is async-only. A proxy driver keeps one repository implementation for native and web, which the visual test depends on. | If sql.js cannot load under Metro, memoryRepos stands (recorded then). |

### Execution outcome (fix round 1)

Ruling D succeeded, so the fallback recorded on 2026-09-17 is **withdrawn**: `src/data/demo/memoryRepos.ts` is deleted
and web seeds through the same `seedDemo` as Android. `src/data/db.web.ts` opens sql.js, loads
`sql.js/dist/sql-wasm.wasm` through Metro (`Asset.fromModule(require(...))`, `assetExts` already contained `wasm`,
`expo-asset` added as a dependency) and wraps it with `drizzle-orm/sqlite-proxy`; the migration is applied statement
by statement per database instance and `useDbReady` resolves after that. Verified in a browser: the wasm is fetched
from `/assets/?unstable_path=./node_modules/sql.js/dist/sql-wasm.wasm`, `?demo=1` and `?demo=1&state=payday` render
past `DemoGate` with no `db-error` and no console output at all — which can only happen after `seedDemo` resolved.
`Db` is now `BaseSQLiteDatabase<'async', unknown, typeof schema>` on both platforms, so D1's repositories await every
query and need no per-platform branch. The 2026-09-17 note about expo-sqlite's "Sync operation timeout" still stands
as the reason expo-sqlite is not used on web.

`seedDemo` no longer uses `db.transaction`: it issues `BEGIN`, `PRAGMA defer_foreign_keys = ON`, the deletes and
inserts, then `COMMIT`, with `ROLLBACK` in a catch that rethrows — atomic on the synchronous native driver and on the
proxy driver, neither of which supports drizzle's transaction wrapper across an async callback. Tests cover it:
all eight states seed with `PRAGMA foreign_keys = ON` and leave `foreign_key_check` empty, a duplicate
`dedupe_hash` mid-seed leaves every table count unchanged, and the insert order provably covers every table once.

The € 412,30 conflict recorded on 2026-09-17 is **resolved by ruling A** and needs no owner decision.

### Prototype inconsistencies found by the fixture

Each is a prototype defect, not a fixture deviation. D2/D3 resolve them through the design-change path when the
screens that show them are built (the prototype is the source of truth, so the prototype changes first).

- **Fixed-cost count.** The plan hub's chip says "12 vaste lasten" to confirm while the Today first-run banner says
  "14 gevonden" and the hub row says "€ 1.830 per maand, 14 posten". The fixture stores 14 commitments totalling
  € 1.830, of which 5 are unconfirmed (the CANDIDATES list).
- **Fixed-cost total.** The ten rows on `Screen/PlanFixed` add up to € 1.731, not the € 1.830 that screen's own header,
  the plan hub and UI spec §11.2 state. The fixture closes the € 99 with Disney+ € 8,99, Waterschap Aa en Maas
  € 17,67, Inboedel- & aansprakelijkheidsverzekering € 43,34 and Brabant Water € 29,00 per kwartaal.
- **Waterschap cadence.** CANDIDATES has it as € 212 yearly, last seen 12 mrt — a yearly March charge is not due in
  the 24 Aug–23 Sep cycle and so cannot contribute to € 1.830. Stored as a monthly instalment of € 17,67.
- **Leak counts.** LEAKS claims Coffee Company 9 visits / € 38, Bakkerij Van Dijk 6 / € 25 and Parkeren 8 / € 36 in
  this cycle; together that is more than the Koffie & snacks ruler's € 31 and the Vervoer ruler's € 41. The fixture
  follows BUDGETS (the rulers are on Today, the leak list is one screen deeper), so the leak figures are the ones
  that will have to move.
- **Sportschool amount.** € 29,00 on `Screen/PlanFixed`, € 29,99 in CANDIDATES for the same subscription. The fixture
  uses 29,00, which is the number that makes the € 1.830 total work.
- **bunq balance.** UI spec §11.2 says € 214,10, but Today's "€ 2.052,55 · 2 rekeningen" minus the ABN € 1.812,40
  leaves € 240,15. The fixture uses 240,15.

## 2026-09-18 — Stage 0 controller rulings (Task 9)

- **Arabic counted nouns: 3–10 plural, otherwise singular-accusative; the dual for 1–2 is a known simplification.**
  Every pattern in `i18n/patterns.json` whose Arabic side counts a noun is a pair — a `([3-9]|10)` rule first,
  then the general `(\d+)` rule — so `3 dagen geleden` reads قبل 3 أيام and `12 dagen geleden` reads قبل 12 يومًا.
  The English replacement is the same in both rules; the split exists only for Arabic agreement.

## 2026-09-18 — Stage 0 execution facts and later rulings

| Item | Fact | Source |
|---|---|---|
| Expo SDK version | **SDK 57**: `expo@~57.0.23`, `react-native@0.86.3`, `react@19.2.3`, from `create-expo-app@4.0.0`'s `blank-typescript` template. | task-1-report.md; `package.json` |
| TypeScript / `ignoreDeprecations` | Template pins `typescript@~6.0.3`. `tsc` errors `TS5101` on `baseUrl` (deprecated ahead of TS 7.0 removal) unless `tsconfig.json` sets `"ignoreDeprecations": "6.0"`. Added; `baseUrl`/`paths` otherwise unchanged. | task-1-report.md |
| `babel-preset-expo` | Not hoisted to top-level `node_modules` by the brief's install list even though `babel.config.js` requires it (`presets: ['babel-preset-expo']`); `npm run web` failed with `Cannot find module 'babel-preset-expo'` until installed explicitly (`~57.0.0`, moved to `devDependencies` in fix round 1). | task-1-report.md |
| tsconfig `types` | `"types": ["jest"]` added to `tsconfig.json` `compilerOptions` so test files typecheck. | task-2-report.md |
| Schema additions (Task 6) | Beyond the brief's `transactions.displayName` / `categories.key` / `accounts.inBudget`: `accounts.balanceCents`, `accounts.balanceAsOf` (Today balance row) and `settings.updatedAt` (part of the brief's verbatim `settings` shape). | task-6-report.md |
| `drizzle-kit` version | `drizzle-kit@0.31.10`; accepted `driver: 'expo'` in `drizzle.config.ts` with no adaptation. | task-6-report.md; `package.json` |
| Web-SQLite spike outcome | SDK 57's dev server does not apply Metro's `enhanceMiddleware`, so `expo start --web` sends no COOP/COEP headers and `SharedArrayBuffer` is undefined; behind a proxy that adds them, `expo-sqlite`'s web build throws `Sync operation timeout` (sync-only `drizzle-orm/expo-sqlite` blocked on `Atomics.wait`). Resolved by ruling D (sql.js behind `drizzle-orm/sqlite-proxy`, `src/data/db.web.ts`); the memoryRepos fallback recorded 2026-09-17 was withdrawn. | task-7-report.md; ruling D above |
| `better-sqlite3` test harness | Added as a devDependency (with `@types/better-sqlite3`) so `src/data/demo/__tests__/fixture.test.ts` runs the real `seedDemo` against the real migration with `PRAGMA foreign_keys = ON`, asserting `PRAGMA foreign_key_check` is empty for every demo state. | task-7-report.md |
| Pending-purchase placement | The bol.com purchase (€ 103, 3 × € 34,33, next 5 Oct) is a `transactions` row (`source: 'manual'`, `dedupeHash: 'demo-bol-103'`, `needsReview: 0`, `categoryId: null`) rather than a `purchases` row, because §25.5 `purchases` is not in the first migration; null category keeps it out of `variable_spent` so Kleding stays at the prototype's € 96. Phase 6c moves it. | task-7-report.md |
| String audit counts | 272 string ids audited; after fix round 1 (per-language probe): `static` 42, `composed` 38 (0 uncovered), `demo-literal` 192 (174 not covered in both languages, listed in a generated "Needs a composer later" table). | task-9-report.md |
| `@playwright/test` version | `1.63.0`, added as a devDependency (not previously installed at the repo root); Chromium browser was already present locally. | task-10-report.md; `package.json` |
| CI run | Run `35290890007` (after fix round 1 widening the trigger off `branches: [main]`) green on both jobs: `drift` (`npm ci`, typecheck, `npm test -- --ci`, drift check) and `visual` (Playwright `visual` spec, all 61 screens `skip`ped as `planned, not implemented yet`). | task-11-report.md |
| Ruling C — payday-boundary rent rule | A commitment due on the payday (Huur, 24th) counts as still to pay in the cycle that ends the day before: `fixed_due` for cycle 24 Aug–23 Sep includes the 24 Sep rent, not the 24 Aug rent. Phase 3 engine work; until then the fixture stores each commitment's amount due this cycle explicitly. | 2026-09-18 Stage 0 controller rulings (Task 7), ruling C above |
| Ruling E — manual BEGIN/COMMIT seeding | `seedDemo` issues `BEGIN`, `PRAGMA defer_foreign_keys = ON`, the deletes and inserts, then `COMMIT`, with `ROLLBACK` in a catch that rethrows, instead of `db.transaction` — neither the synchronous native driver nor the async proxy driver supports Drizzle's transaction wrapper across an async callback. | task-7-report.md, fix round 1 |
| Ruling F — payday overlay | The `payday` demo state adds the 24 Sep salary credit (+€ 3.300) and one € 50 variable debit (Bakkerij Van Dijk, 25 Sep); the 24 Sep rent debit is not added. ABN balance moves 181 240 → 506 240 as of 2026-09-27. Engine result € 1.005,00 over 31 days = € 32 per day, matching `Screen/Today-Payday`. | task-7-report.md, fix round 1 |
| Ruling G — negative/nopayday balances | `negative` also sets bunq to `balanceCents: 0`, `balanceAsOf: '2026-09-10'`, making the in-budget sum exactly € 1.296,40. `nopayday` no longer touches the accounts at all (`without(f, 'payday')` only); its € 1.812,40 is the ABN row alone, as account 1 renders it. | task-7-report.md, fix round 1 |
| Ruling H — timestamps and demo clock | Timestamps are UTC. Demo clock time of day is 14:10 local. Base `lastSyncAt` is `2026-09-13T12:02:00Z`; payday `lastSyncAt` is `2026-09-27T07:00:00Z`. To be applied in the final-review fix wave. | Controller (Task 13 instructions) |
| Ruling I — reference PNG dimensions | Reference PNGs were 413×915. **Measured cause (Task 14): not a fractional width** — `#phone.boundingBox()` is exactly `{x:566, y:83, width:412, height:915}`. The old captures came from the Playwright-MCP Chromium, which laid out **classic, space-consuming scrollbars** inside the phone; the element screenshot inherited that width and that chrome. `capture.mjs` now clips the page to a whole-pixel 412×915 box and `capture-run.mjs` drives the repo’s own `@playwright/test` Chromium — the browser the visual spec uses. All 214 references recaptured. Captures are **not bit-reproducible**: two runs of the same prototype differ by up to 0,63 % of a frame (±1–2 per channel, tab-bar edge and shadows), so `git diff --stat design/reference` is **not** a “nothing changed” proof — compare pixels, not file lists. | Controller (Task 13 instructions); task-11-report.md; task-14-report.md |
| Ruling J — Task 12 Android build parked | No Android SDK, JDK or device on the build machine, so Task 12 (`npx expo prebuild --platform android --clean` / `npx expo run:android --device`) is parked. The owner installs Android Studio with SDK 35 and JDK 17, then runs those two commands themselves. | Controller (Task 13 instructions); task-12-brief.md |
| Ruling K — the 70 cents | Variable spend is € 642,70. The prototype’s rulers are whole euros and summed to 642, so the demo was over-constrained by 70 cents. Resolution: **Overig carries them** — prototype `BUDGETS` Overig `spent: 22.7` (renders “€ 23 van € 80”), the explain sheet reads “− Variabel uitgegeven € 642,70”, and the fixture moves 70 cents from the 25 Aug Boodschappen debit to the 27 Aug Kruidvat debit, so Boodschappen is 31200 and Overig 2270. `variable_spent` stays 64270 and `safe_to_spend` stays 41230. Today’s three rulers (Boodschappen, Uit eten, Vervoer) are untouched. | Controller (Task 14 review round 1); task-14-report.md |
| Ruling L — check verdict order | Phone spec §11.5 listed `fine` and `tight` as overlapping conditions. The rule is the **ladder `over` → `tight` → `fine`**, evaluated in that order: `over` if `safe_after < 0`, else `tight` if `category_after > 1 ∨ daily_after < 0.5 × daily_allowance`, else `fine`. Fine-first would make the `daily_after` clause unreachable. Example: € 250 with no category against € 412,30 → safe_after € 162,30, daily_after € 14,75 < 0,5 × € 37,48 → **“Krap.”** (it would read “Past.” fine-first). §11.5 and UI spec §5.12 corrected. | Controller (Task 14 review round 1); task-14-report.md |
| H applied — 2026-09-18 final fix wave | Ruling H's timestamps are now applied in code: `DEMO_NOW` (`src/lib/clock.ts`) is `2026-09-13T14:10:00+02:00`; `demoNow()`'s base instant (`src/data/demo/states.ts`) matches, payday stays `2026-09-27T09:00:00+02:00`; the base `lastSyncAt` (`src/data/demo/fixture.ts`) stays `2026-09-13T12:02:00.000Z`; the payday overlay `lastSyncAt` (`src/data/demo/states.ts`) is now `2026-09-27T07:00:00.000Z`. | Controller (final-review fix wave instructions), ruling H above |

**Defaults check (Step 1).** `grep -riE "payday|deepseek|nibud|drive" src/` and a search for a `config/` directory: no `config/` directory exists in the repo. The only matches are the demo fixture's `settings` row `{ key: 'payday', value: '24', ... }` (`src/data/demo/fixture.ts`), the `reference_budgets` table's Nibud *category* amounts (unrelated to the household-profile setting), and code comments/tests referencing "payday" as a domain concept (`src/engine/cycle.ts`, `src/i18n/compose.ts`). Nothing implements a DeepSeek preset, a Drive-folder-without-images default, or a Nibud single € 2.000–2.750 household default yet — those are Phase 1/3/4 work per the 2026-09-17 table. The owner answers are not contradicted by any code default.

## 2026-09-23 — Stage D1 final review: Phase-1 notes

- **Today shows setup when there is no payday and no transactions (needs Phase-1 detectors).** On a real empty
  database Today still renders its data layout; it switches to the setup state only on the `setup` demo state,
  because the setup banners are demo literals. Transactions and Inbox already fall back to their empty states
  from the data (no rows and no search), not only from `?state=empty`.
- **Native runs without foreign keys or a seed transaction.** `PRAGMA foreign_keys = ON` is set only on web
  (`src/data/db.web.ts`) and in tests (`testDb.ts`); on native drizzle's expo-sqlite session cannot prepare
  `BEGIN`, so `seedDemo` seeds unwrapped there (`src/data/demo/seed.ts`). Phase 1 turns foreign keys on for the
  native connection and gives real writes (import, sync, manual entry) an atomic path that works on the
  synchronous driver.

## 2026-09-23 — Stage D2 controller ruling (Task 4)

- **Phase 8 — proposal cut-set rule.** `src/engine/proposal.ts`'s `propose()` does not cut every discretionary
  budget whose median is below its limit — `Screen/PlanProposal`'s demo table leaves Koffie & snacks (€ 40 limit,
  € 38 median) and Overig unchanged, so "discretionary AND median < limit" is not the rule the prototype shows. A
  row is cut only when it is `discretionary` **and** carries a `proposedCents` key (`proposedCents ?? medianCents`
  decides the amount); rows without that key stay at their current limit regardless of median. Until Phase 8 builds
  the real proposal (variance analysis over the last 6 periods, per the prototype's copy on that screen), callers
  populate `proposedCents` themselves for the rows they want in the cut set. | task-4-brief.md ruling A; Phase 8

## 2026-09-23 — Stage D2 execution facts (Task 5: demo analytics, repositories, hooks)

- **Irreconcilable literal totals.** Several prototype screens show a headline total that does not equal
  the sum of the rows underneath it: Insights' "Variabel deze periode € 642 · + € 120" and the Compare
  table's totals row ("€ 642" / "€ 522" / "+ € 120") don't match summing `BUDGETS.spent` (€ 642,70) or
  `PREV` (€ 582); PlanHub's and PlanBudgets' "€ 1.120 per periode" doesn't match summing the demo budgets'
  `limitCents` (€ 1.020). Each is reproduced as the prototype's own literal cents figure (`variableHeadlineCents`/
  `variablePrevHeadlineCents` in `src/data/demo/analytics.ts`; `eur-1-120-per-periode(-24-aug-23-sep)` looked
  up by id in `usePlan.ts`/`useBudgets.ts`) rather than derived — same pattern as ruling K's groceries-rounding
  note. Phase 4/8 give these a real formula once one exists.
- **Plan hub badge counts.** `Screen/Plan`'s three chip badges ("12 vaste lasten", "2 inkomen", "2 afzenders")
  are literal prototype numbers, not `candidates.length` — the fixture's candidate data (`src/data/repos/candidates.ts`
  CANDIDATES, ported from `7-js.html`'s CANDIDATES) only carries the 5 rows the To-Confirm screen renders in
  detail. `buildPlanHub`'s `counts` is the literal `{ fixed: 12, income: 2, senders: 2 }`.
  `src/data/repos/candidates.ts` also documents that CANDIDATES uses its own amount/cadence per merchant,
  independent of `commitments` (e.g. Sportschool € 29,99 there vs € 29,00 as a confirmed commitment) — a
  prototype inconsistency, reproduced per-screen rather than reconciled.
- **PlanFixed's per-row status has no formula in the prototype JS** (the screen is static markup). Reverse
  engineered in `useFixed.ts`'s `commitmentStatus()`: a monthly commitment's own due day vs "today"'s
  day-of-month (13 Sep) reproduces all 10 visible rows exactly (`betaald`/`verwacht`); the one quarterly
  candidate shown (Gemeente) instead reports its detection count as "N periodes niet gezien". Recorded since
  no other source states this rule.
- **Which contract to flag "loopt binnenkort af".** Not the chronologically nearest `endDate` (Zorgverzekering's
  2026-12-31 is nearer than Eneco's 2027-03-01, but only Eneco carries the chip in the prototype) and not the
  soonest notice deadline either. The fixture's `alerts` table already carries a `contract_ending` alert naming
  Eneco (contractId 1) — used as the signal in `useContracts.ts`'s `contractIndexFromAlerts()` (shared with
  `usePlan.ts`'s hub row) instead of inventing a formula that doesn't reproduce the prototype.
- **`fixture.ts` needed no changes.** Every value task-5-brief.md's fixture instructions call for (`incomeSources`
  3 rows, `provisions` 4 conceptual rows incl. Vakantiegeld via `calendarEvents`, `goals` 2, `wishlist` 2,
  `liabilities` 1, `contracts` 5, `calendarEvents` with on/off months) was already present in the base fixture.
  `budgets.proposedCents` was deliberately kept out of the schema/fixture (no persisted column exists — Phase 8
  computes real proposals) and lives instead as a small literal map in `useProposal.ts`. `cycles`/`healthScores`
  were not expanded from 7/6 to 12 rows: nothing in this task's interfaces reads them — `demoAnalytics` carries
  its own literal 12-point series for `groceries12`/`fixedSeries`/the health cards' `series`, per
  `repos/analytics.ts`'s own "demo returns the module" comment — so an expanded table would be unused scaffolding.
- **Missing string ids.** No standalone lowercase `maandelijks`/`jaarlijks` dictionary id exists (only the
  capitalised Segmented-button forms, `maandelijks`→"Maandelijks", `jaarlijks`→"Jaarlijks"); `per-kwartaal-2`
  (lowercase) does exist as a one-off. `CandidateModel.cadenceLabel` and a few other lowercase, mid-sentence
  uses fall back to the capitalised id. Flagged rather than hand-edited into `i18n/`.

## 2026-09-23 — Stage D2 execution facts (Task 5, fix round 2)

- **The 14-vs-10 fixed-cost count.** `Screen/Plan`'s hub row keeps the prototype's own literal "14 posten"
  (`fixedMonthlyPosts(amount, i.commitments.length, lang)` in `usePlan.ts`, over ALL 14 active commitments),
  while `Screen/PlanFixed` shows only the prototype's own 10 rows (`3-scan-plan.html:113-131`). These are
  deliberately different counts over the same table, not a bug: the hub's "posten" literally means "active
  commitments" (14), the Fixed screen's own list is curated (10) — 4 active commitments (Disney+, Waterschap
  Aa en Maas, Inboedel- & aansprakelijkheidsverzekering, Brabant Water) contribute to totals other D1
  screens/tests already depend on (Today's € 1.830/€ 680/€ 1.150 figures) but were never in the prototype's
  own PlanFixed markup.
- **The `showInFixed` approach.** Rather than removing those 4 commitments (which D1 depends on) or inventing
  a formula that happens to exclude them, `commitments.showInFixed` (schema.ts) is an explicit, nullable-
  default-1 flag: 1 for the prototype's own 10 rows, 0 for the 4 that only ever appear in totals. `useFixed.ts`
  filters on it before grouping; every other total (`fixedMonthlyPosts`, Today's rulers, `fixedDueAndPaid`)
  reads the full active set, unfiltered. `commitments.sortOrder` is the same pattern for the Fixed screen's own
  row order within a category, which isn't category-id order either (task-5-fix1.md ruling R2).
- **"Gemeente" is the prototype's name, not "Gemeente Veghel".** Once confirmed, `Screen/PlanFixed`'s own row
  literally reads "Gemeente" (`3-scan-plan.html:117`), not the longer name the *detected candidate* carries
  before confirmation (`7-js.html` CANDIDATES / `src/data/demo/candidates.ts`: "Gemeente Veghel"). The
  confirmed `commitments` fixture row (id 4) uses "Gemeente"; the candidate and the raw bank transaction/
  merchant-rule text both keep "Gemeente Veghel" — the prototype's own CandidateEdit flow implies the owner
  renames/shortens a detected candidate on confirmation, and this is that one instance of it (task-5-fix2.md
  fix #1).

## 2026-09-23 — Stage D2 close-out: Arabic amount isolate (review I1, source fix for triage #13)

- **Rule.** In Arabic, every amount gets an LTR isolate (LRI…PDI). The amount regex is `(?:[−+]\s?)?€\s?[\d.,]+`: a sign may carry its space into the isolate ("+ € 6"), but a bare space before `€` stays outside it. The same regex is used in `prototype/parts/9-i18n.html` `t()` and `src/i18n/index.ts` `AMOUNT_RE`, whose first alternative still keeps an already-isolated run whole (M1).
- **Why.** The old `[−+]?\s?€…` also took the separator after the preceding word. In an RTL line, the isolate then drew that space on its far side, so the amount touched the word: "€ 480من", "€ 420Nibud".
- **Result.** The 27 Arabic references that contain a "word € amount" run were recaptured. The Nibud chip's `<bdi>` special case is removed.

## 2026-09-23 — Stage D3 close-out review: Check's category field opens the category sheet (review I-1)

- **Ruling (controller, prototype-first).** A phone has no HTML `<select>`, and the category sheet is the prototype's own component. So Check's "Categorie (optioneel)" field opens `sh-category` in a pick mode, and the prototype was changed to match the app. The earlier drafts drew something else: UI spec §5.12 a dropdown, and the D1 plan a Segmented-like picker inside Check.
- **Prototype.**
  - `5-sheets.html`: the field is now a `.input` button (value plus a chevron) that opens a new sheet state, `sh-category-pick`. That state lists "—" and the variable categories, with the current one checked. It has no "apply to earlier transactions" switch.
  - `7-js.html`: `pickCheckCat()` sets the field and returns to `sh-check`, with the amount input untouched. The scrim calls `dismissSheet()`, which returns to Check when the picker is open.
  - No new strings were needed.
  - The `sh-check` reference was recaptured (the field changed). `sh-category-pick` has its own en reference and a `routes.json` entry.
- **App.**
  - `SheetId 'category-pick'` renders `CategoryPick`, the pick mode of `CategoryPicker`.
  - Check opens it with its current key, and picking reopens Check with the key and the typed amount.
  - Dismissing it (scrim or back) also reopens Check with the typed amount; see review I-2.
- **Spec.** §5.12 describes the field and the pick mode.


## 2026-09-23 — Stage D3 exit: the shared not-found state gets a prototype screen (close-out leftover M7)

- **Why.** Four detail screens render one `NotFound` state (review M7, `src/components/NotFound.tsx`). Its strings were already in the prototype dictionaries, but the prototype had no frame for it, so nothing guarded it visually.
- **Prototype.** `4b-extra-screens.html` gains `#s-tx-detail-notfound` (`Screen/TransactionDetail-NotFound`): the back header, then one EmptyState (`tx` icon, "Deze transactie is niet gevonden.", `Naar transacties`) inside the usual `.scroll`. `7b-extra-js.html` lists it in the Transacties group. It is modelled like the other states (`transactions-empty`, `scan-failed`): a screen entry with en/nl/ar references. No new strings. The screen count goes from 61 to 62.
- **App.** `routes.json` maps `tx-detail-notfound` to `/transactions/demo-tx-missing` (done). TransactionDetail's not-found root carries `screen-tx-detail-notfound`; NotFound pads its body by `space.screen`, like `.scroll`. Receipt detail, receipt review and fixed-cost detail keep the same state with their own icon, sentence and target.
- **Spec.** §5.34 describes the variant.

## 2026-09-23 — Closeout A: real-mode gaps (#25, #57, #59, #41, #54, #10, #34)

- **Refunded rows (#10), prototype first.** The prototype had no refunded presentation, only UI spec §4 ("a
  'terugbetaald' chip, struck through"). Changes: `7-js.html` `txRow()` takes `t.refunded` (class `refunded` plus
  a plain `chip sm` "terugbetaald"); `1-head.html` strikes through `.row.refunded .name` and `.t-amount`;
  `6-ds.html` adds a refunded specimen (Zalando € 39,95, 2 sep). The new string `terugbetaald` has EN "refunded"
  and AR "مُسترد". No demo row is refunded, so no reference changed.
- **Storage.** Migration `0003`: `transactions.refunded_at` (text, nullable, ISO date); `refunded = refunded_at IS NOT
  NULL`. Phase 6c's refund matching sets it. Until then only a manual write sets it.

## 2026-09-23 — Closeout B: Settings on real data (hub, Banken, Bonnen, AI, Back-up)

- **Not-configured presentation.** Outside demo, Settings reads a single snapshot (`src/hooks/useSettingsData.ts`):
  - Phase 1's settings keys (`ai.<task>` and `ai.default`, `backup.*`) and D3/Phase 6a's `notifications.quiet`;
  - `bank_sessions`;
  - accounts without an `external_id`, shown as the CAMT row;
  - photo receipts this period.

  Anything unset uses the prototype's own not-configured value, "Nog niets" (Screen/Plan-Empty), as a row value or as
  a meta row inside an empty card. No new screen state was needed.
- **Prototype strings.** Added through the prototype first, with EN and AR:
  - "niet ingelogd", "bestellingen van goedgekeurde afzenders", "Kies eerst een map", "verlopen", "1 koppeling",
    "1 rekening", "scan met de camera · 1 bon deze periode";
  - rules for counted connections and accounts, photo receipts, "Lidl ✓/–, …", "<language>, <theme>",
    "stil HH:MM–HH:MM", "laatste: <day> <time>", and the restore body for any day. These rules sit in
    `9-i18n.html` / `8-ar.html` ahead of the global "bonnen"/"vandaag" fragments.
- **Integrations stay in their phases.** Store logins (Phase 7/9), mailboxes (6c), the AI key in SecureStore and the
  backup run and restore (Phase 1), and real bank detail (Phase 5) are not built. Real mode says so rather than
  showing demo values: "niet ingelogd", "Nog niets", "Kies eerst een map". It never toasts a backup or restore it did
  not make.

## 2026-09-23 — Closeout C: no demo value outside demo (S0–S20)

- **Unpersisted actions say so.** Every action with no writer yet goes through `useActionToast`: demo shows the
  prototype's toast, real mode shows "Nog niet beschikbaar". Sheets, screens and Settings never claim a result they
  did not store. Backup's "Nu back-uppen" and "Herstellen" with a folder chosen do the same until Phase 1 Task 10.
- **Demo overlays are demo-only.** `?state=` (payday, setup, processing, …) applies only when demo is on
  (`sessionPatch`); a URL that carries `demo=1` keeps its state, which is what the visual gate uses.
- **Screens with no real source.** Server and Telegram (server variant only) show the shared NotFound state with
  "Nog niet beschikbaar". WeeklyReview shows NotFound "Nog niets" (Phase 6b computes it). Chat outside demo is always
  Chat-Empty. Import plays its demo run only in demo; the CAMT import is Phase 1's.
- **Insights.** The AI narrations, the basket line and intro, and the bananas merge note are demo-only; an empty leaks,
  health or basket section reads "Nog niets". The leaks intro and the category median legend are composed over the
  real figures through new prototype rules.
- **Notification preview cards stay in both modes.** The "Zo zien ze eruit" cards ("Sneakers € 80", "Huur € 1.150",
  the energy contract) are the prototype's style specimens of what each kind looks like, not the owner's data, so they
  are not "demo values". Recorded because it reads like an exception to "no demo value outside demo".
- **Notification settings keys.** Split keys, not one JSON: `notifications.kinds` (daily, fixed, payday, wishes,
  contracts, bank), `notifications.quiet` (`{from, to}`) and `notifications.mutedUntil` (ISO), with `muteFor24h` in
  `src/data/repos/settings.ts`. Phase 6a's plan was amended to read these and reuse `muteFor24h`.
- **Edit sheets open blank.** Outside demo the contract, goal, income, item, liability and provision sheets, the
  category picker and Check start empty and hide their demo-only lines. LinkReceipt uses the transaction's own date,
  WishDecide titles the pressed wish without a verdict, and a fixed cost's Bewerken edits that commitment.
  In demo, clearing Check's amount now hides the verdict instead of showing a € 0 one (it used to), a harmless change
  the gate cannot see.
- **AI provider.** ProviderPicker saves provider, base URL and model to `ai.<task>` (Phase 1's `TaskConfig`); the key
  is not stored (Phase 1: expo-secure-store under `llm.key.<providerId>`), and the sheet says so. Switching provider
  clears the model (providers.json holds name patterns, not model ids), "Anders" asks for a Basis-URL, and a missing
  model or base URL shows the UI spec's inline `over` line (§5.27) and writes nothing. AiTest outside demo is the
  not-configured state.
- **Today's receipts chip** opens the newest receipt still to confirm; in demo that is the Lidl € 34,18 review, as in
  the prototype.

## 2026-09-27 — Phase 1: import, categorisation, backup

- **Provider base URLs.** `config/providers.json` keeps DeepSeek `https://api.deepseek.com/v1`, Gemini
  `https://generativelanguage.googleapis.com/v1beta/openai/` and OpenAI `https://api.openai.com/v1`, as published in each
  vendor's OpenAI-compatibility docs. The build container could not confirm them live: its egress policy refuses
  api.deepseek.com and api.openai.com, and Gemini's models endpoint answers 404 without a key. The first real check is
  Settings → AI on the phone, whose model list calls `GET {baseUrl}/models` with the owner's key.
- **Backup format.** `kompas-backup-yyyyMMdd-HHmm.enc` in the folder the owner picks: `KMP1` | salt 16 | nonce 12 |
  AES-256-GCM over an archive (4-byte LE manifest length, JSON manifest, the database bytes, `receipts/*` when "Bonnen
  meenemen" is on). Key: scrypt N=2^15, r=8, p=1. The newest 14 are kept. The database is taken with SQLite's serialize
  and restored into the open connection with the online backup API, then the app reloads. API keys are never in a
  backup; a restore keeps this phone's own folder and passphrase settings. The passphrase sheet is new (kompas-ui-spec.md
  §12 #16, pending owner review).
- **Phase exit, 27 Sep 2026 — build side done, phone acceptance pending.** In the container: jest 1111/1111, typecheck
  and drift clean; visual 266 of 269 locally on Linux Chromium (the three misses are the Log screen's monospace wrap,
  a Linux-vs-Windows rasterising difference, and the new Passphrase sheet, whose Windows reference comes from the
  Capture references workflow). Not measured here, because the container has no phone and its egress policy refuses
  the LLM vendors — to be filled in on the owner's phone:
  - 18 months of CAMT imported: counts on the import screen — _pending_.
  - Re-importing the same files inserts 0 — _pending_ (covered by `import.test.ts` "re-import inserts 0").
  - Share categorised without `?` (`needs_review = 0 AND category_id IS NOT NULL` over all rows), target ≥ 90 % —
    _pending_.
  - "Ook toepassen" on one Albert Heijn row updates earlier `rule`/`llm` rows and leaves `manual` ones — _pending_
    (covered by the rules repo tests).
  - Backup → uninstall → reinstall → restore, AI key reported missing — _pending_.
  - Eval accuracy (`tools/llm-eval.ts`, 50 transactions) — _pending_; verified only against a local mock server.

## 2026-09-27 — Phase 2: recurring detection and plan inputs

- **Confirm queue.** Detected fixed costs and incomes are unconfirmed rows of `commitments` / `income_sources`
  (new columns `merchant_key`, `last_seen`, migration 0005); a dismissed merchant is remembered as settings
  `recurring.dismissed.<kind>:<merchantKey>`. Detection runs after every import over all transactions (own
  transfers excluded); a merchant rule names and categorises the candidate. Thresholds are phone spec §10.3's:
  ≥ 3 occurrences, 26–34 / 84–98 / 350–380-day gaps (or monthly with one skipped month), amounts within 15 %
  for ≥ 80 % (or the last three: a step change); confidence ≥ 0.8 is "hoge zekerheid".
- **Payday and Buffer.** Confirming the detected main income (or switching "Dit is mijn hoofdinkomen" on in the
  Income sheet) sets `settings.payday` and creates the Buffer goal: 1 × the confirmed monthly fixed costs
  (3 × after six closed cycles, Phase 3), 10 % of the main income per month. A Buffer made before any fixed cost
  was confirmed takes its target when one is.
- **Calendar and potjes.** With a payday, the Dutch calendar is seeded once (10 events) and six provisions are
  created from its cost events with typical defaults: eigen risico € 385, gemeentelijke belastingen € 380,
  waterschapsbelasting € 212, APK & onderhoud € 400, vakantie € 1.200, Sinterklaas & kerst € 300 (÷ 12 per
  month set aside, ≈ € 240 in total). The owner edits or removes them in Potjes & kalender.
- **Not yet in the UI.** Budget limits have no editor in the prototype, so they are not editable outside demo
  (the write exists); proposals are applied in Phase 3.
- **Phase exit, 27 Sep 2026 — build side done, phone acceptance pending.** In the container: jest 1164/1164,
  typecheck and drift clean, visual 267/269 on Linux (the Log screen's known monospace wrap). On the owner's
  phone, still to do: import the real months, confirm the detected salary, rent, energy, insurance, phone and
  subscriptions in under 10 minutes, see the queue empty and a re-import add no candidates, and correct any
  detected cadence — _pending_.

## 2026-09-27 — Phase 3: budget engine on real data

- **Cycle.** Payday to the day before the next payday; a salary credited up to three days early (weekend,
  holiday) starts the cycle on that day and ends the previous one the day before (§11.1). Payday 29–31 clamps
  to the month's last day. No payday: the calendar month. Days left count today (the demo's "11 dagen" on
  day 21 of 31).
- **Safe to spend (§11.2).** Expected income − confirmed fixed costs due in this cycle (quarterly and yearly
  costs only in the cycle that holds their due date) − potjes − savings target − variable spend (variable
  categories not linked to a fixed cost, plus cash). Imported rows are linked to their confirmed fixed cost or
  income by merchant key, so "paid" and "received" are real. Per day = safe ÷ days left, floored to euros for
  the hero line; never negative.
- **Pace band.** A category is `krap` when its spent share runs more than 5 points ahead of the elapsed share
  of the cycle — the prototype's rule, kept over the plan's 10 points.
- **Rollover.** On app start and when the app returns to the foreground: link fixed costs and incomes, seed
  the Nibud references, close every past cycle with a stored summary (planned vs actual per category, income
  variance, fixed paid, savings moved), write each budget's six-cycle median, and keep one row for the
  current cycle.
- **Nibud (F17).** `config/nibud.json` holds only the prototype's four single-household amounts (Boodschappen
  € 420, Uit eten € 60, Vervoer € 110, Kleding € 70); everything else is empty until entered from the current
  Nibud Budgethandboek (nibud.nl was not reachable from the build container). An empty value shows "—", never
  a guess. Household type defaults to single; the profile sheet (decision #7) waits until the other amounts
  exist.
- **Leaks (F18, §11.10).** A merchant is a leak at ≥ 6 times with a median ≤ € 15, or ≥ 3 times in bezorgd,
  koffie or uiteten; snacks, drinks, alcohol and ready meals on receipts form one leak; top 5 by total. The
  mid-cycle leak alert waits for Phase 6a's alert copy and rules.
- **Phase exit, 27 Sep 2026 — build side done, phone acceptance pending.** The hand check is
  `docs/superpowers/phase-3-acceptance.md` (Diagnose → Kopieer periodecijfers).

## 2026-09-27 — Phase 4: receipts, items, liabilities, automatic backup

- **Scan (F12, §9).** Photo(s) → vision JSON (`receiptVision@v1`, §27.3 verbatim) → the validation ladder
  (sum within 5 cents; one line off → that line to review; else one re-read with the hint; else review) →
  one receipt row → item classification → matching to the bank debit (±3 days, ±1 cent, merchant by name
  or two edits; one match 1.0, several the nearest 0.6). Only reading can fail a scan; a missing debit is
  matched again after the next import. Scanning runs on Android; the web build is the demo.
- **Items (F35, §26.2).** Names are normalised (lowercase, accents, HV/VV/MV/BIO/VRS, sizes and counts
  dropped), aliases answer without the LLM, misses go ≤ 100 per store to `itemProducts@v1` (§27.4
  verbatim) with the known products; a near-duplicate product merges only within one subcategory and for
  names of five letters or more ("ui" is not "ei"). An owner's correction is a manual alias that wins over
  any later LLM answer and is re-applied to every item with the same name.
- **Insights on real data.** The engine reads the last 13 payday cycles; cycles before the first data are
  not history (no zero medians or false "stijgend" on a new install); the tree always sums to the bank
  total, with "zonder bon" as the remainder. The demo keeps its reference-backed figures.
- **Liabilities (§24.3).** Debits in "openstaand" (Klarna, Riverty, AfterPay, in3, ICS) are instalments: the
  first creates the provider's liability and asks for its balance; each lowers it once. A purchase counts as
  spend on the day it is bought and raises the balance, so instalments are never spend again.
- **Automatic backup.** After an import, at most once a day, when a folder and a remembered passphrase exist;
  14 kept; a failure is logged and never fails the import.
- **Phase 4 eval — not run yet.** It needs the owner's provider key and the ten real receipt photos
  (`tests/fixtures/receipts/NN-*/image.jpg` + `expected.json`). Run
  `npx tsx tools/llm-eval.ts --task receipt --provider <id> --key <key> --model <vision model>` and
  `--task items`, and paste the summaries here. Fewer than 8 of 10 totals → add contrast preprocessing or
  send the 2000 px variant before accepting the phase.

## 2026-09-27 — Phase 5: Enable Banking sync and multi-bank

- **Connections.** `bank_connections` replaces the never-written `bank_sessions`; an account belongs to at
  most one connection (`accounts.connection_id`); a CAMT account joins its bank connection by IBAN. The
  spec's `account_kind` is `accounts.role` (current/savings/card/credit/other); balances stay on the account.
- **Crypto without native modules.** The RSA key is AES-256-GCM encrypted in documents/secrets with a
  keystore key (@noble, like backups); RS256 JWTs are signed in pure JS (BigInt RSA with CRT), byte-identical
  to Node's crypto in the tests. One JWT is reused for its hour.
- **JWT claims — not yet verified against the docs.** enablebanking.com was blocked from the build
  environment. The claims used: header `{typ: JWT, alg: RS256, kid: <application id>}`, payload
  `{iss: "enablebanking.com", aud: "api.enablebanking.com", iat, exp: iat + 3600}`. Saving the application
  in the app calls `GET /application` first, so a wrong claim shows at once as "Sleutel niet geaccepteerd".
  The API fixtures are written from the documented schemas (`"_source": "docs"`);
  `tools/eb-record.ts` re-records them, scrubbed.
- **Duplicates with CAMT.** Enable Banking rows use the CAMT dedupe hash on its fallback key (IBAN, date,
  amount, counterparty IBAN or description) until the first real sync shows whether ABN AMRO's
  `entry_reference` equals the CAMT `AcctSvcrRef`; `entry_reference` is stored in `external_ref` either way.
  To check after the first sync: `select count(*) from transactions group by dedupe_hash having count(*) > 1`.
- **Daily cap.** One access per account per sync (transactions pages + balance), at most 4 a day and one
  every 3 hours unless pulled by hand; a 429 marks the account throttled, a 401 marks the connection expired.
- **Consent and callback.** The consent opens in the browser; `kompas://bank/callback` lands on
  `app/bank/callback.tsx`, which completes the connection (state checked, session stored in the keystore)
  and starts a sync. If Android hands the redirect to the browser instead of the app on a cold start, an
  intent filter is needed — to check on the device.
- **Sync.** On open (after the taxonomy seed), on return to the foreground and on pull-to-refresh:
  rollover → banks → post-processing → alerts (`bank_session_expiring` at 14/3 days and expired,
  `stale_data` after 3 days) → backup; `sync_runs` gets a `sync` row and one `bank:<iban>` row per account.
- **Statements.** Settings → Import reads CAMT.053 and ABN AMRO MT940, recognised by content.
- **Buffer and the savings account (closes decision #2's Phase 5 part).** The first savings account a bank
  connection brings becomes the Buffer's balance source when the Buffer has none (a source it already has is
  kept). The Buffer then shows the balance that account last reported; the manual balance stays the fallback
  until a balance arrives, and other goals keep their own figure even when they share the account.
- **Callback on Android.** `app.json` registers the `kompas` scheme, so the build carries the intent filter for
  `kompas://bank/callback`; whether the browser hands the redirect back on a cold start is still a device check.
- **Phase exit, 27 Sep 2026 — build side done, phone acceptance pending** (needs the owner's Enable
  Banking application and a network that reaches enablebanking.com).

## 2026-09-27 — Follow-ups after Phase 5 (owner request: close every open item code can close)

- **Deferred review items, closed.** Restore writes only plain `receipts/<file>` names; an AI or model-list reply
  that is a 200 without JSON (a captive portal) is "network"; categorising failing after an import's rows are in
  reports the import done with its counts; a renamed backup's restore dialog names the decoded file in every
  language; detection adopts a fixed cost entered by hand with the same name instead of proposing it again; two
  confirmed fixed costs at one merchant each take the debits nearest their amount; a receipt line's normalised
  quantity is pack size × line count; Insights → Boodschappen loads its input once; a bank sync attempt that
  never reached the bank does not count toward the daily cap; starting a second bank's consent keeps the first
  one completable (open consents expire after a day).
- **Compare stays on transactions (ruling).** Compare reads earlier cycles from the transactions, not from each
  closed cycle's stored summary: a summary is a snapshot taken at close, so the owner's later category
  corrections, and history imported from before the first rollover, would be missing from it. Phone spec
  F35/§26 names no source.
- **Owner-requested UI (kompas-ui-spec.md §12 item 17).** Prototype first, then code: the candidate's category
  is picked among the fixed-cost categories and comes back with the edits; a yearly income has a month; a
  potje's Soort is stored (`provisions.kind`, migration 0010); Budgetten has the Nibud profile line and sheet
  (decision #7: `householdType` and `nibud.incomeBand`; saving seeds that household's reference rows) and a
  limit editor; the receipt review's store title opens a store sheet; "voor op schema" has EN/AR.
- **Leaks on real data.** Insights → Lekken outside demo showed nothing: `getLeaks` returned the empty demo slice
  and the Phase 3 leak engine was never called on real rows. It now computes this cycle's leaks (§11.10) with
  each one's last six cycles. The mid-cycle alert `leak_summary` (phone spec §12.2: from mid-cycle, top leak
  over € 75, once a cycle, inbox only) uses the same computation and the prototype inbox's wording.
- **Still open.** Nibud amounts for couple/family and the other income bands need the Budgethandboek
  (nibud.nl is not reachable from the build container; empty stays "—"). Inbox copy for the other real alert
  kinds (Phase 5's `bank_session_expiring`, `stale_data`) arrives with Phase 6a's alert copy; until then they
  show their kind. The Figma frames for the new sheets need the owner's Figma session.

## 2026-09-27 — Phase 6a: alerts, local notifications, inbox, contracts

- **One pass per sync.** `evaluateAlerts(db, now)` keeps Phase 5's signature: it builds an `AlertContext`
  from the repos and the Phase 3 engine, runs the pure rules (one per §12.2 kind, each unit-tested) and stores
  new drafts. A dedupe key ever stored (open or acknowledged) never fires again.
- **Fixed costs in alerts** use the next occurrence on or after today; paid = a linked debit within 7 days of
  an occurrence; missing = the last occurrence 4–31 days ago without one (the payday rent debited the day
  before stays paid, ruling C).
- **Notifications.** A pure planner (quiet hours shift to their end, 24 h mute, per-group switches, rolling kinds
  7 days ahead, at most 56, critical first) and an idempotent scheduler: cancel every Kompas notification,
  schedule the plan, store each id on its alert row. It runs after every sync and after a settings change, and
  only outside demo (the demo's alerts never reach the phone). Android channels kompas-info / -warn / -critical.
- **Inbox.** Real alerts read through `alertCopy` in the app language; a scheduled alert shows from its time on.
  A press marks it read and opens its screen; a long press mutes for 24 hours (§5.22).
- **Contracts (F24).** Stored and edited in Sheet/ContractEdit (typed end date, notice days, linked fixed cost,
  remove); reminders 14 days before the notice deadline and on it; health insurance without an end date runs
  to 31 Dec with the 12 Nov – 31 Dec switch window. An edit drops the contract's unshown reminders and
  re-evaluates. The contracts group stays off by default (prototype), so its reminders reach the inbox but
  not the lock screen until it is switched on in Meldingen.
- **Diagnostics** shows the notification permission, how many are scheduled and the next five (real data only).
- **Phase exit, 27 Sep 2026 — build side done, phone checks pending**: permission prompt, a notification firing
  with the app closed, tap → screen, idempotence on the device, quiet hours and mute, a contract's two entries.

## 2026-09-27 — Phase 6b: behavioural loop

- **Check** (§11.5) was already on real data from D1; `newCommitmentRisk` is not a separate input — safe-to-spend
  already subtracts every remaining fixed cost, so a purchase that leaves one unfunded reads "Niet nu".
- **Share target** (Android): text shared from a shop or browser opens the check with its euro amount and title
  (expo-sharing, SEND text/plain; iOS with Phase 10). The title carries into "Zet op wensenlijst".
- **Wishlist** (§15.5): 7 days' cooling-off, at least 14 from € 250 (`wishlist.cooloff_days` shortens the 7);
  "Nog 7 dagen" extends from the later of the decide day and today. A wish marked Gekocht counts as a pending
  purchase until its debit arrives; a new debit within 2 % sharing a word with the wish closes it at sync.
  `wish_decide` is keyed by its decide day, and a decision drops the reminder that has not fired. Its notification has no name and no
  price (Clarity C7, C-58): a locked phone shows it to anyone.
- **Cash** (§15.14): counts in its category's budget and in variable spend; in a cycle with cash logs, ATM
  withdrawals (category contant) leave variable spend so the cash is not counted twice.
- **Pay-yourself-first** (§15.2): after the salary is booked Today shows "Salaris ontvangen. Zet € X apart voor
  Buffer." until the amount reaches an own savings account (at most 3 days, then `savings_not_moved`); "Open ABN
  AMRO" opens the app or its Play Store page (decision #11); "Gedaan" hides it for the cycle.
- **Weekly review** (§15.6): due on Sunday (Amsterdam day) until "Klaar" for that ISO week; the week's variable
  spend (with cash) against the budgets' weekly share, top merchants, fixed costs in the next 7 days, and the
  open housekeeping. "Klaar" keeps the note on the cycle and closes the reminder. The narration waits for Phase 8.
- **Phase exit, 27 Sep 2026 — build side done, phone checks pending**: share from a browser, a wish reminder at
  18:00 with the app closed, Sunday 18:00 review, the payday banner and the bank app, cash on Today.

## 2026-09-27 — First run and Taal & thema redesigned (owner review on the phone)

- **First run** is a setup checklist on the sky (§5.1): welcome, CompassRing counting steps done, one card with
  import (next, with the one button), payday, backup and bank (optional); no empty hero or budgets.
- **Taal & thema**: languages written in themselves with a tick, themes as previews, and — owner, 27 Sep — the
  digits choice belongs to Arabic: shown only in Arabic, and real. With Arabic‑Indic digits every number shown turns
  ٠–٩ (converted where all text is drawn, `Txt`); typed input accepts both. Western stays the default, so amounts and
  dates keep the Dutch notation otherwise. Chart axis labels drawn in SVG are not converted yet.
- **Every screen change is checked in NL/EN/AR × light/dark** (owner, 27 Sep) — prototype and app.

## 2026-09-27 — Phase 6c: mail purchases and Klarna

- **Mailboxes** (decisions #13, #14): Gmail and Microsoft 365, read-only, PKCE without a client secret. The
  Google OAuth client id and the Entra app registration go in `config/mail.json`; until the owner creates them
  Settings → E-mail says connecting is not set up yet. Tokens stay in SecureStore on this phone.
- **Senders**: 20 Dutch shops, BNPL providers and billers are read from the start; discovery reads headers only
  and proposes the rest in Plan → Te bevestigen → E-mail. Toevoegen reads that sender's last 90 days at once.
- **Pipeline**: rules classify the obvious mails; an unclear one costs one model call on its first 600 redacted
  characters; extraction gets the stripped text (quoted replies and unsubscribe footers dropped), with addresses,
  phone numbers, IBANs and BSN-valid numbers masked and only the sender's domain. PDF attachments are not read
  (no PDF text layer in the app). Bodies are never stored; `purchases.raw_json` holds the extracted fields.
- **A pending purchase** is a manual row without a category until its bank debit arrives (±5 days, ±1 cent, the
  shop's name or a payment service such as Mollie or Adyen, whose row then takes the shop's name). It counts in
  safe-to-spend from the day it is announced, once. After 30 days without a bank row it asks: gift card or cash
  (it stays counted, in its category) or dismiss.
- **Refunds** strike the purchase through, and its bank row when the two are linked by then. A debit that arrives after a
  full refund is not linked and not struck: it counts as an ordinary payment, evened out by the bank's own credit, and the
  refunded order itself counts nothing. A partial refund of a purchase not yet on the bank lowers what it counts, until its debit
  comes and it has its full total back (24 Dec 2026, "which row a receipt or refund lands on"). **Invoices** more than 2 % off a fixed cost update it and say
  so in the inbox.
- **Klarna, Riverty, in3**: a purchase paid with one counts as spend when bought and raises that provider's balance
  with the mail's instalment table (else pay in 3 at 0/30/60 days, pay later at +30); the bank instalments lower
  it and never count as spend. The next instalment and its reminder come from that table. Assigning a shop to a
  bank-only "(aankoop onbekend)" row needs a prototype sheet first (open).
- **Sync**: the mail step runs every 2 h (a pull-to-refresh forces it), before post-processing; each mailbox
  run is in Diagnostics. An expired token marks the mailbox Verlopen and raises "E-mailkoppeling verlopen".
- **Backups** leave out the seen messages and the mailboxes (§25.6); purchases and senders travel. A restored
  phone reconnects its mailbox.
- **Recorded fixtures**: the provider and LLM fixtures are hand-made from the documented response shapes and
  typical Dutch mails (no mailbox or AI key reachable from the build environment); re-record on the owner's data.
- **Phase exit, 27 Sep 2026 — build side done, owner steps pending**: create the Google/Entra app registrations,
  connect a mailbox, confirm three senders, check a Mollie row merging, a Klarna order, and disconnect.

## 2026-09-27 — Phase 7: Lidl Plus and Albert Heijn receipts

- **Sources** (decision #14): Lidl Plus and Albert Heijn only; Jumbo stays Phase 9; Plus and Aldi stay on the photo
  path. Every source has one shape (`ReceiptSource`), so their receipts get items, kinds and the bank match like a
  scanned one — and never change spend (§9.5).
- **Where the calls come from** (`docs/stores.md`): Lidl from Andre0512/lidl-plus and ilidl 0.2.0, AH from
  python-appie 0.2.2 (both MIT), read on 27 Sep 2026. AH's client id is `appie-ios` without PKCE (the current
  app), not the older gist's `appie`. Lidl's receipt detail is the till print as HTML; its article spans become items.
- **Login** runs in an incognito WebView inside Kompas; the store's app redirect ends it. The refresh token lives
  in SecureStore, the access token in memory; a 401 refreshes once and retries once, a second means log in again.
  Leaving the login screen cancels it.
- **Sync**: every logged-in store at most every 6 h (pull-to-refresh forces it), from 3 days before its last
  success (90 days the first time); each store receipt is stored once. Three failures in a row, or a refused login,
  raise one "haalt geen bonnen op" alert per streak; the photo path keeps working. Lidl's app version is the setting
  `lidl.appVersion` (default 16.45.5) so it can be raised without a new build.
- **Settings → Bonnen** keeps the prototype's order; a logged-in store shows its last sync and this period's
  receipts, a failing one the "fout" chip; e-mail shows this period's orders when a mailbox is connected.
- **Matching**: a store's aliases ("ah", "ah to go") name its bank rows as whole words.
- **Assumptions to check on the first real receipts**: the NL Lidl print uses the same markup as the recorded
  UK one (bold label + negative amount for a discount); an AH bonus arrives as a product with a negative amount.
- **Phase exit, 27 Sep 2026 — build side done, owner steps pending**: log in to Lidl Plus and AH on the phone,
  check a receipt with items linking to its debit, break Lidl on purpose (`lidl.appVersion` 0.0.0) for the
  alert, and record real fixtures (`docs/stores.md`).

## 2026-09-27 — Phase 9: Jumbo, basket comparison, background sync

- **Jumbo login is e-mail and password, not a login page.** Its app API (python-jumbo-api 0.9.0, jumbo-wrapper 2.1.0,
  both MIT) takes the credentials in one POST and answers with an `x-jumbo-token` header. The login screen's
  existing Jumbo frame becomes a real form outside demo; the password goes to Jumbo once and is never stored, only
  the token (SecureStore `jumbo.token`). No refresh token: a refused token means logging in again. Completed
  orders only. Fixtures are made up in the documented shapes until the owner records real ones (docs/stores.md).
- **Basket comparison on real data.** Staples = the 30 most-bought products of the last 12 months; each store is
  priced at its latest unit price and the product's typical quantity; stores under 60 % coverage are left out. A
  photographed receipt counts for its chain. The demo keeps its constants, so the references are unchanged.
- **expo-background-task instead of expo-background-fetch.** The spec (§17) names expo-background-fetch, which Expo
  deprecated for expo-background-task. Off by default (Diagnose → Achtergrond bijwerken), at most every 3 h, a
  minimum the OS may stretch; it only runs the normal sync with its own throttles, and nothing the app shows relies
  on it. The battery-optimisation shortcut (phone spec line 208) is left out: it needs expo-intent-launcher and
  only matters if the owner finds the runs too rare.
- **Deferred items (Phase 9 Task 6), closed.** Camera colour token: `camera` in theme/tokens.ts, used by
  ScanCamera (done in D1). Negative-hero token and the per-day rule: Stage 0 commit 8773e61; `heroPerDayEuros` no
  longer exists. Rolling log file: `src/lib/logStore.ts` (Phase 1 Task 11). Call counter: Diagnose shows "AI-aanroepen
  deze maand" from `llm_calls` (Phase 1), which counts chat and explain calls too. The demo's bol.com pending
  purchase stays a manual transaction row on purpose (moving it to `purchases` would change the demo figures the
  references show); real purchases use `purchases` since Phase 6c.
- **Performance (Phase 9 Task 5).** Two indexes added (account + booking date, receipt item product); a seeded test
  holds the hot queries under 20 ms on 5 000 rows. Transactions draws 100 rows at a time instead of keyset paging,
  so search and the review count still see every row. The visible sync-duration line is not added (sync_runs keeps
  start and finish per run).
- **The six items left after Phase 9, closed (owner request 27 Sep).**
  - Jumbo reads orders in pages of 20 back to the last sync, at most 10 pages (4fb7d58).
  - Diagnose shows the AI calls per task this month (categorise, receipts, item kinds, explain, chat, e-mail) and
    the last sync's duration; a sync over 5 s logs a warning (c71efe1).
  - After a sync, the latest "periode gesloten" inbox message gets the first sentence of the closed period's
    narration in the app's language, kept as flat `narration_<lang>` payload keys (an alert payload holds plain
    values only). The totals stay the body until then, or without a model; the sync never waits for it (c0d671d).
  - Android gets the battery-optimisation shortcut under "Achtergrond bijwerken", shown only when that is on: it
    opens the system list (IGNORE_BATTERY_OPTIMIZATION_SETTINGS), which needs no permission, rather than the direct
    "allow" dialog, which needs REQUEST_IGNORE_BATTERY_OPTIMIZATIONS and Play review (expo-intent-launcher ~57.0.1).
  - The basket text names the real staple count, singular and plural, in all three languages (bbf6f06).

## 2026-09-27 — Task 4b: two AI choices; Jev for classification app-wide; pay-later detection fixed

- **Two choices on screen.** Settings → AI shows "Snel sorteren (TypeSafe Jev)" and "Slimme assistent (jouw
  AI-model)" only; ProviderPicker edits `ai.default`. Earlier `ai.<task>` entries stay as hidden overrides and still
  win for model tasks. `src/integrations/ai/route.ts` decides per task: `engineFor` → `jev` for the classification
  tasks (`JEV_TASKS`) when a TypeSafe key is stored and not refused, else `model` when one is set up and the task has
  a model prompt (categorise, itemKinds, mailClassify), else `rules` (nothing is sent).
- **Vision.** `receiptVision` falls back to `ai.default` when that model reads images (its id matches the provider's
  recommended vision patterns in config/providers.json). Otherwise the screen offers the provider's recommended
  vision model from its model list (kept at save time as `ai.models.<provider>`, else one GET /models) as a one-tap
  `ai.receiptVision`.
- **Category on Jev.** One Choice per merchant over the taxonomy for its money direction (debits: spending, fixed
  costs, `openstaand`, savings, transfer; credits: income kinds, refund, transfer, correction), with the display
  name as the only state. Bands: ≥ 0.80 applied; 0.50–0.80 applied with the "?" review flag; below 0.50 the model
  prompt when one is set up, else left for the owner. The SEPA Incasso post-rule (−0.2 on a variable category)
  applies to Jev answers too. Jev does not name merchants: the rule keeps the normaliser's display name; the model
  names only the merchants it decides.
- **Pay-later fix (Jev audit).** Per new debit merchant a Noul ("a buy-now-pay-later or consumer-credit provider
  being repaid in instalments?") and a provider Choice, over the display name, two PII-stripped descriptions and
  the latest six dates and amounts. ≥ 0.80: `openstaand`, named for the provider (Klarna, Riverty, in3, AfterPay,
  Billink; credit cards and other credit keep the merchant's name), so `updateLiabilitiesFromInstalments` sees
  `iban:` and `name:` variants alike. 0.50–0.80: `openstaand` with review, and bank-side detection skips an `llm`
  rule below 0.80 until the owner picks Openstaand (CategoryPicker), which then records the merchant's debits and
  asks for the balance. The balance is never written by AI. Without a TypeSafe key the model prompt does the same
  (categorise@v2, review fix): it offers "Buy-now-pay-later" (`openstaand`) and routes Klarna, Riverty, in3,
  AfterPay, Billink and ICS there instead of "Loan repayment"; its answers below 0.80 wait for confirmation too.
- **Receipt lines on Jev.** One Choice per distinct line name over the 17 grocery subcategories, one request per
  receipt (store and printed names only); `itemKind` follows with `itemKindOf`, `kind_source` is `jev`. Same bands
  and model fallback. Product mapping is unchanged (review fix): an alias hit skips both; otherwise, when a model
  is set up, one model request still names every line's product, keeping Jev's subcategory and review flag where
  Jev decided (≥ 0.50) and deciding the rest itself. Without a model, Jev lines have no product until one is set up.
- **Logging.** `systemOne` takes `opts.task`; Jev calls are logged as `categorise` (`categorise.jev@v1`,
  `paylater.jev@v1`; v2 since 28 Sep, when `iban:` payees without a legal form went out as "(name withheld)") and `itemKinds` (`itemKinds.jev@v1`). A 401 marks the key refused (as the mail step does), so
  the next run uses the model.
- **Privacy copy (review fix).** The paragraph under Settings → AI names what goes to TypeSafe and what to the
  model; README "What leaves the phone" lists TypeSafe as its own host.
- **Jest ignores agent worktrees** (`<rootDir>/.claude/` in testPathIgnorePatterns and modulePathIgnorePatterns), so a
  plain `npx jest` runs while other worktrees exist.

## 2026-09-27 — Side navigation and the mail check (TypeSafe Jev)

Spec `docs/superpowers/specs/2026-09-27-nav-drawer-and-mail-triage-design.md`; plan of the same name.

- **Drawer.** The menu button on the four tab roots opens Sheet/Menu. Its rows come from one registry,
  `src/navigation/features.ts`. The rows are grouped by purpose: Overzicht, Uitgaven, Plan, Vaste verplichtingen,
  Boodschappen, Te doen & berichten, Assistent, with Instellingen as the footer. The bottom tab bar stays. A group
  title collapses its group, and a collapsed group shows the sum of its counts. The current screen's group always
  opens. There are no receipts or purchases list screens, so Uitgaven lists Scan and the insight screens. Rows
  whose screen comes with a later plan (Boodschappenlijst, Winkels) are marked `planned` and hidden until then.
- **Wire shape.** `POST https://api.typesafe.ai/v1/systemone` with `model: jev-latest`. The version that answered
  (`response.model`) is logged in `llm_calls.model`, so drift in the thresholds after an alias move can be traced.
  Error handling:
  - 401: the key is refused and the check counts as off.
  - 422: our own bug; it is logged with the field and counts as a try.
  - 429 or 529: one retry after `retry-after` (capped at 5 s), then triage stops for this sync.

  The response schema ignores unknown fields. Details are in `docs/typesafe.md`.
- **Questions and bands.** One fan-out request per mail over `{ mail: { from, subject, text, received }, today }`:
  - payment (Choice);
  - appointment (Choice);
  - needs_action (Noul);
  - urgency (Score);
  - is_bulk (Noul).

  All question texts are in English and live in `src/integrations/mail/triageQuestions.ts`. The bands are in
  `config/typesafe.json`:
  - act at 0.80 or more;
  - "Klopt dit?" from 0.50 to 0.80;
  - ignore below 0.50.

  Bulk mail (0.80 or more) never becomes a task.
- **What is kept.** No mail body is stored. A task keeps its title, a summary of at most 140 characters, the day,
  time, place and sender (bare address; the screens show the display name). It also keeps the provider's message
  id for "Open e-mail". Backups carry tasks but scrub `mail_message_id`, because mail messages are scrubbed.
- **Backlog.** When the check is switched on, stored mail older than 14 days is marked triaged and never reaches
  Jev. At most 200 mails are triaged per sync; the rest wait for the next one, so none are lost.
- **Alerts.** An urgent task shows in the Inbox at once. Its notification fires a minute later and respects quiet
  hours. An appointment gets an evening-before reminder. Done or dismissed tasks drop their alerts.
- **Chips.** Urgent, Klopt dit?, Gewijzigd and Geannuleerd are plain chips. Status colours stay reserved for budget
  status (AGENTS.md).
- **Pay-later question (8b).** A pay-later guess between 0.50 and 0.80 asks "Is <payee> a pay-later provider?" in
  the Inbox. The guess keeps its category until the owner answers Yes; only Yes moves it to Openstaand. The
  liability is named after the provider on every path.
- **References.** CI captures the committed references on Windows Chromium. A local check runs with
  `KOMPAS_CHROMIUM` (tools/design-sync/README.md), and its PNGs are never committed.

## 2026-09-28 — English first

Spec `docs/superpowers/specs/2026-09-27-english-first-design.md`; plan of the same name.

- **English is the source.** Copy is written in English in the prototype. Dutch and Arabic are full translations:
  the `NL` and `AR` dictionaries are keyed by the English, and composed sentences have English-anchored rules
  (`RULES` → Dutch, `AR_RULES` → Arabic, paired by index). New entries go above the anchor lines in
  `prototype/parts/10-extra-i18n.html` (AGENTS.md §3). String ids are slugs of the English (`t('view-log')`);
  `tr()` takes the English sentence; `i18n/en.json` is the source and the last fallback. `gen-strings --check` fails
  when a string has no Dutch or no Arabic (brand names identical in all three are exempt).
- **Collision marker.** When one English text needs a second Dutch or Arabic wording, its key is `'<English>@2'`
  (`@3`, …). English shows it without the marker; the id gets `-2`. The first wording in dictionary order keeps the
  plain key. The markers stay visible in the prototype source (ruling T2).
- **Formats per language, one table.** `NUMBER_FORMATS` in `prototype/parts/9-i18n.html` → `i18n/numbers.json` holds
  each language's decimal and group marks, currency label and its place, sign spacing and bidi mark, and default
  digits. The prototype's `t()` and the app's `src/lib/format.ts` read the same table (a parity test keeps them
  equal); a new currency or language is one entry. English `€1,284.50` / `−€12.50` / `24 Sep 2026`; Dutch
  `€ 1.284,50` / `− € 12,50` / `24 sep 2026` (unchanged); Arabic `١٬٢٨٤٫٥٠ يورو` / `−١٢٫٥٠ يورو` / `٢٤ سبتمبر ٢٠٢٦`.
  Our own tables, not `Intl` (Hermes on Android supports it unevenly). Code formats through `src/lib/money.ts` and
  `src/lib/dates.ts` with the language, never by hand.
- **Source notation.** Dictionaries, rules and the prototype's text write every number in one notation, Dutch's own
  (`€ 1.234,56`, `2,8 s`). `t()` / `tr()` show it in the language's own; `sourceNotation()` reads any language's
  amounts back so a composed sentence built from formatted values still meets its entry. A new rule is written in the
  source notation (ruling T4).
- **Digits.** The setting is `auto | latn | arab`, default `auto`: each language's own (Arabic-Indic in Arabic).
  Only Arabic offers the choice (Settings → Language & theme); a value is stored only when the owner picks. The
  Language note now says "Amounts and dates follow the language you choose."
- **Arabic bidi.** An amount, its sign and `يورو` sit in one LRI…PDI isolate, so right-to-left text never splits
  them or moves the sign. The sign is U+2212 with the Arabic letter mark (ALM, U+061C) before it, so it stays with
  the number even inside an LTR field. A no-break space joins the number to `يورو`.
- **Identifiers keep Latin digits.** IBANs, raw bank descriptions, URLs and order numbers are not numbers to format
  (ruling T4).
- **Internal keys stay Dutch.** Category keys (`boodschappen`), setting keys and enum values are never shown and are
  not renamed (no migrations for no visible gain).
- **Stored labels stay Dutch.** The demo fixture and the category and calendar seed labels are data, not copy. They
  are shown through `trStored()` (a label that is a dictionary value) and `trName()` (a merchant or product name,
  only its Dutch reading translated) in every language. Converting them would need a label migration, and
  `seedCalendar` dedupes by label (ruling T3).
- **Model prompts.** Prompts that produce user-facing amounts show the model the owner's notation, built by the
  formatter: chat@v2, narration@v2, explain@v2 use `formatCents(…, { lang, digits })`; mailTask@v4 shows each mail
  language's own. `validateNumbers` reads every language's notation back. A kept narration is keyed by its prompt, so
  a new version or another digits choice asks again.
- **Amount fields read every convention.** `src/lib/parseAmount.ts`: `12.50` or `12,50`; thousands grouped either
  way; Arabic-Indic or Persian digits with `٫` (always decimal) and `٬` (always group); a sign, `€` or `يورو` and bidi
  marks are ignored. When both `.` and `,` appear, the last one is the decimal. One mark used more than once groups
  thousands. One mark used once and followed by anything but three digits is the decimal. A lone `.` or `,` followed
  by exactly three digits (`1.284`, `1,284`) is read by the app language. Its group mark groups thousands: English
  and Arabic `,`, Dutch `.`. Its decimal mark would give three decimals, which is not an amount, so the field stays
  empty (null) rather than guess. Arabic reads Latin marks as English does. More than two decimals, letters or broken
  groups are refused, never rounded. A pre-filled value is in the owner's notation without the currency or grouping
  (`prefillAmount`: English `3300.00`, Dutch `3300,00` as before, Arabic `٣٣٠٠٫٠٠` with the digits setting; the
  prototype's `amountInputText` shows the same), so `parseAmount` reads it back unchanged; the placeholder follows the
  language too. Ungrouped in English as well, so a pre-filled value reads the same way as one typed.
- **Conversion tools removed.** The one-off converter (`tools/design-sync/english-first/`) and codemods
  (`tools/english-first/`) did their work in Tasks 1–3 and are kept in git history only (last present at 4515730).

## 2026-09-28 — Winkels (every store, every source)

Spec `docs/superpowers/specs/2026-09-27-stores-design.md`; plan `docs/superpowers/plans/2026-09-27-stores.md`.
Details: `docs/stores.md` (Winkels), `docs/typesafe.md` (store questions).

- **No preset names or starter rules** (owner request, 27 Sep). The display-name spellings in the normaliser and the
  107 starter merchant rules are gone; every store is named and labelled from the owner's own payments, receipts
  and mail (title case at once, then the categorise call's clean name and category, then Jev's best name and
  label). The starter rules survive only as a test fixture (`src/data/__tests__/fixtures/merchant-rules.fixture.json`).
- **The demo keeps explicit rules** for its made-up merchants, so the demo's figures and references did not move;
  the Winkels screens show the prototype's eight made-up stores from `src/data/demo/stores.ts`.
- **Jev store questions and bands.** Match (Noul per candidate pair, at most 60 a sync), payee type, best name and
  best label (Choice), one request per kind per sync, each logged under its own task and grouped under "Shops" in
  Diagnose. Act at 0.80 or more; a match from 0.50 to 0.80 is a Yes / No card on the store page; below 0.50
  nothing. Payee type only excludes a store for person, bill or own money at 0.80 or more (a store is never hidden
  on a guess). Without a key the rules stand.
- **Merge and split precedence.** The owner's rename, category, merge, split and Yes / No are `manual`: a manual
  rule, a manual alias, a manual "same" or "not the same" pair. `manual` always wins over `link` and `ai`; a split
  (a manual "not the same") is never undone by a later link or an AI match at any confidence. Merge is refused into
  its own store; split never takes the store's own key.
- **Performance.** Each screen reads one query path, under 50 ms on the perf seed with a 300-purchase store: the
  list hook about 13 ms (16 ms with a search), the store hook about 23 ms (medians of 7 runs). Both lists are virtualised with memoised
  rows of one fixed height; the card is drawn once behind the rows; a store page draws at most 100 purchases a
  month until "Show more". Writes refresh only `['stores']` and `['store', key]`.
- **UI rulings made while building** (prototype first, no spec change needed):
  - The store badge is the Avatar in the tile's 36 px box (`.avatar.store`), the first letter on the category colour.
  - A store row's meta stays on one line (a fixed row height for the virtualised list); the Arabic count words
    are short ("٤٨ شراءً · آخرها ١٢ سبتمبر") so the day fits.
  - Store names are shown as the data has them: in Arabic a first-strong isolate keeps a Latin name ("bol.com",
    "AH to go") in its own order, and composed sentences carry names the same way, so no pass touches their digits.
  - "AI" stays "AI" in Arabic (as on the Settings hub), also in "AI 92 %".
  - A refund row uses `fine`, as the spec asks (an incoming amount); the "not charged yet" chip is a plain chip.
  - Winkels is a drawer destination with a back button to Today and Today active in the tab bar, like Te doen.
  - A transaction's, receipt's or order's shop name opens its store only when the payee is a store by the list's
    own rules (`storeOfKey`); cash, own money, income, bills and people stay plain text.
  - Sheet/StoreMerge lists the other stores A–Z, at most 50 (the search narrows); Sheet/StoreSplit ticks with the
    category picker's check mark (a row with `role="checkbox"`), not a new checkbox component; Save and Split wait
    for input (`.btn:disabled`, a new Button state).
  - Change category on a store opens the existing category sheet in a store mode: the store's rule becomes the
    owner's and every key of the store follows (hand-set rows keep theirs); there is no "apply to earlier" switch.
- **Dark references.** `stores` and `store-detail` join the dark capture list (`en-dark/`); like the others they are
  checked by eye (or with `?theme=dark`), not by the visual test.

## 2026-09-28 — One classifier layer; TypeSafe Jev behind an adapter

Owner request: every classification rule in one place, and Jev replaceable by another classifier with one adapter
and one config value. A restructure: what Jev receives and what the app does with its answers are unchanged.
Reference: `docs/classifier.md` (the layer), `docs/typesafe.md` (the Jev adapter's notes).

- **One entry point.** `src/integrations/classifier/` (`classify`, `band`, `buildBatch`, `classifierReady`, the key
  helpers, `runEval`). Call sites and questions files use its provider-neutral types (Choice / Score / yes-no
  questions; `prompt`, `options`, `levels`, `yes` / `no`) and never a provider. `providers/jev.ts` is the only code that
  knows Jev's endpoint, wire format and HTTP errors; `src/integrations/typesafe/` is gone.
- **One config.** `config/classifier.json` replaces `config/typesafe.json`: `provider` (`typesafe-jev`), `displayName`
  (`TypeSafe Jev`), the bands (act 0.80, ask 0.50, per-task overrides; the tone guard acts from 0.50, spec §3 M8), the
  limits, and `providers.typesafe-jev` (endpoint, model, timeout, keyName). Every threshold goes through
  `band(task, confidence)`; no call site writes one.
- **Nothing on installed phones moves.** The key stays in `llm.key.typesafe`; a refusal stays `mailTriage.keyRefused`;
  llm_calls keeps its task names and `provider = 'typesafe'`; prompt versions (`*.jev@vN`) are unchanged, and a test
  holds the exact request per questions file as the old client sent it. Stored values such as `kind_source = 'jev'`
  and the candidates' `jev` field are data and keep their names.
- **Names in code.** `engineFor` returns `'classifier'` (was `'jev'`); `JEV_TASKS` → `CLASSIFIER_TASKS`; the
  `jevFetch` options → `classifierFetch`. Errors are neutral: `ClassifierAuthError`, `ClassifierRateLimited`,
  `ClassifierUnavailable`, `ClassifierInvalidRequest`, and `ClassifierBadReply` for a reply that is not JSON or does not
  fit the questions (was a zod error). llm_calls error texts carry the new names (`ClassifierAuthError: typesafe 401`).
- **529 stays a rate limit.** Jev's 529 (overloaded) is retried once and then stops the sync's triage, as before;
  network errors, timeouts and other 5xx are `ClassifierUnavailable` and count toward `maxConsecutiveFailures`.
- **A 401 is remembered by the layer** for every task (`classify` sets the refusal), not by each call site.
- **Settings → AI** names the classifier from `displayName` through a `Fast sorting (VALUE)` rule
  (`compose.ts fastSorting`); it reads "Fast sorting (TypeSafe Jev)" / "Snel sorteren (TypeSafe Jev)" /
  "فرز سريع (TypeSafe Jev)" as before.
- **The guard.** `src/integrations/classifier/__tests__/boundary.test.ts` fails when code outside `providers/`
  (tests included) imports an adapter or the old client, names Jev's host, endpoint or yes/no primitive, or builds a
  wire question object. Call-site tests speak the neutral types through the active provider's fake server
  (`classifier/testing.ts`).
- **Stores.** After main (Winkels, Performance A) merged in, `storeAi.ts` and `storeQuestions.ts` moved onto the layer:
  neutral questions, `classify()` per kind, `band(<task>, …)` instead of `STORE_BANDS`, the same prompt versions
  (`storeMatch@v1` …). `wireIdentity.test.ts` holds each store kind's request as the old client sent it for the
  storeAi test fixture. The yes/no question's `yes` / `no` may now be structured (`{ what, examples }`), as the match
  question's were on the wire.
- **Transfer-named payees in categorise.** Winkels' `maySendName` now also guards categorise: a `name:` key whose rows
  are all named by a transfer's or direct debit's "Naam:" line (`transferNamedKeys`) is treated like an `iban:` key.
  On the classifier its name is sent only with a legal form (else the payee is withheld and the descriptions are
  masked); on the model its key goes out as a `ref:<n>` alias. Prompt versions unchanged (the wording is the same).

## 2026-09-28 — The model layer

Docs `docs/model.md`.

- **One provider-neutral entry.** Every generative model call ("Slimme assistent") goes through
  `src/integrations/model/` `generate()`: neutral messages (text and image parts), tools and tool calls, and one
  `ModelError` (`not-configured`, `auth`, `network`, `rate-limit`, `invalid-output`, `schema`, `no-vision`). The
  model rules — task config and fallback, the JSON instruction, parsing, validation, the one retry, llm_calls
  logging, presets, model lists, the vision suggestion, keys — live there. Prompts and task logic stay in their
  feature folders. TypeSafe Jev is not part of it.
- **Adapters by `api`.** Each preset in `config/providers.json` names its adapter (`"api": "openai-compatible"` for
  all four today). `providers/openaiCompatible.ts` is the only code that knows `/chat/completions`, `image_url`,
  `tool_calls`, `response_format` and `/models`; a new provider API is one adapter file, one registry line and a
  preset. `model/__tests__/boundary.test.ts` keeps the wire format inside `model/providers/`.
- **Behaviour unchanged.** Wire fixtures recorded from the old adapter before the refactor prove every task's
  request bytes and llm_calls row are the same. Settings keys (`ai.default`, `ai.<task>`, `ai.models.<provider>`),
  keystore names (`llm.key.<provider>`), llm_calls task names and prompt versions are unchanged, so nothing is
  migrated. The one visible rename: unparsable output is `invalid-output` (was `invalid-json`) in the error code,
  the warning log and a failed call's llm_calls `error`; the retry request still quotes it as `invalid-json`, as
  before. `tools/llm-eval.ts` now runs the layer's core (so it gets the app's one retry) instead of its own copy
  of the wire format.
- **Checked text output.** `output: { text: schema }` validates plain text (a length limit, say) with the same one
  retry. The store insight (`storeInsight`, migrated when Winkels merged) keeps plain `'text'` and its own checks
  (one sentence, 140 characters, known amounts), so it sends what it sent before and still never retries.

## 2026-09-28 — Jev everywhere, the follow-up (H2, M1/M2, the Inbox questions, Diagnose labels)

Plan `docs/superpowers/plans/2026-09-27-jev-everywhere.md` Tasks 3 and 5; spec §2 H2, §3 M1–M5.

- **Inbox questions, one pattern.** Every classifier answer in the ask band (0.50–0.80) that would change money
  (an amount, a refund, a debt, a wish bought) asks the owner in the Inbox first, the way the pay-later question
  does: an unscheduled info row (no notification) raised once per dedupe key, two buttons in the row, the row not a
  button itself. `src/data/repos/questions.ts` raises and closes them and keeps a No per pair
  (`question.no:<pair>`), so the pair is never asked again and a later answer never acts on it;
  `src/services/alerts/answers.ts` `answerQuestion` carries out each kind's answer (the pay-later one included), and
  the Inbox's hook is `useAnswerQuestion` (write kind `answerQuestion`, was `answerPayLater`). An action carries the
  answer it gives (`yes`), so a kind's buttons need not read Yes / No.
- **H2 · invoice → fixed cost** (`invoiceMatch`, `invoiceMatch.jev@v1`, `src/integrations/mail/invoiceQuestions.ts`,
  `match.ts` `matchInvoice` / `applyInvoice`). The exact-name rule stays the fast path, unchanged. Without it, and only
  when some active fixed cost is more than 2 % off the invoice (else nothing could change and nothing is sent), one
  Choice over the active fixed costs (label — withheld for a private person's —, category key, amount, cadence) plus
  `none`, the invoice (merchant, sender, total, period) as the state; mail check on (consent) and a key only. Act →
  today's update and `commitment_amount_changed`; ask → `invoice_match_question` ("Does this invoice of € 97 belong to
  Energy?", body "In an e-mail from Vattenfall.") once per invoice and fixed cost, no amount changes until Yes; No
  keeps the pair (the invoice's merchant and that fixed cost), which is not offered again; below, or `none`, nothing.
- **M1 · payments ↔ orders** (`orderMatch`, `orderMatch.jev@v1`, `src/integrations/mail/matchQuestions.ts`, `match.ts`
  `rematchPurchases`). A bank row with the shop's own name stays the fast path (today's scoring). For the other
  purchases, every debit that passes today's amount (±1 cent) and date (±5 days) filters is asked about in one fan-out
  request ("is this bank payment the payment for this order?", yes/no; the order's shop, date, total and item names,
  the payment's payee — withheld for a private person's —, one PII-stripped description, amount and date). The highest
  yes at act merges (and a payee that does not name the shop takes the shop's name and key, as an intermediary's row
  does, so a SumUp row needs no regex); the best in the ask band sends a pending purchase to the review list
  (`needs_review`); below, nothing. Answers are kept per purchase and bank row (`orderMatch.answer.<purchase>:<row>`)
  and never asked again. No key, or a failed call: today's scoring, the intermediary list included. No Inbox question
  here: the review list is the existing place for an unsure order.
- **M2 · payee type everywhere.** Winkels already keeps the classifier's payee type for every `iban:` key
  (`payeeTypeOf`). A key typed `person` at act is left out of the leaks (a subquery in the leaks' grouped query, so no
  extra statement) and its payments are not proposed as fixed costs (a candidate proposed earlier is withdrawn; a
  confirmed one stays). Income from a person is still proposed. Nothing is asked for this: the stored answer is read,
  and it keeps applying if the key is removed later, like Winkels' own store verdicts.
- **The ask band of M3–M5 asks.** Before, these cases went to review (M3) or were dropped (M4, M5) without a prompt.
  - M3 `payment_method_question`: when a review in the ask band is between a pay-later method a known provider files
    (Klarna, Riverty, in3) and a direct one, "How did you pay at <shop> (<amount>)?" with "Paid now" / "Pay later",
    once per purchase. Pay later → the provider's liability path (`onMailPurchase`, the mail's pay-later plan kept in the
    payload); Paid now → the direct method, the purchase back to pending (no debt). Another provider's pay-later kind,
    or two pay-later methods, stays review only (the buttons could not name the debt).
  - M4 `refund_match_question`: "Does this refund of <amount> belong to <shop> on <day>?"; nothing is settled until
    Yes (the same arithmetic as the act band); No keeps the pair (the refund's shop, amount and day with that purchase),
    which is not offered for that refund again.
  - M5 `wish_match_question`: "Is this payment to <payee> your <wish>?" for the likeliest wish of a payment in the ask
    band; Yes links it as the act band does; No keeps the pair, which is neither asked about nor linked again.
  Composed with English-anchored rules (NL/AR at the RULES/AR_RULES anchors); names verbatim (a second verbatim name
  goes through `verbatimPair`), amounts and days per language. The payee shown in the wish question is the bank's
  name, on the phone only.
- **Diagnose labels.** The Jev areas no longer count under "Other": `recurringKind` → "Recognise fixed costs" /
  "Vaste lasten herkennen" / "التعرف على التكاليف الثابتة"; `paymentMethod`, `refundMatch`, `invoiceMatch` and
  `orderMatch` together → "Check orders" / "Bestellingen controleren" / "فحص الطلبات"; `wishMatch` → "Match wishes" /
  "Wensen koppelen" / "مطابقة الأمنيات"; `senderDiscovery` → "Find senders" / "Afzenders vinden" / "العثور على المرسلين".
  The new task ids (`invoiceMatch`, `orderMatch`) are in `CLASSIFIER_TASKS`.

## 2026-09-28 — Jev everywhere Task 9: thresholds from live answers

Binds `config/classifier.json` `bands`, `docs/classifier.md` "Calibration", plan
`docs/superpowers/plans/2026-09-27-jev-everywhere.md` Task 9.

- **Evidence, not hand-made answers.** Each of the 14 areas has a hand-labelled set of 29–42 invented cases
  (`tests/fixtures/jev/*.set.json`) and the answers TypeSafe Jev `jev-1.13.0` gave to it, recorded on 28 Sep 2026
  (247 live calls, `tools/jev-eval.ts --record`). The earlier hand-made answers are gone; jest judges the recorded
  ones.
- **Rule.** The act band must be at least 90 % right per area. Under that at 0.80, the task's act threshold becomes
  the lowest of 0.75 / 0.80 / 0.85 / 0.90 that reaches 90 % on at least 10 answers, as a per-task override in the
  config (never in code). Thresholds are not lowered on this evidence.
- **Results** (act band at the bands before: n · accuracy; the full table is in `docs/classifier.md`):

  | Area (task) | n | act | ask | ignore | act before → after |
  |---|---|---|---|---|---|
  | Mail triage (`mailTriage`) | 36 | 33 · 100 % | 3 · 100 % | 0 | 0.80 → 0.80 |
  | Categorise (`categorise`) | 42 | 38 · 100 % | 4 · 50 % | 0 | 0.80 → 0.80 |
  | Recurring kind (`recurringKind`) | 37 | 35 · 100 % | 2 · 50 % | 0 | 0.80 → 0.80 |
  | Receipt product (`receiptProduct`) | 36 | 31 · 97 % | 3 · 67 % | 2 · 0 % | 0.80 → 0.80 |
  | Payment method (`paymentMethod`) | 34 | 33 · 100 % | 1 · 100 % | 0 | 0.80 → 0.80 |
  | Refund (`refundMatch`) | 32 | 27 · 100 % | 3 · 100 % | 2 · 50 % | 0.80 → 0.80 |
  | Invoice (`invoiceMatch`) | 32 | 24 · 96 % | 6 · 83 % | 2 · 0 % | 0.80 → 0.80 |
  | Order match (`orderMatch`) | 32 | 16 · 88 % | 1 · 100 % | 15 · 100 % | **0.80 → 0.90** |
  | Wish (`wishMatch`) | 32 | 16 · 100 % | 1 · 0 % | 15 · 100 % | 0.80 → 0.80 |
  | Sender (`senderDiscovery`) | 30 | 15 · 100 % | 1 · 100 % | 14 · 100 % | 0.80 → 0.80 |
  | Tone guard (`toneGuard`) | 34 | 17 · 100 % | 0 | 17 · 100 % | 0.50 → 0.50 |
  | Chat routing (`chatRouting`) | 36 | 35 · 100 % | 1 · 100 % | 0 | 0.80 → 0.80 |
  | Store match (`storeMatch`) | 29 | 16 · 100 % | 0 | 13 · 100 % | 0.80 → 0.80 |
  | Payee type (`payeeType`) | 32 | 28 · 100 % | 0 | 4 · 100 % | 0.80 → 0.80 |

- **Order match merges from 0.90.** Two pairs that are not the order's payment were answered yes at act (another
  Thuisbezorgd order paid four days later; a Klarna first instalment equal to an order's total). At 0.85 the act band
  was 93 % in the recorded run but 87 % in a trial run the same day (one answer moved from 0.84 to 0.86), so 0.90 is
  the lowest candidate that holds on both. Between 0.50 and 0.90 the purchase goes to the review list, as the ask
  band did before.
- **Kept on purpose.** The tone guard keeps blocking from 0.50 (spec §3 M8): its act band was 100 % right there.
  No ask band had more than 6 answers, too few to call any area's ask band almost always right; no threshold is
  proposed for lowering.
- **Recheck.** After a Jev model update, run `npx tsx tools/jev-eval.ts --record` and apply the rule again; the
  answering model is written in each answers file.

## 2026-10-04 — Shopping list and Check prices

Binds `docs/superpowers/specs/2026-09-27-shopping-list-design.md` §9 and the plan of the same day. The owner was on autopilot; the controller ruled.

- **Sources and order.** Store app interfaces (AH product search with an anonymous token, Lidl site search plus Lidl Plus coupons
  through the receipts login, Jumbo `SearchProducts` through the hidden jumbo.com page) and the public Checkjebon daily file. The
  cross-check ranks an app source over the file, then the newest fetch. Endpoints and shapes: `docs/stores.md` (Prices).
- **Cut: store websites and AI web search.** Scraping the shops' sites is fragile and against their terms, and no configured model
  provider has web search. So no "via web" rows and no "confirm" action.
- **Cross-check rule.** Two different sources within 1 cent are confirmed; otherwise the best-ranked source wins and the item shows that
  prices differ.
- **Limits.** One store at a time, at most 60 requests per check, quotes cached 6 hours, the file once a day on Wi-Fi, quotes pruned after
  30 days. A failing source is named and the others still count.
- **Offer kinds.** percent, x for y, nth half price, n plus m, fixed price, and unknown (shown, not counted). An offer never raises a price
  and an expired one is ignored.
- **No preset product lists.** Words and products come from the owner's own purchases (smart adding matches typed words to the
  owner's products through the classifier); nothing is seeded.
- **Prices are their own module** (`src/integrations/prices/`, AGENTS.md §6): neutral interface, provider adapters, registry,
  `config/prices.json`, boundary test; a store's price adapter reuses its receipt adapter's login.
- **Equivalence calibrated live** on the owner's TypeSafe Jev key: `listWord` stays at 0.80, `productEquivalence` acts at 0.90
  (diet, zero and flavour variants are a different product; 10 vs 12 eggs is comparable). Table in `docs/classifier.md`.
- **Verdicts persist** (`price_verdicts`) so a restart does not demote counted prices to "alternative?".
- **Known limit.** A list store known only from a document shows its title-cased key.
## 4 Oct 2026: Google Drive sharing carrier (built against fakes, disabled)

- **Scope.** `drive.file` only (the app's own files and what the user opens with it). A folder made by another member's install reaches this install through the Picker (a WebView page, `src/sharing/carriers/drive/pickerPage.ts`); the folder id is kept in `share_household.carrierConfig`, never a token.
- **Unverified.** Whether a member's install can list the files another install created inside a picked folder under `drive.file` is not yet checked with two accounts (spike in `docs/sharing.md`). Fixtures are documented Drive v3 shapes, not recordings. `drive.enabled` stays false until the spike passes; if children stay invisible, `list` must not ship on `files.list` and this entry gets the finding.
- **Behaviour.** `put` and `list` check the folder first (a trashed folder still accepts uploads); a 404 or `trashed` is `CarrierFolderGone`; 401 refreshes once then `CarrierAuthRequired`; 5xx, 429, rate-limit 403 and network are `CarrierUnavailable` (with `retryAfterMs` when sent).

## 4 Oct 2026: Household sharing S1 (serverless)

Binds `docs/superpowers/plans/2026-10-04-sharing-s1.md`; spec section 11. Details: `docs/sharing.md`.

- **No server.** Phones exchange end-to-end encrypted change records (XChaCha20-Poly1305 under a per-household key, X25519 pairing with a 6-digit code both phones show). A carrier is dumb byte storage behind one `Carrier` interface.
- **Carriers and their order.** 1. the share file (default, two-way: pairing messages travel with the changes, no account needed); 2. Google Drive; 3. OneDrive. Drive and OneDrive are built against fakes and stay disabled until the owner registers the apps. Same-Wi-Fi is S2.
- **Scopes.** Drive `drive.file` plus the Picker: that scope covers only files the app created or the user opened with it, so a folder made by another install is granted by picking it. OneDrive `Files.ReadWrite` with a sharing link, because `Files.ReadWrite.AppFolder` is private to one user and cannot be shared (this replaces spec section 5.1's AppFolder wording). Whether a member can list files another install created in the picked folder is still unverified with two accounts.
- **Keys.** Household keys and the member private key live in SecureStore only; a backup holds neither the keys nor the share tables, so a restored phone re-joins by QR. The key is sealed to a joiner only after the owner confirms the code. Removing a member rotates the key to the next generation.
- **No bank data in records.** An allowlist per type (`SHAREABLE_FIELDS`); a field naming a row id, bank, IBAN or mail throws. Private items and switched-off types produce no record; Private set after sharing sends nothing (C1).
- **Owner-typed to-dos only.** To-dos made from mail are never shared (R6, C4).
- **Purchases from members live apart.** Stored with `origin = 'member'`; every money, matching and store-total read filters on `ownPurchases` (C3). Goal contributions are not shared (no table).
- **Records ahead of the clock.** A record stamped over 24 hours ahead is dropped. Compaction into a snapshot after 30 days, by the lowest active member id.
- **Superseded.** Spec section 5.1's AppFolder wording; the plan's migration number 0027 (the share tables are migration 0029 on the merged tree).
- **Not live-checked.** Nothing ran on two real phones; the owner needs a second phone (`docs/STATUS.md`).

## 4 Oct 2026: Shared household costs (sharing S2)

- **Supersedes decision 4 for households.** Shared household costs (decision 4, 17 Sep, 'none') are superseded for households by the owner-approved sharing spec of 27 Sep: a fixed cost marked shared with a split counts only your share in Today and Plan; single users and unshared costs are unchanged; no joint accounts (decision 12 stands); budget splits are not built; a settle-up is a recorded transfer, recorded only by the member who received the money, and matched to the bank credit; IBANs never leave a phone.
- **Split modes and windows.** Equal, by income (own income only, entered by the member) or custom percents; largest remainder, ties payer then member id. A shared fixed cost is a window `[since, until)`: a money change or a stop after a due occurrence keeps history, and a mark retracted before any occurrence was due leaves no trace. Balances are computed on read. A shared purchase the owner paid stays fully in the owner's spending; a received settle is a transfer. A card debit can be split: an own purchase row is created on Save. Three or more members see netted pairs and no Settle up button. A settle record is accepted only from its creditor; a bank credit equal to the debt is proposed to the creditor, never recorded automatically.

## 4 Oct 2026: Same-Wi-Fi sync, "sync now nearby" (sharing S2, task 5)

- **Spike passed** (kompas-p8, API 35, Expo 57, RN 0.86.3, bridgeless): `react-native-zeroconf` 0.17.3 and `react-native-tcp-socket` 6.4.3 load, an mDNS service registers and browses, a TCP server and client round-trip on loopback. Not tested: two devices (the emulators sit behind NAT), so real multicast over a LAN is owner-gated.
- **Not a storage carrier.** `wifi` is a peer exchange (`PeerCarrier`, `src/sharing/carriers/wifi/`), never a household's `carrier`; it is not in the registry's `IMPLEMENTED`, so Settings never offers it as a place to keep changes. It is a "sync now nearby" action, foreground only. `config/sharing.json` has `wifi.enabled: false` until the owner's two-phone check; `registry.nearby()` returns null until then.
- **Protocol.** The advertisement carries only `h`, the first 8 hex characters of SHA-256(household id). A connection opens with an HMAC challenge under the current-generation household key (hello, challenge, proof, proof; roles and both nonces are in the MAC; constant-time compare). A stranger never gets a MAC out of the listener; a wrong hash, a wrong generation, a replayed nonce or a wrong proof closes with no further bytes. Caps before the challenge completes: 3 connections, 5 s, 256 bytes a frame. After it: `share_state` (sealed, bound to the session) both ways, then batches built from `snapshotRecords` filtered by the peer's `share_state` and sent as ordinary encrypted batches, applied with `applyBatchDetailed`. 1 MiB a frame, 16 MiB and 60 s a connection.
- **One lock.** `runShareSync` and every Wi-Fi apply or snapshot read run under `withShareLock` (src/sharing/sync.ts). The outbox is the storage carrier's and is never touched by a Wi-Fi exchange.
- **Both modules behind `Net`** (`wifi/net.ts`), implemented only in `wifi/native.ts` (`native.web.ts` stubs the web build); the boundary test bans the two module names outside `carriers/`, and a test pins that only `native.ts` names them. tcp-socket is imported as `m.default ?? m` (it has no `.default` under Metro).
- **Android build.** react-native-zeroconf runs ndk-build for every ABI and ndk-build refuses an NDK path with spaces. `patches/react-native-zeroconf+0.17.3.patch` (patch-package, run by `postinstall`) sets `ndkPath` from the `KOMPAS_NDK_PATH` environment variable when it names a folder, and does nothing otherwise (EAS and Linux builders). On the owner's PC set `KOMPAS_NDK_PATH` to a space-free copy of NDK 27.1.12297006 (for example `C:\Work\ndk27`) before a local Gradle build.
- **Android permissions:** INTERNET, ACCESS_WIFI_STATE, CHANGE_WIFI_MULTICAST_STATE, NEARBY_WIFI_DEVICES. iOS (`NSLocalNetworkUsageDescription`, `NSBonjourServices`) is not part of S2.
- **Not live-checked.** Built and tested on an in-memory fake network. The two-phone check is the owner's; then set `wifi.enabled` to true. The "Sync now nearby" row and `useNearby` are built and stay hidden until then.
## 4 Oct 2026: Adapter conversions (AGENTS.md §6 everywhere)

Binds `docs/superpowers/specs/2026-10-04-adapter-conversions-design.md`. No behaviour change except the gate-fix rulings listed at the end of this entry: every golden (statement import, bank JWT, rows and requests, backup KMP1/KMP2, OAuth redirects, mail open URLs) passes unchanged; the `config/mail.json` hash golden was updated on purpose (the pay-later seed rows moved to the registry).

- **One module per vendor family** under `src/integrations/`: `secrets` (SecretStore, large secrets), `oauth` (OAuthProvider; the store logins keep their own endpoints and use its form helpers in `oauth/tokenForm.ts`), `bank` and `banks` (BankAggregator with Enable Banking; the bank list and app launcher), `liabilities` (the pay-later registry), `backup` (BackupStore ports), `mail` (one descriptor and adapter per provider), `images` (ImageStore, processor, source), `import` (statement importers), plus `src/platform` for device capabilities (clipboard, URL opener, file picker/reader/writer/sharer, app reload, background tasks, camera, log files, the battery shortcut, notifications and the incoming share, all behind `src/platform/registry.ts`).
- **A registry per module** is the only place that names the adapters, and requires them lazily. A config file picks and orders them: `config/secrets.json`, `oauth.json`, `bank.json`, `banks.json`, `paylater.json`, `backup.json`, `mail.json`, `mailSenders.json`, `images.json`, `import.json`, `platform.json`. Receipt sources carry their display words in their descriptor (`subtitleWord`).
- **Boundary tests** (`src/integrations/*/__tests__/boundary.test.ts`, `src/platform/__tests__/boundary.test.ts`) fail on a vendor host, SDK import, id literal or storage key outside the module. Every allowlist is empty, the platform Expo-module one included (only the `Platform.OS` layout allowlist for rendering code remains); what remains is a named EXEMPT with its reason (demo data, test helpers, the registry's own file, the ABN AMRO parser, the MT940 IBAN build, sharing's Drive and OneDrive carriers, the crypto polyfill). `src/__tests__/adapterBoundaries.test.ts` checks that every module has the test and an empty allowlist.
- **Removed:** the thin re-exports kept for test mocks (`secrets/secureStore`, `secrets/largeSecret`, `services/backup/BackupService`, `lib/bankApp`, `normalise/payLater`, the `kindOf`, `bankOfIban`, `graphAccountKind`, naming and model re-exports) and the unused WebView `createWebviewPkce` flow (no store login used it; the form helpers it sat beside are `oauth/tokenForm.ts`). The mail barrel no longer exports the Gmail and Graph adapters, `backup/legacyPorts.ts` is a test helper under `src/test-utils/`, and dead exports are gone. Tests mock `secrets/registry` (`secretStore()`) instead.
- **Pay-later ids** are strings validated at load against `config/paylater.json` (no literal list in code). `config/mail.json` seeds its senders with one `{ "registry": "paylater" }` row where the klarna, riverty and in3 rows used to sit, so the senders list keeps its order (pinned by a snapshot).
- **A bank aggregator owns its credentials:** its `credentialSpec` lists the fields (storage key, prototype label, secret, large, keep-when-empty) that BankAdd draws and that one generic store persists under `<storagePrefix>.<key>` (Enable Banking keeps `eb.applicationId`, `eb.key`, `eb.session.<state>`), plus the setup section's copy ids, so a vendor with a different credential shape changes only its adapter and config.
- **Gate-fix rulings (behaviour that differs from before the conversions):** photo deletes now really delete (Reset receipts, Keep history and Delete receipt passed a relative path to a file object that never resolved it; the image store now resolves it, and refuses a path with a `..` segment, a backslash or outside the documents folder); the web keystore throws `SecretStoreError('unavailable')` on a write, as it did before; in a dev build the language switch and a restore reload through `DevSettings.reload()` where the language screen used to call `Updates.reloadAsync()` (release builds are unchanged); the camera permission is asked again after a first refusal while the OS still allows it (as before); the import error code `not-camt053` is now `unknown-format` (earlier `sync_runs` rows keep the old text); the carrier redirect comment now says the registered literal applies to standalone and dev-client builds only (Expo Go and the web build derive their own URL, and the carriers are disabled there); `.gitleaks.toml` allowlists the throwaway bank golden key.
- **Known, left as is:** `sharing/carriers/registry.ts` keeps three parallel structures per carrier (`IMPLEMENTED`, `HOSTS`, `config/sharing.json`) plus `ShareCarrier.tsx` `DEMO_IDS` (carrier family, outside this change); `MailAccountKind` is Graph-shaped in the neutral mail types (one vendor with accounts of two kinds; revisit with a second vendor); the family helper names differ (`descriptors()`, `importers()`, `banks()`, `defaultAggregator`) and are aligned when a family is next touched.
- **Not live-checked:** Enable Banking, Outlook and the Gmail reconnect (owner-blocked; `docs/STATUS.md`).

## 24 Dec 2026: a booking number updates its Agenda item (C10 Task 9)

- `tasks.booking_ref` (trimmed, lower-case), `mail_at` (arrival of the newest mail applied) and `moved_from` (migration 0044; the old start, with its time when known). The index on (sender, booking_ref) is **not unique**: a customer number can repeat on every mail of a sender, and a unique index would silently drop the second appointment.
- A mail changes an item only when it is clearly about it; in doubt it adds one (a doubled appointment is seen, a lost one is not). The same rules hold without a number.
- On one day, another start time is another appointment for a new, reminder or cancel mail; only a "changed" mail alters a time, and after a stated old day that matches nothing only the very same start is a repeat. Items without a time still fit. An item the owner edited goes by the start its mail named, kept with its time in `mail_day`: another time of that day is another appointment. A row stored before with the day alone takes any time of that day until a change mail tells the time; that is learnt quietly. Several fits, or fits at different starts, add an item, except a mail that says what one of several at the very same start already says (a repeat). A cancelled item is never the one a move moves.
- Two items of one sender and kind at exactly the same start, with no other number, are one appointment. After a move read with confidence, a Yes, or a No that goes back to such a start, `removeDouble` joins them: the other one stays as a tombstone, the later mail time is kept. Not one the owner edited, a cancelled one, or one that asks for itself. One exception: a move read with confidence that brings an item to the exact start of one the owner edited joins them the other way round (`joinEdited`): the edited one stays, takes what it lacks (number, end, place, summary), the "changed" chip and the starts the mail named, as from any change mail about it; the moved one goes. Not when the edited one's own mail named another start (`mail_day`): the owner moved another appointment there by hand, and both stay. After Yes to a cancellation only what a mail said before the cancellation goes; a later booking stays.
- To-dos need the same title. A dayless confirmation needs the same title too; only a reminder is matched by the number alone.
- A new booking after a cancellation is its own item.
- A move without the old day is that item only at the very same start. Otherwise it, like a dayless cancellation, is guessed only when the sender has one appointment today or later (never an item without a day); else it adds one. A dayless cancellation while the only one ahead is already cancelled, or one with the same text again, is a repeat. There is no ± 1 day and no "only open task in 60 days" any more (C4).
- `needs_check` 1 is an item that only a mail read with low confidence knows of, 2 a doubtful change (a guess, or a change or cancel mail read with low confidence) to an appointment known otherwise; both ask "Is this right?". No dismisses after 1 and undoes after 2: chip and question go, the start returns to `moved_from`, the one before the first unanswered question (not on an owner-edited item, which never got the new one), its reminder is set again. An item closed only because the doubtful day passed opens again. So No never removes an appointment known from another mail or from the owner.
- That is why another mail about an item at 1 changes the question, also when it is an older one read later: the same said with confidence, or a later change read with confidence, answers it; a confirmation, reminder or earlier move makes it 2, with that mail's start in `moved_from`. (A doubtful item the owner edited cannot go back to that start: there the older mail makes its own item.)
- While 2 is open a change or cancellation read with confidence answers the question when it speaks of it: it moves or cancels the start in question, or states the old start of the same move. That counts as Yes: the double (below) goes, the mail is applied to the one item left, and the old start gets its own item back unless this mail named it or moves the item back to it, because the guess may have been wrong (a visible double is accepted there). That item is made before the question is cleared, so a run stopped in between loses neither. A mail about its start settles an item at 1 in the same way, without an old start to give back. When such a mail moves or cancels the *old* start instead, No has nothing to go back to: the question becomes 1. An older confident move from the old start, read later, moves the start No gives back. On an item the owner edited only a mail that names the item's own start answers. Nothing else drops the question or changes `moved_from`. A confirmation or reminder of the doubtful new start then makes its own item, because No would take that start away. After No that item is the real appointment; Yes removes it as a double: a mail item of the same sender and kind at exactly the item's start, or on its day when one of the two knows no time (another time is another appointment), with no other number and not edited by the owner; the one that knows the day alone must have been made by a later mail while the question was open (its `moved_from` is the start it was made with: the mark) and have no chip. While both are there the double is no second appointment ahead. The answered item first takes what it lacks (time, end, place, summary, number; only the number when the owner edited it), and the double's alerts go. It stays as a tombstone with its source reference, so its mail read again adds nothing, but unlike an item the owner deleted (`owner_edited`) it stops no other mail about that start. If the owner edited it, or several fit, nothing is removed.
- A doubtful change never writes `mail_day` on an owner-edited item, and a cancelled item is never the one guessed. A doubtful mail asks only when it brings another chip, or moves to another day or time: one that repeats what the item has does not, so No cannot clear what an earlier mail set. A "changed" mail without a new time asks when its words differ from what the item shows, also when read with confidence and on an edited item (which then takes those words); the same mail again does not. Accepted: on an edited item, which does not show the other day, the same mail sent again after a Yes asks once more; and No to a second change also clears the "changed" chip of the first (the appointment stands at the right time). Not on an edited item, which stands where the owner has it: there the chip of the earlier, confident move stays.
- Accepted: when the owner edits an item while its doubtful move is not answered, No leaves it where the owner saved it (the detail sheet offers no Edit while it asks, so this cannot be reached today).
- After No to an item that only a doubtful change had made, that item absorbs no more mail: a later mail about that start is added.
- An edited item whose `moved_from` is a move mail's old start is that item, so a move sent again adds nothing. Not when another item stands on exactly that start, or was brought by this very move to its new one. When a mail names only the old day, `moved_from` takes the time from `mail_day`.
- A doubtful move beside a cancelled appointment at its start asks on its own item: on the cancelled one a No could not give the cancellation back.
- An item without a day takes one only from a mail that is no change or cancellation.
- A mail older than `mail_at` replaces nothing: on the item's day and time it fills empty fields (a cancellation fills none). At the start the item was moved from, or as that same move read again, it changes and adds nothing; at any other day or time it is its own item, always, also when it moves an appointment away from a start where a newer mail puts one (a visible stale double is accepted over a hidden appointment). With only the old day known, the first older mail on that day is superseded and gives its time; the next one at another time is added. Accepted as rare: with two appointments that day the wrong one can be the superseded one; and an older move that names only the old day, read a second time after a later move, is added (a visible double).
- One run reads newest first and saves in order of arrival (below). Accepted: when the first mail is known and two later ones are still read newest first (a second mailbox, the backlog, a restore), an item can stay at a start that is no longer true: the old one beside the last one, or the new one "changed" beside its cancellation. An item the owner edited that is the double of an open question stays: a later mail about that start changes one of the two or neither. An edited item that asks about a new start stops asking when a confident mail moves or cancels the item itself, and that new start is then not shown. A second dayless cancellation in the same words is taken for a repeat.
- `src/integrations/mail/__tests__/sequences.test.ts` reads every short sequence of such mails and holds these rules as eight invariants, with the accepted exceptions by name. A new rule starts there.
- A deleted item's time still counts unless the owner moved it (then a re-sent confirmation does not bring it back).
- A done or dismissed item ignores a mail it matches for its own day (a dayless mail only while that day has not passed); another time or day is a new item, and another day takes the number. The change itself still goes through `refreshOrMove` (C4), so an owner edit wins and only the chip changes.

## 24 Dec 2026: Clarity C10, the final fix wave

**A mail run** (`src/integrations/mail/sync.ts`). A mailbox lists newest first; reading, triage, extraction, orders and invoices keep that order. Two things wait:
- Appointments and to-dos are saved in order of arrival (of two at one time the later listed is the older), as soon as no more mail can be triaged, else after the backlog. A mail is marked triaged after its save, also after a save that failed; a mail that wants no task at once. Alerts are looked at once per task, after all saves.
- Refunds are applied oldest first, after everything else, because the order is an older mail. Before them the receipts meet their bank rows (`rematchReceipts`), because a refund changes what they are matched on. Their mail is marked read only then. A refund whose order is not stored is noted and done with when the run read every mail; when it did not (an error, no model), its mail stays unread and the next sync, whose window has not moved, reads it again. There is no other retry: an order that comes in through another mailbox read later in the same step is still missed.
- Both also run when the run stops on an error. A run that is killed loses nothing it had not saved: those mails are still untriaged or unread.

**Refunds.** The mark of an applied refund is the hash of provider and message id, as for tasks, so it survives reconnecting the mailbox; marks in the old form (with the mailbox row) still count. The same amount on the same receipt within 14 days is one refund ("on its way", "paid"). Accepted: two truly equal part refunds within 14 days count once. "Reset mail" and "Reset receipts" forget the marks with the receipts, so a refund mail read again beside its order counts. A refund without an order number is never of an order placed after its day. A mailbox connected before the bank, with a partial refund: solved below, "which row a receipt or refund lands on".

**Invoices and the owner's amount.** `invoice.newest:<id>` is also set to now when the owner changes the amount (the edit sheet, "Update amount"), so an invoice that arrived before that never undoes it. A newer invoice closes the cost's open invoice questions when it is surely that cost's or asks itself; Yes writes only while the cost still has the amount the question was raised on. "Update amount" marks the cost as edited, so detection does not withdraw it.

**Price rise.** An open rise closes at the next payment at about the recorded amount, in its window or any time later. That frees its key (the row's own id goes behind it), so the same new price is told again when it comes back. A rise closed by a newer one or by the owner's own amount keeps its key: that price is told once.

**A fixed cost that ends** (deleted, no longer active, "Yes, end it"): pending `commitment_due` and `contract_expiring` go, open missing, price rise and invoice rows close (`endCommitmentAlerts`), and the notifications are scheduled again.

**Dedupe keys.** `bank_session_expiring:<connection>:<end date>:<step>`: every consent is announced. A one-time repair (`alerts.consentKeys.v1`) gives the rows of the consent that runs now the new key; rows of earlier consents keep the old one, which nothing reads. `budget_alert:<category>:<period>:<limit>:<percent>`: a corrected limit speaks again; a row under the old key (without the limit) keeps its step and the lower ones quiet for the rest of its period. A debit that raised a price rise raises no `unusual_transaction`.

**When the data was last updated.** With a bank connected, Today's line and `stale_data` read the oldest `last_sync` of the connections that are not revoked (`oldestBankSync`), so one bank that answers does not hide one that does not. A connection never synced yet is left out while another has a date. `lastSyncAt` (the run's own time) is used only without a bank.

**Banks.** The chip on Banks and on a bank's page is one function over `bankStatus`: Today's 14 days, in Amsterdam calendar days. A request to the aggregator ends after 30 seconds (90 for the one that spends the consent code, which works once) as HTTP 408; it counts for the daily limit, because the bank may have been asked. Reconnect without the bank application (after a restore) opens Add bank, where it is set up. The bank chosen there is a second connection that takes the accounts over; the connections that held accounts before and hold none after it go, with their open consent rows and any renewal still open at the bank. One that never had an account stays. All pages of one account's fetch are stored in one transaction: a fetch that stops half-way costs one of the day's four calls and stores nothing, and the next one starts where it did. The fetch starts a week before the newest booking that came from the bank or a statement; a `manual` row (a pay-later order's spend) does not count.

**Not done, on purpose:** a sync that is cut off loses a price rise until the next payment.

## 24 Dec 2026: Money outputs (Clarity C5)

Binds `docs/superpowers/plans/2026-10-05-clarity-C5-money-outputs.md`; screens in `kompas-ui-spec.md` §5.18–§5.18c.

- **In, Out and Kept are account truth**, defined once in `src/data/repos/money.ts`: what came into and left the account, without transfers between own accounts or to own savings. By category sums to Out to the cent.
- **A pay-later order is in Out when its instalments leave the account**, under Buy-now-pay-later, not on the order day under its own category. The order's own row (`source = 'manual'`, written only by `recordPurchase` and `bookReceiptSpend`) never left the account, so it counts in no Money figure and does not start the history. By shop and By product still show the order in full on its order day; By shop leaves the provider out, or the order would count twice. Today's left to spend is unchanged.
- **A refund lowers Out.** The Refund category keeps its stored kind `income`, but its rows count in Out with both signs, as variable, and not in In: a returned jacket is not income. This is the one exception to the plan's "In = credits of kind income". A tax refund filed under Refund lowers Out too; filed under Income it is In. By category shows Refund as its own row, below zero, with a minus and no share; the other shares are of what was spent before refunds.
- **The same days are compared.** An open period counts the one before it only as far as this one has come; a closed period counts the whole previous one, and so does its summary. Nothing is compared when the bank history does not cover all the compared days.
- **The demo figures add up (F30).** In 3.300,00, Out 2.472,70 (Fixed 1.830,00 + Variable 642,70, Today's own figure), Kept 827,30; the plan's 2.480,00 did not sum to the demo's categories.
- **What left Money (F37, owner).** Breakdown, Trend, Planned vs actual, Groceries and Receipts from e-mail; Accounts and balance came in.
- **What left Compare (F41, owner).** "Same period last year" and "median of 6". The summary "Where did the money go?" stays under Compare on What changed, about the current period only.
- **A product's prices do not follow the picker:** "Cheapest now" and "× per period" are about today, over this period and the twelve before it.

## 24 Dec 2026: which row a receipt or a refund lands on

No migration, no text and no screen changed. The matcher is `src/match/receipt.ts` with `src/services/sync/steps/rematchReceipts.ts`.

- **One receipt per debit.** Of the receipts that would take one debit, the one whose shop the bank row names has it, then the nearest day, then the order placed last (a cancelled order is older than the one that replaced it). Two that only have its amount leave it alone; the owner can link either. A link is never moved or cleared by itself, so an order read after the debit was linked does not take it over.
- **The amount alone** links a receipt only to a row with a payee: not to a cash withdrawal, a transfer to an own account, or a new row that post-processing still has to name (the same sync names it and matches again). A payment service's new row (Mollie, Adyen) still links at once, because it takes the shop's name from the order before it is categorised. Before, such an early link kept the row without a shop and a category for good. So a debit that is refunded in full counts in Today and the budget until its credit does, and a credit filed under Refund never does there: € 100 bought and refunded in a later sync shows € 100, where it showed € 0 before, only because the purchase was not counted either; € 0 is right. Accepted until Today takes refunds off (C6). Shops and Money are as they were. One exception: before a run's refunds are applied, a new row may be taken by its amount, so that a full refund strikes it. A new row struck that way stays without a name, with every total as before, until Today takes a credit filed under Refund off the variable spend, as Money does (C6). **C6 did, on 25 Dec 2026: the exception is gone (last section).**
- **A part refund before the debit.** The matcher looks for what the mail said was charged (`raw_json`); on a link the order has that total back and the bank's credit evens it out. A debit of what is left links by the shop's name only.
- **How far back.** 93 days: what a first connect reads and the days a debit may be off. New bank rows older than that make one pass over every open receipt.
- **A part refund of a pay-later order** lowers what is owed, its own spend row, its total and its instalments, the last instalment first (what each provider does was not checked). Parts that make up the whole price are a full refund.
- **A pay-later order without a spend row** (no account yet, or after "Reset transactions") is one purchase in Shops: its receipt's, on the order day. The mail step books the spend once there is an account.
- **"Reset mail" and "Reset receipts" keep what is owed.** An order read again takes its own debt back: same provider, shop and first due day, and made on or after the order's day (Amsterdam). The due day alone is not enough: pay later on 1 Oct and the first of three parts on 31 Oct share one, and so do orders with a printed due date. Without an equal amount only a lower debt is taken, the highest of them, because a refund only lowers one. It says what the order says, and the refund mails are read again too. The debts are not deleted with the reset, because the payments stay and would then pay off the new debts. An amount the owner typed stays: only then does the order's own table stand beside another amount. Not recognised, so owed twice as before: a debt whose shop the owner renamed or whose amount they raised, one without instalments whose amount changed, and an order whose mail names a day after the debt was made. Taken by mistake: a second order of the same shop, day and due day, of the same or a higher amount, that is first read after the reset, when the first one is never read again. An amount lowered by a part refund before this update counts as typed when "Reset transactions" had deleted the refund's mark before a later "Reset mail": the refund then goes off twice (€ 40 owed instead of € 70).
- **Once, at the first sync** (`repairPayLater`, marker `liabilities.payLater.v1`): part refunds from before are carried through where the refunds explain the difference to the cent; a debt without its order beside the same one with its order (same provider, shop, first due day, plan and amount) goes; rows filed without a name are filed again; every open receipt is tried once. Every debt it touches is in the log, by id only. It keeps both debts when the owner deleted an order of that shop and day, and when the order's first mail came in after the other debt was made (without its mails: when the order's day is later), because then that debt is another order's. The first of the two rows stays and gets the order, so a run that was stopped can start again. A financing table, which holds the interest, is not lowered. What it cannot tell: the debt of a real order that is never read again, beside an equal order whose mail was already in the mailbox when that debt was made.

## 25 Dec 2026: known problems (money figures)

No migration. Two one-time repairs at the first sync, each with its own marker, each safe to run twice, each changed row in the log by id only.

- **A period is found by its payday's month**, not by the month its salary came in: the salary of 1 November can come on 30 October. Before, a payday on day 1 to 3 with a salary paid early gave a period of 0 days, and the health run looked at the same period for ever. An open period's row ends when the salary dates say now.
- **The usual day of a series** (`typicalDay`) counts on across a month's end: 30, 31, 1 and 2 are neighbours. A fixed cost has the middle one. An income has the day that leaves the fewest salaries out: a period follows a salary up to three days early, never late, so of the days from the middle up to three later it is the one with the most salaries on it or up to three days before it, and the earliest of equals. One late salary (30, 27, 30, 30, 1, 30, 30, 28: the 30th) does not move the payday; the latest day, tried first, did, and left a period without a salary. A yearly series keeps a day of its month. Repair `recurring.day.v1`: a detected row whose day is 8 to 23 while every booking of it was near a month's end, on both sides. Not a row the owner made or edited; the payday follows only when the app chose it (`payday.source`), and closed periods keep their summary. "Did not come through" rows of a repaired cost are closed. As before, a payday the app chose can also move at a later salary. Accepted: one booking in the middle of a month (a bonus on the 15th) turns the rule off for that series.
- **Which order a pay-later payment paid** (`engine/outstanding.ts`). The payments are taken day by day. One of exactly an instalment paid that one, the nearest due day first; any other, and what is left of it, goes to the oldest order still open, by the day it was placed. Each is placed before the next is looked at, so a payment that could pay something is never lost: without refunds the total is what was ordered less the most that these payments can pay (a property test says so). A payment pays no order placed more than three days after it, so payments for orders Kompas never saw pay nothing. **Not an order added by hand:** the owner may add an old one with payments already made, so any payment can be for it. What was paid on an order that was refunded, or above a price a part refund lowered, pays no other order; after that refund, and on one due day, an order that still owes the whole payment goes before one that owes less (two orders of € 100, € 50 of one refunded, then € 100 and € 50 paid: the € 100 is the other order's). The orders refunded in full are read from their receipts (`refunded_at`, `payment_method`, `raw_json`); their debts are not kept. Worked out anew at every change, because a payment is often recorded after the refund. Accepted: one debit for several orders matches none of them and pays the oldest; the payment of an order whose receipt is gone (deleted by the owner, or a reset and too old to be read again) goes to other orders. Repair `liabilities.derived.v2`: the derived figures are worked out once more; a typed balance stays.
- **The day an order was placed** is the earliest of what is known (`placedOn`): its receipt's day, its first instalment, the first mail about it. Mail is read newest first, so a reminder that names no order day makes the receipt, dated by its arrival, and a receipt's day never changes; the instalments paid before that reminder did not count. A mail points at its receipt before the debt is made, and an older mail read later has the debt worked out again.
- **A balance the owner typed** falls with a refund by what was still open of the order: when the order was placed up to the day the balance was typed, and the refund's mail came after it, by the time (also when the owner confirmed the refund in the Inbox). An order placed later never raised it. `liability.<id>.typed` keeps when it was typed and which refunds were taken off, so "Reset mail" takes none off twice. Accepted: a payment and a refund of one order that arrive in the same sync are both taken off; one mail that refunds two orders of the same amount counts once.
- **An edited debt.** A new amount is shared evenly over the days of the order's table; a new plan has its own instalments from the first due day. `liability.purchase.<id>.typed` keeps when, and the order read again after a reset leaves amount, plan and instalments alone; so does a refund whose mail is older, because it was in the amount the owner typed. Not when the whole order was refunded: then nothing is owed. The old sign (the order's table beside another amount) counts for rows from before, not for a financing debt: an earlier version lowered only its amount with a refund. When those were typed is not known; the day the debt was made stands for it.
- **A pay-later mail that names no order day** takes back only a debt of the same shop, due day and amount. **A later mail read first** that did not say how the order was paid no longer keeps the confirmation from making the debt (`waitsWithoutMethod`: the receipt still waits or was struck by a cancellation, its method is unknown, the owner left it alone).
- **A refund without a number, several orders of that shop and amount:** the one paid as the refund says, else with the most of its items, else one that a mail said was cancelled, else one that was charged, else the latest. No question: for orders paid the same way every total is the same.
- **A cancelled order.** Only the mail's subject says so (`isCancelledOrder`: an order word and "geannuleerd", "annulering", "cancelled"); neither the model nor the classifier is asked, and the prompt is unchanged. The model reads which order.
  - **Only an order paid at once, for which nothing was charged, leaves Shops.** A subject line never takes a debt away, because nothing brings it back: an order paid later stays as it is until its refund mail comes. That it is paid later may be learned after the cancellation, when no mail had said how it was paid (the owner lets Kompas read the provider's mail later): then the order comes back and its debt is made. An order struck so shows as refunded; there is no word of its own, because that needs a column.
  - In doubt nothing happens: the return, the delivery or the payment that was cancelled, a part of an order, a request, a warning, a condition, another amount, only some of the lines, more than one order that fits (one that was cancelled before counts too), an order with a bank row, an order with a newer mail, a cancellation that itself names a pay-later method. It waits for a run that read every mail, because an older one may say that the order is paid later.
  - `receipt.cancelled.<id>` keeps when that mail came in, for as long as only a cancellation struck the order. It counts again when a debit that names its shop comes within the matcher's days (after every order that still waits: the same is often ordered again), or when a newer mail is about it. **An order paid by credit card or gift card has no debit, so only a newer mail brings it back.** Its refund mail is noted on it, not on the same order placed again.
  - **Orders cancelled before this version stay in Shops**, until the owner deletes the receipt: a repair by the subject alone could not be undone.
  - **Not done:** an iDEAL order without a debit keeps counting (a purchase that disappears is harder to notice than one too many); an order whose payment failed without a cancellation mail too: the owner can delete the receipt.
- **Arabic on Android:** a text's box has 4 px more below its last line, taken from its margin, because Android cuts what is drawn outside the box (the dots under a final ya).
- **Arabic lines joined with " · "** (`dotLine`). Android takes a line's direction from its first letter. A line that begins with a Latin name ran left to right, and the dot stood beside the digits of an amount: the Arabic zero is a dot, so "Zalando € 103 ·" read as 1030. Such a line now begins with a right-to-left mark and each part is an isolate of its own: Today's Outstanding, a product's line in the price sheet (there the last price also stood away from its own word), the cash the assistant asks to log, a failed run in Diagnostics. Dutch and English are unchanged. **Not solved, because no direction solves it:** right to left, a part that begins with a number has its digits beside the dot before it (a wish, "NAME · € 80"; "14 Sep" after a name; the instalments in "How is this calculated?"), and the prototype has the same. That needs another separator in Arabic, which is a design decision.
- **An Agenda item that is gone** (an old notification): the sheet closes and says "Item deleted". A deleted mail item's row, which stays without its text, counts as gone.

## 25 Dec 2026: Clarity C6, Plan

Migration 0045. Left to spend gives the same number after the update, apart from what is **bold** here.

**Yearly and quarterly costs**
- **They are set aside for, a little every period.** A yearly cost counts a twelfth and a quarterly one a third in every period, not all of it in the period it is due. In the first year that is not enough: on the day of the update nothing had been set aside for a bill of next week. So in its own period a bill also counts for what was not set aside (its amount, less what was set aside since the update, since the cost came into the plan or since its contract began, whichever is the last), as a row with its name under Fixed costs. After a whole year, or a quarter, nothing is left of that, unless the owner typed less than a twelfth or a third: what a whole year, or quarter, of that amount leaves counts in the bill's own period every time (`unreservedOf` in `engine/budget.ts`; the day is `commitments.reserve_since`). Empty means calculated, a typed 0 means "nothing": then the cost counts in full when it is due. A contract that is over or has not started sets nothing aside; a debit outside the contract still counts, in the period it came.
- A bill counts once: a debit that comes in the period before or after its due day belongs to that due day.
- **A detected quarterly cost had no month, so it was counted in no period.** It takes the month of its last payment, or the month next to it when that payment slipped over the month's end; the day is worked out first. With 8 to 22 days between the two they are not one bill: no month until the owner picks one, and the money is set aside all the same.
- The old yearly costs ("potjes") became fixed costs with the same amount set aside. They are estimates until the bank shows such a payment, also after the owner corrected one: set aside every period, "Likely" in Due and the Agenda, one notice 30 days ahead. They are no bill (correcting a guess does not make it payable): not in "still to pay", no critical alert, no "did not come through", not in Health's fixed share, and not to be shared. Only one made monthly, or with 0 set aside, is a cost like another, because it would count nowhere.
- **An old yearly cost of the kind "income" was never money to set aside.** It is a yearly income now, without a day and a month, because its sheet could not store the real one; it counts in no period until the owner picks the month. One with the name of a yearly income already known is only switched off.
- A quarterly bill not seen for more than 106 days, or a yearly one for more than 380, says "not seen for N periods" in the lists and on its page. A linked debit counts as seen, so a bill marked by hand, or one billed by use that detection does not recognise, does not say so while it is paid. It is still set aside for: only the owner knows whether it is over, and then deletes it.
- A detected yearly cost of the 1st that the bank had booked on the 31st before stood a month too early (or the other way round); 0045 puts it in its own month, and closes the question and the reminders about the old one. It also takes away the coming morning notices, whose amounts were worked out by the old rules; the first sync writes them again.
- One bill under two names (a potje and a detected cost) stays twice. A name cannot decide it; the owner deletes one.
- A cost typed by hand or an estimate, and a debit of the same name, become one cost, also with another frequency when the amounts agree per bill or per year (2 %). The bank gives the frequency, the day and the month; the owner's label, category, amount and set-aside stay. Only an amount that is still the calendar's own is replaced. A monthly cost typed by hand takes the bank's day only when none was typed or it is more than 7 days off. A typed cost stays "Certain".
- The old tables stay, switched off, so a later migration can still read them.

**Due, and "Left after"**
- Due and the Agenda have one source (`data/repos/payments.ts`), so they always show the same payments on the same days.
- A bill is paid when a linked debit lies within 7 days of its day, 14 for a quarterly or yearly one. The same rule holds for the alerts, for "still to pay" on Today and in Fixed costs, for the notice that a cost is at risk, and for the fixed costs of a period that closes (known problems, part two: the rent of payday often goes off the day before, in the period before). A debit of the period that is near no due day pays its first open bill. Left to spend asks something else on purpose: it counts a bill in its period whether it is paid or not.
- A period that began with an early salary can be longer than a month, and a monthly bill can fall due in it twice. Both are to be paid, so "still to pay", the lists, "at risk", Due and a period that closes hold both. **Left to spend takes it off once** (also an instalment): until the salary came the first one was in the period before, whose money is still on the account; twice would hold back a whole rent at every early salary. **Not so when the payday itself makes the period long** (K-13): with a payday on the 29th to 31st, a bill just before it falls in no period of a short month and twice in the next. Nothing was held back for the first one, so both come off. The rule for both (`ownDueDates`): a bill before the payday itself is of the period before, when there is another one.
- Left after = the balance, plus the income expected by that day, less the payments so far, the savings Kompas asks to move by that day and an amount for each day until then. Days up to the period's end take this period's amount per day; later days take that of the period they lie in, worked out from its own costs, instalments and savings (C7, C-17).
- The savings are what is left to be moved in this period, from today on, and the whole amount again on the first day of each later one. **Moved to savings is one thing everywhere** (`SAVED`, `data/repos/engineInputs.ts`): Due, Today's "Move € 250 to Buffer", the notice "Savings not seen this period", Health and Money's Saved. Due alone leaves out what went to an account that counts in the budget (C7, C-68: `SAVED_AWAY`), for that is still in the balance. It is a debit to a savings account of the owner, to an account without a connection that the owner took out of the budget (a statement does not say that it is savings; a connected account has its kind from the bank), or one filed under Savings, because banks often do not share the savings account. A debit of a fixed cost is not: that is a bill. In, Out and Kept do not change, and a closed period keeps what it has stored.
- **An income that is not booked on its day is still to come**, for five days after it (K-12, `engine/incomeDay.ts`): a payday on a Sunday is booked on the Monday, and until then every row was a salary too low and said "Not enough". Only an income that the bank has shown in the last 45 days, so not one that is typed by hand. Not when the same payer paid something on the day or after it, however little: that is what there is. Nor when a payment of at least half of it came, from ten days before the payday on, that belongs to no income and is not from an own account (I-1): with a new account number of the employer, or while a sync is going, that is the salary, and Due would have it twice. The notices "at risk" and "instalment due" add the same amount (`lateIncomeCents`), so they do not contradict Due; from the sixth day on they come. "Fixed costs are covered" goes by what is on the account: a warning may wait for the salary, a reassurance may not. The price: when a job stops, Due counts on the salary for five days more.
- **Savings that were moved with an early salary are the new period's** (K-12): from the day the salary came, when that was 4 to 10 days early, Due and the notice "Savings not seen this period" count them for the payday that is coming. A transfer of the week before a salary that came on its day is still the old period's. Money, Health and a period that closes go by their own days, as they do for the salary itself: with only the savings moved over, one period would have saved without an income.
- **The sheet behind "Due this period" says what else comes off** (K-12): the amount per day, and the savings still to be moved, or those of the next payday. Without it nobody could follow the figure of a row.
- "Income not received yet" takes any payment of the payer from payday on, also less than half of the salary: hours change, and a job starts or ends. Before payday half of it is needed, as before.
- **An instalment without an order** (a credit card, a loan) is paid by a debit within 7 days of its day, as a monthly fixed cost is (C6, M-4). Debited early, it is not listed again; late, it comes off from the start, for those 7 days and only when the bank showed a debit of that debt before. Outstanding and its notice go by the same rule.
- A loan with a known balance ends when it is paid off, so the periods after that have more per day. Of the instalments still to be paid, no more comes off Left to spend than what is owed.
- An income that came up to ten days before its day is in the balance, and its payday adds nothing: every income, not only the salary (C7, C-13). A credit is an income from half of its amount on (C-22). The same holds for the salary that starts a period up to three days early: a small payment of the employer does not. "Income not received yet" looks from ten days before the period on, too: a salary of the week before Christmas gave a false critical notice.
- A better rule takes no notice away. A false "at risk" or "not received" from before the update stays in the Inbox until it is cleared.
- Bills whose day has passed without a debit come off from the start, inside those 7 or 14 days, but only costs the bank can match. Of an order paid later, what is still open is found per order, never from the provider's balance, so a typed balance hides no new order; late parts of one provider together are at most its known balance.

- Every account has the switch that takes it out of the budget (C7, C-25). One without a connection, from a statement or of a bank that was disconnected, has it on the page behind "Imported statements". An imported account counts until the owner switches it off: a statement does not say that it is a savings account.
- Certain is a contract, an instalment, or a cost the owner entered or edited. The plan also called a payment certain after an announced debit or an invoice by mail; that is not built, so a detected cost with an invoice stays "Likely".

**The rest**
- Coming up on Today is the next three items of the Agenda, whatever they are, so the two never differ.
- Health is a section of Savings. The Buffer is counted in months of usual costs: this period's fixed costs and the median variable spending of the last six closed periods.
- While Today is in its first run, or without a payday, Plan and Due show no Left to spend.
- The plan proposal leaves instalments out: the medians of the categories hold those orders already.
- **A fixed cost keeps its stored name** when the owner did not change the text. The sheet shows a seeded Dutch name in the language of the app; saving that text renamed the cost for good, also for a partner.
- The heading of Yearly and quarterly is the engine's `setAsideCents`, the same figure as "Yearly fixed costs" under Left to spend.
- The page of the yearly costs, Goals and Health of their own are gone; their addresses still work (`src/navigation/legacyTable.json`).
- The visual job writes the ratio of every frame in its log (`KOMPAS_RATIO_LOG=1`): the gate lets 2 % pass, which hid rows that stood 2 px off.

## 25 Dec 2026: Clarity C6, what C5 and the refund task had left

- **Left to spend takes a refund filed under Refund off the variable spend** (P-11), in the period the money arrives, as Money takes it off Out. Not one that belongs to an income or a fixed cost. More back than spent is nothing spent, never below.
- **A new debit that a refund struck in the same sync gets its shop and its category** like any other row; one left without them by an earlier version gets them at the next sync.
- **The money of a refund that a mail ties to one debit is filed as that debit is** (T12b-a, `fileRefunds`): € 100 of clothes bought and refunded was € 100 in Clothing and − € 100 in Refund, and the budget of Clothing stayed used. Only a credit of exactly that amount, by the shop or a payment service, from 14 days before the mail to 45 days after it, never before the debit; the nearest to the mail, each once. Not one that the owner filed, nor of a payer that the owner files under Refund, and not when the debit is a fixed cost: that would take it out of Left to spend. An order that nobody has sorted yet takes its refund along once it is sorted. **In past periods of Money** the amount moves from the row Refund to the category, in the period the money came back; Out, Kept and Left to spend stay the same. A period that has closed keeps its stored figures. Without such a mail the credit stands in Refund, as before.

## 25 Dec 2026: a person whose name reads as a company's

- **The fault.** A payee's name goes to the classifier or the owner's model only when it is a business's. `isBusinessName` said so when any word of it was a legal form, so "J. van As", "Ab de Vries", "Maria de Sá" and "Hr B.V. Jansen" were companies, and their names were sent. **What was sent before this cannot be called back.**
- **The rule now, one function (`isBusinessName`, `src/normalise/merchant.ts`), in doubt a person:** the legal form is the last word and another word stands before it, or the name starts with Stichting, Vereniging or Coöperatie. AB, AS, SA, SE, AG, Oy, ApS, KG and Inc (İnç) are names too, or too short to trust: they count only right behind a word that says company (Bank, Holding, Group, Payments …). A name with Hr, Mw or Fam. in front is a person's, and BV, NV or CV behind a comma are initials ("Jansen, B.V.").
- **Who holds an account is not who gets the money.** Of a name with two parties (via, inz., namens, t/a, en/of, t.a.v., p/a, penningmeester, a dash between spaces, a bracket) both must be a business or collect for one, so "bunq B.V. inz. L. Jansen" is withheld and "Winkel Noord B.V. via Mollie" goes. A payment request and a payment service alone (Tikkie B.V., Online Payment Platform B.V., Stichting Derdengelden …, Remitly, Adyen N.V.) say nothing about the payee and are withheld. The list of services is short and never complete.
- **The price.** Some real companies are withheld with them: Allianz SE, Zalando SE, Siemens AG, Nestlé SA, Spotify AB, "Acme, Inc", VOF De Hoek, N.V. Nederlandse Spoorwegen, Shell Nederland B.V. Rotterdam. They are still filed by their descriptions. "Klarna Bank AB" and "Ziggo Services B.V." go as before. "Stichting Bewind Lisa Jansen" cannot be recognised, and goes.
- **A payee known by its name only** (a payment service collected, or the statement has no account number): one place decides for everything that is sent, `personNamedKeys` in `services/stores/identity.ts`. It is a company's when one payment to it was made by card or was a direct debit, because a person has no card terminal and cannot collect; or when the name is a company's. Everything else is a person's: a transfer, a payment request, a row in which the bank does not say what the name is (Rabobank, Triodos, bunq, Revolut), a debt the owner typed. So "Netflix" by direct debit goes and "Netflix" by standing order does not; it is still recognised by its amount, dates and category. "Tikkie" alone names nobody, and goes.
- **Only the bank's own words count.** The card payment and the direct debit are read where the bank or the import puts them, at the start, or by the collector's number. In a file without labels the text is what somebody typed, and a friend can type "incasso huur".
- **In a description** both names of such a payee are masked, the one the app shows and the one the bank wrote ("Mama" and "L Jansen"), and the `/NAME/` field like "Naam:". What somebody typed in the rest of it can still hold a name.
- **A fixed cost the owner typed** is offered for an invoice by mail with its category and amount; its label ("Huur Lisa Jansen") goes only when it is a company's name.
- **The pages say what is true.** Settings → Assistant said that the Assistant sends the names of people you pay (until it sent codes, see below), and says that a name in a description, a mail or a receipt can go along. About says where the data is, "on this phone, not on a server of Kompas", and points to that page; "Your data stays on your phone … processed locally only" was untrue as soon as a service was switched on.

## 25 Dec 2026: the tests run on the phone's SQLite

- better-sqlite3 is pinned to 12.4.1, which holds SQLite 3.50.4. The phone (expo-sqlite 57) has 3.50.3; the tests had 3.53.4, which takes statements that the phone refuses as a whole. No statement that the tests run is refused on 3.50.4. `sqliteVersion.test.ts` fails when the version moves; it moves together with expo-sqlite. The web build has 3.49.1, for which C8 brings a test of its own.
- One test failed on it, "a failing insert rolls the whole seed back". **The rollback works**: every table had its rows back, in the seed and in `atomic`. The error of better-sqlite3 12 is no real `Error` for Jest, whose `rejects.toThrow()` then says that nothing was thrown. The test asks for the error's code now, and `atomic.test.ts` has a real rollback.
- Version 12 has no binary for Node 26. On a PC with it, install with `npm ci --ignore-scripts`; the tests run on GitHub, on Node 22.

## 25 Dec 2026: codes for people in the Assistant (known problems, part three)

- **The names of people do not go to the owner's model, and the owner still reads them.** What is sent has a code, `[p-1]`, in place of each name: the question, the earlier messages of the day, every result and error of a tool, and the question that goes to TypeSafe. What comes back is turned back before a tool runs, before the owner is asked to allow something, and before the answer is shown and kept. The thread on the phone has the names (`integrations/llm/people.ts`, `chat.ts`).
- **One list of names** (`services/people.ts`): the household, the owner (by the transfers between own accounts), and every payee that may be a person by the one rule for payees, by the name the app shows and by the bank's. The household part has the shape of the translation's list, so that the two become one.
- **A set of codes serves one question** with all that goes along with it. A name has one code in all of it, and nothing is kept: the next question sends everything again and makes its own. Not the word "person": a payee in doubt (the tax office by transfer) has a code too, and the model sees its category.
- **The name field of a payment is a code as a whole when the payment may be a person's**, also when it is a surname only ("Jansen"). The tool marks it (`PersonName`), because only the tool knows the payment; as plain JSON the mark reads "(name withheld)". That holds for the name field only: a label ("Huur Lisa Anker") is safe by the codes alone, so only `chat.ts` runs a tool. A label that as a whole is a payee's name is a code too ("mama": a fixed cost that Kompas found is called as its payee), but not the word of a category ("Huur").
- **A first name on its own** is a code when the full name is on the list: a whole word, with a capital, or in any case in the owner's own question. It has a code of its own, never that of one of two persons called so, and comes back as the word that was written. A word that has a code counts in small letters too, wherever it comes next: the answer holds "lisa" as the owner typed it, and goes out again with the next question. Not inside the name of a company ("Albert Heijn"), and not a word of a category ("Huur").
- **An everyday word is no name** (`config/everydayWords.json`: the months, "ben", "can", "max"…): never in small letters, not with a capital at the start of the question, and a month not after "in" or a day, nor before a year (in "1. Jan: € 45" and "2026-09-12 Jan" it is somebody). Arabic has no capitals: there such a word is a name only when a payee that a tool gave that day is called so, and never in the owner's own question. So "jan" in small letters goes out as it is, also when Jan was meant; the page says that a typed name can go.
- **Who shares an account is on the list alone too** ("L. Anker e/o K. Mus"), and a name without its title ("Hr J de Wit"). A payment without a key is a person's until the next sync has given it one.
- **A surname on its own stays** in free text: "Jansen" is in too many shop names. The page says that a name you type can go along.
- **A code that was never given out is no name.** A tool is not run with it and the model reads why; in an answer it is left out. Something like a code in the name of a shop ("Parkeergarage P-1") has a code of its own, or it would come back as somebody's name. The prompt's example is `[p-0]`, which nobody is given.
- **The phone picks the payments that were meant.** The model reads codes, so it cannot leave out "Janneke" when the question was about "jan". The three searches of the Assistant give the names that hold the word as a word, accents aside, by the app's name and the bank's; only without any the ones that hold it inside another word, and then the result says so (`loose_match`). The search in Money stays as it was.
- A payee that was renamed today keeps a code for the old name too, which can stand in an earlier answer: the names that the tools gave today count as on the list.
- A row that has no name yet gives no name, never the bank's text. An error of the database goes without the values of its statement.
- **Not covered:** a name that is on no list ("Huur Pieter", paid in cash), and one with an Arabic prefix joined to it.
- **The mail check** and the model get the domain only of a sender at a public mail service (`config/publicMail.json`), where the sender is a person.

## 25 Dec 2026: what is shown (known problems, part three)

- **In Arabic a comma stands before a number in place of " · "**: the Arabic zero is a dot, so "الإيجار · ١٨٣٠" read as a number that begins with a zero. One rule at the place where amounts are isolated (`lib/format.ts`), so no text in the dictionaries changed; a dot between two words stays.
- **Large text on Today** (from 130 %): tiles that stand beside each other stand below each other, and an amount gets smaller rather than break (`lib/bigText.ts`, `TileRow`). An amount cut in two reads as another amount.
- **The words in the tab bar** grow to 140 % at most and stay on one line: five words share the width of the phone.
- **The amount per day in Today's chart** moves to the start of its line when today is under its place at the end, and the marker of today is drawn first (K-14).
- **A category or a bank that is not there** says so, with a way back; it was an empty page.
- "Bank and cash" in Money is "Your bank accounts": it never listed cash.

## 25 Dec 2026: the CI step on migrations asks for an answer

- `drizzle-kit generate` ends well and writes nothing when it could not compare: two snapshots with one parent (two branches that each made a migration), or a renamed column it wants to ask about. The step in `design-drift.yml` is green only when it says "No schema changes". Whoever merges later generates the migration again on the merged tree.

## 25 Dec 2026: Clarity C11, steps 1 to 3: honest prices

Binds `docs/superpowers/plans/2026-10-05-clarity-C11-shopping.md` (its first three tasks). Sources and measurements: `docs/stores.md` (Prices). No migration.

**The public price file**
- **It was taken for current and is not.** It holds no date. Compared with older versions of itself, the prices of Albert Heijn, Plus, DekaMarkt and Hoogvliet have not changed for over a year and those of Dirk and Vomar for over half a year; Lidl's rows come from a third site and most have no size. The whole file has stood still since 12 December 2026.
- **Only shops whose prices still change count**: Jumbo, SPAR and Poiesz (`checkjebon.shops` in `config/prices.json`; one word there brings a shop back). No row of another shop is kept on the phone.
- **A file price carries the day since which its shop has these prices**, not the day of the download. Older than 14 days it is no price. The shop is then not named as failed: it has no price, and the log says why.
- **No other source for now.** Plus, Dirk, Hoogvliet, DekaMarkt and Vomar have no current prices in Kompas. Another site offers them, but it would get every product word of a list, and its terms are no open licence.

**What the owner paid is a price too**
- One pack, before the discount, on the day of the receipt, at most 90 days old. It counts only where the shop has no counted price of its own, and always shows the receipt icon and its day.
- **Not a line Kompas doubts**: a guessed product, a receipt that does not add up, a day still to come, and an order that was cancelled before it was paid. Such a line stays in the product's history and decides nothing.
- Its size has to fit within 2 %: the usual size, else the one in the words on the list. With neither, what was bought last counts.
- A receipt line never leaves the phone: the classifier is not asked about it.
- "Cheapest now" on a product's page follows the same rules, for the last 90 days, and needs two shops to compare. "Price over time" stays what was paid.

**A check**
- The first question of every product at every shop goes first, within the same 120. Before, a list of 12 used them up on its first three or four products and the rest had no counted price.
- **What it says at the end.** "No connection" only when no shop's app could be reached. A shop that failed is named when it is left without a price, or when its app failed. A check without any price in which no shop failed says so, for as long as prices are kept (6 hours) and nothing was added to the list. One row per case in `ListDetail.test.tsx`.

**Not done, on purpose:** a plan chosen earlier keeps its amounts until it is chosen again (the rest of C11 shows their day); packs of different sizes are still compared when no usual size is known.

## 25 Dec 2026: Clarity C7, "Can I afford it?"

- **A yes needs both halves**: what is left to spend, of which at least half the usual amount per day must stay, and the money on the accounts, day by day as Due counts it. In doubt it is not yes. Pure, in `src/engine/afford.ts`; the sheet, the wishes, the reminder and the Assistant all ask it.
- **There is no answer from figures that are being read, read again after a change, or could not be read** (`src/hooks/useAfford.ts`), nor on a bank known up to more than a week ago, nor on a day that was not understood. The sheet then says what is needed first.
- **The sentences are data** (`src/hooks/affordLines.ts`): at most two in ink, the day or the amount and one reason; how it was worked out is quiet. A test holds every frame of the prototype, in three languages, against what the engine and the lines make of the demo.
- **Everything is read once** and worked out in memory: typing reads nothing. The buttons change after a pause of half a second, and until then the old one does nothing.
- **A saving plan is a goal that counts in its own periods only.** Its parts are counted by days (C-55). It ends with its wish; Undo brings both back whole (C-59). What it puts aside is not there for another thing, and is named when it is the reason (C-50).
- **"Bought at once" is a wish that nobody else sees**: it holds its place in Left to spend until the debit is in.
- **Which thing a payment pays** (C-62, `openWishes` in `src/engine/wishlist.ts`): what was marked bought in the month before, the newest first; then a wish with a saving plan; then the oldest wish. Closing the wrong one of two takes the price off twice and leaves a plan running.
- **What nothing ties together is asked in the Inbox** (C-63, `askWhatPaid` in `matchWishes.ts`): a thing marked bought, or a wish with a plan, whose price fits a payment within 2 %, with or without a classifier, from 3 days before it was marked to 31 days after. Not a fixed cost, not money to an own account or to savings. One question at a time per thing and per payment, the nearest day first, after a No the next. The price alone never closes anything.
- **What was bought counts whatever its payment is filed under** (C-76, `pendingWishes`): a payment tied to a thing that is no daily spending (under Housing or Phone, or not filed yet) comes off Left to spend in the period it was paid. Not one that is a fixed cost of the plan or goes to a pay-later provider: those have their own term.
- **The phone's notices follow the reminders that go, too** (C-61): a sync that takes one away plans again, and so does the first sync after the app starts, for Android keeps what an older version planned. A background task alone does not.
- **"Save as wish" is on every answer** (C-64, changes P-10). A wish that fits already is saved to be thought over: it comes up after the cooling-off as the owner's own day, so no sync moves it to the same evening.
- **A running plan is found by name and price in one function** (C-72, `planOfThing`): every word of the shorter name in the other, and the price within 2 %. Wishes know their goal; the sheet, `check_purchase` and the Assistant's first call use this. "Red shoes" are not "Blue shoes": what is put aside for another thing would be a wrong yes. The name of a plan goes to the model only when the owner's question holds it.
- **A debt with a known balance runs out in later periods as well** (C-67, `owedOn`): its last instalment is what is left, and then there is none.
- **Usual is without an income that only this period has** (C-70, `extraIncomeCents`): one of once a year, and the second of two that come every four weeks.
- **Due and the answer are one sum** (`dueInput`, `src/engine/due.ts`). Due knows by itself: the savings still to be moved, an income that came up to ten days early, the pace of every period, a thing marked bought, and what the saving plans put aside. The answer adds only what no page can list yet (`beyondDue`, `src/engine/afford.ts`): the others' part of a bill you pay, a share that changes in a later period, a cost typed by hand that the bank did not show, what you owe a member, rows newer than a balance, the days no bank row covers. A test holds every row of Due against what the answer reads; another works out forty households day by day without either.
- **What a saving plan has put aside comes off "Left after"** from today on, and its part of a later period on that payday, until the thing is bought or the plan stops. What was moved to savings is the other goals' first, and of this period only as much as was moved: the rest of theirs comes off by itself, and taken twice it would be too much. Money moved to a savings account that counts in the budget is still in the balance, so it is not gone: not for a plan, and not for the Buffer and the other goals either (C-68), or moving money between two accounts of the owner would turn a No into a Yes. Where the bank gives no account number, the same amount coming in on another account that counts says it. What was moved is counted from the start of the first plan that runs, or of one that ran beside it (C-73): what came back for that one had been moved for it.
- **The Assistant gives the sheet's answer and its reason.** When a saving plan of something else is in the way, or its money is why the accounts are short, it gets the amount and not the name (`check_purchase`).
- The old check (days of Left to spend, the category's budget), its rule and its sentences are gone, and so is the category picker's list with "—": only a fixed cost picks a category there.

## 26 Dec 2026: Clarity C7 and part three of the known problems in one tree

Where the two meet, most of it without a git conflict. Tests: `src/data/repos/__tests__/affordClosing.test.ts`.

- **A yes never counts on a salary that is not booked.** Due does, for five days (K-12); the answer says "Your income for this period is not in yet". So on such a day the rows of Due are higher than what the answer goes by, by exactly that salary.
- **What went to savings with an early salary is of the next period, for a saving plan too.** The other goals come first; what is beyond them is of the plans' next part (`aheadForPlans`). What a plan has in savings counts from the day the salary came with which it began, when that was 4 to 10 days early, and not from ten days before in every case: then the savings of the period before would pass for the plan's, and more would look free than is.
- **What is still to be moved to savings is named** when the accounts are short (C-60): "€ 250,00 has yet to go to savings, so it comes off." The sheet behind "Due this period" gives each saving plan a sentence of its own, beside the savings.
- **There is one `owedOn`** (`engine/agendaPayments.ts`), that of part three: it knows that a debit near its day has paid an instalment, so the day of the debit gives the same answer as the day after (N-3).
- **Payday 29 to 31 with a bill just before it** (C-69): the period before two such bills has none, and there a large thing can be a yes. That is right since K-13: both bills come off the period that pays them, so the accounts stay at zero or more to the end of it, and a test holds that to the cent. The period after it is a tight one.
- **"Already taken off" names a bill as often as Left to spend took it** (K-9, K-13).
- The names of bills whose amount is not known (`amounts_not_known`) go to the model with codes for people, as the label of a fixed cost does.
