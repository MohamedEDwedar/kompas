# Boodschappenlijst — smart shopping lists with live best prices — design

Date: 27 Sep 2026 · Status: approved in chat, awaiting written-spec review · Owner request of 27 Sep

## 1. Intent

People write a daily, weekly or monthly grocery list, take it to the supermarket, tick items off and pay. The
owner wants the same in Kompas, but smarter:

- lists per day, week or month that work like a to-do list and renew themselves;
- adding items by smart search over what they bought before;
- a **Controleer prijzen** button that looks up the **current prices and this week's offers** at their
  supermarkets from several sources, and plans the purchase for the best total and the biggest saving.

Success: before shopping the owner opens this week's list, taps Controleer prijzen, sees per item where it is
cheapest right now (with offers, confirmed by more than one source where possible), picks one of three plans
with its saving, shops by the regrouped list, and afterwards sees what they actually paid.

### Decisions taken with the owner (27 Sep)

| Question | Answer |
|---|---|
| Stores compared | The owner's usual supermarkets (learned from receipts and bank payments via the Winkels store identity), editable per list. |
| Repeating | Auto-renew at period end or "Klaar": unticked items carry over, "always" items return, due items suggested from buying rhythm. |
| Plan | Show three plans — cheapest per item, best single store, best two-store split — each with total and saving; the owner chooses. |
| Price sources | Four, cross-checked: store app interfaces, store websites, the Checkjebon daily price file, AI web search (last resort, confirmed-only). |
| Approach | On-demand price check through pluggable source adapters with a per-day quote cache; no background scraping. |
| AI | Jev matches typed words to the owner's products and judges product equivalence across stores; code does all arithmetic. |

### Standing rules
Prototype first → regenerate → code (AGENTS.md); no hex outside `theme/`; no inline user-facing text; generated
folders never hand-edited; light and dark, NL/EN/AR (RTL) everywhere; no preset brand or product lists (products
come from the owner's receipts and from the stores' own results); questions and thresholds in one file per
feature; every AI call logged and counted in Diagnose; everything works without AI keys (plain search, no
equivalence judging beyond exact name and size matches).

**Runs after** the side-nav/mail-triage plan and the Winkels plan (uses the drawer registry, the Jev client and
`resolveStore`/store names for "usual stores").

## 2. Lists

### 2.1 Tables
- `shopping_lists`: `id, name, rhythm ('day'|'week'|'month'|'once'), starts_on, ends_on, status ('open'|'done'|'expired'), stores (JSON array of store keys), chosen_plan ('per_item'|'one_store'|'two_stores'|null), created_at, closed_at`.
- `shopping_items`: `id, list_id, text, product_id (nullable → products), qty real default 1, unit ('pc'|'kg'|'l'|null), always integer, checked integer, checked_at, origin ('typed'|'suggested'|'carried'|'always'), planned_store, planned_cents, planned_source, paid_cents, receipt_item_id (nullable), sort integer`.
- `shopping_word_links`: `word_norm primary key, product_id, source ('ai'|'manual'), confidence` — remembers what a typed word means.

### 2.2 Renewal
- A list ends at `ends_on` (day: same day; week: Sunday; month: last day) or when the owner taps **Klaar**.
- On end: status `done` (Klaar) or `expired` (date); if the rhythm is not `once`, the next list is created:
  unticked items (`origin 'carried'`), `always` items (`'always'`), then suggestions (below) as proposals the owner
  accepts or skips.
- **Opnieuw gebruiken** on a closed list copies all its items into a new open list with the same rhythm.

### 2.3 Suggestions from buying rhythm (code)
- Per product with ≥ 3 purchases in 12 months (receipt lines): median interval in days between purchases.
- Due when `daysSinceLast ≥ 0.8 × interval` and the product is not already on the list; ranked by
  `daysSinceLast / interval`; at most 8 suggestions per list. A skipped suggestion is not suggested again for that
  list.

### 2.4 After shopping
When a receipt arrives (any source), each open or just-closed list item linked to a product on that receipt is
checked, `paid_cents` and `receipt_item_id` are set, and the list shows **betaald vs gepland** (paid vs planned).

## 3. Smart adding (Jev)
- Typing searches the owner's products locally: `products.canonical_name`, `product_aliases.name_norm`, and
  receipt item names, ranked by Jaro-Winkler (the Winkels similarity helper) and recency; the top 8 are candidates.
- A remembered word link (§2.1) is used directly.
- Otherwise one Jev Choice over the candidates plus `none` ("None of these — keep my words"), state
  `{ typed, candidates: [{ name, unit, last_store, last_bought }] }`:
  ≥ 0.80 → linked and remembered (`ai`); 0.50–0.80 → sheet **Kies product** with the top 3; < 0.50 or `none` →
  free-text item. The owner's pick is remembered as `manual`.

## 4. Controleer prijzen

### 4.1 Sources (adapters behind one interface)
`PriceSource.search(query: { text, product?: { name, unit, sizeNorm } }, store): Promise<Quote[]>` where
`Quote = { store, title, sizeNorm, unit, priceCents, unitPriceCents, offer?: Offer, source, fetchedAt, url? }`.
1. **Store app interfaces**: AH (product search + Bonus, incl. personal offers when logged in), Jumbo (search +
   promotions), Lidl Plus (this week's offers and the owner's coupons, with the existing login).
2. **Store websites**: web-shop search on ah.nl, jumbo.com, plus.nl, dirk.nl, hoogvliet.com, vomar.nl; the
   assortment pages on aldi.nl.
3. **Checkjebon price file** (`https://raw.githubusercontent.com/supermarkt/checkjebon/main/data/supermarkets.json`,
   open data): downloaded on Wi-Fi at most once a day, searched on the phone; each price carries the file's date.
4. **AI web search** (the owner's AI model when its provider offers web search): only for an item no other source
   found; the result is marked "via web" with its link and is **never counted** in totals until the owner confirms it.

Endpoints, shapes and failure notes per store go in `docs/stores.md` (a "Prices" section); fixtures are made-up
in the documented shapes until recorded from real use.

### 4.2 Equivalence (Jev)
For each item, the found products per store are judged with one Noul each (one fan-out request per check):
"Is `found` the same kind of product as `wanted`, in a comparable size?" (state: names, sizes, units; criteria
with examples: 1 L vs 1.5 L is not comparable; store brand vs A-brand of the same kind is comparable).
≥ 0.80 → used; 0.50–0.80 → shown as **alternatief?**, not counted; < 0.50 → dropped. Without a Jev key only exact
normalised-name matches with the same size count.

### 4.3 Offers (code)
`Offer = { kind: 'percent'|'x_for_y'|'nth_half'|'n_plus_m'|'fixed_price', value..., validFrom, validUntil, text }`,
parsed by code from the source's structured fields or its text ("25% korting", "2 voor € 3", "2e halve prijs",
"1+1 gratis", "nu € 1,99"). Applied to the item's quantity (1+1 only helps with qty ≥ 2). An offer ending before the
planned shopping day (default: today; editable per list) is ignored. An offer whose kind cannot be parsed is shown
with its text and not counted.

### 4.4 Cross-check
Per item and store: prices from two or more sources within 1 cent → **✓ bevestigd**. Differing → the freshest store
source wins (app, then website, then price file) and the item shows **prijzen verschillen**; tapping lists every
source with its price and date. Every price shows its source icon and date.

### 4.5 Plans
With the counted prices (offers applied): **Per product goedkoopst** (any of the list's stores), **Beste winkel**
(single store), **Beste twee winkels** (the best split over two stores). Each shows the total, the number of items
priced, and the saving versus the owner's usual store (the list store with the most spend in the last 3 months). Items
without a counted price are listed as "geen prijs" and excluded from all totals equally. Choosing a plan sets
`planned_store`/`planned_cents` and regroups the list by store in the plan's order.

### 4.6 Limits
One store at a time; at most 60 requests per check; quotes cached 6 hours per (query, store, source); the price
file once a day. A failing source is named ("Jumbo-prijzen nu niet beschikbaar") and the others still count.

## 5. Screens (prototype first)
1. **Boodschappenlijst** (`/lists`, drawer entry in **Hulpmiddelen**, icon `i-list`): current day / week / month lists
   with progress ("7 van 12") and total planned; history below; a **Nieuwe lijst** button.
2. **List detail** (`/lists/[id]`): add field with live suggestions and "Voorgesteld" chips; items with checkboxes
   (grouped by store once a plan is chosen, with store subtotals); per-item price line with source icon, ✓/≠ and
   offer chip; **Controleer prijzen** button with progress ("AH ✓ · Lidl ✓ · Jumbo …"); three plan cards with totals
   and savings; **Klaar** and, on closed lists, **Opnieuw gebruiken**; after shopping, "betaald € 43,10 · gepland
   € 45,60".
3. **Sheets**: `sh-item-prices` (all quotes per store with source, date, offer, ✓/≠, "alternatief?" rows, "via web"
   rows with Bevestigen), `sh-plan` (the three plans), `sh-list-settings` (rhythm, shopping day, stores, always
   items), `sh-pick-product` (top 3 candidates + "mijn eigen woorden").
4. **Demo**: a weekly list with 12 items and made-up quotes for AH, Lidl and Jumbo (one confirmed, one differing,
   one offer, one alternative, one via-web), so every frame has content.

## 6. Privacy and risk
- To store searches: product words only (like typing in their search box). To Jev: item and product names and
  sizes only. The price file is downloaded whole. To the AI web search: product names only.
- Store interfaces and websites are unofficial and can change; failures are shown per source, nothing breaks, and
  `docs/stores.md` documents each. README "What leaves the phone" gains the rows.

## 7. Testing
Rhythm suggestions and renewal (carry-over, always, skip memory); Jev bands for word matching and equivalence
(0.49/0.50/0.79/0.80); offer parsing and application per kind and quantity, expiry; cross-check rules; the three
plans' totals and savings, including items without a price; each source adapter against fixtures and its failure;
limits and cache; receipt auto-check and paid vs planned; screens and sheets in NL/EN/AR, RTL, dark; visual
references for the new frames.

## 8. Out of scope
Sharing a list with other people; ordering online; store maps and aisle order; nutrition data.

## 9. Changes 4 Oct 2026

Owner on autopilot; the controller ruled after a premise audit of this spec and its plan against the code of 4 Oct.
The rest of this spec stands. Where a section above says otherwise, this section wins. The plan is
`docs/superpowers/plans/2026-10-04-shopping-list.md` (it replaces the plan of 27 Sep).

- **Prices are their own module (R2).** `src/integrations/prices/` follows AGENTS.md §6: a `PriceSource` interface,
  neutral types and errors, `providers/<id>/` adapters, a registry, `config/prices.json` and a boundary test. Store
  hosts and store ids are allowed in the `providers/` folder of any `src/integrations/*` module (the receipts
  boundary test's exemption widens from `receipts/providers/` to `src/integrations/*/providers/`; the prices boundary
  test has the same rule). A store's price adapter may reuse its receipt adapter's login (token keeper, Jumbo bridge)
  by importing from `../../receipts/providers/<id>/`: provider to provider is allowed, feature code never imports a
  provider.
- **Sources cut to two kinds (R3).** §4.1 sources 2 (store websites) and 4 (AI web search) are removed. Website
  scraping is fragile and against the sites' terms, and no configured model provider has web search. What stays:
  store app interfaces (AH product search and Bonus, Lidl Plus offers and coupons, Jumbo search and promotions through
  the hidden jumbo.com page) and the public Checkjebon daily file. Consequences: no "via web" rows, no
  "confirm" action, no `confirmed` column on cached quotes, no seventh-to-twelfth store site in §4.1. The cross-check
  (§4.4) ranks app over file. Everything is built behind fakes and recorded fixtures; the live checks run on
  kompas-p8 (AH, Lidl and Jumbo are signed in there), and Checkjebon is public and verifiable at once.
- **AI wording (R1).** "Jev" in §3 and §4.2 means the classifier layer (`classify()`, bands from
  `config/classifier.json`). Word matching is one `ChoiceQuestion` per typed word; equivalence is one yes/no question
  per (wanted, found) pair, all pairs of one check in one batched request. No threshold is written in this feature.
- **Names.** English is the source copy (AGENTS.md §3); the Dutch labels in §2 and §5 ("Controleer prijzen",
  "Klaar", "Opnieuw gebruiken", "Nieuwe lijst", "Voorgesteld", "Kies product", "bevestigd", "prijzen verschillen",
  "betaald vs gepland") are the NL dictionary entries of "Check prices", "Done", "Use again", "New list",
  "Suggested", "Choose product", "confirmed", "prices differ", "paid vs planned". The drawer entry is in the
  **Shopping** group (the "Hulpmiddelen" group no longer exists).
- **Tables (R7).** The migration is the next free number (0025 at the time of writing). `shopping_lists` and
  `shopping_items` carry `share_id`, `private` and `updated_at` from the start, so sharing needs no second migration
  for them. Cached quotes keep `source_id` and `kind ('app'|'file')`.
- **Sharing a list (§8 out of scope)** is now planned: `docs/superpowers/specs/2026-09-27-sharing-design.md`.
