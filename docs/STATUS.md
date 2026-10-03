# Kompas — work status and handoff

Last updated: 28 Sep 2026 (release 0.2.0 prepared). This file records where every piece of work stands so it can be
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
| #30 | Jev everywhere: the central classifier layer (`src/integrations/classifier/`, `config/classifier.json`, Jev as one adapter, boundary test, byte-identical requests) and Jev for recurring payments/income, receipt products, payment method, refunds, wishes, sender discovery, subcategories, tone guard, chat routing; Winkels' store checks on the layer; transfer-named payees withheld like IBAN payees. |
| #31 | AI model layer (`src/integrations/model/`: one `generate()`, provider adapters chosen by the preset's `api`, boundary test, byte-identical requests incl. the store insight) and the app version 0.2.0. |
| #28 | Performance A: keyset pages + virtualised lists (Transactions, Inbox, Todo, Outstanding, log), SQL search, per-write/per-sync refresh (query-key registry `src/hooks/queryKeys.ts`), 15-min foreground sync throttle, indexes (migration 0021), Today 11 statements (was 52) + Outstanding bar fix, shared Insights input, batched rollover, selector re-renders, permanent perf suite (5-year seed, budgets, query-plan and render guards). Transactions first page 1.2 s → 2.5 ms; Inbox 0.3 s → 4 ms. |

## In progress
Branch `jev-follow-up` (one PR, not pushed yet): the rest of Jev everywhere —
- Task 3 (H2): invoice → fixed cost (`invoiceMatch`; act updates as today, ask raises `invoice_match_question`, a No is
  kept per sender and fixed cost).
- Task 5 (M1 + M2): payments ↔ orders (`orderMatch`; the higher yes at act merges, the ask band goes to the review
  list, answers kept; a SumUp row needs no regex) and the stores payee type everywhere (a person `iban:` key at act is
  no leak and no fixed cost).
- The Inbox questions for the 0.50–0.80 band of M3–M5 (`payment_method_question` with Paid now / Pay later,
  `refund_match_question`, `wish_match_question`), one pattern with the pay-later question
  (`src/data/repos/questions.ts`, `src/services/alerts/answers.ts`).
- Diagnose labels for the Jev areas: Recognise fixed costs, Check orders, Match wishes, Find senders (no more "Other").
Details: `docs/DECISIONS.md` (28 Sep, "Jev everywhere, the follow-up"), `docs/classifier.md`.

Branch `perf-b` (stacked on `fix/import-revisit`, PR #34; not pushed yet): **Performance B**, plan
`docs/superpowers/plans/2026-10-03-performance-b.md`, all five tasks done —
- Winkels store hooks: `useStores` ~78 ms → ~25 ms, `useStoreDetail` ~72 ms → ~14 ms (raw reads, migration 0023
  indexes, no transactions scan); the perf suite now asserts the stores budget.
- Post-processing: 200 new rows 282 → ~83 statements (one identity UPDATE, per-merchant rule writes, batched spellings).
- First paint: the sync graph and the 31 sheets load on first use; Metro `inlineRequires` on.
- Bundle: font files 38 → 16 (embedded on Android, none loaded at runtime there), zod locales but English out, JS
  4.87 → 4.56 MB (`node tools/bundle-check.mjs`).
- Backup: scrypt async and 1 MiB GCM chunks (format KMP2, KMP1 still restores) — no input freeze.
Next (owner, 3 Oct): a deep review of shops and receipts — AH / Jumbo connections, Lidl duplicated or missing items
and prices, store categories, receipt items in the app's language (brand names kept).

## Parked
Nothing. All other built work is in `main`.

## Remaining Jev everywhere work (not built)
- Task 9: thresholds from live evals — needs the owner's TypeSafe key; the current eval answers are hand-made.

## Not started (decided order)
1. **Adapter conversions** (from the integrations audit; AGENTS §6): SecretStore → OAuthProvider → BankAggregator
   (Enable Banking) → receipt-source de-hard-coding (lidl/ah/jumbo ids in UI/i18n/schema) → one pay-later provider
   registry (5 disagreeing copies today) → BackupStore → mail polish → camera/image store → platform shims →
   notifications copy → statement importers + bank app launcher.
2. Release: `app.json` is at 0.2.0. Build locally with `npx eas-cli build -p android --profile preview` (EAS project linked in `app.json`, build numbers managed remotely), or through the Android APK workflow once Actions runs.
3. Later, on the owner's word only: Boodschappenlijst (shopping list), Sharing S1/S2, iOS.

## Where the details are
- Specs and plans: `docs/superpowers/specs/`, `docs/superpowers/plans/`.
- Decisions and rulings: `docs/DECISIONS.md`.
- Layer docs: `docs/classifier.md` and `docs/model.md` (on their branches), `docs/typesafe.md`, `docs/stores.md`.
- Performance: the perf suite (`src/hooks/__tests__/hooks.perf.test.ts`, `src/screens/__tests__/lists.perf.test.tsx`,
  seed `src/data/__tests__/perfSeed.ts`); run with `KOMPAS_PERF_REPORT=1` to print the numbers.
