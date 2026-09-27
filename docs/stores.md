# Store receipt sources (Lidl Plus, Albert Heijn, Jumbo)

Phase 7, phone spec §9.2, §9.3, §16.6. Both clients talk to the stores' **unofficial** app APIs. They can
change any day, so a failure only means "photograph the receipt" (one inbox alert after three failed syncs).

## Where the endpoints come from

| Store | Mirrors | What is used |
|---|---|---|
| Lidl Plus | [Andre0512/lidl-plus](https://github.com/Andre0512/lidl-plus) `lidlplus/api.py` and [ilidl 0.2.0](https://pypi.org/project/ilidl/) (MIT) `client.py`, `auth.py`, `parser.py` | OAuth on `accounts.lidl.com` (client `LidlPlusNativeClient`, PKCE, redirect `com.lidlplus.app://callback`); `tickets.lidlplus.com/api/v2/NL/tickets` (list) and `/v3/NL/tickets/{id}` (detail, the till print as HTML) |
| Jumbo (Phase 9) | [python-jumbo-api 0.9.0](https://pypi.org/project/python-jumbo-api/) (MIT) `jumbo_api.py` and [jumbo-wrapper 2.1.0](https://www.npmjs.com/package/jumbo-wrapper) (MIT) `order/orderModel.d.ts` | `mobileapi.jumbo.com/v17`: `POST users/login` with e-mail and password → the `x-jumbo-token` reply header; `GET users/me/orders?offset=N&count=20` (list, paged back to the last sync, at most 10 pages) and `users/me/orders/{id}` (`order.data.orderProducts`). Online orders only — in-store Jumbo receipts stay on the photo path |
| Albert Heijn | [python-appie 0.2.2](https://pypi.org/project/python-appie/) (MIT) `auth.py`, `client.py`, `receipts.py` | login on `login.ah.nl` (client `appie-ios`, redirect `appie://login-exit`); tokens from `api.ah.nl/mobile-auth/v1/auth/token`; receipts over `api.ah.nl/graphql` (`posReceiptsPage`, `posReceiptDetails`) |

Only three calls per store are ported: refresh the token, list the receipts, fetch one receipt.

## When a store stops working

1. **Lidl**: raise the app version first — Settings → Diagnose is not needed; set the setting `lidl.appVersion`
   to the version of the current Lidl Plus app (the default is ilidl's `16.45.5`).
2. Record fresh fixtures (below) and compare them with `tests/fixtures/stores/*`.
3. Port the changed call again from the upstream project.

### Jumbo

Jumbo's app API has no login page and no refresh token: Settings → Bonnen → Jumbo → Inloggen shows the form
of the prototype's login frame, the e-mail and password go to Jumbo once, and only the token is kept
(`jumbo.token` in SecureStore). When Jumbo refuses the token the owner logs in again. Only completed orders
(`PICKED_UP`/`DELIVERED`) are read; open ones can still change. If the login starts failing with a 4xx, Jumbo has
probably moved to another login (the version in the URL first — `JUMBO_API` in `jumbo/client.ts`).

## Fixtures

`tests/fixtures/stores/lidl`, `tests/fixtures/stores/ah` and `tests/fixtures/stores/jumbo` hold **made-up** receipts in the documented shapes
(the Lidl one follows the markup of ilidl's recorded receipt). To record real ones from your own account:

- save the raw responses as `raw-*.json` next to them — `raw-*.json` is git-ignored;
- copy them to the committed names only after replacing ids, bar codes, card numbers, store addresses and your
  name with placeholders (item names and prices may stay).

Never commit a token, a cookie or an account id.

## Tokens

The refresh token of each store lives in SecureStore (`lidl.refreshToken`, `ah.refreshToken`; Jumbo's token as `jumbo.token`); the access
token only in memory. The login runs in an incognito WebView, so no store cookie stays on the phone. Logging out
deletes the token. Backups never contain tokens.
