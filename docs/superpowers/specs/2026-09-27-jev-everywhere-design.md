# Jev everywhere — fast, calibrated decisions across the app — design

Date: 27 Sep 2026 · Status: approved in chat · Owner request of 27 Sep ("use Jev instead of the other model
wherever possible — faster, cheaper, better classification and decisions")

## 1. Intent
Kompas makes many classification and yes/no decisions with the general AI model or with fragile hand-written rules.
TypeSafe Jev is built for exactly these: typed answers with calibrated confidence, ~100 ms, a fraction of the cost.
A read-only audit (27 Sep) listed 22 places. This spec covers the 3 High and 9 Medium ones not already planned
elsewhere (mail triage, category, item subcategories and pay-later detection are in the side-nav/mail-triage plan's
Task 4b; store matching, payee type, best name/label in Winkels; word matching and product equivalence in
Boodschappenlijst). The Low ones are listed in §5 for later.

Rules that hold for every item below:
- Code owns the flow and all arithmetic; Jev only chooses, scores or answers yes/no; the AI model only writes text
  and extracts values; photos never go to Jev.
- One question file per area (`src/**/<area>Questions.ts`) holding every question text and threshold.
- Bands: act ≥ 0.80, ask the owner 0.50–0.80, ignore < 0.50 — unless stated otherwise per item.
- One fan-out request per batch where possible (a shared `state` object, questions pointing at items by path),
  within the 32k-token state limit.
- Every call logged with its own task name in `llm_calls` and counted in Diagnose; everything works without a Jev key
  (today's behaviour is the fallback).
- Only names, categories, dates, amounts and PII-stripped samples leave the phone; redaction runs first.
- English instructions (Jev's best language); Dutch data stays as is; bands are checked on the eval sets (§4).

## 2. High
**H1 · Recurring payments and income** (`src/engine/recurring.ts`, `src/data/repos/planWrite.ts`)
- Choice "What kind of recurring payment is this?": subscription, utility_telecom, insurance, housing,
  loan_or_pay_later, tax_or_levy, membership, savings_transfer, transfer_to_person, salary, holiday_pay,
  thirteenth_month, benefit_or_allowance, regular_shopping, other; plus Noul "Is this a contractual fixed cost?".
- State per candidate: name, category, cadence, median amount, dates, two stripped description samples.
- Use: `transfer_to_person`, `savings_transfer`, `regular_shopping` at ≥ 0.80 are not proposed as fixed costs;
  the candidate's "sure" flag (today confidence ≥ 0.8 from a formula) becomes `formula ≥ 0.8 AND Jev ≥ 0.80`;
  income roles (salary / holiday pay / 13th month / benefit) from the Choice instead of month-number rules, with
  the old rules as fallback. The owner still confirms everything.

**H2 · Invoice → fixed cost** (`src/integrations/mail/match.ts` `applyInvoice`)
- Choice over the active fixed costs (label, category, amount, cadence) plus `none`; state: the invoice's merchant,
  sender, total and period.
- ≥ 0.80 → update as today (2 % rule and the `commitment_amount_changed` alert unchanged); 0.50–0.80 → an inbox
  question "Hoort deze factuur bij <vaste last>?" (English-first copy) before any amount changes; < 0.50 → nothing.
  Today's exact-name rule stays as a fast path.

**H3 · Receipt products** (`src/integrations/receipts/classify.ts`)
- After the subcategory (Task 4b), a Choice over the products already known in that subcategory plus `new`
  (capped at 255, most-bought first); state: line name, store, price, the other lines' names.
- ≥ 0.80 → reuse the product; 0.50–0.80 → reuse + `needs_review`; < 0.50 or `new` → today's model path creates a
  product (names stay with the model). Replaces the edit-distance ≤ 2 reuse.

## 3. Medium
- **M1 · Mail order ↔ bank payment** (`match.ts` `scoreMatch`/`rematchPurchases`): per candidate that passed the
  existing amount (±1 ct) and date (±5 d) filters, Noul "Is bank row `b` the payment for order `a`?"; payee-type
  Choice gains `payment_service` (replaces the `INTERMEDIARIES` regex list as the decider, the list stays as a hint).
  Merge only at ≥ 0.80; 0.50–0.80 → the existing to-review list.
- **M2 · Transfers to people / own savings elsewhere**: the Winkels payee-type answer (shop / service / person /
  bill / own_or_savings) is applied to every `iban:` key and feeds category, recurring (H1) and leaks.
- **M3 · Payment method in order mails** (`mailExtract.ts` → `forPaymentMethod`): Choice over the 8 payment methods
  and pay_later_30 / pay_in_3 / financing / none on the redacted text; when it disagrees with the model's field at
  ≥ 0.80, Jev wins; 0.50–0.80 disagreement → the purchase goes to review instead of creating a debt.
- **M4 · Refund mail without order id** (`applyRefund`): Choice over live purchases of the last 60 days (merchant,
  date, total, item names) plus `none`; refund arithmetic stays in code.
- **M5 · Wish ↔ purchase** (`src/engine/wishlist.ts` `matchWish`): after the amount (2 %) and date filters, Noul
  "Could a payment to `merchant` be the purchase of `wish`?".
- **M6 · Sender discovery** (`src/integrations/mail/senders.ts`): headers-only Noul "Is this a transactional mail
  about the recipient's own order, payment or bill?" + Choice for `kindHint`; only when the mail check switch is on
  (consent); keyword rules stay as the fallback.
- **M7 · Subcategory for non-grocery merchants** (`categorise.v1.ts` forces null today): Choice over the category's
  subcategories (e.g. Restaurant / Café / Fastfood / Delivery; Fuel / Public transport / Parking / Taxi).
- **M8 · Tone guard for AI-written text** (`explainPlan.ts`, `narration.ts`, store insight, mail summaries): Noul
  "Does `text` give advice, guess causes or judge the owner?" and a language Choice; ≥ 0.50 → the template
  fallback is shown instead (rule stricter on purpose).
- **M9 · Chat routing** (`src/integrations/llm/chat.ts`): Choice over intents (cycle summary, fits purchase,
  upcoming, debts, receipts/items, goals, what-if, stores, shopping list, app help, out of scope) + Noul "wants a
  change"; at ≥ 0.80 the matching read tools are prefetched into the first model call; writes still ask the owner.

## 4. Evaluation harness
- `src/integrations/typesafe/eval/`: runs each question set on the existing eval fixtures
  (`tests/fixtures/llm/categorise/merchants.json` and the receipt/mail fixtures, plus new small labelled sets for
  H1–H3, M1, M3) against a recorded or live Jev, and reports accuracy per band so the 0.80 / 0.50 thresholds can
  be tuned per question. Recorded answers are committed as fixtures; live runs need a key and are opt-in.

## 5. Later (Low)
Leaks necessity score; changed-appointment target Choice (split changed / cancelled); manual fixed-cost adoption
match; unsure receipt ↔ debit via store aliases; contract suggestion from fixed costs; category for a wish / shared
text / cash note; bank refunds linked to purchases; document-type check after a receipt photo is read.

## 6. Testing
Per item: bands at 0.49 / 0.50 / 0.79 / 0.80; the no-key fallback equals today's behaviour; the request state holds
no IBANs of people or raw descriptions; the arithmetic paths unchanged; Diagnose counts per task; screens that show
new review questions in English, Dutch and Arabic.
