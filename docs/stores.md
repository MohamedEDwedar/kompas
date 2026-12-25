# Stores: the receipt sources and Winkels

The first part is the store apps Kompas reads receipts from (Lidl Plus, Albert Heijn, Jumbo). The second part,
[Winkels](#winkels--every-shop-every-source), is the screen that brings every shop and service together from every
source.

## Receipt sources

Phase 7, phone spec §9.2, §9.3, §16.6. Both clients talk to the stores' **unofficial** app APIs. They can
change any day, so a failure only means "photograph the receipt" (one inbox alert after three failed syncs).

### Where the endpoints come from

| Store | Mirrors | What is used |
|---|---|---|
| Lidl Plus | [Andre0512/lidl-plus](https://github.com/Andre0512/lidl-plus) `lidlplus/api.py` and [ilidl 0.2.0](https://pypi.org/project/ilidl/) (MIT) `client.py`, `auth.py`, `parser.py` | OAuth on `accounts.lidl.com` (client `LidlPlusNativeClient`, PKCE, redirect `com.lidlplus.app://callback`); `tickets.lidlplus.com/api/v2/NL/tickets` (list) and `/v3/NL/tickets/{id}` (detail, the till print as HTML) |
| Jumbo (Phase 9) | [python-jumbo-api 0.9.0](https://pypi.org/project/python-jumbo-api/) (MIT) `jumbo_api.py` and [jumbo-wrapper 2.1.0](https://www.npmjs.com/package/jumbo-wrapper) (MIT) `order/orderModel.d.ts` | `mobileapi.jumbo.com/v17`: `POST users/login` with e-mail and password → the `x-jumbo-token` reply header; `GET users/me/orders?offset=N&count=20` (list, paged back to the last sync, at most 10 pages) and `users/me/orders/{id}` (`order.data.orderProducts`). Online orders only — in-store Jumbo receipts stay on the photo path |
| Albert Heijn | [python-appie 0.2.2](https://pypi.org/project/python-appie/) (MIT) `auth.py`, `client.py`, `receipts.py` | login on `login.ah.nl` (client `appie-ios`, redirect `appie://login-exit`); tokens from `api.ah.nl/mobile-auth/v1/auth/token`; receipts over `api.ah.nl/graphql` (`posReceiptsPage`, `posReceiptDetails`) |

The price adapters (AH, Lidl, Jumbo) are recorded and documented under "Prices" below.

Only three calls per store are ported: refresh the token, list the receipts, fetch one receipt.

### When a store stops working

1. **Lidl**: raise the app version first — Settings → Diagnose is not needed; set the setting `lidl.appVersion`
   to the version of the current Lidl Plus app (the default is ilidl's `16.45.5`).
2. Record fresh fixtures (below) and compare them with `tests/fixtures/stores/*`.
3. Port the changed call again from the upstream project.

#### Jumbo

Jumbo's app API has no login page and no refresh token: Settings → Bonnen → Jumbo → Inloggen shows the form
of the prototype's login frame, the e-mail and password go to Jumbo once, and only the token is kept
(`jumbo.token` in SecureStore). When Jumbo refuses the token the owner logs in again. Only completed orders
(`PICKED_UP`/`DELIVERED`) are read; open ones can still change. If the login starts failing with a 4xx, Jumbo has
probably moved to another login (the version in the URL first — `JUMBO_API` in `jumbo/client.ts`).

### Fixtures

`tests/fixtures/stores/lidl`, `tests/fixtures/stores/ah` and `tests/fixtures/stores/jumbo` hold **made-up** receipts in the documented shapes
(the Lidl one follows the markup of ilidl's recorded receipt). To record real ones from your own account:

- save the raw responses as `raw-*.json` next to them — `raw-*.json` is git-ignored;
- copy them to the committed names only after replacing ids, bar codes, card numbers, store addresses and your
  name with placeholders (item names and prices may stay).

Never commit a token, a cookie or an account id.

### Tokens

The refresh token of each store lives in SecureStore (`lidl.refreshToken`, `ah.refreshToken`; Jumbo's token as `jumbo.token`); the access
token only in memory. The login runs in an incognito WebView, so no store cookie stays on the phone. Logging out
deletes the token. Backups never contain tokens.

## Winkels — every shop, every source

Spec `docs/superpowers/specs/2026-09-27-stores-design.md`; plan `docs/superpowers/plans/2026-09-27-stores.md`. The
side navigation's **Winkels** (Shopping group) lists every shop and service the owner buys from; a store's page
shows everything Kompas knows about it from the bank, the store apps, photographed receipts, order e-mails and
pay-later purchases together. A transaction's, receipt's or order's shop name opens its store.

### Where it lives

| Part | File |
|---|---|
| Identity: aliases, spellings, judged pairs | `src/data/repos/stores.ts` (tables `merchant_aliases`, `store_variants`, `store_pair_decisions`) |
| Which keys are stores; link aliases | `src/services/stores/identity.ts` |
| Each purchase once, from every source | `src/services/stores/purchases.ts` |
| The list and one store | `src/services/stores/queries.ts` (`listStores`, `storeDetail`, `searchStores`) |
| The store a detail screen's name opens | `src/services/stores/link.ts` (`storeOfKey`, `storeOfName`) |
| The owner's changes | `src/services/stores/manual.ts` (`setStoreCategory`, `renameStore`, `mergeStores`, `splitKeys`) |
| Jev's questions and bands | `src/services/stores/storeQuestions.ts`; the sync step in `storeAi.ts` |
| The insight line | `src/services/stores/insight.ts`, prompt `src/integrations/llm/prompts/storeInsight.ts` |
| The chat tool `store_spend` | `src/integrations/llm/tools/read.ts`, via `src/services/stores/find.ts` |
| Screens and sheets | `src/screens/Stores.tsx`, `StoreDetail.tsx`; `src/components/sheets/StoreRename.tsx`, `StoreMerge.tsx`, `StoreSplit.tsx` |
| Hooks | `useStores`, `useStoreDetail` (with `useStoreInsight`, `useAnswerSuggestion`), `useStoreWrites`, `useStoreLink` |
| Demo | `src/data/demo/stores.ts` (the prototype's eight made-up stores) |

### A store

A store is one merchant key (`name:<NORMALISED>` or `iban:<IBAN>`); other keys join it through **one** alias hop,
and aliases never chain. Nothing is preset: no brand list and no starter rules. Names and categories come from the
owner's own payments, receipts and mail (the categorise call, then Jev's best name and label). Every spelling ever
seen is kept with its source, first and last sighting and count (`store_variants`), and the store page lists them
under **Names** with how each joined: a bank link, the AI at its confidence, or the owner.

Not a store: cash, own transfers, income, savings, transfers, ignored rows, housing, taxes, loan repayments,
payment requests (Tikkie, betaalverzoek), and a transfer to a person (an `iban:` key with no card payment, receipt
or order, filed under Overig). An ambiguous payee is Jev's payee-type question; only an answer of person, bill or own
money at 0.80 or more takes it out.

### Counted once

The bank row is the anchor. A receipt, an order or a pay-later purchase linked to it adds its source and its lines,
never its amount. What is not on the bank yet is its own entry, marked "not charged yet"; a refund is a negative
entry, shown as an incoming amount. A payment service's bank row (Mollie, Adyen, PayPal) belongs to the shop its
order or receipt names. The totals, the chat tool and the insight all sum these entries, so they agree.

### The owner always wins

Rename, Change category, Merge, Split and the Yes / No on a suggestion are written as the owner's (`manual`): a
manual rule, a manual alias, a manual "same" or "not the same" pair. No later bank link, sync or Jev answer at any
confidence overwrites them; a split stays split.

### Screens

- **List** (`/stores`): search (names and every spelling), sort chips Spending (this period), Recent and A–Z. Each
  row shows the store badge, the name, "n purchases · last <day>", this period's amount and the sources.
- **Store** (`/stores/<key>`, any key of the store): this period and the last 12 months with bars, the insight line
  (only when the owner's model wrote one), the AI's open "same shop?" questions, Outstanding (pay-later), the
  purchases by month, Often bought, Names, and Manage (Change category, Rename, Merge with…, Split names — split
  only when the store has more than its own key).
- Both lists are virtualised and capped (at most 100 purchases a month until "Show more"); every row's text is made
  once in the hook.

### Performance

The perf seed (`src/data/__tests__/perf.test.ts`: 5 000 transactions plus a store with 300 purchases and 150
receipts) holds each screen's one query path under 50 ms: `listStores` and `storeDetail`, the list hook
(`loadStoreRows`, about 13 ms, with a search about 16 ms) and the store hook (`loadStoreDetail`, about 23 ms; each the median of 7 runs) on the
development machine.

### What leaves the phone

Store names, categories, dates and amounts go to TypeSafe (matching, payee type, best name and label) and to the
owner's model (the insight line: the store's name and its period and monthly figures, plus item kinds). A name that
may be a private person's (a transfer payee without a legal form) is withheld. Never IBANs, descriptions or receipt
lines.

## Prices

Price checks for the shopping list. Code: `src/integrations/prices/`; config: `config/prices.json`.

- **Interface** (`types.ts`, provider-neutral): a `PriceSource` has an `id`, a `kind` (`app` for a store app, `file` for a
  published price file, `receipt` for the owner's own receipts), the `stores` it covers and `search(query, store, deps)` returning `Quote[]` (price in cents,
  normalised size and unit price, optional `Offer`, `sourceId`, `fetchedAt`).
- **Registry** (`registry.ts`): `priceSources()` (config order, `enabled !== false`), `sourcesFor(store)`,
  `priceStoreOf(name)` (receipt-descriptor chains first, then `chains` in config for stores without a receipt adapter) and
  `priceStoreLabel(id)`. A `sources` id with no adapter in `providers/index.ts` throws at load.
- **Config**: `limits` (`maxRequestsPerCheck`, `quoteTtlHours`, `fileTtlHours`, `fileRetryMinutes`, `fileMaxAgeDays`,
  `receiptMaxAgeDays`), `sources`, `checkjebon` (`url`, `datesUrl`, `shops`), `chains`.
- **Failure kinds**: `PriceSourceUnavailable` (down, blocked, timeout, 5xx: the source is named as failed),
  `PriceNotLoggedIn` (an app source without a session: no quotes, not an error), `PriceTooOld` (`days`: the source's prices for
  this shop stopped changing too long ago: no quotes, not an error, one log line), `PriceRateLimited` (`retryAfterMs`).
- **Boundary**: only an `integrations/*/providers/` folder names a store host or id (AGENTS.md §6; enforced by
  `prices/__tests__/boundary.test.ts`).

Per-store notes follow. AH, Lidl and Jumbo were recorded live on 4 Oct 2026 and their tests run on trimmed copies of those replies (`tests/fixtures/prices/{ah,lidl,jumbo}`, three queries each).

### Checkjebon (the public daily file)

- **URL** (`config/prices.json` `checkjebon.url`): the `supermarkt/checkjebon` GitHub repo, `data/supermarkets.json` on
  raw.githubusercontent.com. 10 MB, 2.3 MB over the wire. The project updated it roughly daily until 12 Dec 2026; that is the last
  commit as of 25 Dec 2026, and its issue #26 (23 Dec) asks whether the updates have ended.
- **Licence**: MIT, "Copyright (c) 2022 supermarkt", checked 25 Dec 2026. The notice is in `docs/licences/checkjebon-MIT.txt`,
  because `tests/fixtures/prices/checkjebon` holds a slice of the file: rows of Albert Heijn, Dirk, Jumbo and Plus. Rows that the file
  took from another site (Lidl's) are not in it.
- **Most of the file is old, and the file does not say so**: it holds no date, for the whole or per shop. Its rows compared with
  the same rows in five older commits (measured 25 Dec 2026, 107 498 rows):

  | Shop in the file | Rows | Prices changed since 1 Dec 2025 | since 7 Nov 2026 | Counts in Kompas |
  |---|---|---|---|---|
  | Albert Heijn, Plus, DekaMarkt, Hoogvliet | 16 173, 16 129, 10 728, 7 410 | none | none | no: frozen for over a year |
  | Dirk, Vomar | 7 438, 887 | some, none since 1 Jun 2026 | none | no: frozen for over half a year |
  | Aldi, Ekoplaza | 0 | – | – | no: empty |
  | Coop, Jan Linders, Picnic | not in the file | – | – | no |
  | Jumbo, SPAR, Poiesz | 15 443, 7 836, 1 729 | many | 19 %, 48 %, 67 % of the shared rows | **yes**, while they keep changing |
  | Lidl ("via boodschaapje.nl") | 23 725 | many | 14 % | no: a third site's rows, 77 % without a size, 1 176 names with two or more prices |

- **Which shops count**: `checkjebon.shops` in the config. A shop comes back with one word there, once its rows change again.
- **How old a price is**: `Quote.fetchedAt` of a file quote is the day since which the shop has these prices, not the day of the
  download. The stored copy keeps per shop a checksum of its links and prices; a shop whose checksum is the same after a new download
  keeps its day, any other gets the day of the file's last commit (one small request to `checkjebon.datesUrl` on api.github.com after a
  real download, 60 an hour without a key, at most 10 seconds). Without an answer the moment of the download stands in, and the question
  is asked again at the next refresh, also when the file has not changed, until it is answered (`dated` in the stored copy). No price is
  dated after its file, nor after today: a phone clock that was ahead is put right at the next refresh. More than
  `limits.fileMaxAgeDays` (14) days ago: `PriceTooOld`, so the shop has no price from the file. The 14th day still counts. One commit
  date stands for every shop whose prices changed since the last copy, so on a first download a shop that stopped earlier can be dated
  too young, by at most the 14 days.
- **Shape**: `[{ n: chainId, c: label, u: productUrlBase, i: logo, d: [{ n: name, l: link, p: euros, s: sizeText }] }]`.
  `n` is the file's chain id, `c` its label (the adapter maps the label to a store through `priceStoreOf`; chains with
  no known store are dropped). `p` is a decimal in euros. A product link is `u + l`. Some chains (aldi, ekoplaza) have
  an empty `d`; the file has no offers/validity, so quotes carry no `Offer`.
- **Size text** varies per chain: `1 l`, `0,75 l`, `1.5 liter`, `500 g`, `750 gram`, `330ML`, `6 stuks`, `Per 350 g`,
  `ca 400 g`, `3 x 200 ml`, `per stuk`, `Per kilo`; empty for most Jumbo rows, whose size stands at the end of the name
  (`productSize` reads both).
- **Adapter** (`providers/checkjebon/`): on download the raw file is reduced to a compact form (only the shops that count, only
  name, cents, size, unit, link, with `v: 3`, the `ETag` and each shop's checksum and day) and that is what is stored in the document
  directory (`prices/checkjebon.json` plus the time it was last asked for in `checkjebon.at`); the raw text is not kept. A copy
  without `v: 3` counts as none (3 since "8 rollen" and the like are read as sizes). Asked for again when older than `limits.fileTtlHours` and only on Wi-Fi (`expo-network`, a native
  module), with `If-None-Match`: a file that has not changed is answered with 304 and nothing is downloaded. Off Wi-Fi the old copy
  answers with the days its prices have. Reading the file and building the word index give way every 2 000 rows; the one block that
  cannot is `JSON.parse` of the whole text, logged as `prices.file parsed` (ms, rows). Search is whole-word, accent-insensitive,
  every query word must match. Matching near words ("brood" in "Volkorenbrood") was measured and left out while the file stands still.
- **Failure**: no file and no Wi-Fi, a failed download or a malformed file throws `PriceSourceUnavailable`. A download in which none
  of the shops that count has a readable row (a changed format) counts as malformed and never replaces a good copy; a single shop
  without a readable row keeps the rows and the day it had. The file failing alone is not "No connection" (below).
  A shop is named as failed for the file only when it is left without a price.
- **Shown** with its day on the list when that is before yesterday (the file is made once a day), and always in the price sheet.

### The owner's receipts

- **What** (`providers/receipts/`, `paidLines` in `src/data/repos/products.ts`): what was last paid for the product at a shop, on any
  receipt (the shop's app, a photo, a mail), is a price of that shop: one pack (line total ÷ quantity), before the discount, dated by
  the receipt; the newest for each size that was bought. The line is found by the product of the list item, or by its printed name when
  the item has no product. A refund, a free line and a line without a quantity are no price. A weighed line (a quantity that is no whole
  number) is a price per kilo.
- **Not a line Kompas doubts**: a guessed product (`needs_review`), a receipt that does not add up or whose date cannot be right
  (`check_note`), a day still to come. At a shop with receipts only, nothing would contradict it.
- **Age**: at most `limits.receiptMaxAgeDays` (90) days, the 90th included.
- **"Cheapest now" on a product's page** (`/money/product/[key]`) follows the same rules: shops whose last price is at most 90 days
  old compete, by the price before the discount, and a line Kompas doubts takes no part (one condition for both, `sureLine` in
  `src/data/repos/paid.ts`); it stays in the history. The figure beside the badge is that price; "Price over time" is what was paid.
- **Counts only where the shop has no counted price of its own** (`buildPriceModel`): it never replaces or contradicts a shop's current
  price and is then not shown either. It is the only price for Plus, Dirk, Hoogvliet, DekaMarkt, Vomar, Aldi and the others without an
  app or rows in the price file, and for what Lidl does not have on offer.
- **Privacy**: it reads the database and makes no request. A receipt line is never sent to the classifier and gets no row in
  `price_verdicts` (`equivalence.ts`): it is the list's own product. Its size has to fit within 2 %: the usual size, else the one in the
  words on the list ("Cola 1,5 L"). With neither, the last size that was bought is taken. Another or an unknown size is shown as "not
  counted", unless the shop has a counted price. Deleting a receipt, "Reset receipts" and "Reset mail" also delete the lines kept as
  prices.
- **Shown** with the receipt icon ("Your receipts") and its day, on the list, in a plan and in the price sheet.

**What the list says after a check.** "No connection" only when no shop's app gave an answer and at least one of them failed for want of
a connection (`network`, or `HTTP 0` of a shop's page). Otherwise each shop that failed is named ("… prices are not available right
now."). A check without any price in which no shop failed says "Prices checked. No current price was found for this list.", for as long as
prices are kept (6 hours) and nothing was added to the list. Every situation is a row in `ListDetail.test.tsx`.

### Albert Heijn (prices)

- **Endpoint** (recorded 4 Oct 2026): `GET https://api.ah.nl/mobile-services/product/search/v2?query=<q>&sortOn=RELEVANCE&size=10&page=0`
  with the app headers (`AH_HEADERS`) and a bearer token. The earlier guess, a GraphQL `productSearch` on `/graphql`, answers 400.
- **Auth**: an anonymous token, `POST https://api.ah.nl/mobile-auth/v1/auth/token/anonymous` with `{"clientId":"appie-ios"}` gives
  `{access_token, expires_in}`. It is kept in memory until `expires_in` (one shared in-flight request); a 401 gets one fresh token and
  one retry. The price adapter does not use the owner's login (AH rotates the owner's refresh token and prices need no account), so AH
  prices work without AH receipts; the receipts keeper is untouched and `PriceNotLoggedIn` is never thrown.
- **Shape**: `products[]` with `title`, `salesUnitSize` ("3 stuks", "500 g", "1,5 l", "12 x 0,33 l", "ca. 1006 g", "per stuk", "Tros",
  "24 wasbeurten"; what is counted, such as rolls, washes, tablets and slices, is read as pieces), `currentPrice` (euros, **null on a multi-buy**), `priceBeforeBonus` (the regular price), `bonusMechanism` (free text:
  "2 VOOR 3.49", "4 voor 7.99", "1 + 1 GRATIS", "2e Halve Prijs", "VOOR 1.99", "5% volume voordeel"), `bonusStartDate`/`bonusEndDate`
  (`2999-12-31` = no end), `isSponsored`, `isVirtualBundle`, `promotionType`/`discountType`/`labelType`.
- **Rules**: sponsored products and virtual bundles (the "N-pack" web-shop bundles, all the volume discounts) are skipped; an
  online-only discount (AHOO / AHONLINE / ONLINE) is no shop offer (regular price, no offer). With a readable offer the price is the
  regular one and `priceFor` applies the offer; an unreadable text keeps the shelf price and shows the text.
- **Failure**: 401 twice, 5xx, a network error or an unexpected body are `PriceSourceUnavailable`; 429 is `PriceRateLimited`.

### Lidl (prices)

- **Prices** (recorded 4 Oct 2026, no login): `GET https://www.lidl.nl/q/api/search?q=<q>&fetchsize=12&locale=nl_NL&assortment=NL&version=v2.0.0`.
  `items[].gridbox.data`: `fullTitle`, `price.price` (euros, the price after any deal), `price.oldPrice` (0 or missing when none),
  `price.packaging.text` ("12 stuks", "5 kilo", "Per kilo", "Halve kilo", "12x100 ml"), `price.discount.discountText` ("-25%", "Actie",
  "44% volumevoordeel", "tot -23%", also "Elders €2.79" and "12-pack", which are no offer), `lidlPlus[]` (a member price block with its own
  `price`/`discount`) and `stockAvailability.badgeInfo.badges[0].text`: "Alleen in de winkel vanaf 05/10 - 11/10" is an in-store deal
  with its week (dd/mm, no year); "Leverbaar" and "Ook in de winkel ..." are the non-food online shop and are skipped.
- **Matching**: the site's relevance is noisy ("halfvolle melk" returns a hand blender first). Every query word must be a title word or
  (4+ letters) the start or end of one ("brood" finds "vloerbrood" and "broodjes"), accent-insensitive.
- **Mapping**: with an `oldPrice` above the price, the quote is the regular price and the offer a fixed price with the shown price (the
  site shows the price after the deal, so a percent text would be taken off twice); a product with only a `lidlPlus` block is priced from
  it, text "<discount> met Lidl Plus". "tot -23%" (prices vary) and volume texts stay `unknown` (shown, never counted).
- **Coupons** (Lidl Plus, logged in, through the shared keeper): `GET https://coupons.lidlplus.com/app/api/v2/promotionslist` with the
  app headers plus `Country: NL`. `sections[]` named `AllStores`, `OtherStores`, `OnlineShop`, each `promotions[]`: `title`, `discount.title`
  ("20%", "NU €1,69", "€1 KORTING", "GRATIS"), `discount.description` ("KORTING", "Van €2,69", "Bij een minimale besteding van €25,-"),
  `validity.start/end` (ISO UTC, read as Amsterdam days), `isActivated`, `type` (`AssignablePromotion` needs activating in the app,
  `Standard` does not), `isHappyHour`. No prices. `OnlineShop`, minimum-spend, happy hours under a day, amounts off and unreadable texts are
  dropped; the rest become a percent or fixed-price offer on a quote whose title contains all the coupon's words and that has no offer yet,
  `Offer.coupon = { source: 'lidl-plus', activated }` and `text` the coupon's own discount text; the UI words "Lidl Plus coupon" and
  "Activate it in the Lidl Plus app" itself (`src/lib/offerText.ts`, prototype strings). Coupons are downloaded once per day.
- **Failure**: not logged in, a refused or unreadable coupons download: no coupons, the prices still answer (`PriceNotLoggedIn` is never
  thrown). The site search failing (429, 5xx, network, unexpected body) is `PriceSourceUnavailable` / `PriceRateLimited`. The old guesses
  (`offers.lidlplus.com`, `coupons.lidlplus.com/.../v1/NL/promotionslist`) answered 404.

### Jumbo (prices)

- **Endpoint** (recorded 4 Oct 2026): the `SearchProducts` persisted query, `GET /api/graphql?operationName=SearchProducts&variables=...&extensions=...`
  run by the hidden jumbo.com WebView bridge (Akamai needs the browser's cookies). `config/jumbo.json` `priceQueries`: `search` is the sha256
  (`6d88ecdd...`), `clientName` is `JUMBO_WEB-search`; headers `apollographql-client-name`, `apollographql-client-version`, `x-source`,
  `content-type: application/json`. Variables: `input {searchType: "KEYWORD", searchTerms, friendlyUrl: "?searchType=keyword&searchTerms=a+b",
  offSet: 0, currentUrl: "/producten/<friendlyUrl>", previousUrl: "", bloomreachCookieId: ""}`, `shelfTextInput {searchType, friendlyUrl}`,
  `withFacetChildren: false`.
- **Shape**: `data.searchProducts.products[]` (about 24, relevance order; the adapter keeps the first 10 non-sponsored, available ones): `title`, `subtitle` (size: "1 liter", "6 x 1.5 L", "430 gram.", often
  empty or the single unit of a multipack), `price.price` and `price.promoPrice` in **cents**, `sponsored`, `availability.isAvailable`,
  `promotions[].tags[0].text` ("2 voor 2,99", "5+1 gratis", "10% korting", "voor 4,49 per 350 gram", but also "€ 1,50 bezorgkorting" and
  "Gratis bezorging", which are web-shop deals and no offer) and `promotions[].start/end {date, monthShort}` with no year (null on the
  standing deals).
- **Mapping**: the quote is the regular price; the offer comes from the tag. Dates: the end takes the year nearest today, the start the
  latest year not after it ("7 jan" to "29 dec" is one calendar year). A `promoPrice` with an unreadable text is a fixed price. The size is
  the multipack in the title when there is one ("6 x 200 ml" with subtitle "200 ml"), else the subtitle, else the end of the title.
- **Failure**: the bridge not ready, a non-2xx (403 is Akamai), an HTML or errors-only body (for example a rotated query hash): all
  `PriceSourceUnavailable`; 429 is `PriceRateLimited`. `PriceNotLoggedIn` is never thrown (search needs no login).

### How a check uses them

- **Limits** (`config/prices.json`): one store at a time, a pool of 4 requests, at most 60 requests per check, quotes cached 6 hours per
  (query, store, source), the price file 24 hours, quotes pruned after 30 days. A failing source is named once ("Jumbo prices are not
  available now") and the others still count.
- **Equivalence**: each found product is judged against the wanted item by the classifier (`productEquivalence`, one batched request;
  act from 0.90, a middle band is shown as "alternative?" and not counted; without a key only the same normalised name and size count).
  At most 120 questions a check: the first quote of every product, shop and source first, then every second one, so a long list gets a
  price for every product and not only for its first few.
  Verdicts persist in `price_verdicts`. The owner's own answer, "This is it" or "Not this" in an item's prices (`answers.ts`), is a row there too, with
  `prompt_version` "owner": it holds for the product on every list, whatever the question's version; no check asks about it, changes it or prunes it.
  It goes before the rule for the same name and size, but says nothing about a receipt. "Change" on the same sheet takes it back. "Reset shops" leaves it, it goes with the shopping lists ("Reset plan"). Calibration and thresholds: `docs/classifier.md` ("Calibration: listWord and equivalence").
- **Offers** (`src/engine/offers.ts`): kinds `percent`, `x_for_y`, `nth_half`, `n_plus_m`, `fixed_price`, and `unknown` (shown, never
  counted). An offer never raises a price; one that ends before the shopping day is ignored; `nth_half` rounds the discount down.
- **Cross-check** (`src/engine/crossCheck.ts`): two different sources within 1 cent are "confirmed"; otherwise the app source beats the
  file, then the newest fetch wins, and the item shows "prices differ" with every source listed. A receipt is never compared: it stands
  in only where the shop has no other counted price.
- **Plans** (`src/engine/plans.ts`): cheapest per product, best single store, best two stores, each with its saving against the usual
  store; items with no counted price are excluded from every total equally.
- **Not built**: store websites and AI web search as sources (cut, see `docs/DECISIONS.md` 2026-10-04).
