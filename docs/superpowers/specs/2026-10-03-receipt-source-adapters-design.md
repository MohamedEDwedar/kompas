# Receipt-source adapters — design

Date: 2026-10-03 · STATUS "Adapter conversions", the receipt-source step ("receipt-source de-hard-coding: lidl/ah/jumbo
ids in UI/i18n/schema"). Approved in conversation (goal, approach, two design sections, all "yes"). Runs after the
shops & receipts repair (`2026-10-03-shops-receipts-repair-design.md`) and builds on its fixtures and tests.

## 1. Goal and success criteria

AGENTS.md §6 (owner rule, 28 Sep): every external dependency sits behind a provider-neutral interface; one adapter per
vendor; feature code talks to the interface only; adding a vendor is one adapter file plus config; a boundary test
enforces it. The receipt sources do not meet this yet: the store ids `lidl`, `ah`, `jumbo` are hard-coded in about 13
places outside the stores' own folders.

Done means:
1. Every receipt source (Lidl Plus, Albert Heijn, Jumbo, photo, mail) is an adapter under
   `src/integrations/receipts/providers/<id>/` with a descriptor; a registry and `config/receipts.json` decide which
   are on and in what order.
2. No file outside `providers/` imports an adapter, names a store host, or compares against a store id literal — a
   boundary test fails when one does (demo data, fixtures and the adapters' own tests excepted).
3. Settings → Receipts, the login screen, diagnostics, the product-chain lookup and the sync list stores from the
   registry. A fourth store added in a test (adapter + config entry only) shows in Settings → Receipts and syncs,
   with no screen or repo edit.
4. Nothing changes for the owner: the same rows, copy and behaviour; the visual gate shows no difference except the
   WebView login placeholder's store name now following the store.

Out of scope: the other adapter conversions in STATUS (SecretStore, OAuthProvider, BankAggregator, pay-later
registry, BackupStore, …), adding a real new store, the mail pipeline's own internals.

## 2. Where the store ids are hard-coded today (3 Oct)

| File | What it does with the ids |
|---|---|
| `src/data/schema.ts:98` | `receipts.source` enum `['photo','lidl','ah','jumbo']` (type only; SQLite has no constraint) |
| `src/data/repos/receipts.ts:82,94` | `countReceiptsSince` / `NewReceipt.source` unions |
| `src/data/repos/import.ts:41` | `recordSyncRun` source union `'camt' \| 'bank' \| 'lidl' \| 'ah' \| 'jumbo' \| 'mail'` |
| `src/data/repos/syncRuns.ts:8` | comment + source strings |
| `src/data/repos/products.ts:65-71` | `CHAINS` regexes, `chainOf`, `LABELS` (chain names) |
| `src/hooks/useDiagnostics.ts:38-40` | job label per store id |
| `src/hooks/useSettingsData.ts:40,84` | `storeState(db, 'lidl' \| 'ah' \| 'jumbo')`, a fixed `receiptSources: { lidl, ah, jumbo, mail }` |
| `src/hooks/useSettingsDemo.ts:118,394-411` | hub badge reads `lidl`/`ah`; `realReceiptSourcesModel` builds three hand-written store rows |
| `src/screens/settings/Receipts.tsx` | `'lidl' \| 'ah' \| 'jumbo'` unions in login / logout / actions |
| `src/integrations/receipts/storeBrands.ts` | `STORE_BRANDS`, `STORE_LOGIN_URL` (Jumbo only) |
| `src/integrations/receipts/registry.ts` | imports each source module directly |
| `src/integrations/receipts/source.ts` | `ReceiptSource.id` union |
| `src/data/demo/*`, `src/test-utils/storeFixture.ts` | demo / test data (exempt: data, not logic) |

## 3. Design

### 3.1 The module

- `src/integrations/receipts/` owns the interface and the shared rules: `source.ts` (the `ReceiptSource` interface,
  `SourcedReceipt`, `NotLoggedIn`, `StoreAuthError`, `StoreHttpError`, `StoreLoginError`, `LoginFailure`), the token
  keeper (`storeAuth.ts`), OAuth helpers (`oauth.ts`), the sanity check (`sanity.ts`), classification and the sync
  rules (6 h throttle, 3-day overlap, three failures → alert, in `src/services/sync/syncReceipts.ts`).
- One adapter per source under `providers/`: `providers/lidl/`, `providers/ah/`, `providers/jumbo/` (the current
  `lidl/`, `ah/`, `jumbo/` folders moved), `providers/photo/` (from `photo.ts`), `providers/mail/` (from `mail.ts`).
  Only an adapter knows its hosts, headers, wire fields and receipt format.
- Each adapter's `index.ts` exports `source` (the `ReceiptSource`) and `descriptor`:
  ```ts
  export interface SourceDescriptor {
    id: string;                    // 'lidl' — stored in receipts.source, receipt_sources.source_id, sync_runs.job
    name: string;                  // brand name, shown as written in every language ('Lidl Plus')
    kind: 'store' | 'photo' | 'mail';
    auth: SourceAuth;              // 'webview_oauth' | 'credentials' | 'token_paste' | 'email_api' | 'none'
    brand?: { color: string; fg: string };   // the login placeholder's chrome (third-party colours)
    loginUrl?: string;             // the placeholder WebView's page in demo/web
    onlineOnly?: boolean;          // Jumbo: "online orders only" when signed out
    chain?: { pattern: RegExp; label: string };   // a photographed receipt's merchant → this chain ('Lidl')
    merchantAliases: string[];
  }
  ```
- `registry.ts` imports the five adapters (the only file that does) and exposes:
  `receiptSources(): ReceiptSource[]` (enabled, in config order), `descriptors(): SourceDescriptor[]` (same order),
  `descriptorOf(id): SourceDescriptor | undefined`, `sourceById(id)`, `isSourceId(id): boolean`.
- `config/receipts.json`:
  ```json
  { "sources": [ { "id": "photo" }, { "id": "lidl" }, { "id": "ah" }, { "id": "jumbo" }, { "id": "mail" } ] }
  ```
  An entry may carry `"enabled": false`. A config id with no adapter fails a test; an adapter missing from config is
  off.
- Boundary test `src/integrations/receipts/__tests__/boundary.test.ts`, in the style of
  `src/integrations/model/__tests__/boundary.test.ts`: walks `src/` and `app/`; fails when a file outside
  `src/integrations/receipts/providers/` (a) imports from `…/receipts/providers/`, other than `registry.ts`; (b)
  contains a store host (`lidl.com`, `lidlplus.com`, `ah.nl`, `jumbo.com`); (c) contains a store id compared or
  switched on as a literal (`=== 'lidl'`, `case 'ah':`, `'lidl' |`, `id: 'jumbo'` and the like). Exempt: `src/data/demo/`,
  `src/test-utils/`, `tests/fixtures/`, `__tests__/` folders inside `providers/`, and `config/`.

### 3.2 Feature code reads the registry

- **Types:** `ReceiptSource.id`, `NewReceipt.source`, `countReceiptsSince(source)`, `recordSyncRun({ source })` take
  `string`; writes check `isSourceId(id)` (sync runs also accept `camt`, `bank`, `bank:<iban>`, `mail`, `sync`).
  `receipts.source` in `schema.ts` becomes `text('source').notNull()` — no migration (drizzle's text enum is a type,
  not a constraint).
- **Settings data:** `useSettingsData.ts` builds `receiptSources: Record<string, StoreSourceState | null>` over
  `descriptors().filter(d => d.kind === 'store')` plus `mail`; `useSettingsDemo.ts` `realReceiptSourcesModel` emits
  one row per store descriptor in config order, then photo, then mail; the signed-out sub reads `onlineOnly` →
  `online-orders-only`, else `not-signed-in`; the Settings hub badge counts signed-in stores over the registry.
- **Receipts screen:** `Receipts.tsx` drops the unions; `login(id)` passes `openWebView` or `askCredentials` by
  `descriptor.auth`; the demo routing to the placeholder page uses `/settings/receipts/login/<id>` for any store.
- **Login screen:** `storeBrands.ts` is deleted; `WebViewLogin` reads `descriptorOf(source)` for `name`, `brand` and
  `loginUrl`. The placeholder line "Sign in at Jumbo; you'll return here automatically." becomes "Sign in at {store};
  you'll return here automatically." — prototype first, a RULES / AR_RULES pair.
- **Diagnostics:** `jobLabel` returns `descriptorOf(job)?.name` for receipt sources (bank, import, mail as today).
- **Products:** `CHAINS`, `chainOf`, `LABELS` in `products.ts` are built from `descriptors()` with a `chain`.
- **Sync:** `syncReceipts` iterates `receiptSources()` (already skips `auth: 'none' | 'email_api'`); the Task 6 repair
  of the shops plan reads its source list from the registry by kind and a descriptor flag, not an id list.
- **Strings:** brand names are never i18n entries; they are data shown as written.

### 3.3 Testing

- Boundary test (fails today on the files in §2; passes after).
- Registry test: config order is kept; `"enabled": false` hides a store from `receiptSources()`, Settings → Receipts
  and the sync; a config id without an adapter fails.
- "One adapter plus config" test: a fake fourth adapter (`providers/teststore/`, created inside the test with
  `jest.doMock` of the registry's adapter list and the config) appears as a Settings → Receipts row with its name and
  sign-in action, and `syncReceipts` syncs it — no screen or repo file touched.
- The existing Lidl / AH / Jumbo / photo / mail tests move with their adapters and keep passing unchanged in content.
- Full suite, perf suite and the visual gate: no change except the login placeholder copy.

## 4. Delivery

One plan, branch `receipt-adapters` cut from `shops-repair` once that is merged or reviewed, one PR. Opus 5.5 plans
and reviews; Sonnet 5.5 subagents move code and update callers, in parallel where files do not overlap (owner rule).

## 5. Risks

- File moves break imports across tests and screens: the boundary test plus `tsc` catch every one.
- Store ids are persisted (`receipts.source`, `receipt_sources.source_id`, `sync_runs.job`): ids never change; only
  where they are written down in code changes.
