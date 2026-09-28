# Kompas — work status and handoff

Last updated: 28 Sep 2026. This file records where every piece of work stands so it can be picked up later.
Rules for all work: `AGENTS.md` (§3 English source and strings, §6 providers/adapters, §7 performance budgets).

## Blocker to know first
GitHub Actions assigns no runners to this repository (jobs fail within 2 s, `runner_id: 0`). So CI checks, the
**Capture references** workflow (Windows reference screenshots) and the **Android APK** build do not run. Every PR
below was verified locally instead (`npx jest`, `npx tsc --noEmit`, `node tools/design-sync/check-drift.mjs`,
`node tools/design-sync/gen-strings.mjs --check`). When runners work again:
1. Run **Capture references** (workflow_dispatch) on `main`; it commits the Windows references (the en/ar ones still
   show the old number formats, and the new screens have none yet).
2. The **Android APK** workflow runs on every push to `main`, or start it by hand; it publishes "Kompas build N".
Check the repository's Actions settings and the account's billing or usage limits: a job that stops at start
usually points there.

## Merged into main
| PR | What |
|---|---|
| #24 | Side navigation drawer, TypeSafe Jev mail check, Te doen screen and task sheet, two AI choices in Settings |
| #25 | Backups include the receipt photos in year folders (they were skipped) |
| #26 | English first: English source, full Dutch and Arabic, numbers/amounts/dates per language, AGENTS §6 and §7 |

## In progress (being finished and merged now)
| Branch | Plan | State |
|---|---|---|
| `claude/perf-a` | Performance A (audit findings, AGENTS §7) | Done: indexes, per-write/per-sync query refresh, keyset pages + SQL search + virtualised lists (Transactions, Inbox, Todo, Outstanding, log), Today 11 statements (was 52) and the Outstanding bar fix (paid-off purchases no longer shown), shared cached Insights input, batched rollover, re-render selectors. Finishing: the permanent perf test suite (5-year seed, budgets, query-plan and render guards), gate. |
| `claude/stores` → `claude/stores-ui` | Winkels (`docs/superpowers/plans/2026-09-27-stores.md`) | Backend Tasks 1–6 done (store identity tables, no preset lists, aliases, one purchase per store across sources, Jev store checks, insight, chat tool, privacy for private names, payee type per IBAN). UI Tasks 7–9 done (list, detail, rename/merge/split). Finishing: Task 10 docs, visual check, gate. Merges as one PR (`claude/stores-ui` contains `claude/stores`). |

## Parked (built, not merged; pick up later)
| Branch | What | What is left |
|---|---|---|
| `claude/jev-everywhere` | Jev everywhere (`docs/superpowers/plans/2026-09-27-jev-everywhere.md`) **plus the central classifier layer** (`src/integrations/classifier/`, Jev behind one neutral interface; requests byte-identical). Done: Task 0 (layer), 1 (eval harness), 2 (recurring), 4 (receipt products), 6 (payment method, refunds, wishes), 7 (sender discovery, subcategories), 8 (tone guard, chat routing), privacy fixes. | Merge `main` in (after stores). Migrate the stores' `storeAi`/`storeQuestions` onto `classify()`. Task 3 (invoice → fixed cost), Task 5 (payments ↔ orders, uses the stores payee type), the deferred strings (Inbox questions `payment_method_question`, `refund_match_question`, `wish_match_question`; Diagnose labels for recurringKind, paymentMethod/refundMatch, wishMatch, senderDiscovery), Task 9 (thresholds from live evals, docs). Categorise should apply the stores' `maySendName` to transfer-named keys. |
| `claude/model-layer` | Central AI model layer (`src/integrations/model/`, one `generate()`, provider adapters; requests byte-identical; settings unchanged). | Merge after `claude/jev-everywhere` (both touch route/categorise/receipts). Migrate `storeInsight` onto `generate()`. Update `kompas-phone-spec.md`'s architecture sketch. |

## Not started (decided order)
1. **Adapter conversions** (from the integrations audit; AGENTS §6): SecretStore → OAuthProvider → BankAggregator
   (Enable Banking) → receipt-source de-hard-coding (lidl/ah/jumbo ids in UI/i18n/schema) → one pay-later provider
   registry (5 disagreeing copies today) → BackupStore → mail polish → camera/image store → platform shims →
   notifications copy → statement importers + bank app launcher.
2. **Performance B**: fonts embedded and Arabic faces only for Arabic, lazy sheets and `inlineRequires`, a light
   background-task import, backup encryption off the JS thread (scrypt + GCM freeze), zod locales and unused font
   files out of the bundle, foreground-sync throttle review.
3. Version bump (`app.json` 0.1.0 → 0.2.0) with the release build.
4. Later, on the owner's word only: Boodschappenlijst (shopping list), Sharing S1/S2, iOS.

## Where the details are
- Specs and plans: `docs/superpowers/specs/`, `docs/superpowers/plans/`.
- Decisions and rulings: `docs/DECISIONS.md`.
- Layer docs: `docs/classifier.md` and `docs/model.md` (on their branches), `docs/typesafe.md`, `docs/stores.md`.
