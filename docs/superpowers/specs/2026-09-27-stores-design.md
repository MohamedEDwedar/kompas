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
| Approach | Build on `merchant_rules` + a new `merchant_aliases` table; totals computed from existing tables (no copies). |
| When | After the current plan (side nav, mail triage, Te doen); its drawer entry is added by this plan. |

### Standing rules
Prototype first → regenerate design exports → code (AGENTS.md). No hex outside `theme/`, no inline user-facing
text, generated folders never hand-edited. Every screen, sheet and state in light and dark, and NL, EN, AR (RTL).

## 2. Data

### 2.1 Store identity

- A **store** is one `merchantKey` (the existing normaliser, `src/normalise/merchant.ts`: `name:<NORMALISED>` or
  `iban:<IBAN>`), with its display name and category from `merchant_rules` (created when missing, as today).
- Receipts (`receipts.merchant`) and pay-later purchases (`liability_purchases.merchant`) get their key with the
  same normaliser applied to the name (`name:` + `normaliseName`). Mail purchases already carry `merchantKey`.
- New table **`merchant_aliases`** (migration after the current plan's last one):
  `alias_key text primary key, merchant_key text not null, source text ('seed' | 'auto' | 'manual'), created_at`.
  `resolveStore(key)` follows one alias hop (aliases never chain: writing an alias re-points existing aliases of
  the old target).
- **Seed aliases** from `config/store-aliases.json`, owner-editable, e.g. `name:AH` / `name:AH TO GO` /
  `name:APPIE` → `name:ALBERT HEIJN`; `name:BOL COM` / `name:BOL` → `name:BOL.COM`; `name:LIDL PLUS` → `name:LIDL`.
- **Automatic aliases**: when a receipt or purchase is linked to a bank transaction (existing matching) and the
  keys differ, `alias(receiptKey) → transactionKey` is written with source `auto` — unless a `manual` alias for
  that key exists. An `iban:` key and a `name:` key linked this way merge the same way.
- **Manual**: merge (all keys of store B → A) and split (chosen alias keys removed, becoming their own stores)
  write or delete `manual` rows; `manual` always wins over `auto` and `seed`.

### 2.2 Which keys are stores
A key is **excluded** when:
- it is `atm` or `transfer:own`;
- its category's kind is `income`, `savings`, `transfer` or `ignore`, or its category key is `wonen`,
  `belastingen` or `lening`;
- it is a payment request to a person: `name:TIKKIE…`, `name:BETAALVERZOEK…`, or an `iban:` key with no card
  payment, no receipt and no purchase whose category is `overig` (a transfer to a person).
Everything else with at least one purchase is a store.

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
- **Aankopen**: grouped by month; each row: date, amount, source chips, item count ("8 artikelen"); a refund row
  in the `fine` colour token (as incoming amounts in Transactions); a pending row with chip "nog niet afgeschreven". Tap opens the existing
  transaction / receipt / purchase detail.
- **Vaak gekocht** (only with item lines): top 5 items with count and total.
- **Actions** (list card at the bottom): Categorie wijzigen (existing category sheet), Naam wijzigen
  (`sh-store-rename`), Samenvoegen met… (`sh-store-merge`), Namen splitsen (`sh-store-split`, only when the store
  has aliases).

### 3.3 Sheets
- `sh-store-rename`: a text field with the current name; Opslaan. Writes `merchant_rules.display_name`.
- `sh-store-merge`: search + list of other stores; choosing one asks "<B> samenvoegen met <A>?" and writes
  manual aliases for all of B's keys.
- `sh-store-split`: the store's alias names with checkboxes; Splitsen removes them (manual) so they become their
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
- Identity: seed aliases; auto alias on linking; manual beats auto; one-hop resolution; merge re-points aliases;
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
