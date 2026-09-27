# "Winkels" — every store, every source, one place — design

Date: 27 Sep 2026 · Status: approved in chat, awaiting written-spec review · Owner request of 27 Sep

## 1. Intent

The owner wants **one list of the shops and services they buy from**, and per store **everything Kompas knows
about it from every source together**: bank payments, store-app receipts (Albert Heijn, Lidl Plus, Jumbo),
photographed receipts, mail purchases, and pay-later purchases (Klarna, Riverty, in3). Today these live in
separate places (Transactions, receipt detail, purchases, Plan → Liabilities) and nothing shows a store as a whole.

Success: the owner opens *Winkels* from the side panel, finds a store, and sees this period's and the last
12 months' spend, every purchase once (with where Kompas heard of it), what is still open, and what they buy
there most — and can fix a wrong grouping or name.

### Decisions taken with the owner (27 Sep)

| Question | Answer |
|---|---|
| Which payees are stores? | Shops and services you buy from (supermarkets, web shops, restaurants, pharmacies, subscriptions). Not transfers to people, own accounts, salary, rent/mortgage, taxes. |
| Combining names | Automatic where certain, plus manual merge and split that always win. |
| Brand lists | None: no preset names or starter category rules. Stores, names and labels are learned dynamically from the owner's payments, receipts and mail with the AI model and Jev at every new entry. |
| Names & labels | The best name and category are chosen by AI from the owner's own variants; every spelling is kept with its source and history ("Namen" on the store page). |
| AI | Fully integrated where it adds accuracy (§2.5): Jev for name matching and payee type, the owner's AI model for a one-line store insight, and a chat tool — rules and code stay in control. |
| Approach | Build on `merchant_rules` + a new `merchant_aliases` table; totals computed from existing tables (no copies). |
| When | After the current plan (side nav, mail triage, Te doen); its drawer entry is added by this plan. |

### Standing rules
Prototype first → regenerate design exports → code (AGENTS.md). No hex outside `theme/`, no inline user-facing
text, generated folders never hand-edited. Every screen, sheet and state in light and dark, and NL, EN, AR (RTL).

## 2. Data

### 2.1 Store identity

- A **store** is one `merchantKey` (the existing normaliser, `src/normalise/merchant.ts`: `name:<NORMALISED>` or
  `iban:<IBAN>`), with its display name and category from `merchant_rules` (created when missing, as today). No predefined lists
  (owner, 27 Sep): the hard-coded display-name spellings in `src/normalise/merchant.ts` (`ALIASES`) and the 107
  starter rules in `src/data/seed/merchant-rules.json` are removed. Every new store is named and labelled
  dynamically (§2.5.5–6): title case of its first spelling at once, then the AI model's clean name and category
  from the categorise call that already runs for each new store, then Jev's best-name and best-label checks.
  Without any AI key a new store shows its title-cased spelling in "Overig" with the to-review marker until the
  owner picks a category.
- Receipts (`receipts.merchant`) and pay-later purchases (`liability_purchases.merchant`) get their key with the
  same normaliser applied to the name (`name:` + `normaliseName`). Mail purchases already carry `merchantKey`.
- New table **`merchant_aliases`** (migration after the current plan's last one):
  `alias_key text primary key, merchant_key text not null, source text ('link' | 'ai' | 'manual'), confidence real, created_at`.
  `resolveStore(key)` follows one alias hop (aliases never chain: writing an alias re-points existing aliases of
  the old target).
- **No pre-seeded brands** (owner, 27 Sep): every store and every alias comes from the owner's own data —
  bank payments, store-app and photo receipts, mail purchases, pay-later purchases. Nothing ships in a brand list.
- **Automatic aliases**: when a receipt or purchase is linked to a bank transaction (existing matching) and the
  keys differ, `alias(receiptKey) → transactionKey` is written with source `link` — unless a `manual` alias for
  that key exists. An `iban:` key and a `name:` key linked this way merge the same way.
- New table **`store_variants`** (same migration) — every spelling ever seen, kept for checking later:
  `id, alias_key text, raw_name text, source ('bank' | 'app' | 'photo' | 'mail' | 'bnpl'), first_seen, last_seen,
  seen_count, unique(alias_key, raw_name, source)`. Written by the sync steps that already touch each source
  (bank import, receipt sources, photo pipeline, mail step, pay-later); the store it belongs to is
  `resolveStore(alias_key)` at read time, so merges and splits never rewrite it.
- New table **`store_pair_decisions`** (same migration): `a_key, b_key, same integer (0/1), source ('ai' | 'manual'),
  created_at`, primary key `(a_key, b_key)` with `a_key < b_key` — so a pair is judged once and a "Nee" sticks.
- **Manual**: merge (all keys of store B → A) and split (chosen alias keys removed, becoming their own stores)
  write or delete `manual` rows; `manual` always wins over `link` and `ai`.

### 2.2 Which keys are stores
A key is **excluded** when:
- it is `atm` or `transfer:own`;
- its category's kind is `income`, `savings`, `transfer` or `ignore`, or its category key is `wonen`,
  `belastingen` or `lening`;
- it is a payment request to a person: `name:TIKKIE…`, `name:BETAALVERZOEK…`, or an `iban:` key with no card
  payment, no receipt and no purchase whose category is `overig` (a transfer to a person).
Everything else with at least one purchase is a store.

### 2.5 AI in Winkels (owner, 27 Sep: "use AI fully integrated to get the most accurate smart features")
Same pattern as mail triage: code owns the flow, TypeSafe Jev answers narrow questions, the owner's AI model
writes text only where text is needed, confidence bands decide, and everything works without keys (rules only).
All question texts and thresholds live in one file, `src/services/stores/storeQuestions.ts`; every call is logged
in `llm_calls` and counted in Diagnose (tasks `storeMatch`, `payeeType`, `storeName`, `storeLabel`, `storeInsight`).

1. **Name matching (Jev Noul, one question per candidate pair, one request per sync).** Candidates: two keys
   whose normalised names share the first word, or whose Jaro-Winkler similarity is ≥ 0.85, or a receipt/purchase
   and a bank payment on the same day with the same amount that the existing matcher left unlinked. State per
   pair: `{ a: { name, sources, category, sample: { date, cents } }, b: { … } }` — names, dates and amounts only.
   Question: "Is `a` the same shop or service as `b`?" (criteria true/false with examples).
   - ≥ 0.80 → alias written with source `ai` and its confidence.
   - 0.50–0.80 → a suggestion on the store detail: "Is '<b>' dezelfde winkel als <a>?" Ja / Nee; the answer is
     stored as a `manual` alias (Ja) or a manual "not the same" pair (Nee) so it is never asked again.
   - < 0.50 → nothing. Pairs already decided (any source, or a stored "not the same") are never asked again.
2. **Payee type (Jev Choice) for ambiguous keys only** — an `iban:` key with no card payment, receipt or
   purchase, or a key whose category is `overig`: options `shop`, `service`, `person`, `bill`, `own_or_savings`.
   `person`, `bill` or `own_or_savings` at confidence ≥ 0.80 → excluded; anything else → included (a store is
   never hidden on a guess). Clear cases stay in the §2.2 rules and never reach the model.
3. **Store insight (the owner's AI model, `storeInsight@v1`).** One sentence on the store detail comparing this
   period with the store's own average (e.g. "Je gaf deze periode € 42 meer uit bij Albert Heijn dan gemiddeld,
   vooral aan snacks."), from the store's aggregates only, in the app's language; numbers checked with the
   existing `validateNumbers`; cached per store, cycle, language and data hash like the narration. No model →
   no line.
4. **Chat tool `store_spend(store, period)`** — resolves a store name through the same identity (aliases, then
   fuzzy name) and returns the exact total, count and a link to `/stores/<key>`; the chat's existing
   confirmation rules apply (read-only tool).
5. **Best name (Jev Choice over the store's candidates).** Candidates are the distinct `raw_name`s of the
   store's `store_variants` (spellings from the owner's own data) plus the clean name the owner's AI model wrote
   in the categorise call (a variant with source `ai`); never a preset. State: each candidate with its source and
   seen_count. Question: "Which of these is the name customers know this shop or service by?" The winner at
   confidence ≥ 0.80 becomes `merchant_rules.display_name` (source `ai`); below that, the tie-break is: the store
   app's or receipt's spelling, then the most-seen variant. A name the owner typed (Naam wijzigen) always wins
   and is never replaced. Re-asked only when a new variant appears.
6. **Best label (Jev Choice over the category list).** Options: the variable and fixed category keys of the
   taxonomy with their Dutch labels; state: the store's variants and, when present, its top item kinds from
   receipts and mail lines. At confidence ≥ 0.80 and with no manual category, the store's category becomes the
   answer (`merchant_rules.source` stays `llm`-like with `promptVersion` `storeLabel@v1`); otherwise the existing
   rule stands. A manual category always wins. Re-asked when the variants or item kinds change.
7. **Data leaving the phone:** store names, categories, dates and amounts only — never IBANs of people,
   descriptions or receipt lines (except item names already sent for item kinds today).

### 2.3 One purchase, counted once
`StorePurchase = { id, date, cents, sources: ('bank'|'app'|'photo'|'mail'|'bnpl')[], lineCount, status: 'charged' | 'pending' | 'refunded', open: { kind: 'transaction' | 'receipt' | 'purchase', id } }`
- The **bank transaction is the anchor**. A receipt (`receipts.transaction_id`), mail purchase
  (`purchases.transaction_id`) or pay-later purchase (`liability_purchases.transaction_id`) linked to it folds in:
  it adds its source and its lines, not its amount.
- A receipt or purchase **not yet linked** is its own entry with status `pending` ("nog niet afgeschreven").
- A refund (positive bank amount at a store, or a purchase with `refunded_at`) is a negative entry, status
  `refunded`.
- Store totals sum `StorePurchase.cents` (outgoing positive for display), so nothing is counted twice.
- Pay-later: the store's **Openstaand** shows the liability's remaining amount for purchases at that store and the
  next due date (existing liability data).

### 2.4 Queries
- `listStores(db, { cycle, sort, query })` → `{ key, name, categoryKey, cycleCents, yearCents, count, lastDate, sources }[]`.
- `storeDetail(db, key, { cycle })` → `{ name, categoryKey, aliases: { key, label, source }[], cycleCents, yearCents, avgCents, months: { month, cents }[12], open: { label, cents, dueDate }[], purchases: StorePurchase[], topItems: { name, count, cents }[5] }`.
- Computed from the existing tables with the rules above; target < 50 ms on the 5 000-row performance seed.

## 3. Screens (prototype first)

### 3.1 Winkels (`/stores`)
- Reached from the drawer's **Hulpmiddelen** group (new entry `stores`, new prototype icon `i-store`), and from a transaction's,
  receipt's or purchase's detail by tapping the store name.
- Header "Winkels"; a search field; sort chips **Uitgaven** (this period, default), **Recent**, **A–Z**.
- Row (list card rows): a 36 px store badge (the first letter on the category colour token), name, meta
  "12 aankopen · laatst 24 sep", this period's amount on the end, and a small row of source icons
  (bank, app/receipt, photo, mail, pay-later) for the sources the store has.
- Empty state: "Nog geen aankopen." Search with no result: "Geen winkel gevonden."

### 3.2 Store detail (`/stores/[key]`)
- Header with back and the store name; a figure card: this period's amount (large), meta "12 mnd € 1.284 ·
  gem. € 23,40 per aankoop", and a 12-month bar chart (existing MiniBars/DayBars pattern).
- **Openstaand** (only when there is some): pay-later remainder with due date; orders not yet charged.
- **Suggestion card** (only when an AI match is in the 0.50–0.80 band): "Is '<name>' dezelfde winkel als <store>?"
  with Ja / Nee (§2.5.1). **Insight line** under the figure card when the model wrote one (§2.5.3).
- **Aankopen**: grouped by month; each row: date, amount, source chips, item count ("8 artikelen"); a refund row
  in the `fine` colour token (as incoming amounts in Transactions); a pending row with chip "nog niet afgeschreven". Tap opens the existing
  transaction / receipt / purchase detail.
- **Vaak gekocht** (only with item lines): top 5 items with count and total.
- **Namen** (all variants, for checking): each spelling with a source icon, "sinds 3 mrt · 24× · laatst 24 sep",
  and how it joined this store: "bankkoppeling", "AI 92%", "door jou". Collapsed after 3 with "Alle namen (n)".
- **Actions** (list card at the bottom): Categorie wijzigen (existing category sheet), Naam wijzigen
  (`sh-store-rename`), Samenvoegen met… (`sh-store-merge`), Namen splitsen (`sh-store-split`, only when the store
  has aliases).

### 3.3 Sheets
- `sh-store-rename`: a text field with the current name; Opslaan. Writes `merchant_rules.display_name`.
- `sh-store-merge`: search + list of other stores; choosing one asks "<B> samenvoegen met <A>?" and writes
  manual aliases for all of B's keys.
- `sh-store-split`: the store's variants (from **Namen**) with checkboxes; Splitsen removes them (manual) so they become their
  own stores again.

### 3.4 Demo
Eight made-up stores covering every source (Albert Heijn with app receipts and card payments, Lidl with Lidl Plus,
Jumbo with an online order, bol.com with a mail order and a Klarna plan, a photo receipt at a bakery,
Thuisbezorgd, Kruidvat, Netflix), so every frame has content in the prototype and the visual references.

## 4. Error handling
- A store whose rule is missing gets one created as today (display name from the source).
- Merge into itself or into a store it is already merged with: refused (button disabled).
- Split of the last remaining key: not offered.
- A linked receipt whose transaction was deleted: shown as pending (its `transaction_id` no longer resolves).

## 5. Testing
- Identity: no seeded aliases; link alias on linking; AI alias bands (0.49 / 0.50 / 0.79 / 0.80); a "not the
  same" answer is never asked again; payee-type exclusion only at ≥ 0.80; insight cached and number-checked;
  chat tool totals equal the screen's; best name only from the store's own variants, tie-break app/receipt then
  most seen, manual name never replaced; label applied only ≥ 0.80 and never over a manual category; every
  source writes its variant (first/last seen, count); manual beats auto; one-hop resolution; merge re-points aliases;
  split restores.
- Exclusion rules: `atm`, own transfer, income/savings/transfer/ignore kinds, wonen/belastingen/lening, Tikkie,
  person IBAN.
- Purchases: bank + receipt + mail order = one purchase, three sources, bank amount; pending unlinked receipt;
  refund negative; totals per cycle and 12 months; pay-later open amount.
- Queries on the 5 000-row seed under 50 ms.
- Screens and sheets: NL/EN/AR rendering, RTL, dark tokens, sort and search, each action; visual references for
  `stores`, `stores-empty`, `store-detail`, the three sheets, and `store-detail` dark.

## 6. Out of scope
- Store locations, opening hours, maps; loyalty points.
- Editing a purchase from the store screen (it opens the existing detail screens).
- ALDI receipts (no Dutch app data yet — noted as a follow-up).
