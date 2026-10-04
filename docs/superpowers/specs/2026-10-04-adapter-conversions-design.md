# Adapter conversions — design

Date: 2026-10-04 · STATUS "Not started" §1, "Adapter conversions" (SecretStore → OAuthProvider → BankAggregator →
receipt-source de-hard-coding [done: `src/integrations/receipts/providers/` + registry + `config/receipts.json` + boundary
test] → one pay-later registry → BackupStore → mail polish → camera/image store → platform shims → notifications copy →
statement importers + bank app launcher). Owner autopilot of 4 Oct ("never ask, recommended full implementation"); the
order is the decided order of STATUS. Written against branch `receipt-adapters` (commit `63f0e492`), which has the
receipt-source conversion this spec uses as THE worked example.

## 1. Goal and success criteria

AGENTS.md §6 (owner rule, 28 Sep): every external dependency sits behind a provider-neutral interface; one module per
concern owns the interface, neutral types, shared rules and one config file; one adapter per vendor under `providers/`;
feature code talks to the interface only; a boundary test per module fails when it does not. Converted so far:
`classifier/`, `model/`, `receipts/`. This spec converts the rest.

Done means, per concern (§3), all of:
1. The module exists with its interface, neutral types and errors, config file, registry and at least one adapter plus a
   fake/in-memory adapter for tests.
2. No file outside `providers/` imports a vendor SDK, builds a vendor payload, names a vendor host or id literal, or
   reads a vendor response. A boundary test in the module enforces it, in the style of
   `src/integrations/receipts/__tests__/boundary.test.ts` (an allowlist that shrinks to empty).
3. Adding or swapping a vendor is one adapter file plus one config entry; a test proves it for every concern with a fake.
4. Nothing changes for the owner: same rows, same copy, same files on disk, same requests (§7 lists what is byte-identical
   and how each is pinned).

Out of scope: a new real vendor, the mail pipeline's own parsing, UI changes (no prototype change, no string change),
the live bank check itself (owner-blocked, §6; this work makes it a one-adapter fix).

## 2. The pattern, from the receipts conversion (what every task copies)

| Piece | Receipts example | Rule for the others |
|---|---|---|
| Interface + neutral types + errors | `receipts/source.ts` (`ReceiptSource`, `SourceDescriptor`, `StoreAuthError`, `StoreHttpError`, `StoreLoginError`) | one `types.ts` per module; errors are classes with a `kind`, never a vendor status |
| Adapters | `receipts/providers/{lidl,ah,jumbo,photo,mail}/index.ts`, each exports `source` and `descriptor` | `providers/<id>/index.ts` exports `adapter` (the implementation) and `descriptor` (data) |
| Registry | `receipts/registry.ts` is the only file importing adapters; `receiptSources()`, `descriptors()`, `descriptorOf(id)`, `isSourceId(id)` | same names with the module's noun; a disabled adapter stays known so stored rows keep their name |
| Config | `config/receipts.json` `{ "sources": [{ "id": "lidl" }, …, { "id": "x", "enabled": false }] }`; unknown id throws at load | one `config/<concern>.json` per module, same shape |
| Boundary test | `receipts/__tests__/boundary.test.ts`: walks `src/` + `app/`, fails on (a) import of `…/providers/` outside the registry, (b) vendor host, (c) id literal in a switch/compare; exempt `src/data/demo/`, `src/test-utils/`, `tests/fixtures/`, `providers/**/__tests__`, `config/` | each module's test adds (d) the vendor SDK import (`from 'expo-…'`) |
| "One adapter plus config" test | fake `teststore` adapter swapped in with `jest.doMock` of the adapter list and the config | same for every module |
| Persisted ids never change | `photo`, `lidl`, `ah`, `jumbo`, `mail` in `receipts.source`, `receipt_sources.source_id`, `sync_runs.job` | §7 |

## 3. Per concern: audit, design, migration

Evidence below is `file:line` on `63f0e492` (`grep` over `src/` and `app/`, tests and `src/data/demo/` excluded unless
stated). "Vendor" here includes an Expo SDK module: AGENTS.md §6 lists "storage or cloud, notifications, secrets, a
platform API" explicitly.

### 3.1 SecretStore (`src/integrations/secrets/`, exists half-converted)

**Audit.** The vendor `expo-secure-store` is imported in 3 files: `integrations/secrets/secureStore.ts:1` (3 calls),
`integrations/llm/secrets.ts:1` (3 calls, API keys under `llm.key.<providerId>`), `services/backup/platform.ts:2` (2
calls, line 78-79, the backup passphrase). The wrapper `secrets/secureStore.ts` has 6 importers: `bank/connect.ts:7`,
`bank/credentials.ts:1`, `mail/oauth.ts:7`, `receipts/providers/{ah:3,jumbo:4,lidl:4}/index.ts`; `largeSecret.ts:4` sits on it
and imports `expo-file-system` directly (`largeSecret.ts:3`). `llm/secrets.ts` has 2 importers (`model/keys.ts:1`,
`classifier/keys.ts:3`). `receipts/storeAuth.ts:9` declares its own `SecretStore {get,set,del}` (a second, different
shape). Key strings are built in 8 places (`eb.applicationId`/`eb.key` `bank/credentials.ts:8-9`, `eb.session.<state>`
`bank/connect.ts:87`, `mail.token.<id>` `mail/oauth.ts:22`, `llm.key.<id>` `llm/secrets.ts:4`, `<id>.refreshToken` and
`<id>.accessToken` `receipts/storeAuth.ts:42-43`, `jumbo.signedIn` `providers/jumbo/index.ts:23`, `backup.passphrase`
`services/backup/BackupService.ts:12`, `secrets.aesKey` `largeSecret.ts:25`). Tests mock the vendor in 4 files and the
wrapper in 3.

**Interface** (`secrets/types.ts`):
```ts
export interface SecretStore {
  get(key: string): Promise<string | null>;
  set(key: string, value: string): Promise<void>;
  delete(key: string): Promise<void>;          // missing key is not an error
}
/** Secrets larger than the keystore's per-value limit (the bank RSA key). Same contract, any size. */
export interface LargeSecretStore { get(name: string): Promise<string | null>; put(name: string, value: string): Promise<void>; delete(name: string): Promise<void> }
export class SecretStoreError extends Error { constructor(public kind: 'unavailable' | 'locked' | 'failed', cause?: unknown) { super(`secrets: ${kind}`); } }
```
`secrets/keys.ts` is the single source of the key strings (`secretKey.llm(providerId)`, `.bankApplicationId`, `.bankSession(state)`,
`.mailToken(accountId)`, `.storeRefresh(id)`, `.storeAccess(id)`, `.storeMarker(id)`, `.backupPassphrase`, `.aesKey`,
`LARGE.bankKey = 'eb.key'`). A key-string table test pins every string (§7).
**Adapters:** `providers/keystore` (expo-secure-store; `index.web.ts` is the in-memory adapter the web build uses today
implicitly by never calling it), `providers/memory` (tests, and the "fake" in the one-adapter test),
`providers/encrypted-file` (the `LargeSecretStore`: today's `largeSecret.ts` AES-256-GCM under `secrets.aesKey`, written
`documents/secrets/<name>.enc`; it may use `expo-file-system` because it is an adapter). Wrapping errors: any thrown
vendor error becomes `SecretStoreError('failed')`; callers that did `.catch(() => null)` (`bank/connect.ts:44,106`,
`credentials.ts:16`) keep doing so.
**Config** `config/secrets.json`: `{ "store": "keystore", "large": "encrypted-file" }`. Registry `secrets/registry.ts`:
`secretStore(): SecretStore`, `largeSecretStore()`, `__setForTests(store)`.
**Boundary** `secrets/__tests__/boundary.test.ts`: `expo-secure-store` imported only under `secrets/providers/`;
`storeAuth.ts`'s own `SecretStore` is gone; no string literal matching a key pattern (`/['\`](llm\.key|eb\.|mail\.token|backup\.passphrase|secrets\.aesKey)/`)
outside `secrets/keys.ts`.
**Migration.** `getSecret/setSecret/deleteSecret` stay as thin re-exports of `secretStore()` for one task so the six
importers change by one import line; then the key builders replace literals; `llm/secrets.ts` becomes
`getApiKey = (id) => secretStore().get(secretKey.llm(id))`; `backup/platform.ts` drops its SecureStore lines (the
BackupService takes a `SecretStore`, §3.6); `createTokenKeeper({ secrets })` takes the neutral type (`del` → `delete`,
the three store adapters and their tests change the one word).
**Byte-identical:** every key string (above) and value shape (`mail.token.<id>` JSON `{accessToken,refreshToken,expiresAt}`,
`<id>.accessToken` JSON `{access,expiresAt}`), the keystore options (none are passed today: keep none, so the
Android keystore alias and values on existing phones still read), `secrets/<name>.enc` file format
(`{iv,tag,content}` base64 JSON). **Risk:** changing a key or an option makes every stored session unreadable and logs
the owner out of Lidl, AH, Gmail and the bank: pinned by the key table test plus a "legacy value reads" test that
writes with the old code's recorded literals. **Owner-needed:** none. Verify on the emulator that an installed build with
sessions still shows "signed in" after the upgrade (orchestrator, kompas-p8).

### 3.2 OAuthProvider (`src/integrations/oauth/`, new)

**Audit.** Two unrelated OAuth implementations. Mail uses `expo-auth-session` (`mail/oauth.ts:71` lazy `require`,
`:79-100` `AuthRequest`, `makeRedirectUri`, `exchangeCodeAsync`, `refreshAsync`, `revokeAsync`) and `expo-web-browser`
(`:2`, `:18` `maybeCompleteAuthSession`); the callback route `app/auth/mail-callback.tsx` exists for it. The stores use
their own PKCE (`receipts/oauth.ts:1-28`, `expo-crypto`) with a WebView that intercepts the redirect
(`providers/lidl/index.ts:34`, `ah/index.ts:31`; redirect literals `com.lidlplus.app://callback` `lidl/client.ts:13`,
`appie://login-exit` `ah/client.ts:9`) and each store does its own token POSTs (`lidl/client.ts:40`, `ah/client.ts`).
Vendor identifiers (`gmail_api`, `graph`) leak into `data/schema.ts:421`, `data/repos/tasks.ts:115`,
`hooks/useMailSettings.ts:14`, `hooks/useTasks.ts:58`, `screens/settings/Mail.tsx:81-97`, `mail/index.ts:8`.
`mail/oauth.ts` mixes five jobs: consent, token refresh, token storage, mailbox-kind detection (`graphAccountKind`
`:50`, a Microsoft tenant id `:44`), and mailbox deletion.

**Interface** (`oauth/types.ts`):
```ts
export interface OAuthApp {
  clientId: string;
  authorizationEndpoint: string;
  tokenEndpoint: string;
  revocationEndpoint?: string;
  scopes: string[];
  redirect: { scheme: string; path: string; native?: string };   // as redirectFor() returns today
  extraAuthParams?: Record<string, string>;                      // gmail: access_type=offline, prompt=consent
}
export interface OAuthTokens { accessToken: string; refreshToken: string | null; expiresAt: number; idToken: string | null }
export interface OAuthProvider {
  id: string;
  /** Opens the consent UI and returns tokens; null when the owner cancelled. */
  authorize(app: OAuthApp): Promise<OAuthTokens | null>;
  refresh(app: OAuthApp, refreshToken: string): Promise<OAuthTokens>;     // throws OAuthRefreshRejected
  revoke?(app: OAuthApp, token: string): Promise<void>;
}
export class OAuthRefreshRejected extends Error { constructor(public detail: string) { super('oauth: refresh rejected'); } }
export class OAuthDenied extends Error { constructor(public detail: string) { super('oauth: denied'); } }
export class OAuthNetworkError extends Error {}
```
Shared, vendor-free helpers move here: `pkce()`, `buildAuthUrl()`, `parseRedirect()` from `receipts/oauth.ts` (the store
adapters import them from `oauth/`), `needsRefresh(tokens, now)` (60 s margin, today `mail/oauth.ts:23`).
**Adapters:** `providers/auth-session` (expo-auth-session + expo-web-browser, mail; PKCE S256, code flow, redirect via
`makeRedirectUri(app.redirect)`), `providers/webview-pkce` (the stores' flow: takes a host-supplied `openWebView`
(`ReceiptSource` login context already has one) and the shared helpers; token POST form-encoded as the stores do today),
`providers/memory` (fake: scripted tokens/errors). Store adapters keep their endpoints and client ids (those are
receipt-adapter vendor facts) but call `oauth` for PKCE, redirect parsing and the token POST.
**Config** `config/oauth.json`: `{ "flows": { "browser": "auth-session", "webview": "webview-pkce" } }`. The per-app
blocks (client id, endpoints, scopes, redirect scheme) stay in `config/mail.json` (byte-identical, owner-edited); the
mail registry (§3.7) builds the `OAuthApp` from it.
**Boundary** `oauth/__tests__/boundary.test.ts`: `expo-auth-session`, `expo-web-browser` imported only under
`oauth/providers/`; no `AuthRequest`, `exchangeCodeAsync`, `refreshAsync` or `code_verifier` outside `oauth/`; `expo-crypto`
only in `oauth/`.
**Migration.** `useConnectMailbox` calls `oauth.authorize(app)`; `tokenFor` calls `oauth.refresh`; a rejected refresh
(`OAuthRefreshRejected`) marks the mailbox expired exactly as `catch` does today (`oauth.ts:106-113`); disconnect calls
`revoke` for providers with a `revocationEndpoint` (Google yes, Microsoft none). Token storage in `mail/oauth.ts` keeps
using SecretStore (§3.1). `app/auth/mail-callback.tsx` stays (route, not vendor).
**Byte-identical:** redirect URIs `nl.kompas.app:/auth/mail-callback` (Gmail, one-slash form) and
`kompas://auth/mail-callback` (Outlook), `app.json` `scheme: ["kompas","nl.kompas.app"]`, `appie://login-exit`,
`com.lidlplus.app://callback`; authorize params (`access_type=offline`, `prompt=consent`, PKCE S256, `ResponseType.Code`);
token JSON shape `{accessToken,refreshToken,expiresAt}` stored per mailbox; the 60 s refresh margin; the id-token
`tid` consumer id `9188040d-6c67-4c5b-b112-36a304b66dad`. A test builds each authorize URL from the adapter with a fixed
`state`/verifier and compares to a golden string captured from the old code first (Step 0 of the task).
**Risks:** the Google Android client accepts only that redirect; one changed character fails consent for the owner.
Known local failure: `mail/__tests__/oauth.test.ts` (kept failing/passing exactly as on main; the task adds new tests
beside it, never edits its expectations). **Owner-needed:** a live Gmail/Outlook consent cannot run in CI; Gmail was
verified live on 3-4 Oct, so the check is a manual reconnect on kompas-p8 after merge. **Outlook is owner-blocked for
live**: `config/mail.json` `graph.clientId` is empty (no Entra app registered), so Outlook consent cannot run at all;
verified by fakes (authorize URL golden, scripted tokens through `memory`, recorded Microsoft token JSON through the
`auth-session` adapter's response mapper).

### 3.3 BankAggregator (`src/integrations/bank/`, Enable Banking is the first adapter)

**Audit.** The vendor is spread over the module: wire types `EbAspsp`, `EbAccount`, `EbTransaction`, `EbBalance`,
`EbClient`, `EbError` in `bank/enableBanking.ts:6-41` (76 lines, the only file that should know the host
`api.enablebanking.com`, `:44`), RS256 JWT in `bank/jwt.ts` (104 lines, `mintJwt:99`), `eb.*` keys in
`bank/credentials.ts:8-9` and `bank/connect.ts:20,87,115,118`, the wire mapper `bank/mapTransaction.ts` (`mapEbTransaction:20`,
`source: 'enablebanking'` `:36`), `kindOf(cash_account_type)` `bank/connect.ts:67`, and the 429/401 handling on
`EbError.status` in `bank/syncBank.ts` (imports `EbError, EbBalance, EbClient` `:9`). Outside the module: `EbClient` type
in `hooks/useBankConnect.ts:7` and `services/sync/SyncOrchestrator.ts:4`; `bankClientFromStore` called from
`hooks/useBankConnect.ts:5`, `hooks/useSettingsDemo.ts:14`, `services/sync/appSync.ts:4`; `cachedAspsps` from
`useSettingsDemo.ts:15`; `REDIRECT_URL` from `screens/settings/BankAdd.tsx:7`; `disconnect` (an Enable Banking call)
from `services/reset.ts:5`. Persisted vendor literals: `'enablebanking'` in `data/schema.ts:47` (enum on
`transactions.source`), `:265` (`bank_connections.aggregator` default), `data/repos/bankConnections.ts:59`
(`accounts.provider`), `data/repos/transactions.ts:27`, `bank/mapTransaction.ts:36`. 13 files in `src/` name Enable
Banking outside migrations. The consent redirect `https://mohamedrdwedar.github.io/kompas-bank/callback/` → `kompas://bank/callback`
(`connect.ts:18`, `app/bank/callback.tsx`) is a deployment fact of the Enable Banking app registration.

**Interface** (`bank/types.ts`, neutral; amounts as signed integer cents, dates `yyyy-MM-dd`):
```ts
export interface Bank { name: string; country: string; logo: string | null }
export interface AggregatorAccount { ref: string; iban: string | null; name: string | null; currency: string; kind: AccountKind } // AccountKind from data/repos/bankConnections
export interface BankTransaction {
  reference: string | null; amountCents: number; currency: string; booked: boolean;
  bookingDate: string | null; valueDate: string | null;
  counterpartyName: string | null; counterpartyIban: string | null; remittance: string[]; bankCode: string | null;
}
export interface BankBalance { type: 'closing_booked' | 'other'; cents: number }      // pickBalance's rule moves into the mapper
export interface BankAggregator {
  id: string;                                                      // 'enablebanking' (stored in bank_connections.aggregator)
  credentialSpec: { fields: { id: 'applicationId' | 'privateKeyPem'; label: string; secret: boolean }[] };
  verifyCredentials(c: AggregatorCredentials): Promise<void>;     // today's saveApplication check (mint JWT + GET /application)
  listBanks(country: string): Promise<Bank[]>;
  startConsent(i: { bank: { name: string; country: string }; redirectUrl: string; validUntil: string; state: string }): Promise<{ url: string }>;
  completeConsent(code: string): Promise<{ sessionId: string; accounts: AggregatorAccount[]; validUntil: string }>;
  revoke(sessionId: string): Promise<void>;
  transactions(accountRef: string, dateFrom: string, cursor?: string): Promise<{ items: BankTransaction[]; cursor: string | null }>;
  balances(accountRef: string): Promise<BankBalance[]>;
}
export class BankAuthError extends Error {}          // 401: the session expired → connection 'expired'
export class BankRateLimited extends Error {}        // 429 → 'throttled'
export class BankHttpError extends Error { constructor(public status: number) { super(`bank ${status}`); } }
export class BankNetworkError extends Error {}       // status 0 today
```
**Adapters:** `providers/enablebanking/` (`client.ts` = today's `makeEbClient`, `jwt.ts` moved unchanged, `map.ts` = the
wire→neutral mapping from `mapTransaction.ts`/`kindOf`/`pickBalance`, `index.ts` exports `makeAdapter(deps)` and
`descriptor`), `providers/fake/` (scripted, used by sync tests and the one-adapter test). `descriptor`: `{ id, name:
'Enable Banking', consentDays: 180, throttle: <PSD2 unattended limit already in services/sync/throttle.ts stays there> }`.
**Config** `config/bank.json`: `{ "aggregators": [{ "id": "enablebanking" }], "redirectUrl": "https://mohamedrdwedar.github.io/kompas-bank/callback/", "consentDays": 180, "historyDays": 180 }`
(`REDIRECT_URL`, `CONSENT_DAYS`, `HISTORY_DAYS` today constants in `connect.ts:18-19` and `syncBank.ts:18`).
Registry `bank/registry.ts`: `aggregatorFor(id, deps)`, `defaultAggregator()`, `aggregators()`; the connection row's
`aggregator` column picks the adapter, so a second aggregator coexists with Enable Banking rows.
**Boundary** `bank/__tests__/boundary.test.ts`: only `bank/providers/` names `enablebanking`/`Eb[A-Z]`/`api.enablebanking.com`/`mintJwt`;
no `'enablebanking'` literal outside providers, schema and migrations (the schema column becomes `text` with no enum:
a type change, no migration, like `receipts.source`); `bankClientFromStore` is replaced by `defaultAggregator()` and
no longer exists.
**Migration.** Task A: neutral types + adapter + registry + fake, `EbClient` kept as an internal adapter type; Task B:
`connect.ts` (`startConnect`, `completeConnect`, `disconnect`, `cachedAspsps`), `syncBank.ts` (catches the neutral
errors), `credentials.ts`, `useBankConnect`, `SyncOrchestrator`, `appSync`, `reset`, `BankAdd` (redirect from config),
`schema.ts`, `bankConnections.ts`, `transactions.ts` change to the neutral API; `mapTransaction.ts` shrinks to
"neutral `BankTransaction` + account → insert row" (`parserFor(aspspName)` and the description parsers stay: they
already take a neutral `ParserInput`). `reset.ts`'s ponytail note (no remote revoke) stays as is.
**Byte-identical:** the Enable Banking JWT (`mintJwt`: header, claims, RS256 PKCS#1 v1.5, which is deterministic, so
a fixed key + `now` + app id gives a fixed token; golden test captured from the old code first), request paths and
bodies (`/application`, `/aspsps?country=…&psu_type=personal`, `/auth` body `{access:{valid_until},aspsp,state,redirect_url,psu_type}`,
`/sessions`, `/accounts/<uid>/transactions?date_from=…&continuation_key=…`, `/accounts/<uid>/balances`), logging
(method, path, status; never bodies), the stored values `eb.applicationId`, `eb.key` (large secret), `eb.session.<state>`,
`eb.aspsps` cache, `eb.pendingConnect` (24 h TTL, keyed by state), `accounts.provider = 'enablebanking'`,
`transactions.source = 'enablebanking'`, `dedupeHash`/`externalRef` of mapped rows (so no re-import duplicates), the
redirect URL and `kompas://bank/callback`.
**Risks:** a mapper change that alters `descriptionRaw`/`counterpartyName`/`dedupeHash` duplicates the owner's bank rows:
pinned by running every recorded fixture (`tests/fixtures/enablebanking/*.json`) through old and new mapper in the
task and asserting equal inserted rows (the old output is committed as a golden file in Step 0).
**Owner-blocked:** the live check (STATUS 0b) needs the owner's Enable Banking application id + private key and a real
consent on kompas-p8; consent renewal (~180 days) cannot be observed. Until then everything is verified with the
hand-written fixtures through the adapter, the `fake` aggregator in the sync/connect tests, a contract suite
(`bank/__tests__/contract.ts`, run against `fake` and against the adapter fed fixtures through a stub `fetch`), and the
JWT golden. After the live session, any difference from the docs is fixed inside `providers/enablebanking/` and its
fixtures, with no feature edit: that is the point of doing the conversion first.

### 3.4 One pay-later provider registry (`src/integrations/liabilities/`)

**Audit — "five disagreeing copies" confirmed, and more.** Provider knowledge is held in these independent lists:

| # | Where | What it lists |
|---|---|---|
| 1 | `liabilities/registry.ts:9,24` | `klarna`, `riverty`, `in3` (type + `ALL`) with display names |
| 2 | `normalise/payLater.ts:8` | `klarna`, `riverty`, `in3`, `afterpay`, `billink` + labels (the liability's name) |
| 3 | `integrations/ai/classifyQuestions.ts:140` (and `:55`) | `CREDIT_PROVIDERS`: the 5 above + `credit_card`, `other_credit`, `none` (Jev's provider answer) |
| 4 | `integrations/llm/prompts/mailExtract.ts:14,29` | extraction `payment_method` enum and prompt text: `klarna`, `riverty`, `in3` (+ `ideal`, `card`, `paypal`, `giftcard`, `unknown`) |
| 5 | `integrations/mail/extractQuestions.ts:18,21,35` | `METHOD_OPTIONS`, `DEBT_METHODS`, the question text ("Riverty or AfterPay (riverty)") |
| 6 | `integrations/mail/methodCheck.ts:29` | `EXTRACTION_METHODS` (copy of 4) |
| 7 | `integrations/mail/classify.ts:12` | `BNPL_DOMAIN` regex: `klarna`, `riverty`, `in3`, `afterpay` |
| 8 | `config/mail.json:47-58` | seed senders `*@klarna.com`, `*@riverty.com`, `*@in3.nl` |
| 9 | `integrations/llm/prompts/categorise.v1.ts:5-6,30,95` | prose: "Klarna, Riverty, in3, AfterPay, Billink, ICS" |
| 10 | `integrations/mail/senders.ts:26` | `NAME_OVERRIDES` `in3: 'in3'` |

The disagreements are real: AfterPay and Billink are providers (2, 3, 7, 9) but not extraction methods or registry
sources (1, 4, 5, 6); AfterPay folds into `riverty` as a method (5:35); `credit_card`/`other_credit`/`none` are answer
options, not providers. Other literal uses: `data/repos/liabilities.ts:62` (comment), `hooks/useLiabilityWrites.ts:26`
(`provider: 'klarna'` default for a manual purchase), `screens/PlanLiabilities.tsx:47,50,56`,
`services/recurring/recurringQuestions.ts:37`. (`t('klarna')` at `Today.tsx:312`, `TransactionRow.tsx:76`,
`TransactionDetail.tsx:115`, `LiabilityEdit.tsx:62`, `PurchaseAdd.tsx:45` is an i18n string id, not a provider id; the
boundary regex ignores `t('…')`.) 37 files name a provider, ~100 lines.

**Design.** One descriptor per provider, data first, in `config/paylater.json`; the registry derives every list. No
vendor code exists per provider today (all three use `bnplSource`), so no `providers/` folder is created now (YAGNI);
a provider with its own mail layout later adds `liabilities/providers/<id>.ts` exporting `onMailPurchase`, which the
registry prefers over the shared `applyMailPurchase`.
```ts
export interface PayLaterDescriptor {
  id: string;                         // 'klarna' — persisted as the liability's provider key (lowercase normalised name)
  name: string;                       // 'AfterPay' — brand shown as written
  nameTokens: string[];               // tokens payLaterLabel() looks for in a merchant display name (uppercase compare)
  senderDomains: string[];            // 'klarna.com' → BNPL_DOMAIN and the seed senders
  seedSender: boolean;                // config/mail.json seedSenders today: klarna, riverty, in3 only
  extractionMethod: boolean;          // an enum member of the mail extraction's payment_method (klarna, riverty, in3)
  methodFoldsInto?: string;           // afterpay → 'riverty' for the Inbox method question
  jevProvider: boolean;               // an option of Jev's provider answer (all five)
  paths: ('bank_inference' | 'mail' | 'manual')[];
  promptOrder: number;                // the order the categorise prompt names them in (byte-identical prose)
}
```
Plus non-provider answer options kept as a short `answerExtras` list in the same file (`credit_card`, `other_credit`,
`none`) and `defaultProvider: 'klarna'` (the manual-purchase default, `useLiabilityWrites.ts:26`). The disagreements
are preserved as explicit flags (`extractionMethod`, `seedSender`, `methodFoldsInto`), not silently unified: today's
behaviour is the data, and a later owner decision ("AfterPay is a method too") becomes a one-line config change.
Registry exports `payLaterProviders()`, `payLaterLabel(name, provider?)` (moved from `normalise/payLater.ts`, which
re-exports for one task), `creditProviderIds()`, `bnplSenderDomain: RegExp`, `extractionMethods(): string[]`,
`debtMethods(): ReadonlySet<string>`, `seedSenders()`, `promptNames(): string` ("Klarna, Riverty, in3, AfterPay, Billink"),
`defaultProviderId()`, `liabilitySources` (as today). Zod needs a tuple: `z.enum(extractionMethods() as [string, ...string[]])`
in `mailExtract.ts` (the order is the old literal order, pinned).
**Config** `config/paylater.json` (descriptors in order). Unknown id in config: no adapter to miss, so the load test
checks each entry against the schema instead.
**Boundary** `liabilities/__tests__/boundary.test.ts`: outside `config/`, `src/data/demo/`, `src/test-utils/`,
`__tests__/`, `__fixtures__/`, `src/i18n`, prototype strings: no `'klarna'|'riverty'|'in3'|'afterpay'|'billink'` literal
(regex ignores `t('klarna'`), and no `/klarna|riverty/i` in a regex literal or a template string (the prose in prompts
is generated from `promptNames()`).
**Migration.** Task A builds config + registry + derived lists and a "pins" test asserting each derived list equals the
old literal (copied into the test as expected values: this is the proof of "no behaviour change"). Task B replaces the
ten copies, in dependency order, and keeps every model request byte-identical
(`classifier/providers/__fixtures__/wire-requests.json` and `model/providers/__tests__/fixtures/wire/*.json` contain
the names and must not change).
**Byte-identical:** liability `provider` keys (`klarna`, `riverty`, `in3`, lowercase normalised name for others),
`openstaand` category key, the prompts and enums above (wire fixtures), seed senders. **Risk:** the zod enum order or a
prompt line changes the wire request and breaks the wire fixtures: that test is the guard. **Owner-needed:** none to
convert; unifying the disagreements is an owner decision (listed, not blocking).

### 3.5 (done) Receipt sources

`receipts/` is converted (the pattern, §2). Leftovers handled in this plan: `receipts/storeAuth.ts`' `SecretStore` goes
in 3.1; `receipts/oauth.ts`' helpers go in 3.2; `ImageStore` uses of `receipts/capture.ts` in 3.9.

### 3.6 BackupStore (`src/services/backup/` → `src/integrations/backup/`)

**Audit.** There is already a seam, `BackupPlatform` (`services/backup/platform.ts:10-25`), but it mixes five concerns in
one 13-method interface and one 84-line file: the live database (`serializeDb`, `scrubDb`, `replaceDb` → `data/db`),
the destination folder (`pickFolder`, `listFolder`, `writeFile`, `readFile`, `deleteFile`: `Directory.pickDirectoryAsync()`
`:33`, i.e. Android's folder picker; no literal SAF API is used, `grep StorageAccessFramework` = 0), receipt photos
(`readReceipts`, `writeReceipts` `:49-72`), secrets (`getSecret`, `setSecret` `:78-79`) and app reload
(`reload` `:80`, `expo-updates`). Vendor imports in the file: `expo-file-system`, `expo-secure-store`, `expo-updates`,
`react-native` `DevSettings`. The same `platform` object is used outside the service: `services/history.ts:5,58`
and `services/reset.ts:8,92` call `platform.deleteFile(uri)` to delete receipt photos (not backups: a photo-store job
through a backup object). `platform.web.ts` throws "not available on web" for 9 methods. The format code
(`crypto.ts`: KMP1/KMP2, scrypt, 1 MiB GCM chunks; `archive.ts`: pack/unpack) is pure and already vendor-free; the rules
(`KEEP = 14` `BackupService.ts:13`, name `kompas-backup-yyyyMMdd-HHmm.enc` in Europe/Amsterdam `:14-29`, passphrase
key, `BACKUP_SCRUB` `:103`) are in the service. Direct users: `components/sheets/Passphrase.tsx:12-13`,
`hooks/useBackup.ts:6`, `hooks/useSettingsDemo.ts:35`, `services/import/importCamt.ts:15`, `services/sync/appSync.ts:5`;
`hooks/useBackup.ts:2,36` uses `expo-document-picker` for the restore file, and `useBackup.ts:13` and `useToday.ts:382-383`
branch on `Platform.OS`.

**Design.** The service keeps format and rules and talks to four neutral ports; only the destination is new vocabulary:
```ts
export interface BackupStore {                      // where encrypted backup files live
  pickDestination(): Promise<string | null>;        // an opaque handle (today folder uri) the settings keep; null = cancelled
  list(dest: string): Promise<BackupFile[]>;        // { name, ref, bytes, modifiedAt }
  write(dest: string, name: string, bytes: Uint8Array): Promise<string>;   // returns ref
  read(ref: string): Promise<Uint8Array>;
  delete(ref: string): Promise<void>;
}
export interface DatabaseSnapshot { serialize(): Promise<Uint8Array>; scrub(bytes: Uint8Array, sql: string[]): Promise<Uint8Array>; replace(bytes: Uint8Array): Promise<void> }
export interface PhotoVault { readAll(): Promise<ArchiveFile[]>; writeAll(files: ArchiveFile[]): Promise<void> }   // replaced by ImageStore in 3.9
export class BackupStoreError extends Error { constructor(public kind: 'no-destination' | 'unavailable' | 'not-found' | 'failed') { super(`backup store: ${kind}`); } }
```
Secrets go through `SecretStore` (3.1), reload through the platform `AppReload` shim (3.10). `BackupService` receives
`{ store, db, photos, secrets, reload }` (a `makeBackupService(deps)` plus a default instance built from the
registry), so its node tests need no phone.
**Adapters:** `providers/folder` (today's `Directory`/`File` code, async wrappers; the vendor is `expo-file-system`),
`providers/memory` (tests, one-adapter test), `index.web.ts` = "unavailable" adapter (today's `platform.web.ts`
behaviour, now `BackupStoreError('unavailable')` and `capabilities.backup === false`); `providers/local-photos`
(the `readReceipts/writeReceipts` year-folder code, with a ponytail note: ImageStore, 3.9, replaces it).
**Config** `config/backup.json`: `{ "store": "folder", "keep": 14, "namePattern": "kompas-backup-{yyyyMMdd}-{HHmm}.enc", "timeZone": "Europe/Amsterdam" }`; `KEEP`
and the name pattern are read from it (test: default config yields exactly the old behaviour).
**Boundary** `backup/__tests__/boundary.test.ts`: `expo-file-system`, `expo-updates` and `DevSettings` not imported in
`services|integrations/backup/` outside `providers/`; no `platform.` object left (`BackupPlatform` deleted);
`history.ts` and `reset.ts` do not import anything from backup.
**Migration.** Move `services/backup/*` to `integrations/backup/` (`git mv`, import updates; `services/backup` keeps a
one-line re-export of `BackupService` for the five importers until Task 16 deletes it); split `platform.ts` into the
adapters above; the service uses ports. `history.ts`/`reset.ts` photo deletion moves in 3.9 (they stop importing backup).
**Byte-identical:** the backup file format KMP2 (`'KMP2' | salt(16) | nonce(12) | chunk size u32 | chunks`, scrypt params,
1 MiB chunks) and KMP1 restore; the archive layout (`manifest` + files, `receipts/<year>/<uuid>.jpg` paths); the file
name; `backup.passphrase` key; `backup.*` settings keys (folder, passphrase set, includeImages, last run); `BACKUP_SCRUB`
SQL. Pinned by a golden test: `encrypt(fixedPlain, 'pass', { salt, nonce })` equals a committed byte fixture
generated by the OLD code in Step 0 of the task, plus a committed real-format sample file restored through the new
service. **Risks:** a changed KMP2 byte layout silently makes every existing backup unrestorable: the golden and the
sample-file restore are the guard. A migration to an async `list` changes `listBackups` ordering: kept (test).
**Owner-needed:** none to convert. A restore of an owner's real backup file from a phone is a nice extra check, not
required; the committed sample covers format. Emulator check of pick/write/prune on kompas-p8 by the orchestrator.

### 3.7 Mail polish (`src/integrations/mail/`)

**Audit.** The `MailProvider` interface is already neutral (`mail/types.ts:13-18`: `listHeaders`, `getMessage`,
`profile`; errors `MailAuthError`, `MailRateLimited`, `MailHttpError`; wire work in `gmail.ts`, `graph.ts`) and
`mail/index.ts:8` has a hand-made `providers` record. What is not converted: (1) vendor ids are a union type repeated in
`types.ts:14`, `data/schema.ts:421` (enum), `data/repos/tasks.ts:115`, `useConnectMailbox(provider)` callers
`screens/settings/Mail.tsx:81-97`; (2) per-vendor facts sit in feature code: display names `hooks/useMailSettings.ts:14`
(`{ gmail_api: 'Gmail', graph: 'Outlook' }`), the "open this message in the mailbox" URL `hooks/useTasks.ts:58`
(`https://mail.google.com/mail/?authuser=…#all/<id>`) and the Outlook web URL variants (consumer vs work, tenant
`mail/oauth.ts:44-66`), the consent redirect `redirectFor` `oauth.ts:34-38`, `accessToken` JSON `oauth.ts`; (3) vendor
SDK use in `mail/oauth.ts` (becomes the OAuthProvider, 3.2); (4) the adapters live in `mail/` not `mail/providers/`;
(5) `graphAccountKind` (Microsoft tenant detection) is vendor logic in the shared oauth file; (6) strings `Gmail`/
`Outlook` in `screens/settings/Mail.tsx:34`, `useSettingsDemo.ts:99,461,649` (demo, exempt, and brand names shown as
written).

**Design.** `MailProvider` gains a descriptor and moves under `providers/`:
```ts
export interface MailProviderDescriptor {
  id: string;                      // 'gmail_api' | 'graph' — persisted in mail_accounts.provider
  name: string;                    // 'Gmail', 'Outlook' (brand, as written)
  oauth: OAuthApp;                 // built from config/mail.json[id]
  openMessageUrl(m: { address: string | null; messageId: string; accountKind?: 'consumer' | 'work' | null }): string;
  accountKindOf?(t: { idToken?: string | null; accessToken?: string | null }): 'consumer' | 'work' | null;   // graph only
  configured(): boolean;           // the clientId is non-empty (today mailConfigured)
}
```
`providers/gmail/` and `providers/graph/` hold the moved wire code, descriptor, and `openMessageUrl`; `registry.ts`:
`mailProviders()`, `mailProviderOf(id)`, `descriptors()`, `isMailProviderId(id)`. **Config:** `config/mail.json` keeps
every existing key (client ids, endpoints, scopes, seed senders, byte-identical) and gains
`"providers": [{ "id": "gmail_api" }, { "id": "graph" }]` (order and on/off, `enabled: false` allowed; the owner's
Outlook client id is still empty, so Outlook stays listed and "not configured").
**Boundary** `mail/__tests__/boundary.test.ts`: no `gmail_api|graph` literal and no `mail.google.com|googleapis.com|graph.microsoft.com|login.microsoftonline.com|outlook.(live|office).com`
outside `mail/providers/`, `config/`, demo, tests; `data/schema.ts` column becomes `text('provider').notNull()`.
**Migration.** `index.ts` exports the registry; `useConnectMailbox(provider: string)` and `Mail.tsx` iterate
`descriptors()` for the "Add mailbox" rows (rows keep their order and label); `useMailSettings` and `useTasks` read
`descriptorOf(id).name` / `.openMessageUrl`. The mail sync (`mail/sync.ts`) already calls the interface.
**Byte-identical:** the Gmail and Outlook "open message" URLs (golden strings for each case, including
`authuser=` encoding and consumer vs work Outlook), stored `mail_accounts.provider` values, `mail.token.<id>` and
`mail.accountKind.<id>`, the Gmail query strings and Graph `$filter` strings (the existing gmail/graph tests keep
running unchanged from their new folder), config/mail.json contents (a hash test). **Risks:** moved files break
`jest.mock('@/integrations/mail/gmail')` paths in tests (tsc + the boundary catch them). **Owner-needed:** none;
Outlook live is owner-blocked as in 3.2 (verified with recorded Graph JSON through fakes, as today).

### 3.9 Camera / image store (`src/integrations/images/`, new)

**Audit.** Receipt photo bytes and paths are handled in 8 files with 4 vendors: `expo-file-system`
(`receipts/capture.ts:1,40-42`, `receipts/vision.ts:1,12` `File.base64()`, `hooks/useReceiptWrites.ts:2,44` deletes,
`services/backup/platform.ts` reads/writes the year folders, `services/history.ts:58` and `services/reset.ts:92` delete
through the backup object, `services/import/importCamt.ts:1` reads a picked statement file — that last one is a
`FileReader`, 3.10), `expo-image-manipulator` (`capture.ts:2,32` orientation, resize, JPEG), `expo-image-picker`
(`capture.ts:3,48` gallery), `expo-camera` (`hooks/useScan.ts:3` permission hook and `screens/ScanCamera.tsx:4`
`CameraView`; camera goes to 3.10). `capture.ts` mixes pure rules (`receiptPath` year/uuid naming `:11`,
`receiptImageFiles` `:17`, `targetLongestEdge` 1600/2000 `:21`, `resizeFor` `:26`) with the vendors. `receipts.image_path`
stores `receipts/<year>/<uuid>[-2].jpg` relative paths (`data/schema.ts:104`).

**Design.** Three ports; the pure rules stay in the module's `naming.ts`:
```ts
export interface ImageStore {                           // where receipt photos live
  save(tmpUri: string, path: string): Promise<{ uri: string; path: string }>;   // moves into storage under a relative path
  base64(pathOrUri: string): Promise<string>;           // for the vision call
  delete(pathOrUri: string): Promise<void>;             // missing is fine
  exists(pathOrUri: string): Promise<boolean>;
  readAll(): Promise<{ path: string; bytes: Uint8Array }[]>;      // backups (replaces PhotoVault)
  writeAll(files: { path: string; bytes: Uint8Array }[]): Promise<void>;
}
export interface ImageProcessor { normalise(srcUri: string, o: { resize: { width: number } | { height: number } | null; quality: number }): Promise<{ uri: string; width: number; height: number }> }   // EXIF applied, JPEG
export interface ImageSource { pickFromGallery(): Promise<{ uri: string; width: number; height: number } | null> }
export class ImageStoreError extends Error { constructor(public kind: 'not-found' | 'no-space' | 'failed') { super(`images: ${kind}`); } }
```
**Adapters:** `providers/documents` (ImageStore on `expo-file-system` under `Paths.document`), `providers/manipulator`
(ImageProcessor on `expo-image-manipulator`, same `SaveFormat.JPEG`, quality and resize call as `capture.ts:32-42`),
`providers/gallery` (ImageSource on `expo-image-picker`, `mediaTypes: ['images'], quality: 1`), `providers/memory`
(fake for tests/web). **Config** `config/images.json`: `{ "store": "documents", "processor": "manipulator", "source": "gallery", "longestEdge": { "short": 1600, "long": 2000 }, "quality": 0.85 }` (`capture.ts:36` `compress: 0.85`).
**Boundary** `images/__tests__/boundary.test.ts`: `expo-image-manipulator`, `expo-image-picker` only in
`images/providers/`; `expo-file-system` only in adapters of the modules that own files (`secrets`, `backup`, `images`,
`platform/logs`) — one shared rule in `src/platform/__tests__/boundary.test.ts` (3.10) lists them; no `receipts/` path
literal built outside `images/naming.ts`.
**Migration.** `capture.ts` keeps its exports (`preprocess`, `pickFromGallery`, `receiptImageFiles`, …) but calls the ports;
`vision.ts` and `useReceiptWrites.ts` use `imageStore().base64/delete`; `history.ts` and `reset.ts` use
`imageStore().delete` (and stop importing `services/backup/platform`); backup's `local-photos` adapter becomes
`imageStore().readAll/writeAll`.
**Byte-identical:** photo paths (`receipts/<year>/<uuid>[-2].jpg` and older `receipts/<file>`), JPEG output of
`preprocess` (same lib, same params: asserted by the call args in a spy test, since pixels need a device), the 1600/2000
edge rule, base64 sent to the model (wire fixture unchanged). **Risks:** the year-folder read/write moves between
modules; the existing `platform.test.ts` read/write cases are ported, not dropped. **Owner-needed:** none; camera and
gallery on kompas-p8 are an emulator check by the orchestrator (the AVD has a virtual scene camera).

### 3.10 Platform shims (`src/platform/`, exists with 5 files: `battery`, `notifications`, `share` + `.web` variants)

**Audit.** `Platform.OS` / `Platform.select` appears on 34 lines in 21 files (`grep`). They split into layout
(rendering differences, not external dependencies: `components/AppProviders.tsx:74,146`, `Dialog.tsx:18`, `LogViewer.tsx:11`,
`Sheet.tsx:98`, `sheets/Menu.tsx:116`, `Table.tsx:112`, `lib/a11yFocus.ts:8`, `lib/fonts.ts:33`) and capability checks
that decide whether a feature exists: `hooks/useBackup.ts:13`, `hooks/useScan.ts:13`, `hooks/useToday.ts:382-383`,
`integrations/receipts/providers/jumbo/Host.tsx:10` (adapter, allowed), `screens/settings/Diagnostics.tsx:120`,
`screens/settings/Language.tsx:50`, `screens/settings/WebViewLogin.tsx:36`, `services/background/task.ts:47,55,61`,
`state/session.ts:32,76,90`, `components/DbGate.tsx:81`, plus the already-isolated `platform/battery.ts:9,11`,
`platform/notifications.ts:32`. Direct Expo platform modules in feature code: `expo-clipboard`
(`hooks/useDiagnostics.ts:5`, `screens/settings/Ai.tsx:3`), `expo-document-picker` (`hooks/useBackup.ts:2,36`,
`hooks/useImport.ts:2`), `expo-linking` (`hooks/useBankConnect.ts:2`; `Linking.openURL` also `components/sheets/Task.tsx:52`,
`lib/bankApp.ts:8`), `expo-updates` (`screens/settings/Language.tsx:3`, `services/backup/platform.ts:3`),
`expo-background-task` + `expo-task-manager` (`services/background/task.ts:1-2`), `expo-sharing` (`lib/logStore.ts:2`),
`expo-camera` (`hooks/useScan.ts:3`, `screens/ScanCamera.tsx:4`), `expo-file-system` for logs and statement files
(`lib/logStore.ts:1`, `services/import/importCamt.ts:1`), `expo-intent-launcher` (`platform/battery.ts:2`, already in
`platform/`). 11 files import these from outside `platform/`.

**Design.** `src/platform/` is the one module for OS facilities; each facility is a tiny interface with a native adapter
and a web/fake adapter (Metro `.web.ts` variants are the platform selection, so no `Platform.OS` remains in them):
```ts
// platform/runtime.ts — the only readers of Platform.OS
export const runtime: { os: 'android' | 'ios' | 'web'; isWeb: boolean };
export const capabilities: { backup: boolean; camera: boolean; webViewLogin: boolean; backgroundSync: boolean; batteryExemption: boolean; localNotifications: boolean; share: boolean };
// facilities
export interface Clipboard { setText(text: string): Promise<void>; getText(): Promise<string> }
export interface UrlOpener { open(url: string): Promise<void>; canOpen(url: string): Promise<boolean> }       // Linking
export interface FilePicker { pick(o: { types?: string[] }): Promise<{ uri: string; name: string } | null> }  // DocumentPicker, copyToCache
export interface FileReader { readText(uri: string): Promise<string>; readBytes(uri: string): Promise<Uint8Array> }   // statement files
export interface AppReload { reload(): Promise<void> }                                                       // Updates / DevSettings
export interface FileSharer { share(uri: string, o: { mime: string; title?: string }): Promise<void> }       // logs export
export interface BackgroundTasks { register(): Promise<{ registered: boolean; available: boolean }>; unregister(): Promise<void> }
export interface CameraAccess { usePermission(): { granted: boolean; request(): Promise<boolean> } }         // + a <Camera/> wrapper exposing takePicture()
```
Layout branches are not moved; they get a named allowlist with the reason (`rendering only`). **Adapters:**
`platform/providers/<facility>.ts` + `.web.ts`/fake. Registry-by-config does not apply here (the choice is the
platform), so `config/platform.json` is only `{ "capabilities": { "backgroundSync": true } }` overrides (kill switches).
**Boundary** `platform/__tests__/boundary.test.ts`: the Expo modules listed (`expo-clipboard`, `expo-document-picker`,
`expo-linking`, `expo-updates`, `expo-background-task`, `expo-task-manager`, `expo-sharing`, `expo-camera`,
`expo-intent-launcher`, `expo-notifications`, `expo-battery` if any) are imported only under `src/platform/providers/`
(`expo-file-system` also in the adapters of `secrets`, `backup`, `images`); `Platform.OS|Platform.select` from
`react-native` only in `src/platform/` and in the named layout allowlist.
**Migration.** Task A adds the interfaces and adapters (new files, no caller change); Task B swaps each caller and
shrinks the allowlist to the layout files. `lib/bankApp.ts` and `Task.tsx` use `UrlOpener`. The WebView login stays a
`react-native-webview` component (a UI component, like the screens), but the `useRealWebView` choice reads
`capabilities.webViewLogin`.
**Byte-identical:** Language switch RTL reload (`Language.tsx:50` logic unchanged, behind `AppReload` and
`runtime`), clipboard content, share sheet mime types, background-task name and interval, web demo behaviour
(`demoKnown: runtime.isWeb`). **Risks:** capability flags default wrong on web and hide a demo screen: the web
visual gate (Playwright, 62 screens) is the guard, with no new failure beyond main's known baseline.
**Owner-needed:** none. Emulator pass on kompas-p8 for share, clipboard, background task registration, camera.

### 3.11 Notifications copy (`src/platform/notifications*.ts`, `src/services/notifications/`)

**Audit.** The adapter interface is neutral (`platform/notificationsTypes.ts:5-13`, `NotificationsAdapter`) and the real
adapter is the only importer of `expo-notifications` (`platform/notifications.ts:1`) — good. Two leaks the other way:
the adapter reads feature state and copy: it imports `@/i18n`, `@/services/alerts/copy` and `useSession`
(`notifications.ts:3-5`), builds title/body with `alertCopy(p.kind, p.payload, lang)` inside `schedule` (`:44-45`), and
names channels with `t('kompas'|'kompas-attention'|'kompas-urgent', lang)` in `ensureChannels` (`:32-36`) — so a copy
change or a new language is an adapter edit, and the adapter cannot be tested without the store and the dictionaries.
`Scheduler.ts:11` loads the adapter by `require('@/platform/notifications')`.

**Design.** Copy is a neutral input, built by the scheduler:
```ts
export interface PlannedMessage { alertId: number; title: string; body: string; fireAt: Date; channel: 'kompas-info' | 'kompas-warn' | 'kompas-critical'; route: string | null; kind: string }
export interface ChannelSpec { id: 'kompas-info' | 'kompas-warn' | 'kompas-critical'; name: string; importance: 'default' | 'high' | 'max'; bypassDnd?: boolean }
// NotificationsAdapter: schedule(m: PlannedMessage), ensureChannels(specs: ChannelSpec[]) — no i18n, no session, no copy
```
`services/notifications/Scheduler.ts` (feature code) resolves `alertCopy` and the three channel names once per
schedule/ensure call with the current language and passes strings in. `plan.ts`' `Planned` stays the plan (no text);
`PlannedMessage` is `Planned & { title, body }`. Channel ids, importance and the `data` payload
(`{ app: 'kompas', alertId, route, kind }`) are unchanged. **Adapters:** `platform/providers/notifications.ts` (expo),
`notifications.web.ts` (today's no-op), `memory` (records calls; replaces the hand-written fakes in
`services/notifications/__tests__`). **Config:** none new (channels' ids/importances become a typed constant in the
module, `platform/notificationChannels.ts`; the names stay i18n ids). **Boundary:** `platform/providers/notifications*`
imports nothing from `@/i18n`, `@/services/*`, `@/state/*` (test greps the file imports) and `expo-notifications` only
there.
**Byte-identical:** Android channel ids (`kompas-info`, `kompas-warn`, `kompas-critical`: a channel's id and importance
cannot be edited on a device after creation, so changing either strands the owner on the old settings), notification
`data`, trigger type DATE with `channelId`, titles and bodies for every `AlertKind` in en/nl/ar (existing
`alerts/copy` tests plus a new table test through the fake adapter), the cap of 56 pending (`plan.ts:9`).
**Risks:** a channel re-created with a different name appears twice in Android settings: names go through
`setNotificationChannelAsync` with the same ids as today, test asserts the call args. **Owner-needed:** none; emulator
check that a scheduled alert still fires with the right title/body.

### 3.12 Statement importers + bank directory + bank app launcher (`src/integrations/import/`, `src/integrations/banks/`)

**Audit.** The importer side is already half a registry: `IStatementImporter` (`import/index.ts:7`,
`id: 'camt053' | 'mt940' | 'csv'`, `sniff`, `parse`) and `statementImporters` (`:9-14`), with `importerFor` (`:16`) used
by `services/import/importCamt.ts:9`. Remaining: (1) the `id` union is hard-coded; (2) the CAMT parser lives in a
different module (`integrations/camt/parser.ts`) and its neutral types and keys (`ParsedStatement`, `ParsedEntry`,
`statementKeys`, `dedupeHash`) are imported by `data/repos/import.ts:2`, `bank/mapTransaction.ts:3`,
`services/import/importCamt.ts:8` as if CAMT were the only format; (3) `importCamt.ts:10` imports `decodeStatement`
straight from `import/csv.ts`; (4) bank knowledge is scattered over five places that list overlapping banks:
`import/banks.ts:4-16` (`ImportBankId` union and `IMPORT_BANKS` steps for 8 banks), `:19-22` (`BY_CODE` IBAN bank codes,
12+ banks), `bank/parsers/abnamro.ts` (description parser, matched by aspsp name `bank/parsers/index.ts:8`),
`import/mt940.ts:26` (`abnIban`, ABN's account-number-to-IBAN rule), `bank/connect.ts:113` ("ABN AMRO first" in the
picker), `lib/bankApp.ts:5-6` (the ABN AMRO app scheme `abnamro://` and Play Store link; DECISIONS #11, used by
`screens/Today.tsx:101` through `hooks/useToday.ts:46,185` "openBankApp") and `hooks/useSettingsDemo.ts:176,244,339`
(demo, exempt). `screens/settings/ImportBank.tsx:19` reads `IMPORT_BANKS`. The launcher's `Linking.openURL` default
(`bankApp.ts:8`) is a platform dependency (3.10 `UrlOpener`).

**Design.** (a) Importers: `IStatementImporter.id: string`, adapters moved to `import/providers/{camt053,mt940,csv}/`
(`git mv` from `integrations/camt/` and `import/{mt940,csv}.ts`), each exporting `importer` (`id`, `sniff`, `parse`,
`descriptor { id, name, extensions, priority }`); `import/registry.ts` is the only importer of them and exposes
`importers()`, `importerFor(content, forced?)`, `importerOf(id)`; `import/types.ts` holds the neutral
`ParsedStatement`, `ParsedEntry`, `statementKeys`, `dedupeHash` (moved from `camt/parser.ts`; names unchanged, camt
re-export removed at the end) and `ImportError` (`CamtError` becomes a subclass kept for `instanceof` in
`importCamt.ts:8`); `decodeStatement` goes behind `importer`-neutral `import/decode.ts`. Config
`config/import.json`: `{ "importers": [{ "id": "camt053" }, { "id": "mt940" }, { "id": "csv" }] }` (order = sniff order,
today's). (b) Bank directory: one `config/banks.json` with, per bank, `{ id, name, ibanCode, importSteps[], app?: { scheme, storeUrl }, aspspMatch? , pinFirst? }`
and `banks/registry.ts`: `banks()`, `bankOfIban(iban)` (replaces `BY_CODE`), `importStepsOf(id)` (replaces `IMPORT_BANKS`;
the English step strings stay English source text, translated through the existing dictionaries as today),
`appOf(id)`, `isBankId`. `ImportBankId` becomes `string`. The description parsers stay adapters keyed by `aspspMatch`
(`bank/parsers` keeps its registry; `abnamro.ts` is the "vendor" adapter). (c) Bank app launcher:
`banks/launcher.ts` `openBankApp(bankId, { opener })` with `UrlOpener` (3.10); only ABN AMRO has `app` data today
(`abnamro://`, `https://play.google.com/store/apps/details?id=com.abnamro.nl.mobile.payments`); the Today banner
keeps opening ABN AMRO through `openBankApp(primaryBankId())` where `primaryBankId` is the `pinFirst` bank in config.
Other banks' schemes are not invented (owner-needed, below).
**Boundary** `import/__tests__/boundary.test.ts`: nothing outside `import/providers/` and the registry imports
`camt`/`mt940`/`csv` parsers; no `camt053|mt940` id literal outside the module and config; `banks/__tests__/boundary.test.ts`:
no bank-name or IBAN-code literal (`ABNA`, `INGB`, `RABO`, `BUNQ`, `abnamro://`, `play.google.com/store`) outside
`config/banks.json`, `banks/providers`, demo and tests.
**Byte-identical:** parsing results of every statement fixture (CAMT.053 namespaces, MT940, the six CSV layouts: the
existing parser tests move with the files and pass unchanged; plus a table test running every file in
`tests/fixtures/` through old output captured in Step 0), `dedupeHash` and `statementKeys` (a changed hash would
re-import every row), the IBAN → bank mapping for all 12+ codes, the download-step texts, the ABN app/Play Store URLs.
**Risks:** `statementKeys`/`dedupeHash` move; a changed import path is harmless, a changed algorithm duplicates rows:
golden hash test. **Owner-needed:** to add launch data for ING, Rabobank, bunq (their app URL schemes and Play Store
ids) is a content decision for the owner; not required for the conversion (config entries are one line each when
given).

## 4. Order and delivery

Order (merge order = task order in the plan, STATUS order kept): 1 SecretStore → 2 OAuthProvider → 3-4 BankAggregator →
5-6 pay-later → 7 BackupStore → 8 mail polish → 9-10 ImageStore → 11-12 platform shims → 13 notifications → 14-15
importers and bank directory → 16 close-out. Dependencies that are real: OAuth, bank, backup and mail use SecretStore
(1); mail polish uses OAuth (2); bank Task B before importers' bank directory (they share `mapTransaction`/`camt`
imports); ImageStore B and backup before the photo hand-off; platform B touches hooks the earlier tasks also touch, so it
runs after them. Everything else is parallel (the plan's table). One branch `adapter-conversions` cut from
`receipt-adapters` (or `main` once it is merged), one PR (owner autopilot merges each plan PR); Opus 5.5 plans and
reviews, Sonnet 5.5 implementers in worktrees, cherry-picked in merge order, each task gated alone.

## 5. Risks (cross-cutting)

- Persisted strings and file formats (§7) are the whole danger: every one has a golden/pin test written FIRST from the
  old code (Step 0 of its task), so the new code is compared with a recording, not with the author's memory.
- File moves break `jest.mock` paths and imports: `tsc --noEmit` plus the boundary tests catch every one; moves use `git mv`.
- Wire fixtures of the model layer contain provider names (pay-later task): those tests must stay untouched.
- Tests that mock `expo-secure-store` directly (4 files) keep working because the keystore adapter still calls it.
- Metro `.web.ts` adapters can drift from the native ones: each facility has a shared contract test run on the fake and
  the native adapter with the Expo module mocked.
- Boundary regexes can false-positive on i18n ids (`t('klarna')`) and on `config/`: each module's test names its
  exemptions, in the receipts test's style.

## 6. Owner-blocked items and how they are verified meanwhile

| Item | Why blocked | Verified now by |
|---|---|---|
| Enable Banking live (STATUS 0b) | needs the owner's application id + private key and a consent in the owner's bank on kompas-p8 | hand-written fixtures through the adapter, `fake` aggregator in connect/sync tests, contract suite, JWT golden, rows golden |
| Consent renewal after ~180 days | cannot be observed in time | unit tests with `now` 179/181 days on the connection status derivation (`bankConnections` repo) |
| Outlook / Microsoft Graph live | `config/mail.json` `graph.clientId` is empty (no Entra registration) | authorize-URL golden, `memory` OAuth provider, recorded Graph JSON through the Graph adapter |
| Gmail consent after the OAuth change | a real Google consent needs the owner's account | golden authorize URL (same client id, redirect, scopes, params); manual reconnect on kompas-p8 after merge (Gmail worked live 3-4 Oct) |
| Existing sessions survive the SecretStore change | the owner's real keystore contents | key-string table test, "legacy value reads" test, emulator check on the owner's installed build |
| Other banks' app launch data (ING, Rabobank, bunq) | content decision | ABN AMRO only, as today; config entry per bank when given |
| AfterPay / Billink as extraction methods | product decision | flags preserve today's behaviour; one-line config change later |
| Owner's real backup file | on the owner's phone | a committed sample generated by the old code; restore test |

## 7. What must stay byte-identical, and the pin

| Invariant | Value | Pinned by |
|---|---|---|
| Secret keys | `llm.key.<provider>`, `eb.applicationId`, `eb.key` (+ `secrets/eb.key.enc`), `eb.session.<state>`, `mail.token.<id>`, `<store>.refreshToken`, `<store>.accessToken`, `jumbo.signedIn`, `backup.passphrase`, `secrets.aesKey` | `secrets/__tests__/keys.test.ts` table |
| Secret values | mail token JSON `{accessToken,refreshToken,expiresAt}`, store access JSON `{access,expiresAt}`, large-secret file JSON `{iv,tag,content}` | legacy-value read tests |
| Backup format | KMP2 `'KMP2'\|salt(16)\|nonce(12)\|chunk u32\|chunks`, KMP1 restores; file name `kompas-backup-yyyyMMdd-HHmm.enc`; `receipts/<year>/<uuid>.jpg` | golden bytes + sample-file restore |
| OAuth redirects | `nl.kompas.app:/auth/mail-callback`, `kompas://auth/mail-callback`, `appie://login-exit`, `com.lidlplus.app://callback`, `app.json` schemes | golden authorize URLs, config hash |
| Enable Banking | JWT bytes for fixed inputs, paths/bodies, `https://mohamedrdwedar.github.io/kompas-bank/callback/`, `kompas://bank/callback`, `accounts.provider`/`transactions.source = 'enablebanking'`, `dedupeHash` | JWT golden, request-recording test, rows golden |
| Pay-later | liability provider keys, prompt prose and zod enums (model wire fixtures), seed senders | pins test + existing wire fixtures |
| Mail | `mail_accounts.provider` values, open-message URLs, `config/mail.json` content | URL goldens, hash test |
| Images | `receipts.image_path` shapes, JPEG params, base64 to the model | spy test, wire fixture |
| Notifications | channel ids/importances, `data` payload, copy per kind × language | table test through memory adapter |
| Statements | parse results for all fixtures, `statementKeys`, `dedupeHash`, IBAN → bank map | golden outputs captured pre-move |
