# Jev everywhere — Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Move the app's remaining classification and yes/no decisions to TypeSafe Jev (3 High, 9 Medium), with calibrated bands and a no-key fallback equal to today.

**Architecture:**
- One questions file per area, and one fan-out request per batch.
- Code keeps the flow and the arithmetic. Jev chooses, scores or answers yes/no.
- An eval harness sets the thresholds.

**Tech Stack:** TypeScript, the Jev client `src/integrations/typesafe/client.ts` (with `opts.task`, from the side-nav plan's Task 4b), drizzle + SQLite, jest.

**Spec:** `docs/superpowers/specs/2026-09-27-jev-everywhere-design.md`

**Runs after:** the side-nav/mail-triage plan (Task 4b: routing, `opts.task`, category/subcategory/pay-later on Jev) and English-first. M2 needs the Winkels payee type.

## Global Constraints
- Every threshold and question text lives in the area's questions file. Bands: act ≥ 0.80, ask 0.50–0.80, ignore < 0.50 (M8 stricter: ≥ 0.50 → fallback).
- Without a Jev key (`engineFor(task) !== 'jev'`), the behaviour is exactly today's. Each task has a test proving it.
- The request state holds names, categories, dates, amounts and PII-stripped samples only. Redaction runs first.
- Every call passes `task` to `systemOne`. Add the task names to `JEV_TASKS` and to Diagnose (one label per area).
- Copy is authored in English (English-first); add Dutch and Arabic in the NL/AR dictionaries at the anchors in AGENTS.md; amounts in dictionary text use the source notation. UI in light and dark.
- **Each commit:** `npx jest`, `npx tsc --noEmit` and `node tools/design-sync/check-drift.mjs` green. Trailers `Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>` and `Claude-Session: https://claude.ai/code/session_01Rnt2FTVeyEdoMnpwDWNGQa`.

## Review Focus
1. **A monthly Tikkie to a housemate for the same amount.** Expected: not proposed as a fixed cost (H1 `transfer_to_person`).
2. **An invoice from "Vattenfall Klantenservice" for € 12 more than the fixed cost.** Expected: at 0.60, a question first; no silent amount overwrite (H2).
3. **"BIO HV MELK" on a Lidl receipt with the known product "halfvolle melk".** Expected: reused (H3), not a new product.
4. **A SumUp card payment for a mail order.** Expected: matched (M1), with no intermediary regex needed.
5. **A plan explanation that says "you should spend less on coffee".** Expected: replaced by the template (M8).

---

### Task 1: Eval harness and shared helpers
**Files:** Create `src/integrations/typesafe/eval/run.ts`, `src/integrations/typesafe/eval/__tests__/run.test.ts`, `src/integrations/typesafe/batch.ts` (the shared-state fan-out builder with the 32k cap), and fixtures `tests/fixtures/jev/*.json` (small labelled sets for H1–H3, M1 and M3, plus recorded answers).
**Interfaces:** Produces `runEval(set, questions, answers?) → { perBand: { act: { n, accuracy }, ask: {…}, ignore: {…} } }`, `buildBatch(items, pathOf, maxTokens) → SystemOneRequest[]`.
- [ ] **Step 1:** Failing tests:
  - `buildBatch` splits at the cap;
  - the paths are stable;
  - `runEval` reports per-band accuracy on the recorded answers.
- [ ] **Step 2:** Run → FAIL.
- [ ] **Step 3:** Implement.
- [ ] **Step 4:** Run → PASS; full gate.
- [ ] **Step 5:** Commit "Jev eval harness and batch builder".

### Task 2: H1 — recurring payments and income
**Files:** Create `src/services/recurring/recurringQuestions.ts`, `src/services/recurring/classifyRecurring.ts`, tests. Modify `src/engine/recurring.ts` callers (the candidates pipeline) and `src/data/repos/planWrite.ts` (`sure`).
**Interfaces:** Produces `classifyRecurring(db, candidates) → Map<candidateId, { kind, kindConfidence, contractual: number }>`. `sure = formula ≥ 0.8 && kindConfidence ≥ 0.80`. Excluded at ≥ 0.80: `transfer_to_person`, `savings_transfer`, `regular_shopping`. Income role from `kind` at ≥ 0.80, else the month rules.
- [ ] **Step 1:** Failing tests:
  - Review Focus 1;
  - a Netflix subscription → proposed and sure;
  - the band edges;
  - no key → today's candidates unchanged;
  - holiday pay in June detected by kind (not by month).
- [ ] **Steps 2–5:** Run FAIL → implement → PASS + full gate → commit "Jev for recurring payments and income".

### Task 3: H2 — invoice to fixed cost
**Files:** Create `src/integrations/mail/invoiceQuestions.ts`, modify `src/integrations/mail/match.ts` (`applyInvoice`), the alerts copy (new kind `invoice_match_question`, prototype-first strings in English/Dutch/Arabic), tests.
**Interfaces:** `matchInvoice(db, invoice) → { commitmentId, band } | null`.
- Act: today's update and alert.
- Ask: raise `invoice_match_question` (dedupe per invoice) with Yes/No actions. Yes applies the update; No stores a "not this one" pair.
- [ ] **Step 1:** Failing tests:
  - Review Focus 2;
  - the exact-name fast path is unchanged;
  - a "No" answer is never asked again;
  - no key → today's behaviour.
- [ ] **Steps 2–5:** as above → commit "Jev for invoice to fixed cost".

### Task 4: H3 — receipt products
**Files:** Create `src/integrations/receipts/productQuestions.ts`, modify `src/integrations/receipts/classify.ts`, tests.
**Interfaces:** `pickProduct(db, line, subcategoryId, receiptLines) → { productId: number | null; band }`. At most 255 candidates, most-bought first. `new` or < 0.50 → the model path.
- [ ] **Step 1:** Failing tests:
  - Review Focus 3;
  - the band edges;
  - with > 255 known products, the most-bought 255 are offered;
  - no key → today's edit-distance path.
- [ ] **Steps 2–5:** → commit "Jev for receipt products".

### Task 5: M1 + M2 — payments ↔ orders, payee type everywhere
**Files:** Create `src/integrations/mail/matchQuestions.ts`, modify `match.ts` (`scoreMatch` callers, `rematchPurchases`), and extend the Winkels payee-type answer to every `iban:` key (feeding category, recurring and leaks), tests.
- [ ] **Step 1:** Failing tests:
  - Review Focus 4;
  - two candidates → the higher Jev answer wins at ≥ 0.80;
  - 0.50–0.80 → the review list;
  - a person IBAN is excluded from leaks and recurring at ≥ 0.80;
  - no key → today's behaviour.
- [ ] **Steps 2–5:** → commit "Jev for order matching and payee type".

### Task 6: M3 + M4 + M5 — payment method, refunds, wishes
**Files:** Create `src/integrations/mail/extractQuestions.ts`, modify `sync.ts` (the method cross-check before `forPaymentMethod`), `match.ts` (`applyRefund`), `src/engine/wishlist.ts` callers, tests.
- [ ] **Step 1:** Failing tests:
  - model says `card`, Jev says `klarna` at 0.9 → a Klarna debt;
  - disagreement at 0.6 → review, no debt;
  - a partial refund matched by Choice;
  - "Nike Air Max" ↔ Zalando matched;
  - no key → today's behaviour.
- [ ] **Steps 2–5:** → commit "Jev for payment method, refunds and wishes".

### Task 7: M6 + M7 — sender discovery and non-grocery subcategories
**Files:** Modify `src/integrations/mail/senders.ts` (behind the mail-check consent), `src/integrations/llm/tasks/categorise.ts` (a subcategory Choice after the category), tests.
- [ ] **Step 1:** Failing tests:
  - a newsletter with "bestelling" is not proposed;
  - a real order sender is proposed with `kindHint`;
  - a restaurant gets subcategory Restaurant, and the eating-out split fills in;
  - no key or no consent → today's behaviour.
- [ ] **Steps 2–5:** → commit "Jev for sender discovery and subcategories".

### Task 8: M8 + M9 — tone guard and chat routing
**Files:** Create `src/integrations/llm/guardQuestions.ts`, `src/integrations/llm/chatRouting.ts`, modify `explainPlan.ts`, `narration.ts`, the store insight (if present), mail task summaries, `chat.ts`, tests.
- [ ] **Step 1:** Failing tests:
  - Review Focus 5 → template;
  - a factual sentence passes;
  - a wrong-language answer → template;
  - chat "fits a € 249 purchase?" → the purchase-check read tool is prefetched at ≥ 0.80;
  - writes still ask;
  - no key → today's behaviour.
- [ ] **Steps 2–5:** → commit "Jev tone guard and chat routing".

### Task 9: Thresholds from the evals, docs
**Files:** Run the harness on the recorded sets; adjust thresholds only in the questions files where the eval shows a band under 90 % accuracy (document each change). Update `docs/typesafe.md` (the question files index), `docs/DECISIONS.md` (the Low items for later), and README "What leaves the phone" (TypeSafe row: the new decision areas).
- [ ] **Step 1:** Run the eval; record the results in `docs/typesafe.md`.
- [ ] **Step 2:** Tune and re-run until every act band is ≥ 90 % on its set, or document why not.
- [ ] **Step 3:** Full gate → commit "Jev everywhere: thresholds from evals, docs".
