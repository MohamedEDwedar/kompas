# Kompas — work status and handoff

Last updated: 28 Sep 2026 (end of session). This file records where every piece of work stands so it can be
picked up later. Rules for all work: `AGENTS.md` (§3 English source and strings, §6 providers/adapters,
§7 performance budgets).

## Blocker to know first
GitHub Actions assigns no runners to this repository (jobs fail within 2 s, `runner_id: 0`). So CI checks, the
**Capture references** workflow (Windows reference screenshots) and the **Android APK** build do not run. Every PR
below was verified locally instead (`npx jest`, `npx tsc --noEmit`, `node tools/design-sync/check-drift.mjs`,
`node tools/design-sync/gen-strings.mjs --check`). When runners work again:
1. Run **Capture references** (workflow_dispatch) on `main`; it commits the Windows references (the en/ar ones still
   show the old number formats, and the newest screens have none yet).
2. The **Android APK** workflow runs on every push to `main`, or start it by hand; it publishes "Kompas build N".
Check the repository's Actions settings and the account's billing or usage limits: a job that stops at start
usually points there.

## Merged into main
| PR | What |
|---|---|
| #24 | Side navigation drawer, TypeSafe Jev mail check, Te doen screen and task sheet, two AI choices in Settings |
| #25 | Backups include the receipt photos in year folders (they were skipped) |
| #26 | English first: English source, full Dutch and Arabic, numbers/amounts/dates per language, AGENTS §6 and §7 |
| #27 | Winkels (stores): store identity across every source, no preset lists, AI names/labels/insight, list + detail + rename/merge/split, privacy for private names (plan Tasks 1–10 complete) |
| #28 | Performance A: keyset pages + virtualised lists (Transactions, Inbox, Todo, Outstanding, log), SQL search, per-write/per-sync refresh (query-key registry `src/hooks/queryKeys.ts`), 15-min foreground sync throttle, indexes (migration 0021), Today 11 statements (was 52) + Outstanding bar fix, shared Insights input, batched rollover, selector re-renders, permanent perf suite (5-year seed, budgets, query-plan and render guards). Transactions first page 1.2 s → 2.5 ms; Inbox 0.3 s → 4 ms. |

## In progress
Nothing. Every running piece is merged; no agents are running.

## Parked (built, pushed, not merged; pick up later)
| Branch | What | What is left |
|---|---|---|
| `claude/jev-everywhere` | Jev everywhere (`docs/superpowers/plans/2026-09-27-jev-everywhere.md`) **plus the central classifier layer** (`src/integrations/classifier/`, Jev behind one neutral interface; requests byte-identical). Done: Task 0 (layer), 1 (eval harness), 2 (recurring), 4 (receipt products), 6 (payment method, refunds, wishes), 7 (sender discovery, subcategories), 8 (tone guard, chat routing), privacy fixes. English first is already merged into it; Winkels and Performance A are not. | Merge `main` in (Winkels #27 and Performance A #28 are new there; note migration numbers). Migrate the stores' `storeAi`/`storeQuestions` onto `classify()`. Task 3 (invoice → fixed cost), Task 5 (payments ↔ orders, uses the stores payee type `payeeTypeOf`), the deferred strings (Inbox questions `payment_method_question`, `refund_match_question`, `wish_match_question`; Diagnose labels for recurringKind, paymentMethod/refundMatch, wishMatch, senderDiscovery), Task 9 (thresholds from live evals, docs). Categorise should apply the stores' `maySendName` to transfer-named keys. |
| `claude/model-layer` | Central AI model layer (`src/integrations/model/`, one `generate()`, provider adapters; requests byte-identical; settings unchanged). Based on the same commit as `claude/jev-everywhere`. | Merge after `claude/jev-everywhere` (both touch route/categorise/receipts). Migrate `storeInsight` onto `generate()`. Update `kompas-phone-spec.md`'s architecture sketch. |

## Not started (decided order)
1. **Performance B**: first the Winkels store hooks on the five-year seed (`useStores` ~75 ms and `useStoreDetail`
   ~78 ms in node, over the 50 ms budget: they read every receipt and linked bank row without an index —
   `src/services/stores/queries.ts`; the perf suite reports them without failing), then per-row updates in
   post-processing (77 statements), fonts embedded and Arabic faces only for Arabic, lazy sheets and
   `inlineRequires`, a light background-task import, backup encryption off the JS thread (scrypt + GCM freeze), zod
   locales and unused font files out of the bundle.
2. **Adapter conversions** (from the integrations audit; AGENTS §6): SecretStore → OAuthProvider → BankAggregator
   (Enable Banking) → receipt-source de-hard-coding (lidl/ah/jumbo ids in UI/i18n/schema) → one pay-later provider
   registry (5 disagreeing copies today) → BackupStore → mail polish → camera/image store → platform shims →
   notifications copy → statement importers + bank app launcher.
3. Version bump (`app.json` 0.1.0 → 0.2.0) with the release build.
4. Later, on the owner's word only: Boodschappenlijst (shopping list), Sharing S1/S2, iOS.

## Where the details are
- Specs and plans: `docs/superpowers/specs/`, `docs/superpowers/plans/`.
- Decisions and rulings: `docs/DECISIONS.md`.
- Layer docs: `docs/classifier.md` and `docs/model.md` (on their branches), `docs/typesafe.md`, `docs/stores.md`.
- Performance: the perf suite (`src/hooks/__tests__/hooks.perf.test.ts`, `src/screens/__tests__/lists.perf.test.tsx`,
  seed `src/data/__tests__/perfSeed.ts`); run with `KOMPAS_PERF_REPORT=1` to print the numbers.
