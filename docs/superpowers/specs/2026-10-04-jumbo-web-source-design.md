# Jumbo through jumbo.com — design

Date: 2026-10-04 · Owner: "both" (online orders and store purchases); "Spec + plan, then build". First store of the
receipt-source adapter work (`2026-10-03-receipt-source-adapters-design.md`); built in today's `src/integrations/receipts/jumbo/`
folder on a branch cut from `shops-repair`, then moved by that plan with the other adapters.

## 1. Why

Jumbo's app API (`mobileapi.jumbo.com/v17`–`v20/users/login`) answers every login with HTTP 403 from its Akamai firewall
(`Server: AkamaiGHost`, an HTML "Access Denied"), even for a non-existent account: the password is never checked. The
owner saw "wrong password" for months. jumbo.com itself works in a browser: Auth0 sign-in at `auth.jumbo.com`, data from
`www.jumbo.com/api/graphql`.

Live session (3–4 Oct, the owner's account, Chrome on kompas-p8, redacted shapes only):
- `OnlineOrdersAndStoreReceipts` — GET persisted query, sha256 `9f363338606c790fbaac02e247818754e703f3bfeac28d8ce06a9c91e33c7111`,
  variables `{ ordersInput: { offset, limit, direction: 'DESC', sortBy: 'deliveryDate', statusCategory: 'CLOSED' }, page, pageSize }`
  → `data.storeReceipts { totalResults (27), pageSize, currentPage, receipts[{ transactionId, purchaseEndOn, receiptSource ('CASHIER'),
  store { storeId, name } }] }` and `data.onlineOrders { orders[{ orderId, deliveryDate, fulfilmentType, status, totalToPayMoneyType { amount, currency } }], totalCount }`.
- `GetDigitalReceipt` — sha256 `c1bc74e7fe48f1b27588a90537a273e3c6246491f8ae219f233eacc2f60ee4fe`, variables `{ transactionId }`
  → `data.receipt { receiptImage { type: 'JSON', image: <string> }, store { name }, purchaseEndOn, receiptSource }`. `image` is an
  IBM till print as JSON: `documents[].documents[].printSections[].textObjects[].textLines[].texts[].text`, 42 characters a line.
- Both need the site's client headers: `apollographql-client-name`, `apollographql-client-version`, `x-source`
  (`JUMBO_WEB-…`, version `master-v39.1.0-web` on 4 Oct); without them: 401 "No client headers".
- The owner's only online order is cancelled, so no online-order detail query was seen.

## 2. Goal and success criteria

1. Settings → Receipts → Jumbo → Sign in opens jumbo.com's own sign-in page in Kompas; after it the row says signed in. No
   password is typed into or stored by Kompas.
2. A sync imports the owner's Jumbo store receipts (the last 90 days, then incrementally) with their lines; each receipt's
   lines add up to its total (`linesMatchTotal`), as Lidl and AH now do.
3. Completed online orders appear as receipts with their total; their lines once an order-detail query is captured
   (out of scope until the owner has a delivered order — stated, not hidden).
4. When Jumbo changes its site (a refused persisted query or client version), Kompas says "the shop changed its sign-in
   / update Kompas" (the existing 'changed' toast), never "wrong password"; the query ids and client headers live in
   `config/jumbo.json`, so the fix is a config change.
5. An expired jumbo.com session shows Jumbo as signed out; signing in again resumes.

## 3. Design

### 3.1 Sign-in (WebView, kept session)
- Start URL `https://www.jumbo.com/api/auth/login?sourceUrl=%2Faccount%2Fmijn%2Fjumbo`; finish when the WebView reaches a URL
  starting with `https://www.jumbo.com/account/mijn` (Auth0 has set the session cookies by then).
- Unlike AH and Lidl (incognito WebView, token exchange), Jumbo's session IS the browser cookie jar. `WebViewLogin` gains a
  `keepSession` option (from the source): not incognito, cookies shared (`sharedCookiesEnabled`, Android's shared
  CookieManager), so the hidden fetcher (3.2) sees the same session. Sign-out clears jumbo.com cookies.
- Kompas stores only a marker (`jumbo.signedIn` in SecretStore with the time) for `health()`; no token is extracted.

### 3.2 The hidden fetcher
- `JumboBridge`: a 1×1, invisible, non-incognito WebView mounted once at the app root (only on native), loading
  `https://www.jumbo.com/` so Akamai's page scripts run and requests are same-origin.
- API: `bridge.get(pathAndQuery, headers): Promise<{ status: number; body: string }>` — injects
  `fetch(path, { credentials: 'include', headers })` with a request id and resolves on `onMessage`; 20 s timeout; one
  request at a time. Unavailable (web, headless background task, not mounted) → rejects with `BridgeUnavailable`.
- Only Jumbo uses it. It never reads `document.cookie` and never sends cookies or headers back to the app.

### 3.3 The source (`src/integrations/receipts/jumbo/`)
- `listReceipts(since)`: `OnlineOrdersAndStoreReceipts` pages of 10 (newest first) until a page reaches a receipt older than
  `since` or runs out; at most 10 pages. Store receipts → `{ externalId: 'r:' + transactionId, purchasedAt: Amsterdam day of
  purchaseEndOn, totalCents: null, store: store.name }`; online orders with a completed status (`DELIVERED`, `COMPLETED`,
  `PICKED_UP`) → `{ externalId: 'o:' + orderId, purchasedAt: deliveryDate day, totalCents: totalToPayMoneyType.amount × 100 }`.
- `getReceipt('r:…')`: `GetDigitalReceipt` → `parseJumboTill(lines)` (3.4); `raw` = the till lines joined (for raw_source).
  `getReceipt('o:…')`: the order's total as one line "Online order" (no detail query yet).
- Errors: HTTP 401 with "No client headers" or a GraphQL `PersistedQueryNotFound` → `StoreLoginError('jumbo','changed')`;
  401/403 otherwise, or a reply that redirects to sign-in → `NotLoggedIn`; `BridgeUnavailable` → the source is skipped this
  sync (not an error, not a failure count).
- `config/jumbo.json`: `{ "graphql": "/api/graphql", "clientName": "JUMBO_WEB-orders", "clientVersion": "master-v39.1.0-web",
  "queries": { "list": "<sha>", "receipt": "<sha>" } }`.
- The old mobile-API client (`jumboLogin`, `listOrders`, `getOrder`, the credentials form path) is deleted.

### 3.4 Till print parser (`parseJumboTill(lines: string[]): NormalisedReceipt items + total`)
Reads the lines between the `OMSCHRIJVING … BEDRAG IN EUR` header (and its `====` rule) and the `Totaal` line:
- a product line ends in an amount (`1,29`), optionally preceded by a one-letter flag (`P`); the name is the text before it,
  trimmed;
- a name line with no amount followed by `  N X price  [flag]  total` is one product: qty N, unit price, line total;
- a weighed continuation `x,xxx kg X price` sets qty (kg), unit 'kg' and unit price on the product above;
- a line with a negative amount is a discount on the product above (`Persoonlijke Aanb -0,38`, `ACTIE KIWI SUNGOLD -1,60`),
  except a returned deposit (`/emballage|retour/i`), which is its own negative item; `STATIEGELD` is a positive item;
- total = the `Totaal` amount (cash rounding `Afronding` and payment lines are ignored).
Fixture (the owner's 3 Oct receipt, Veghel Stationsstraat, scrubbed: no staff number, till/transaction ids or barcode, paid
cash): 15 products — CROKY PAPRIKA 129, JO BOER TIJGER VOL H 100, PLAK JONG BELEG GVP 389, TADIM ZONPIT GEZ 270 249, BOLLETJE
PEPSEL ZOUT 129, WIT PUNTJE 12ST 239, RADIJS ZAKJES 2×95 = 190 (discount 38), JUMBO ERWT WORT 450G 99, ROOMB ONGEZOUT 250G
2×119 = 238, KOOPM AARDAPELZETMEE 159, VOLLE MELK 1.0 L 2×139 = 278, JUMBO CACAOPOEDER 379, SCHARRELEI M/L30 815, ZESPRI KIWI
SUNG VP 659 (discount 160), JUMBO CRACKER OLIJF 149; total 4003; Σ(line − discount) = 4003.

### 3.5 Settings copy
The signed-out sub "online orders only" becomes "store receipts and online orders" (prototype first; NL/AR). The credentials
sheet is no longer used for Jumbo.

## 4. Testing
- Parser: the fixture's exact 15 items and sum; synthetic weighed, statiegeld and emballage lines; a receipt with no header
  throws.
- Source with a fake bridge: list paging and the `since` stop, ids `r:`/`o:`, completed-order filter, the error mapping
  (no client headers, PersistedQueryNotFound → 'changed'; 401 → NotLoggedIn; BridgeUnavailable → skipped).
- Bridge: request/response correlation by id, timeout, one at a time (component test with a mocked WebView).
- WebViewLogin `keepSession`: not incognito, finish on the `account/mijn` prefix, other https pages load.
- Live check on kompas-p8 with the owner: sign in, sync, the 3 Oct €40.03 receipt shows 15 lines adding up.

## 5. Risks
- Jumbo changes its site build: persisted query ids or client version change → 'changed' toast; config update.
- Akamai tightens bot checks for in-page fetches: the bridge runs in a real WebView on jumbo.com, which is what a browser does;
  if it is ever blocked, the source reports 'changed' rather than wrong password.
- Session lifetime is Auth0's (days to weeks): an expired session is a sign-out, not an error.
- Background sync cannot use a WebView: Jumbo syncs when the app is open (foreground sync, 15-minute throttle).
