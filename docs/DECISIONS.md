# Kompas decisions

Answers from the owner and design rulings that the specs leave open. Each entry names the plan that binds it. Later phases append under a new dated heading; an entry is never edited, only superseded by a newer one that says so.

## 2026-09-17 — owner answers before Stage 0

Questions 1–14 are `kompas-phone-spec.md` §20; 15–19 were raised by the implementation plans.

| # | Question | Decision | Binds |
|---|---|---|---|
| 1 | Payday day, weekend behaviour | Payday is an **app setting** (IncomeEdit → "Dag"), default **24**. Weekend shifts follow phone spec §11.1: if a primary-income credit exists within `D−3..D`, the cycle starts on its actual date; otherwise on `D`. No separate weekend toggle. | Stage 0 Task 8 (cycle), Phase 2 (payday setting), Phase 3 (actual-credit rule) |
| 2 | Savings account for Buffer | ABN AMRO savings account exists; it is **included in the Enable Banking consent** and linked to the Buffer goal. Until Phase 5 the Buffer balance is entered manually in Goals. | Phase 2 (manual balance), Phase 5 (consent + link) |
| 3 | Credit card / ICS | **None.** No card liability, no card importer. | Phase 4, Phase 5 |
| 4 | Shared household costs | **None.** Every commitment and budget is 100 % the owner's; no share factor, no joint account. | Phase 2 |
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
