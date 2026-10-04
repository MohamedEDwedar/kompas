# Shops & receipts repair Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Make store receipts exact (no repeated or missing lines), make Lidl / Albert Heijn / Jumbo connect, show every
item in the app language, and make the Shops list and shop pages show true totals over any period — plus the six
Performance B review follow-ups.

**Architecture:** Fixes at each root cause, in the spec's part order. Store sources keep their raw response
(`receipts.raw_source`) so the real Lidl/AH/Jumbo shapes become fixtures; two one-time, idempotent sync steps repair
data already stored (re-fetched receipts, re-keyed card rows); screen changes go prototype → spec → code; item
translations come from one small model request per 50 products, saved on the product.

**Tech Stack:** Expo SDK 57 / React Native, expo-router, drizzle-orm + SQLite (better-sqlite3 in Jest, expo-sqlite
3.49 on device), React Query, zod, react-native-webview 13.16.1, Jest + @testing-library/react-native, Playwright
visual gate.

**Spec:** `docs/superpowers/specs/2026-10-03-shops-receipts-repair-design.md`

## Global Constraints

- Follow `AGENTS.md` for every UI task: prototype first (`prototype/parts/*.html`), then `python prototype/build.py`,
  then `node tools/design-sync/extract.mjs && node tools/design-sync/gen-theme.mjs && node tools/design-sync/gen-strings.mjs`,
  then code. Never edit `theme/`, `i18n/` or `design/` by hand.
- New text is English in the prototype; Dutch above the `/* NL anchor … */` line and Arabic above the `/* AR anchor … */`
  line in `prototype/parts/10-extra-i18n.html`; composed sentences as RULES / AR_RULES pairs at the same index.
- Every screen or sheet change: an entry in `tools/design-sync/tests/routes.json` if new, `node tools/design-sync/check-drift.mjs`
  → `no drift`, and re-capture with `node tools/design-sync/capture-run.mjs`, keeping only the changed screens' PNGs.
- AGENTS §7 budgets: screen query ≤ 10 ms and ≤ 15 statements, Winkels store screens ≤ 50 ms and ≤ 30 statements,
  sync steady state ≤ 20 ms; no statement scans transactions, receipts, receipt_items or alerts without an index
  (except `PLAN_ALLOWLIST` entries with a reason). `npx jest src/hooks/__tests__/hooks.perf.test.ts -i` must pass.
- Data shown as written goes through `trStored` / `trName`, never `tr()`. Amounts and dates through `src/lib/money.ts` /
  `src/lib/dates.ts` with the language.
- Never log a password, token, cookie or full card number. Store responses saved as fixtures have card digits,
  loyalty numbers, addresses and member ids replaced by `X`.
- Jest caches `.sql` migrations: after adding a migration run `npx jest --clearCache` once.
- The visual gate: `npm run visual:static` (serves `dist/` on :8090), then
  `KOMPAS_APP_URL=http://localhost:8090 npx playwright test -c tools/design-sync/playwright.config.ts`. Main already fails
  33 screens; a task may not add a failure outside the screens it changed.
- Model roles (owner rule): Opus 5.5 orchestrates, reviews every task and does Tasks 4, 5, 6, 7 itself; Sonnet 5.5
  subagents take the other tasks; nothing counts until Opus has checked it.
- `src/services/stores/*` reads stay raw SQL through `db.values` (Performance B); id lists go as one JSON parameter
  (`json_each`).
- Known local failure to ignore: `src/integrations/mail/__tests__/oauth.test.ts` (owner's `config/mail.json`).

## Review Focus

1. A Lidl receipt with two genuinely identical printed lines (two packs of the same item scanned apart) must keep two
   items after the line-grouping fix — pinned in Task 5.
2. The receipt repair runs while the owner is logged out of Lidl, or is interrupted halfway: it must resume later
   without replacing a receipt twice or losing one — pinned in Task 6.
3. A card row the owner filed by hand ("BEA, Google Pay Lidl …", category set manually) is re-keyed to `name:LIDL`
   but keeps the owner's category, and a manual store merge on the old key follows it — pinned in Task 7.
4. A shop whose only purchase is a refund, or whose all-time total is 0, must not show "€0.00" as if it were spending —
   pinned in Task 8.
5. With no AI configured, the receipt screen still shows every item with a readable name (word list, then the print),
   and no request is sent — pinned in Task 11.

---

## File structure

| File | Responsibility | Task |
|---|---|---|
| `src/data/schema.ts`, `src/data/migrations/0024_*.sql` (+ snapshot, journal, `migrations.js`) | `receipts.raw_source`, `products.name_en`, `products.name_ar`; drop `transactions_merchant_key_idx` | 1 |
| `src/integrations/receipts/source.ts` | `SourcedReceipt` (normalised + `raw`) | 1 |
| `src/integrations/receipts/{lidl,ah,jumbo}/index.ts` | return `raw` with each receipt | 1 |
| `src/services/sync/syncReceipts.ts` | store `raw_source`; sanity check → `needs_review` | 1, 5 |
| `src/screens/settings/WebViewLogin.tsx` | `originWhitelist` so app-scheme redirects reach the handler | 2 |
| `src/integrations/receipts/storeAuth.ts` | `StoreLoginError` with a cause | 3 |
| `src/integrations/receipts/jumbo/client.ts`, `ah/client.ts`, `lidl/client.ts` | throw `StoreLoginError`; Jumbo per the live reply | 3, 4 |
| `src/screens/settings/Receipts.tsx` | one message per login failure cause | 3 |
| `tests/fixtures/stores/{lidl,ah,jumbo}/*-real.json` | real receipts (scrubbed) | 4 |
| `src/integrations/receipts/lidl/normalise.ts` | one item per printed line | 5 |
| `src/integrations/receipts/sanity.ts` | `linesMatchTotal` | 5 |
| `src/data/repos/receipts.ts` | `replaceReceiptItems`; item product names in `getReceipt` | 6, 11 |
| `src/services/sync/steps/repairStoreReceipts.ts` | one-time re-fetch of stored store receipts | 6 |
| `src/services/sync/steps/rekeyCardRows.ts` | one-time re-key of old card-line keys | 7 |
| `src/services/sync/SyncOrchestrator.ts`, `appSync.ts` | `repairs` step | 6, 7 |
| `src/services/stores/purchases.ts`, `queries.ts`, `src/hooks/useStores.ts`, `src/components/StoreRow.tsx` | all-time totals on the list | 8 |
| `src/services/stores/queries.ts` (`storeDetail`), `src/hooks/useStoreDetail.ts`, `src/screens/StoreDetail.tsx` | period filter | 9 |
| `src/services/receipts/groupItems.ts`, `src/screens/ReceiptDetail.tsx` | every item, identical lines merged | 10 |
| `src/integrations/llm/prompts/productNames.ts`, `src/integrations/receipts/productNames.ts`, `src/i18n/itemName.ts` | translations + display rule | 11 |
| `src/integrations/receipts/classify.ts` | batched product/subcategory reads | 12 |
| `src/lib/fonts.android.ts`, `tools/bundle-check.mjs`, `src/services/stores/manual.ts`, `src/services/backup/__tests__/crypto.test.ts`, `src/services/stores/purchases.ts` | Performance B follow-ups | 13 |
| `docs/STATUS.md` | status | 14 |

---

### Task 1: Raw store responses kept; migration

**Files:**
- Modify: `src/data/schema.ts` (receipts ~line 96-118, products ~line 595, transactions indexes line 61)
- Create: `src/data/migrations/0024_<generated>.sql` via `npm run db:generate` (+ `meta/0024_snapshot.json`, `meta/_journal.json`, `migrations.js`)
- Modify: `src/integrations/receipts/source.ts`, `src/integrations/receipts/lidl/index.ts`, `src/integrations/receipts/ah/index.ts`, `src/integrations/receipts/jumbo/index.ts`, `src/services/sync/syncReceipts.ts`, `src/data/repos/receipts.ts` (`NewReceipt`)
- Test: `src/services/sync/__tests__/syncReceipts.test.ts`

**Interfaces:**
- Produces: `export type SourcedReceipt = NormalisedReceipt & { raw?: string }` (source.ts); `ReceiptSource.getReceipt(externalId): Promise<SourcedReceipt>`; columns `receipts.rawSource`, `products.nameEn`, `products.nameAr`.

- [ ] **Step 1: Write the failing test** — append to `src/services/sync/__tests__/syncReceipts.test.ts` (reuse the file's existing fake-source helper; if it has none, build the source inline as below):

```ts
// Shops repair Task 1: the store's own response is kept beside the parsed receipt, so a parsing problem can be read
// from the database.
test('a store receipt keeps the raw response it was parsed from', async () => {
  const { db } = makeTestDb();
  const src = {
    id: 'lidl', displayName: 'Lidl Plus', auth: 'webview_oauth', merchantAliases: ['lidl'],
    login: jest.fn(), logout: jest.fn(), health: async () => ({ loggedIn: true, lastSyncAt: null, lastError: null, consecutiveFailures: 0 }),
    listReceipts: async () => [{ externalId: 't1', purchasedAt: '2026-10-01', totalCents: 199 }],
    getReceipt: async () => ({ merchant: 'Lidl', store: 'Veghel', purchased_at: '2026-10-01', currency: 'EUR', total_cents: 199, confidence: 1,
      items: [{ name: 'Melk', qty: 1, unit: null, unit_price_cents: null, line_total_cents: 199, discount_cents: 0 }], raw: '<span>raw</span>' }),
  } as unknown as ReceiptSource;
  await syncOneSource(db, src, new Date('2026-09-01'));
  const [r] = await db.select().from(receipts);
  expect(r.rawSource).toBe('<span>raw</span>');
});
```

Imports at the top if missing: `import { receipts } from '@/data/schema';`, `import type { ReceiptSource } from '@/integrations/receipts/source';`, `import { syncOneSource } from '../syncReceipts';`, `import { makeTestDb } from '@/data/__tests__/testDb';`.

- [ ] **Step 2: Run it to see it fail**

Run: `npx jest src/services/sync/__tests__/syncReceipts.test.ts -t "raw response"`
Expected: FAIL — TypeScript/`rawSource` undefined (column does not exist).

- [ ] **Step 3: Schema + migration**

In `src/data/schema.ts`:
- receipts table, after `rawJson: text('raw_json'),` add
  ```ts
  // Shops repair (Oct 2026): the store's own response (Lidl's printed-receipt HTML, AH's and Jumbo's JSON) for store
  // receipts, so a parsing problem can be read from the database. Null for photos and mail.
  rawSource: text('raw_source'),
  ```
- products table, after `canonicalName: …` add
  ```ts
  // Shops repair Part 5: the product's name in English and Arabic (Dutch is canonicalName); null until translated.
  nameEn: text('name_en'),
  nameAr: text('name_ar'),
  ```
- transactions indexes: delete the line `index('transactions_merchant_key_idx').on(t.merchantKey),` (it is a prefix of
  `transactions_store_totals_idx`; Performance B review finding 2).

Run: `npm run db:generate` then `npx jest --clearCache`.
Expected: a new `src/data/migrations/0024_*.sql` with `ALTER TABLE receipts ADD raw_source text`, two `ALTER TABLE products ADD …`,
`DROP INDEX transactions_merchant_key_idx`; `migrations.js` and `meta/_journal.json` updated by the generator.

- [ ] **Step 4: Carry `raw` through the sources and the sync**

`src/integrations/receipts/source.ts` — after `export type NormalisedReceipt = ParsedReceipt;` add:
```ts
/** A store receipt as its source hands it over: the §9.1 shape plus the store's raw response (kept in raw_source). */
export type SourcedReceipt = NormalisedReceipt & { raw?: string };
```
and change the interface line to `getReceipt(externalId: string): Promise<SourcedReceipt>;`.

`src/integrations/receipts/lidl/index.ts` `getReceipt`:
```ts
    async getReceipt(id) {
      const c = await cfg();
      const ticket = await keeper.withAccess((tok) => getTicket(c, tok, id, deps.fetch));
      return { ...normaliseLidl(ticket), raw: ticket.htmlPrintedReceipt ?? JSON.stringify(ticket) };
    },
```
`src/integrations/receipts/ah/index.ts` line 40-41:
```ts
      const detail = await keeper.withAccess((tok) => getPosReceipt(tok, id, deps.fetch));
      return { ...normaliseAh(detail, { externalId: id, purchasedAt: s?.purchasedAt ?? new Date().toISOString().slice(0, 10), totalCents: s?.totalCents ?? null }), raw: JSON.stringify(detail) };
```
`src/integrations/receipts/jumbo/index.ts` line 29:
```ts
    getReceipt: async (id) => { const order = await keeper.withAccess((tok) => getOrder(tok, id, deps.fetch)); return { ...normaliseJumbo(order), raw: JSON.stringify(order) }; },
```
`src/data/repos/receipts.ts`: `NewReceipt` is inferred from the table insert type — confirm `rawSource` is accepted
(`typeof receipts.$inferInsert`); if `NewReceipt` is a hand-written interface, add `rawSource?: string | null`.

`src/services/sync/syncReceipts.ts` in `syncOneSource`, the `insertReceipt` call: add `rawSource: r.raw ?? null,` after
`rawJson: …` and change `rawJson: JSON.stringify(r)` to `rawJson: JSON.stringify({ ...r, raw: undefined })` (the raw
text is not duplicated into raw_json).

Also add `raw_source` to the backup scrub list if `BACKUP_SCRUB` names `raw_json` (`grep -n raw_json src/services/backup`):
treat it the same way.

- [ ] **Step 5: Run the tests**

Run: `npx jest src/services/sync src/integrations/receipts src/data src/services/backup src/hooks/__tests__/hooks.perf.test.ts -i`
Expected: PASS, including the plan guard after the dropped index (no new `SCAN transactions`).

- [ ] **Step 6: Commit**

```bash
git add src/data src/integrations/receipts src/services/sync src/services/backup
git commit -m "Shops repair: store receipts keep their raw response; product name columns; drop a redundant index"
```

---

### Task 2: Store-login redirects reach the app (Albert Heijn, Lidl)

**Files:**
- Modify: `src/screens/settings/WebViewLogin.tsx:75-85`
- Test: `src/screens/settings/__tests__/WebViewLogin.test.tsx`

**Interfaces:**
- Consumes: `webviewLogin` state (`src/state/webviewLogin.ts`), unchanged.

- [ ] **Step 1: Write the failing test** — append to `WebViewLogin.test.tsx`:

```ts
// Shops repair Task 2: react-native-webview hands any URL outside originWhitelist (default http/https) to
// Linking.openURL before calling onShouldStartLoadWithRequest, so appie://login-exit never reached finish().
test('outside demo, the AH app-scheme redirect ends the login (originWhitelist lets it through)', async () => {
  useSession.setState({ demo: false });
  const { webviewLogin } = jest.requireMock('@/state/webviewLogin');
  webviewLogin.__set({ sourceId: 'ah', startUrl: 'https://login.ah.nl/login', redirectPrefix: 'appie://login-exit', title: 'Albert Heijn' });
  const { Platform } = require('react-native');
  const os = Platform.OS; Platform.OS = 'android';
  try {
    await render(<WebViewLogin source="ah" />);
    // The real whitelist check from react-native-webview decides whether our handler is called at all.
    const { createOnShouldStartLoadWithRequest } = jest.requireActual('react-native-webview/lib/WebViewShared');
    const decide = jest.fn();
    const handler = createOnShouldStartLoadWithRequest(decide, mockWebView.originWhitelist ?? ['http://*', 'https://*'], mockWebView.onShouldStartLoadWithRequest);
    handler({ nativeEvent: { url: 'appie://login-exit?code=abc', lockIdentifier: 1 } });
    expect(webviewLogin.resolve).toHaveBeenCalledWith('appie://login-exit?code=abc');
  } finally {
    Platform.OS = os;
    webviewLogin.__set(null);
  }
});
```

If `jest.requireActual('react-native-webview/lib/WebViewShared')` throws at import (native module), import the
function from `node_modules/react-native-webview/lib/WebViewShared.js` the same way; it only needs `react-native`'s
`Linking`, which jest-expo mocks.

- [ ] **Step 2: Run it to see it fail**

Run: `npx jest src/screens/settings/__tests__/WebViewLogin.test.tsx -t "app-scheme redirect"`
Expected: FAIL — `webviewLogin.resolve` not called (the default whitelist sends the URL to `Linking.openURL`).

- [ ] **Step 3: Implement** — in `WebViewLogin.tsx`, on the live `<WebView …>` add the prop under `incognito`:

```tsx
          // Every URL reaches onShouldStartLoadWithRequest: the store's app-scheme redirect (appie://, com.lidlplus.app://)
          // would otherwise go to Linking.openURL before our handler sees it, and the login would never return.
          originWhitelist={['*']}
```

- [ ] **Step 4: Run the tests**

Run: `npx jest src/screens/settings src/state/__tests__/webviewLogin.test.ts`
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add src/screens/settings/WebViewLogin.tsx src/screens/settings/__tests__/WebViewLogin.test.tsx
git commit -m "Shops repair: store-login redirects reach the app (AH and Lidl)"
```

---

### Task 3: Login failures say why

**Files:**
- Modify: `src/integrations/receipts/storeAuth.ts`, `src/integrations/receipts/jumbo/client.ts:36-42`, `src/integrations/receipts/ah/client.ts` (`exchangeCode`), `src/integrations/receipts/lidl/client.ts` (`tokenCall`), `src/screens/settings/Receipts.tsx:52-63`
- Modify: `prototype/parts/10-extra-i18n.html` (3 strings), regenerate
- Test: `src/integrations/receipts/__tests__/jumbo.test.ts`, `src/screens/settings/__tests__/Receipts.test.tsx`

**Interfaces:**
- Produces: `export type LoginFailure = 'credentials' | 'changed' | 'network'`; `export class StoreLoginError extends Error { constructor(public sourceId: string, public failure: LoginFailure, public detail: string) }` in storeAuth.ts; `export function loginFailureOf(e: unknown): LoginFailure`.

- [ ] **Step 1: Strings in the prototype**

In `prototype/parts/10-extra-i18n.html` add above the NL anchor:
```js
  'Wrong e-mail or password.':'Onjuist e-mailadres of wachtwoord.',
  'The shop changed its sign-in. Update Kompas and try again.':'De winkel heeft het inloggen veranderd. Werk Kompas bij en probeer het opnieuw.',
  'No connection. Try again.':'Geen verbinding. Probeer het opnieuw.',
```
and above the AR anchor:
```js
  'Wrong e-mail or password.':'البريد الإلكتروني أو كلمة المرور غير صحيحة.',
  'The shop changed its sign-in. Update Kompas and try again.':'غيّر المتجر طريقة تسجيل الدخول. حدّث كومباس وحاول مرة أخرى.',
  'No connection. Try again.':'لا يوجد اتصال. حاول مرة أخرى.',
```
Run: `python prototype/build.py && node tools/design-sync/extract.mjs && node tools/design-sync/gen-theme.mjs && node tools/design-sync/gen-strings.mjs`
Expected: ids `wrong-e-mail-or-password`, `the-shop-changed-its-sign-in-update-kompas-and-try-again`, `no-connection-try-again` in `i18n/en.json` (check the generated ids with `grep -n "Wrong e-mail" i18n/en.json` and use exactly those).

- [ ] **Step 2: Write the failing tests**

`jumbo.test.ts` (append):
```ts
// Shops repair Task 3: each login failure has its own cause, so the screen can say why.
test.each([
  [401, 'credentials'], [403, 'credentials'], [404, 'changed'], [500, 'changed'],
])('a %i login reply is a %s failure', async (status, failure) => {
  const f = (async () => ({ ok: false, status, headers: new Headers(), json: async () => ({}) })) as unknown as typeof fetch;
  await expect(jumboLogin('a@b.nl', 'pw', f)).rejects.toMatchObject({ failure });
});
test('a 200 without the token header is a changed login', async () => {
  const f = (async () => ({ ok: true, status: 200, headers: new Headers(), json: async () => ({}) })) as unknown as typeof fetch;
  await expect(jumboLogin('a@b.nl', 'pw', f)).rejects.toMatchObject({ failure: 'changed' });
});
test('a network error is a network failure', async () => {
  const f = (async () => { throw new TypeError('Network request failed'); }) as unknown as typeof fetch;
  await expect(jumboLogin('a@b.nl', 'pw', f)).rejects.toMatchObject({ failure: 'network' });
});
```
`Receipts.test.tsx` (append; reuse the file's existing mocks of `sourceById` / toast — if `sourceById` is not mocked,
add `jest.mock('@/integrations/receipts/registry', …)` returning a source whose `login` rejects):
```ts
test.each([
  ['credentials', 'Wrong e-mail or password.'],
  ['changed', 'The shop changed its sign-in. Update Kompas and try again.'],
  ['network', 'No connection. Try again.'],
])('a %s login failure shows its own message', async (failure, text) => {
  mockLogin.mockRejectedValueOnce(new StoreLoginError('jumbo', failure as LoginFailure, 'x'));
  // …render Receipts outside demo and press the Jumbo row's "Log in" as the file's other login test does…
  expect(useOverlay.getState().toast?.text).toBe(text);
});
```
Write the render/press lines exactly as the file's existing login test does (same testIDs).

- [ ] **Step 3: Run them to see them fail**

Run: `npx jest src/integrations/receipts/__tests__/jumbo.test.ts src/screens/settings/__tests__/Receipts.test.tsx -t "failure"`
Expected: FAIL — `failure` undefined; the toast is "Connecting failed. Try again."

- [ ] **Step 4: Implement**

`storeAuth.ts` (after `StoreHttpError`):
```ts
/** Why a store login failed: the owner's credentials, the store's changed login flow, or the network. */
export type LoginFailure = 'credentials' | 'changed' | 'network';
export class StoreLoginError extends Error {
  constructor(public sourceId: string, public failure: LoginFailure, public detail: string) { super(`${sourceId} login: ${failure} (${detail})`); }
}
/** Any error a login threw, as its cause (an unknown error counts as a changed login: it needs an update, not a retry). */
export function loginFailureOf(e: unknown): LoginFailure {
  if (e instanceof StoreLoginError) return e.failure;
  if (e instanceof StoreAuthError) return 'credentials';
  if (e instanceof TypeError) return 'network';
  return 'changed';
}
```
`jumbo/client.ts` `jumboLogin`:
```ts
export async function jumboLogin(username: string, password: string, f: typeof fetch = fetch): Promise<string> {
  let r: Response;
  try {
    r = await f(`${JUMBO_API}/users/login`, { method: 'POST', headers: JUMBO_HEADERS, body: JSON.stringify({ username, password }) });
  } catch (e) {
    throw new StoreLoginError('jumbo', 'network', String(e).slice(0, 80));
  }
  // The status and the header names only (never a value): what the next "wrong password" report needs.
  const headerNames = [...r.headers.keys()].join(',');
  if (r.status === 401 || r.status === 403) throw new StoreLoginError('jumbo', 'credentials', `HTTP ${r.status}`);
  if (!r.ok) throw new StoreLoginError('jumbo', 'changed', `HTTP ${r.status} [${headerNames}]`);
  const token = r.headers.get('x-jumbo-token');
  if (!token) throw new StoreLoginError('jumbo', 'changed', `no x-jumbo-token [${headerNames}]`);
  return token;
}
```
(import `StoreLoginError` from `'../storeAuth'`.) In `ah/client.ts` wrap `exchangeCode`'s `post` and in `lidl/client.ts`
wrap `exchangeCode`'s `tokenCall` the same way: a thrown `TypeError` → `new StoreLoginError(id, 'network', …)`,
`StoreAuthError` or HTTP 400/401 → `'credentials'`, other `StoreHttpError` → `'changed'`.

`Receipts.tsx` `login` catch block:
```ts
    } catch (e) {
      if ((e as Error).message !== 'cancelled') {
        log.error('receipts.login failed', String(e));
        const failure = loginFailureOf(e);
        showToast(t(failure === 'credentials' ? 'wrong-e-mail-or-password' : failure === 'network' ? 'no-connection-try-again' : 'the-shop-changed-its-sign-in-update-kompas-and-try-again', lang));
      }
      return;
    }
```
(import `loginFailureOf` from `@/integrations/receipts/storeAuth`; use the ids Step 1 generated.)

- [ ] **Step 4b: "Connected" only while the login holds** — `src/hooks/useSettingsDemo.ts` `realReceiptSourcesModel`
shows "Signed in" for any `receipt_sources` row. Test first (in the file that tests `realReceiptSourcesModel`):
```ts
test('a store whose saved login was refused reads "Not signed in" with Sign in', () => {
  const rows = realReceiptSourcesModel({ ...snapshot, receiptSources: { ...snapshot.receiptSources, lidl: { status: 'not_logged_in', lastSync: '2026-10-01T08:00:00Z', receipts: 3 } } } as any, 'en', new Date('2026-10-03T10:00:00Z'));
  expect([rows[0].sub, rows[0].action?.kind]).toEqual(['Not signed in', 'login']);
});
```
(build `snapshot` the way that file's other tests do). Then in `store(...)`: treat `s.status === 'not_logged_in'` like
`!s` (the not-signed-in row).

- [ ] **Step 5: Run the tests**

Run: `npx jest src/integrations/receipts src/screens/settings src/hooks && node tools/design-sync/check-drift.mjs`
Expected: PASS; `no drift`.

- [ ] **Step 6: Commit**

```bash
git add src/integrations/receipts src/screens/settings prototype i18n design
git commit -m "Shops repair: store login failures say why (credentials, changed login, network)"
```

---

### Task 4: Live session with the owner — connections and real fixtures (Opus, with the owner)

**Files:**
- Create: `tests/fixtures/stores/lidl/receipt-real.json`, `tests/fixtures/stores/ah/receipt-real.json`, `tests/fixtures/stores/jumbo/order-real.json`
- Modify (only if the capture shows it): `src/integrations/receipts/jumbo/client.ts` (endpoint, headers or token source)
- Test: `src/integrations/receipts/__tests__/jumbo.test.ts`

**Interfaces:**
- Consumes: Task 1 `receipts.raw_source`; Task 2 redirect fix; Task 3 `StoreLoginError.detail` in the log.
- Produces: the three real fixtures Task 5 reads.

- [ ] **Step 1: Build and install the dev app with Tasks 1–3**

```bash
CI=1 npx expo prebuild -p android --no-install
# re-add the libc++ linker flags (memory kompas-emulator-testing) and android/local.properties:
#   sdk.dir=C:/Program Files (x86)/Android/android-sdk
cd android && JAVA_HOME="/c/Users/Mohamed Dwedar/.jdks/jdk-17.0.20.1+1" ./gradlew app:assembleDebug -PreactNativeArchitectures=x86_64
adb install -r app/build/outputs/apk/debug/app-debug.apk
```
Start one Metro (`npx expo start --dev-client --port 8081`), `adb reverse tcp:8081 tcp:8081`, open the dev client.

- [ ] **Step 2: The owner signs in to Lidl, Albert Heijn and Jumbo** (Settings → Receipts, outside demo).
Expected: Lidl and AH return to Kompas and show connected (Task 2). Jumbo either connects or shows one of Task 3's
messages; read the reason from the device log:
```bash
adb shell "run-as nl.kompas.app cat files/logs/kompas.log" | grep "receipts.login failed" | tail -3
```
(The log path is the one `src/lib/logStore.ts` writes; check it with `grep -n "documentDirectory\|kompas.log" src/lib/logStore.ts`.)

- [ ] **Step 3: Fix Jumbo to what the reply says** — decide by the logged `detail`:
  - `HTTP 401` although the password is right, or `HTTP 404/410` → the v17 login moved. Look up the current endpoint
    and headers in the latest python-jumbo-api / jumbo-wrapper release, change `JUMBO_API` / the login path /
    `JUMBO_HEADERS['User-Agent']` to it, and capture again.
  - `no x-jumbo-token [<names>]` → the token is in another header or the JSON body: read it from where the header
    list or the body shows it.
  Pin the decision with a test in `jumbo.test.ts` that replays the real reply shape (status, header names, body keys)
  and expects a token. Repeat Step 2 until Jumbo shows connected.

- [ ] **Step 4: Sync and capture one real receipt per store**

Pull to refresh on Today (forces the receipt sync), then:
```bash
adb shell "run-as nl.kompas.app sqlite3 -json files/SQLite/kompas.db \"select source, external_id, total_cents, raw_source from receipts where source in ('lidl','ah','jumbo') and raw_source is not null order by purchased_at desc\"" > "$TEMP/raw.json"
```
Pick the Lidl receipt of 3 Oct (€49.93) if present, else the newest; one AH; one Jumbo order. Write each as a fixture
with the same top-level shape the existing fixtures use (`tests/fixtures/stores/lidl/receipt-detail.json` →
`{ "id", "date", "totalAmount", "store", "htmlPrintedReceipt" }`; AH → the `posReceiptDetails` object; Jumbo → the
order object), replacing card digits, member ids, loyalty numbers and addresses with `X`. Add an `"expected"` key
with the receipt's real printed lines read off the owner's paper or app receipt: `[{ "name", "qty", "line_total_cents", "discount_cents" }]`.

- [ ] **Step 5: Commit**

```bash
git add tests/fixtures/stores src/integrations/receipts
git commit -m "Shops repair: real Lidl, AH and Jumbo fixtures; Jumbo login per the live reply"
```

---

### Task 5: One item per printed line; receipts that do not add up are flagged (Opus)

**Files:**
- Modify: `src/integrations/receipts/lidl/normalise.ts`
- Create: `src/integrations/receipts/sanity.ts`
- Modify: `src/services/sync/syncReceipts.ts`
- Test: `src/integrations/receipts/__tests__/lidl.test.ts`, `src/integrations/receipts/__tests__/ah.test.ts`, `src/integrations/receipts/__tests__/jumbo.test.ts`, `src/integrations/receipts/__tests__/sanity.test.ts`, `src/services/sync/__tests__/syncReceipts.test.ts`

**Interfaces:**
- Consumes: Task 4 fixtures (`expected` lines).
- Produces: `export function linesMatchTotal(r: { total_cents: number; items: { line_total_cents: number; discount_cents: number }[] }): boolean` (sanity.ts).

- [ ] **Step 1: Write the failing tests**

`lidl.test.ts` (append):
```ts
import real from '../../../../tests/fixtures/stores/lidl/receipt-real.json';

// Shops repair Task 5: the real till print (3 Oct 2026) gives exactly its printed lines.
test('the real Lidl receipt gives exactly its printed lines', () => {
  const r = normaliseLidl(real as unknown as LidlTicket);
  expect(r.items.map((i) => ({ name: i.name, qty: i.qty, line_total_cents: i.line_total_cents, discount_cents: i.discount_cents }))).toEqual(real.expected);
});

const span = (id: string, desc: string, text: string, extra = '') => `<span class="article" data-art-id="${id}" data-art-description="${desc}" data-unit-price="1,99"${extra}>${text}</span>`;
test('one printed line split over several spans is one item', () => {
  const html = `${span('7', 'Melk', 'Melk')}${span('7', 'Melk', '   ')}${span('7', 'Melk', '1,99 A')}<br/>`;
  expect(normaliseLidl({ id: 'x', date: '2026-10-03T10:00:00', totalAmount: '1,99', htmlPrintedReceipt: html }).items).toHaveLength(1);
});
test('two identical printed lines stay two items', () => {
  const line = `${span('7', 'Melk', 'Melk')}${span('7', 'Melk', '1,99 A')}`;
  const html = `${line}<br/>${line}<br/>`;
  expect(normaliseLidl({ id: 'x', date: '2026-10-03T10:00:00', totalAmount: '3,98', htmlPrintedReceipt: html }).items).toHaveLength(2);
});
```
`sanity.test.ts` (new):
```ts
import { linesMatchTotal } from '../sanity';
const r = (total: number, lines: [number, number][]) => ({ total_cents: total, items: lines.map(([line_total_cents, discount_cents]) => ({ line_total_cents, discount_cents })) });
test('lines minus discounts within €0.05 or 1 % of the total match', () => {
  expect(linesMatchTotal(r(4993, [[4993, 0]]))).toBe(true);
  expect(linesMatchTotal(r(4993, [[5098, 100]]))).toBe(true);   // 4 998 vs 4 993: 5 cents
  expect(linesMatchTotal(r(10000, [[10090, 0]]))).toBe(true);   // 90 cents = 0.9 %
  expect(linesMatchTotal(r(4993, [[34251, 0]]))).toBe(false);  // 49 × €6.99 for a €49.93 receipt
});
```
`syncReceipts.test.ts` (append):
```ts
test('a receipt whose lines do not add up to its total is stored for review', async () => {
  const { db } = makeTestDb();
  const src = { /* as Task 1's test, but getReceipt returns total_cents 4993 and 49 lines of 699 */ } as unknown as ReceiptSource;
  await syncOneSource(db, src, new Date('2026-09-01'));
  const [row] = await db.select().from(receipts);
  expect(row.status).toBe('needs_review');
});
```
Write the source object in full (copy Task 1's and set `total_cents: 4993`, `items: Array.from({ length: 49 }, () => ({ name: 'Kinder jurk', qty: 1, unit: null, unit_price_cents: null, line_total_cents: 699, discount_cents: 0 }))`).
In `ah.test.ts` and `jumbo.test.ts` add the same "real receipt gives exactly its printed lines" test over their real
fixtures (`normaliseAh(real, { externalId: 'x', purchasedAt: '2026-10-01', totalCents: null })`, `normaliseJumbo(real)`).

- [ ] **Step 2: Run them to see them fail**

Run: `npx jest src/integrations/receipts src/services/sync/__tests__/syncReceipts.test.ts -t "printed line|identical|add up|real"`
Expected: FAIL — the real Lidl receipt gives n× its lines; the split line gives 3 items; `sanity` module missing;
status `parsed`. (AH / Jumbo real tests may pass — then their normalisers are right; keep the tests.)

- [ ] **Step 3: Implement the Lidl line grouping** — in `normalise.ts` replace the loop's article branch so a span
continues the current line when it has the same article id and description and no line break separates it from the
previous span:

```ts
export function normaliseLidl(raw: LidlTicket): NormalisedReceipt & { externalId: string } {
  const items: Item[] = [];
  const html = raw.htmlPrintedReceipt ?? '';
  let prev: Record<string, string> | null = null;
  let prevEnd = 0;
  let discountLabel = false;
  for (const m of html.matchAll(LEAF)) {
    const a = Object.fromEntries([...m[1].matchAll(ATTR)].map((x) => [x[1], x[2]]));
    const text = decode(m[2]).trim();
    // A line break between two spans (a <br>, a newline, a closing block) starts a new printed line.
    const newLine = /<br|\n|<\/(div|p|tr|li)>/i.test(html.slice(prevEnd, m.index));
    prevEnd = m.index! + m[0].length;
    if (/\barticle\b/.test(a.class ?? '') && a['data-art-description']) {
      const same = prev && prev['data-art-id'] === a['data-art-id'] && prev['data-art-description'] === a['data-art-description'];
      // The rest of the same printed line (the price, the VAT letter in their own spans), or a weighed article's
      // "1,234 kg × 1,49" line, which repeats the article's span with the same quantity: not a second article.
      const continued = same && (!newLine || (!!a['data-art-quantity'] && prev!['data-art-quantity'] === a['data-art-quantity']));
      prev = a;
      discountLabel = false;
      if (continued) continue;
      const unit = parseEuro(a['data-unit-price'] ?? '0');
      const qty = a['data-art-quantity'] ? Number(a['data-art-quantity'].replace(',', '.')) : 1;
      const weighed = !Number.isInteger(qty);
      items.push({
        name: decode(a['data-art-description']), qty, unit: weighed ? 'kg' : null,
        unit_price_cents: a['data-art-quantity'] ? unit : null, line_total_cents: a['data-art-quantity'] ? Math.round(qty * unit) : unit, discount_cents: 0,
      });
    } else {
      if (newLine) prev = null;
      if (/\bcss_bold\b/.test(a.class ?? '') && text) {
        if (SIGNED.test(text)) {
          if (discountLabel && items.length) items[items.length - 1].discount_cents += -parseEuro(text);
          discountLabel = false;
        } else discountLabel = !/^(TOTAAL|TOTAL|TE BETALEN)$/i.test(text) && !/^\d/.test(text);
      }
    }
  }
  if (!items.length) throw new Error('lidl: no articles in the receipt');
  return {
    externalId: raw.id, merchant: 'Lidl', store: raw.store?.locality || raw.store?.name || null, purchased_at: raw.date.slice(0, 10),
    currency: 'EUR', total_cents: parseEuro(raw.totalAmount), items, confidence: 1,
  };
}
```
Update the header comment: one printed line may span several leaf spans; a line break separates lines. If the real
fixture still differs from `expected` after this, read its HTML around the first wrong line and adjust the
`newLine` / `continued` rule — never the fixture — then rerun all four Lidl tests (the old fixture case included).

`sanity.ts` (new):
```ts
// Shops repair Part 1: a parsed receipt whose item lines (minus discounts) are far from its total was misread; it is
// stored for review instead of as fact. Tolerance: 5 cents or 1 % of the total, whichever is larger (rounding,
// a deposit line printed without an article span).
export function linesMatchTotal(r: { total_cents: number; items: { line_total_cents: number; discount_cents: number }[] }): boolean {
  const lines = r.items.reduce((s, i) => s + i.line_total_cents - i.discount_cents, 0);
  return Math.abs(lines - r.total_cents) <= Math.max(5, Math.round(Math.abs(r.total_cents) * 0.01));
}
```
`syncReceipts.ts` `syncOneSource`: `status: linesMatchTotal(r) ? 'parsed' : 'needs_review',` and before the insert
`if (!linesMatchTotal(r)) log.warn('receipts.lines off total', { source: src.id, externalId: s.externalId, items: r.items.length, total: r.total_cents });`
(import `linesMatchTotal` from `@/integrations/receipts/sanity`).

Fix any AH / Jumbo real-fixture mismatch the same way, at its cause in `ah/normalise.ts` / `jumbo/normalise.ts`.

- [ ] **Step 4: Run the tests**

Run: `npx jest src/integrations/receipts src/services/sync`
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add src/integrations/receipts src/services/sync tests/fixtures/stores
git commit -m "Shops repair: one item per printed Lidl line; receipts that do not add up go to review"
```

---

### Task 6: Repair the receipts already stored (Opus)

**Files:**
- Modify: `src/data/repos/receipts.ts` (add `replaceReceiptItems`)
- Create: `src/services/sync/steps/repairStoreReceipts.ts`
- Modify: `src/services/sync/SyncOrchestrator.ts` (a `repairs` step), `src/services/sync/appSync.ts`
- Test: `src/services/sync/__tests__/repairStoreReceipts.test.ts`

**Interfaces:**
- Consumes: Task 1 `SourcedReceipt.raw`, `receipts.rawSource`; Task 5 `linesMatchTotal`.
- Produces: `export async function replaceReceiptItems(db: Db, receiptId: number, patch: { totalCents: number; rawJson: string; rawSource: string | null; status: 'parsed' | 'needs_review' }, items: NewReceiptItem[]): Promise<void>`; `export async function repairStoreReceipts(db: Db, o: { now: Date; sources?: ReceiptSource[] }): Promise<{ repaired: number; flagged: number; done: boolean }>`; `SyncDeps.steps.repairs?: (db: Db, now: Date) => Promise<unknown>`.

- [ ] **Step 1: Write the failing tests** — `repairStoreReceipts.test.ts`:

```ts
import { makeTestDb } from '@/data/__tests__/testDb';
import { insertReceipt } from '@/data/repos/receipts';
import { getSetting } from '@/data/repos/settings';
import { receiptItems, receipts } from '@/data/schema';
import { eq } from 'drizzle-orm';
import type { ReceiptSource } from '@/integrations/receipts/source';
import { repairStoreReceipts, REPAIR_MARKER } from '../steps/repairStoreReceipts';

const NOW = new Date('2026-10-04T08:00:00Z');
const good = { merchant: 'Lidl', store: 'Veghel', purchased_at: '2026-10-03', currency: 'EUR', total_cents: 1398, confidence: 1,
  items: [{ name: 'Kinder jurk', qty: 1, unit: null, unit_price_cents: null, line_total_cents: 699, discount_cents: 0 }, { name: 'Kinder jurk', qty: 1, unit: null, unit_price_cents: null, line_total_cents: 699, discount_cents: 0 }], raw: '<html/>' };
function lidl(loggedIn = true, getReceipt = jest.fn(async () => good)): ReceiptSource {
  return { id: 'lidl', displayName: 'Lidl Plus', auth: 'webview_oauth', merchantAliases: [], login: jest.fn(), logout: jest.fn(),
    health: async () => ({ loggedIn, lastSyncAt: null, lastError: null, consecutiveFailures: 0 }), listReceipts: async () => [], getReceipt } as unknown as ReceiptSource;
}
async function stored(db: any, n: number, opts: { manual?: boolean } = {}) {
  const { id, itemIds } = await insertReceipt(db, { source: 'lidl', externalId: 't1', merchant: 'Lidl', store: 'Veghel', purchasedAt: '2026-10-03', totalCents: 1398, imagePath: null, rawJson: '{}', status: 'parsed' },
    Array.from({ length: n }, () => ({ name: 'Kinder jurk', qty: 1, unitPriceCents: null, lineTotalCents: 699, discountCents: 0 })));
  if (opts.manual) await db.update(receiptItems).set({ kindSource: 'manual' }).where(eq(receiptItems.id, itemIds[0]));
  return id;
}

// Shops repair Task 6: stored Lidl receipts are fetched again and their lines replaced, once.
test('a stored Lidl receipt with repeated lines gets its real lines; a second run changes nothing', async () => {
  const { db } = makeTestDb();
  const id = await stored(db, 4);
  const src = lidl();
  expect(await repairStoreReceipts(db, { now: NOW, sources: [src] })).toEqual({ repaired: 1, flagged: 0, done: true });
  expect((await db.select().from(receiptItems).where(eq(receiptItems.receiptId, id))).length).toBe(2);
  expect((await db.select().from(receipts))[0].rawSource).toBe('<html/>');
  expect(await getSetting(db, REPAIR_MARKER)).toBe('done');
  expect(await repairStoreReceipts(db, { now: NOW, sources: [src] })).toEqual({ repaired: 0, flagged: 0, done: true });
  expect(src.getReceipt).toHaveBeenCalledTimes(1);
});

test('a receipt the owner edited is not replaced but flagged for review', async () => {
  const { db } = makeTestDb();
  const id = await stored(db, 4, { manual: true });
  expect(await repairStoreReceipts(db, { now: NOW, sources: [lidl()] })).toEqual({ repaired: 0, flagged: 1, done: true });
  expect((await db.select().from(receiptItems).where(eq(receiptItems.receiptId, id))).length).toBe(4);
  expect((await db.select().from(receipts))[0].status).toBe('needs_review');
});

test('logged out: nothing happens and the repair waits for the next sync', async () => {
  const { db } = makeTestDb();
  await stored(db, 4);
  expect(await repairStoreReceipts(db, { now: NOW, sources: [lidl(false)] })).toEqual({ repaired: 0, flagged: 0, done: false });
  expect(await getSetting(db, REPAIR_MARKER)).toBeNull();
});

test('a failure halfway resumes after the last receipt done, never replacing one twice', async () => {
  const { db } = makeTestDb();
  await stored(db, 4);
  await insertReceipt(db, { source: 'lidl', externalId: 't2', merchant: 'Lidl', store: 'Veghel', purchasedAt: '2026-10-02', totalCents: 1398, imagePath: null, rawJson: '{}', status: 'parsed' }, []);
  const flaky = jest.fn(async (ext: string) => { if (ext === 't2') throw new Error('offline'); return good; });
  expect(await repairStoreReceipts(db, { now: NOW, sources: [lidl(true, flaky)] })).toEqual({ repaired: 1, flagged: 0, done: false });
  const ok = jest.fn(async () => good);
  expect(await repairStoreReceipts(db, { now: NOW, sources: [lidl(true, ok)] })).toEqual({ repaired: 1, flagged: 0, done: true });
  expect(ok).toHaveBeenCalledTimes(1);
  expect(ok).toHaveBeenCalledWith('t2');
});
```

- [ ] **Step 2: Run them to see them fail**

Run: `npx jest src/services/sync/__tests__/repairStoreReceipts.test.ts`
Expected: FAIL — module `../steps/repairStoreReceipts` not found.

- [ ] **Step 3: Implement**

`src/data/repos/receipts.ts` (after `insertReceipt`):
```ts
/** Shops repair: a store receipt's lines as its store sends them now (the receipt row, its bank link and match stay). */
export async function replaceReceiptItems(db: Db, receiptId: number, patch: { totalCents: number; rawJson: string; rawSource: string | null; status: 'parsed' | 'needs_review' }, items: NewReceiptItem[]): Promise<void> {
  await db.delete(receiptItems).where(eq(receiptItems.receiptId, receiptId));
  await db.update(receipts).set(patch).where(eq(receipts.id, receiptId));
  for (const i of items) await db.insert(receiptItems).values({ receiptId, name: i.name, qty: i.qty, unitPriceCents: i.unitPriceCents, lineTotalCents: i.lineTotalCents, discountCents: i.discountCents, needsReview: i.needsReview ? 1 : 0 });
}
```
(If another table references `receipt_items.id` — check `grep -n "receiptItems.id)" src/data/schema.ts` — delete or
null those rows for this receipt's items first, in the same function.)

`src/services/sync/steps/repairStoreReceipts.ts`:
```ts
import { and, asc, eq, gt, inArray } from 'drizzle-orm';
import type { Db } from '@/data/db';
import { receiptItems, receipts } from '@/data/schema';
import { replaceReceiptItems } from '@/data/repos/receipts';
import { getSetting, setSetting } from '@/data/repos/settings';
import { receiptSources } from '@/integrations/receipts/registry';
import type { ReceiptSource } from '@/integrations/receipts/source';
import { linesMatchTotal } from '@/integrations/receipts/sanity';
import { log } from '@/lib/log';

// Shops repair (Oct 2026, spec Part 1.6): Lidl receipts stored before the line-grouping fix carry repeated lines.
// Once, each stored Lidl receipt is fetched again and its lines replaced; the receipt row, its bank link and match
// stay. A receipt the owner edited keeps its lines and goes to review. Resumable by receipt id; done when every
// receipt was handled while logged in.
export const REPAIR_MARKER = 'receipts.repair.v1';
const PROGRESS = 'receipts.repair.v1.lastId';
// Lidl's normaliser changed (Task 5). Add 'ah' / 'jumbo' here only if Task 5 changed their normaliser too.
const SOURCES = ['lidl'] as const;

export async function repairStoreReceipts(db: Db, o: { now: Date; sources?: ReceiptSource[] }): Promise<{ repaired: number; flagged: number; done: boolean }> {
  const out = { repaired: 0, flagged: 0, done: true };
  if ((await getSetting<string>(db, REPAIR_MARKER)) === 'done') return out;
  let lastId = (await getSetting<number>(db, PROGRESS)) ?? 0;
  for (const id of SOURCES) {
    const src = (o.sources ?? receiptSources).find((s) => s.id === id);
    const rows = await db.select({ id: receipts.id, externalId: receipts.externalId }).from(receipts)
      .where(and(eq(receipts.source, id), gt(receipts.id, lastId))).orderBy(asc(receipts.id));
    if (!rows.length) continue;
    if (!src || !(await src.health(db)).loggedIn) { out.done = false; continue; }
    const edited = new Set((await db.select({ id: receiptItems.receiptId }).from(receiptItems)
      .where(and(inArray(receiptItems.receiptId, rows.map((r) => r.id)), eq(receiptItems.kindSource, 'manual')))).map((r) => r.id));
    for (const r of rows) {
      try {
        if (edited.has(r.id)) {
          await db.update(receipts).set({ status: 'needs_review' }).where(eq(receipts.id, r.id));
          out.flagged++;
        } else if (r.externalId) {
          const fresh = await src.getReceipt(r.externalId);
          await replaceReceiptItems(db, r.id, { totalCents: fresh.total_cents, rawJson: JSON.stringify({ ...fresh, raw: undefined }), rawSource: fresh.raw ?? null, status: linesMatchTotal(fresh) ? 'parsed' : 'needs_review' },
            fresh.items.map((i) => ({ name: i.name, qty: i.qty, unitPriceCents: i.unit_price_cents, lineTotalCents: i.line_total_cents, discountCents: i.discount_cents })));
          out.repaired++;
        }
        lastId = r.id;
        await setSetting(db, PROGRESS, lastId);
      } catch (e) {
        log.warn('receipts.repair failed', { id: r.id, msg: String(e).slice(0, 120) });
        out.done = false;
        return out;
      }
    }
  }
  if (out.done) await setSetting(db, REPAIR_MARKER, 'done');
  return out;
}
```
Ruling (plan, 3 Oct): the spec's "inbox note" for an edited receipt is its `needs_review` status — it shows in
Today's "to confirm" count and the receipt review, which is where the owner checks receipts; no new alert type.
Check the real "owner edited" signal: `grep -n "kindSource\|kind_source" src/data/repos/receipts.ts src/integrations/receipts/classify.ts`.
If an owner's edit sets another value (e.g. `updateItem` sets nothing), add `kindSource: 'manual'` to `updateItem`'s
`set(patch)` so an edited line is recognisable, with a test in the receipts repo tests.

`SyncOrchestrator.ts`: add to the steps type `repairs?: (db: Db, now: Date) => Promise<unknown>;` and run it right
after the receipts step:
```ts
      // Shops repair: one-time data repairs (re-fetched store receipts, re-keyed card rows); each no-ops once done.
      if (deps.steps.repairs) await run('repairs', () => deps.steps.repairs!(db, deps.now()));
```
`appSync.ts` steps: `repairs: (db, now) => runRepairs(db, now),` with, in a new file
`src/services/sync/steps/repairs.ts`:
```ts
import type { Db } from '@/data/db';
import { classifyPending } from '@/integrations/receipts/classify';
import { repairStoreReceipts } from './repairStoreReceipts';

/** The one-time repairs, in order; replaced lines are classified again. */
export async function runRepairs(db: Db, now: Date): Promise<{ receipts: number }> {
  const r = await repairStoreReceipts(db, { now });
  if (r.repaired) await classifyPending(db);
  return { receipts: r.repaired };
}
```

- [ ] **Step 4: Run the tests**

Run: `npx jest src/services/sync src/data/repos`
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add src/data/repos/receipts.ts src/services/sync
git commit -m "Shops repair: stored Lidl receipts are fetched again once and get their real lines"
```

---

### Task 7: Old card-line keys re-keyed everywhere (Opus)

**Files:**
- Create: `src/services/sync/steps/rekeyCardRows.ts`
- Modify: `src/services/sync/steps/repairs.ts`
- Test: `src/services/sync/__tests__/rekeyCardRows.test.ts`

**Interfaces:**
- Consumes: `merchantKey`, `displayNameFrom` (`src/normalise/merchant.ts`); Task 6 `runRepairs`.
- Produces: `export function isLegacyCardKey(key: string): boolean`; `export async function rekeyCardRows(db: Db): Promise<{ rows: number; keys: number }>`; `REKEY_MARKER = 'stores.rekey.v1'`.

- [ ] **Step 1: Write the failing tests** — `rekeyCardRows.test.ts`:

```ts
import { makeTestDb } from '@/data/__tests__/testDb';
import { seedTaxonomy } from '@/data/seed';
import { insertTransactions, upsertAccount } from '@/data/repos/import';
import { merchantAliases, merchantRules, storeVariants, transactions } from '@/data/schema';
import { isLegacyCardKey, rekeyCardRows } from '../steps/rekeyCardRows';

const OLD = 'name:BEA GOOGLE PAY LIDL VEGHEL NR 30 05 26';
async function setup(source: 'camt' | 'enablebanking', categorySource: string | null) {
  const { db } = makeTestDb(); await seedTaxonomy(db);
  const acc = await upsertAccount(db, { iban: 'NL00ABNA0000001234', provider: 'camt', currency: 'EUR' });
  const { inserted } = await insertTransactions(db, [{ accountId: acc, bookingDate: '2026-06-01', amountCents: -1234, currency: 'EUR', descriptionRaw: 'BEA, Google Pay Lidl 109 Veghel,PAS123 NR:1K691C 30.05.26/10:00', merchantKey: OLD, displayName: 'Bea Google Pay Lidl Veghel Nr', source, dedupeHash: 'h1', needsReview: 0, createdAt: 't' }]);
  if (categorySource) await db.update(transactions).set({ categoryId: 1, categorySource: categorySource as any });
  return { db, id: inserted[0] };
}

test('the old card-line key shapes are recognised; normal keys are not', () => {
  expect(isLegacyCardKey(OLD)).toBe(true);
  expect(isLegacyCardKey('name:ECOM APPLE PAY BOL COM NR 2')).toBe(true);
  expect(isLegacyCardKey('name:LIDL')).toBe(false);
  expect(isLegacyCardKey('iban:NL91ABNA0417164300')).toBe(false);
});

// Shops repair Task 7: every source, owner-filed rows too; the category stays; references move.
test.each(['camt', 'enablebanking'] as const)('a %s row filed by hand gets name:LIDL and keeps its category', async (source) => {
  const { db, id } = await setup(source, 'manual');
  await db.insert(merchantAliases).values({ aliasKey: OLD, merchantKey: 'name:LIDL', source: 'manual', confidence: 1, createdAt: 't' } as any);
  await db.insert(storeVariants).values({ aliasKey: OLD, rawName: 'BEA GOOGLE PAY LIDL', source: 'bank', firstSeen: '2026-06-01', lastSeen: '2026-06-01', seenCount: 1 });
  expect(await rekeyCardRows(db)).toEqual({ rows: 1, keys: 1 });
  const [t] = await db.select().from(transactions);
  expect([t.id, t.merchantKey, t.categorySource, t.categoryId]).toEqual([id, 'name:LIDL', 'manual', 1]);
  expect(await db.select().from(merchantAliases)).toHaveLength(0); // an alias of name:LIDL onto itself is dropped
  expect((await db.select().from(storeVariants)).map((v) => v.aliasKey)).toEqual(['name:LIDL']);
  expect(await rekeyCardRows(db)).toEqual({ rows: 0, keys: 0 });
});

test('a manual rule on the old key moves to the new key when that has none', async () => {
  const { db } = await setup('camt', null);
  await db.insert(merchantRules).values({ merchantKey: OLD, displayName: 'Lidl Veghel', categoryId: 1, source: 'manual', createdAt: 't' } as any);
  await rekeyCardRows(db);
  expect((await db.select().from(merchantRules)).map((r) => [r.merchantKey, r.displayName])).toEqual([['name:LIDL', 'Lidl Veghel']]);
});
```
Adjust the insert shapes to the real column sets if a `NOT NULL` column is missing (check `merchantAliases`,
`merchantRules` in `schema.ts`); keep the assertions.

- [ ] **Step 2: Run them to see them fail**

Run: `npx jest src/services/sync/__tests__/rekeyCardRows.test.ts`
Expected: FAIL — module not found.

- [ ] **Step 3: Implement** — `rekeyCardRows.ts`:

```ts
import { and, eq, inArray, like, or, sql } from 'drizzle-orm';
import type { Db } from '@/data/db';
import { accounts, commitments, incomeSources, merchantAliases, merchantRules, purchases, settings, storePairDecisions, storeVariants, transactions } from '@/data/schema';
import { getSetting, setSetting } from '@/data/repos/settings';
import { displayNameFrom, merchantKey } from '@/normalise/merchant';

// Shops repair (spec Part 3.1): rows keyed by the old card-line reader ("name:BEA GOOGLE PAY LIDL VEGHEL NR …") from any
// source — migration 0022 reopened only unfiled camt rows — get today's key and name. The owner's category stays;
// every reference to the old key (aliases, spellings, pair answers, rules, fixed costs, income, orders, store
// settings) moves to the new key. Once (marker); a second run finds nothing.
export const REKEY_MARKER = 'stores.rekey.v1';
const LEGACY = /^name:(BEA|ECOM|GEA|BETAALPAS)\b|GOOGLE PAY|APPLE PAY|\bNR [0-9A-Z]+\b/;
export const isLegacyCardKey = (key: string) => LEGACY.test(key);

export async function rekeyCardRows(db: Db): Promise<{ rows: number; keys: number }> {
  if ((await getSetting<string>(db, REKEY_MARKER)) === 'done') return { rows: 0, keys: 0 };
  const ownIbans = (await db.select({ iban: accounts.iban }).from(accounts)).map((a) => a.iban).filter((i): i is string => !!i);
  const candidates = await db.select({ id: transactions.id, key: transactions.merchantKey, iban: transactions.counterpartyIban, name: transactions.counterpartyName, desc: transactions.descriptionRaw })
    .from(transactions).where(or(like(transactions.merchantKey, 'name:%BEA %'), like(transactions.merchantKey, 'name:ECOM %'), like(transactions.merchantKey, 'name:GEA %'), like(transactions.merchantKey, '%GOOGLE PAY%'), like(transactions.merchantKey, '%APPLE PAY%'), like(transactions.merchantKey, 'name:BETAALPAS%'), like(transactions.merchantKey, '% NR %')));
  const moved = new Map<string, string>();
  let rows = 0;
  for (const c of candidates) {
    if (!isLegacyCardKey(c.key)) continue;
    const input = { counterpartyIban: c.iban, counterpartyName: c.name, descriptionRaw: c.desc, ownIbans };
    const key = merchantKey(input);
    if (key === c.key || isLegacyCardKey(key)) continue;
    await db.update(transactions).set({ merchantKey: key, displayName: displayNameFrom(input) }).where(eq(transactions.id, c.id));
    moved.set(c.key, key);
    rows++;
  }
  for (const [from, to] of moved) await moveKey(db, from, to);
  await setSetting(db, REKEY_MARKER, 'done');
  return { rows, keys: moved.size };
}

/** Every reference to `from` now names `to`; a reference that would duplicate one `to` already has is dropped. */
async function moveKey(db: Db, from: string, to: string): Promise<void> {
  await db.delete(merchantAliases).where(and(eq(merchantAliases.aliasKey, from), eq(merchantAliases.merchantKey, to)));
  if ((await db.select().from(merchantAliases).where(eq(merchantAliases.aliasKey, to))).length) await db.delete(merchantAliases).where(eq(merchantAliases.aliasKey, from));
  else await db.update(merchantAliases).set({ aliasKey: to }).where(eq(merchantAliases.aliasKey, from));
  await db.update(merchantAliases).set({ merchantKey: to }).where(eq(merchantAliases.merchantKey, from));
  await db.run(sql`UPDATE OR IGNORE store_variants SET alias_key = ${to} WHERE alias_key = ${from}`);
  await db.delete(storeVariants).where(eq(storeVariants.aliasKey, from));
  await db.run(sql`DELETE FROM store_pair_decisions WHERE a_key = ${from} OR b_key = ${from}`);
  const [rule] = await db.select().from(merchantRules).where(eq(merchantRules.merchantKey, from));
  const [has] = await db.select().from(merchantRules).where(eq(merchantRules.merchantKey, to));
  if (rule && !has && rule.source === 'manual') await db.update(merchantRules).set({ merchantKey: to }).where(eq(merchantRules.merchantKey, from));
  else await db.delete(merchantRules).where(eq(merchantRules.merchantKey, from));
  await db.update(commitments).set({ merchantKey: to }).where(eq(commitments.merchantKey, from));
  await db.update(incomeSources).set({ merchantKey: to }).where(eq(incomeSources.merchantKey, from));
  await db.update(purchases).set({ merchantKey: to }).where(eq(purchases.merchantKey, from));
  await db.run(sql`UPDATE OR IGNORE settings SET key = replace(key, ${from}, ${to}) WHERE key LIKE ${'store.%' + from}`);
}
```
(Pair decisions are dropped rather than renamed: their `a_key < b_key` order would need re-sorting and an AI question
is cheap to ask again; a manual "not the same" answer is rare on a card-line key.) Remove the unused imports
(`inArray`, `settings`, `storePairDecisions`) if TypeScript flags them.

`repairs.ts`: run `const k = await rekeyCardRows(db);` before the receipt repair and return `{ receipts: r.repaired, rekeyed: k.rows }`.
The store list refreshes on the next screen query (the sync's `changes` already invalidate stores when a step reports work).

- [ ] **Step 4: Run the tests**

Run: `npx jest src/services/sync src/services/stores src/normalise`
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add src/services/sync
git commit -m "Shops repair: old card-line keys from every source get today's key; references follow"
```

---

### Task 8: Shops list — all-time total, this period, last visit

**Files:**
- Modify: `prototype/parts/4b-extra-screens.html` (#s-stores row) and the demo row data in `prototype/parts/7-js.html` (search `stores-list`); `prototype/parts/10-extra-i18n.html` (the "this period" pattern)
- Modify: `src/services/stores/purchases.ts` (`KeyTotals`, `unlinkedTotals`), `src/services/stores/queries.ts` (`StoreRow`, `CatalogRow`, `storeCatalog`, `listStores`, sort), `src/hooks/useStores.ts` (`storeRowView`), `src/components/StoreRow.tsx`, `src/data/demo/stores.ts`
- Test: `src/services/stores/__tests__/queries.test.ts`, `src/hooks/__tests__/useStores.test.ts` (or the file that tests `storeRowView`)

**Interfaces:**
- Produces: `KeyTotals.allCents: number`, `KeyTotals.allCount: number`; `StoreRow.allCents`, `StoreRow.allCount`; `StoreRowView.periodAmount: string | null`.

- [ ] **Step 1: Prototype** — in `#s-stores`' row template (the JS that fills `#stores-list` in `prototype/parts/7-js.html`),
show the amount as the all-time total and under it a small meta line `€ 12,40 this period` (class `t-meta ink-2`), or
`—` when the shop has nothing this period; the existing meta line "23 purchases · last 3 Oct" stays. Add the composed
sentence as a RULES / AR_RULES pair: English `'{amount} this period'` → Dutch `'{amount} deze periode'`, Arabic
`'{amount} هذه الفترة'` (follow the file's existing RULES pattern for an amount placeholder). Rebuild and regenerate
(Global Constraints).

- [ ] **Step 2: Write the failing tests**

`queries.test.ts` (append; use the file's helpers for inserting a bank row and the window):
```ts
// Shops repair Task 8: a shop last visited months ago shows what was spent there, not this period's €0.
test('a store row carries the all-time total and count beside this period', async () => {
  // one card row of €12.34 at name:LIDL on 2026-06-01; the window's cycle is 2026-09-24…2026-10-23
  const [row] = await listStores(db, { cycle: { start: '2026-09-24', end: '2026-10-23' }, today: '2026-10-03', sort: 'spend', query: '' });
  expect([row.allCents, row.allCount, row.cycleCents, row.lastDate]).toEqual([1234, 1, 0, '2026-06-01']);
});
```
`storeRowView` test:
```ts
test('the row shows the all-time amount, and this period only when there is any', () => {
  const v = storeRowView({ key: 'name:LIDL', name: 'Lidl', categoryKey: null, cycleCents: 0, yearCents: 1234, allCents: 1234, allCount: 1, count: 1, lastDate: '2026-06-01', sources: ['bank'] }, 'en');
  expect([v.amount, v.periodAmount]).toEqual(['€12.34', null]);
  expect(storeRowView({ key: 'k', name: 'X', categoryKey: null, cycleCents: 500, yearCents: 900, allCents: 900, allCount: 2, count: 2, lastDate: '2026-10-01', sources: ['bank'] }, 'en').periodAmount).toBe('€5.00 this period');
});
test('a shop with only a refund shows no spending amount', () => {
  const v = storeRowView({ key: 'k', name: 'X', categoryKey: null, cycleCents: 0, yearCents: 0, allCents: 0, allCount: 0, count: 0, lastDate: '2026-06-01', sources: ['bank'] }, 'en');
  expect(v.amount).toBe('—');
});
```

- [ ] **Step 3: Run them to see them fail**

Run: `npx jest src/services/stores src/hooks -t "all-time|this period|only a refund"`
Expected: FAIL — `allCents` undefined.

- [ ] **Step 4: Implement**

`purchases.ts` `unlinkedTotals`: add two aggregates to the SELECT (after the year count) and to `Row` / the mapping:
```ts
      coalesce(sum(-amount_cents), 0),
      coalesce(sum(CASE WHEN amount_cents < 0 THEN 1 ELSE 0 END), 0),
```
mapped as `allCents: Number(allCents), allCount: Number(allCount)` (note `spends` already counts the negative rows over
all time — reuse it as `allCount` instead of a new column if identical: `allCount: Number(spends)`).
`queries.ts`: `StoreRow` and `CatalogRow` gain `allCents: number; allCount: number`; `Acc` gains them; in the totals
loop `a.allCents += t.allCents; a.allCount += t.allCount;`; in the ledgers loop `a.allCents += p.cents; if (p.status !== 'refunded') a.allCount++;`;
copy them into `rows.push` and `listStores`' mapping. Sort `spend: (a, b) => b.allCents - a.allCents || b.cycleCents - a.cycleCents || byName(a, b)`.
`useStores.ts` `storeRowView`:
```ts
    meta: storeMeta(r.allCount, formatDay(r.lastDate, 'en'), lang),
    amount: r.allCents > 0 ? formatCents(r.allCents, { lang }) : '—',
    periodAmount: r.cycleCents > 0 ? thisPeriod(formatCents(r.cycleCents, { lang }), lang) : null,
```
where `thisPeriod` is the composed helper the generator produced for the Step 1 rule (in `src/i18n/compose.ts`; add
it there the way `storeMeta` is written if the generator only produced the pattern). `StoreRow.tsx` renders
`periodAmount` under the amount as `<Txt style="meta" color={color['ink-2']}>` when not null. `src/data/demo/stores.ts`:
give each demo store `allCents` / `allCount` (its year figures are fine).

- [ ] **Step 5: Run the tests, the perf suite and the drift check**

Run: `npx jest src/services/stores src/hooks src/components src/screens/__tests__/Stores* && npx jest src/hooks/__tests__/hooks.perf.test.ts -i && node tools/design-sync/check-drift.mjs`
Expected: PASS; `useStores` within 50 ms / 30 statements; `no drift`.

- [ ] **Step 6: Visual references and commit**

Run `node tools/design-sync/capture-run.mjs`; keep only the Stores screens' changed PNGs (`git checkout -- <other pngs>`).
```bash
git add prototype i18n design src tools/design-sync
git commit -m "Shops repair: the shops list shows the all-time total, this period and the last visit"
```

---

### Task 9: Shop detail — any period

**Files:**
- Modify: `prototype/parts/4b-extra-screens.html` (#s-store-detail: a Period chip under the figure), `prototype/parts/10-extra-i18n.html` if new words
- Modify: `src/components/sheets/TxFilter.tsx` (`periodOptions` gains months), `src/engine/cycle.ts` (`periodRange` gains `month:YYYY-MM`), `src/services/stores/queries.ts` (`storeDetail` gains `period`), `src/hooks/useStoreDetail.ts`, `src/screens/StoreDetail.tsx`
- Test: `src/engine/__tests__/cycle.test.ts`, `src/services/stores/__tests__/queries.test.ts`, `src/screens/__tests__/StoreDetail.test.tsx`

**Interfaces:**
- Consumes: `periodRange`, `periodOptions`, `openSheet('tx-filter', { title, options, selected, onPick })`.
- Produces: `type TxPeriod = 'this' | 'last' | 'months3' | 'year' | 'all' | \`month:${string}\``; `periodOptions(payday, now, lang, { months?: number })`; `storeDetail(db, key, { cycle, today, period?: { from: string; to: string } | null })` returning `periodCents: number` and purchases / topItems within the period.

- [ ] **Step 1: Prototype** — `#s-store-detail`: a filter chip "Everything" (the `chip filter` style Transactions uses)
above the purchases; its sheet is the existing Sheet/TxFilter with the period list plus the last 24 months by name
("September 2026"). Rebuild and regenerate.

- [ ] **Step 2: Write the failing tests**

`cycle.test.ts`:
```ts
test('a named month is its calendar days', () => {
  expect(periodRange('month:2026-06', 24, new Date('2026-10-03T12:00:00'))).toEqual({ from: '2026-06-01', to: '2026-06-30' });
});
```
`queries.test.ts`:
```ts
test('a store detail over a period counts only that period', async () => {
  // purchases at name:LIDL on 2026-06-01 (€12.34) and 2026-09-30 (€5.00)
  const d = await storeDetail(db, 'name:LIDL', { cycle: { start: '2026-09-24', end: '2026-10-23' }, today: '2026-10-03', period: { from: '2026-06-01', to: '2026-06-30' } });
  expect([d!.periodCents, d!.purchases.map((p) => p.date)]).toEqual([1234, ['2026-06-01']]);
});
```
`StoreDetail.test.tsx`: press the Period chip, assert `openSheet` was called with `'tx-filter'` and options that include
`month:2026-06` (mock `useOverlay`'s `openSheet` as the Transactions test does).

- [ ] **Step 3: Run them to see them fail**

Run: `npx jest src/engine src/services/stores src/screens/__tests__/StoreDetail.test.tsx -t "month|period"`
Expected: FAIL.

- [ ] **Step 4: Implement**

`cycle.ts`:
```ts
export type TxPeriod = 'this' | 'last' | 'months3' | 'year' | 'all' | `month:${string}`;
// in periodRange, first line after `const today`:
  if (p.startsWith('month:')) { const [y, m] = p.slice(6).split('-').map(Number); return { from: toIso(new Date(y, m - 1, 1)), to: toIso(new Date(y, m, 0)) }; }
```
`TxFilter.tsx` `periodOptions(payday, now, lang, o: { months?: number } = {})`: after the five periods append, when
`o.months`, one option per month back from the current one: `{ key: \`month:${yyyy}-${mm}\`, label: monthYear(…, lang) }`
using the existing month-name helper from `src/lib/dates.ts` (`grep -n "export function month" src/lib/dates.ts`).
`queries.ts` `storeDetail`: accept `period?: { from: string; to: string } | null`; `const inPeriod = o.period ? ledger.purchases.filter((p) => within(p, o.period!.from, o.period!.to)) : ledger.purchases;`
return `periodCents: sum(inPeriod)`, `purchases: inPeriod`, and compute `topItems` from the receipts / purchases of
`inPeriod` only (filter `ledger.receiptIds` / `purchaseIds` to those `inPeriod` references). Months bars and the
year figures stay as they are.
`useStoreDetail.ts`: hold `const [period, setPeriod] = useState<TxPeriod>('all')`, pass
`period: periodRange(period, payday, now)` into the query and the query key; expose `period`, `setPeriod`,
`periodLabel` and `periodAmount` (`formatCents(periodCents)`) on the view.
`StoreDetail.tsx`: the chip calls `openSheet('tx-filter', { title: t('period', lang), options: periodOptions(payday, now, lang, { months: 24 }), selected: period, onPick: (k) => setPeriod(k as TxPeriod) })`.

- [ ] **Step 5: Run the tests, perf and drift**

Run: `npx jest src/engine src/services/stores src/hooks src/screens src/components/sheets && npx jest src/hooks/__tests__/hooks.perf.test.ts -i && node tools/design-sync/check-drift.mjs`
Expected: PASS; `useStoreDetail` within budget; `no drift`.

- [ ] **Step 6: Visual references and commit**

```bash
node tools/design-sync/capture-run.mjs   # keep only the StoreDetail PNGs
git add prototype i18n design src tools/design-sync
git commit -m "Shops repair: a shop's page filters by any period, months included"
```

---

### Task 10: Receipt screen lists every item

**Files:**
- Modify: `prototype/parts/3-scan-plan.html:49-70` (#s-receipt-detail: every item, merged duplicates, no "… N more")
- Create: `src/services/receipts/groupItems.ts`
- Modify: `src/screens/ReceiptDetail.tsx`, `src/i18n/compose.ts` (remove `moreItems` if unused elsewhere)
- Test: `src/services/receipts/__tests__/groupItems.test.ts`, `src/screens/__tests__/ReceiptDetail.test.tsx`

**Interfaces:**
- Produces: `export interface ItemGroup { key: string; ids: number[]; name: string; count: number; priceCents: number; qty: number; kind: string | null; discount: boolean }`; `export function groupItems(items: ReceiptDetail['items']): ItemGroup[]`.

- [ ] **Step 1: Prototype** — `#s-receipt-detail`: list all 14 demo items; two identical lines become one row
"2 × …" with the summed price; remove the "… 9 more" row. Rebuild and regenerate.

- [ ] **Step 2: Write the failing tests**

`groupItems.test.ts`:
```ts
import { groupItems } from '../groupItems';
const it = (id: number, name: string, priceCents: number, discount = false) => ({ id, name, qty: 1, kind: 'nonfood', priceCents, discount, needsReview: false, productId: null, subcategoryId: null, canonicalName: null });
test('identical lines merge with a count; a discount stays its own row under its item', () => {
  const g = groupItems([it(1, 'Kinder jurk', 699), it(2, 'Kinder jurk', 699), it(3, 'Korting', 100, true), it(4, 'Melk', 199)]);
  expect(g.map((x) => [x.name, x.count, x.priceCents, x.discount])).toEqual([['Kinder jurk', 2, 1398, false], ['Korting', 1, 100, true], ['Melk', 1, 199, false]]);
});
test('the same name at another price is another row', () => {
  expect(groupItems([it(1, 'Melk', 199), it(2, 'Melk', 219)])).toHaveLength(2);
});
```
`ReceiptDetail.test.tsx` (append; reuse the file's receipt fixture builder):
```ts
test('a 40-line receipt lists every line and no "more" row', async () => {
  // a receipt with 40 distinct items
  expect(queryByText(/more$/)).toBeNull();
  expect(getAllByTestId('receipt-item')).toHaveLength(40);
});
```
(If `ReceiptItemRow` has no testID, add `testID="receipt-item"` to its root.)

- [ ] **Step 3: Run them to see them fail**

Run: `npx jest src/services/receipts src/screens/__tests__/ReceiptDetail.test.tsx`
Expected: FAIL.

- [ ] **Step 4: Implement** — `groupItems.ts`:
```ts
import type { ReceiptDetail } from '@/data/repos/receipts';

export interface ItemGroup { key: string; ids: number[]; name: string; count: number; priceCents: number; qty: number; kind: string | null; discount: boolean }

// Shops repair Part 4: identical consecutive-or-not lines (same printed name, same unit price, not a discount) are one
// row with a count; a discount line stays its own row, right where it was printed (under the item it lowers).
export function groupItems(items: ReceiptDetail['items']): ItemGroup[] {
  const out: ItemGroup[] = [];
  const byKey = new Map<string, ItemGroup>();
  for (const i of items) {
    const key = i.discount ? `d${i.id}` : `${i.name}\u0000${i.priceCents}\u0000${i.qty}`;
    const g = byKey.get(key);
    if (g && !i.discount) { g.ids.push(i.id); g.count++; g.priceCents += i.priceCents; continue; }
    const n: ItemGroup = { key: String(i.id), ids: [i.id], name: i.name, count: 1, priceCents: i.priceCents, qty: i.qty, kind: i.kind, discount: i.discount };
    byKey.set(key, n);
    out.push(n);
  }
  return out;
}
```
`ReceiptDetail.tsx`: delete `VISIBLE_ROWS`, `visible`, `hiddenCount` and the "more" row; render
`groupItems(receipt.items).map((g) => <ReceiptItemRow key={g.key} name={…} qty={g.count > 1 ? \`${formatCount(g.count, { lang })}×\` : g.qty > 1 ? \`${formatCount(g.qty, { lang })}×\` : undefined} … priceCents={g.priceCents} discount={g.discount} />)`.
A weighed line (`!Number.isInteger(g.qty)`) shows its weight as the qty label, `${formatCount(g.qty, { lang })} kg`
(spec Part 5.5: weighed items show their kilograms; the line total is the price). Drop `moreItems` from the import (and from `compose.ts` if nothing else uses it: `grep -rn moreItems src`).

- [ ] **Step 5: Run the tests and drift**

Run: `npx jest src/services/receipts src/screens src/components && node tools/design-sync/check-drift.mjs`
Expected: PASS; `no drift`.

- [ ] **Step 6: Visual references and commit**

```bash
node tools/design-sync/capture-run.mjs   # keep only the receipt-detail PNGs
git add prototype i18n design src tools/design-sync
git commit -m "Shops repair: the receipt screen lists every item, identical lines merged"
```

---

### Task 11: Item names in the app language

**Files:**
- Create: `src/integrations/llm/prompts/productNames.ts`, `src/integrations/receipts/productNames.ts`, `src/i18n/itemName.ts`
- Modify: `src/data/repos/receipts.ts` (`getReceipt` joins product names), `src/screens/ReceiptDetail.tsx`, `src/components/ReceiptItemRow.tsx` (a `sub` line), `src/services/sync/syncReceipts.ts` and `src/services/sync/steps/repairs.ts` (run `translateProducts` after classification), `src/hooks/useStoreDetail.ts` (items)
- Modify: `prototype/parts/3-scan-plan.html` (item row with the printed line small under the name)
- Test: `src/integrations/receipts/__tests__/productNames.test.ts`, `src/i18n/__tests__/itemName.test.ts`, `src/screens/__tests__/ReceiptDetail.test.tsx`

**Interfaces:**
- Consumes: Task 1 `products.nameEn`, `products.nameAr`; `generate`, `modelReady` (as `classify.ts` imports them).
- Produces: `export async function translateProducts(db: Db, opts?: { fetchImpl?: typeof fetch }): Promise<number>`; `export function itemName(i: { name: string; canonicalName: string | null; nameEn: string | null; nameAr: string | null }, lang: Lang): { main: string; printed: string | null }`; `ReceiptDetail.items[n].nameEn / nameAr`.

- [ ] **Step 1: Prototype** — receipt item rows show the English name with the printed Dutch line under it in
`t-meta ink-2` (e.g. "Fresh figs" / "Vijgen vers"); Dutch shows only the printed line. Rebuild and regenerate.

- [ ] **Step 2: Write the failing tests**

`itemName.test.ts`:
```ts
import { itemName } from '../itemName';
const fig = { name: 'Vijgen vers', canonicalName: 'vijg', nameEn: 'Fresh figs', nameAr: 'تين طازج' };
test('a translated product shows in the language with the print under it', () => {
  expect(itemName(fig, 'en')).toEqual({ main: 'Fresh figs', printed: 'Vijgen vers' });
  expect(itemName(fig, 'ar')).toEqual({ main: 'تين طازج', printed: 'Vijgen vers' });
  expect(itemName(fig, 'nl')).toEqual({ main: 'Vijgen vers', printed: null });
});
test('no product or no AI: the word list, then the print; never empty', () => {
  expect(itemName({ name: 'Kinder jurk-0521900', canonicalName: null, nameEn: null, nameAr: null }, 'en').main).toBeTruthy();
});
```
`productNames.test.ts`:
```ts
import { makeTestDb } from '@/data/__tests__/testDb';
import { seedTaxonomy } from '@/data/seed';
import { products } from '@/data/schema';
import { setTaskConfig } from '@/integrations/model';
import { translateProducts } from '../productNames';
jest.mock('@/integrations/llm/secrets', () => ({ getApiKey: async () => 'sk' }));

async function withProduct() {
  const { db } = makeTestDb(); await seedTaxonomy(db);
  const [sub] = await db.select().from(require('@/data/schema').subcategories).limit(1);
  await db.insert(products).values({ subcategoryId: sub.id, canonicalName: 'vijg', unit: 'pc', createdAt: 't' });
  return db;
}
test('untranslated products get their English and Arabic names in one request; brand names kept', async () => {
  const db = await withProduct();
  await setTaskConfig(db, 'itemKinds', { providerId: 'deepseek', baseUrl: 'https://x/v1', model: 'm' });
  const bodies: any[] = [];
  const fetchImpl = (async (_u: string, init: any) => { bodies.push(JSON.parse(init.body)); return { ok: true, status: 200, json: async () => ({ choices: [{ message: { content: JSON.stringify([{ canonical: 'vijg', name_en: 'Fresh figs', name_ar: 'تين طازج' }]) } }] }) }; }) as any;
  expect(await translateProducts(db, { fetchImpl })).toBe(1);
  expect((await db.select().from(products)).map((p) => [p.nameEn, p.nameAr])).toEqual([['Fresh figs', 'تين طازج']]);
  expect(await translateProducts(db, { fetchImpl })).toBe(0);
  expect(bodies).toHaveLength(1);
});
test('no model set up: nothing is sent', async () => {
  const db = await withProduct();
  const fetchImpl = jest.fn() as any;
  expect(await translateProducts(db, { fetchImpl })).toBe(0);
  expect(fetchImpl).not.toHaveBeenCalled();
});
```
(Match the model reply wrapper to what `classify.test.ts` uses for `itemKinds` — copy its fetch stub shape exactly.)

- [ ] **Step 3: Run them to see them fail**

Run: `npx jest src/i18n/__tests__/itemName.test.ts src/integrations/receipts/__tests__/productNames.test.ts`
Expected: FAIL — modules not found.

- [ ] **Step 4: Implement**

`src/integrations/llm/prompts/productNames.ts`:
```ts
import { z } from 'zod';
import { system, user, type ModelMessage } from '@/integrations/model/types';

// Shops repair Part 5: a grocery product's name in English and Arabic, for the receipt screens in those languages.
export const PRODUCT_NAMES_PROMPT = {
  version: 'productNames@v1',
  system: `You translate Dutch grocery product names into English and Arabic for a shopping app.
- Input: PRODUCTS, each a Dutch canonical product name and one line as the receipt printed it.
- name_en: short natural English, sentence case ("Fresh figs", "Semi-skimmed milk", "Children's dress").
- name_ar: short natural Modern Standard Arabic.
- Keep brand and product-line names exactly as printed (Coca-Cola, Milka, Lidl, AH, Jumbo, Hak); translate only the generic words.
- One answer per input, same "canonical" value. Return only JSON matching SCHEMA.`,
} as const;
const SCHEMA = '[{"canonical":string,"name_en":string,"name_ar":string}]';
export const ProductNamesSchema = z.array(z.object({ canonical: z.string(), name_en: z.string().min(1), name_ar: z.string().min(1) }));
// Data minimisation (§4.2): product names and one printed line each — nothing about the owner.
export const buildProductNameMessages = (items: { canonical: string; printed: string }[]): ModelMessage[] => [
  system(PRODUCT_NAMES_PROMPT.system), user(JSON.stringify({ PRODUCTS: items, SCHEMA })),
];
```
`src/integrations/receipts/productNames.ts`:
```ts
import { and, eq, isNull, ne } from 'drizzle-orm';
import type { Db } from '@/data/db';
import { products, receiptItems } from '@/data/schema';
import { generate } from '@/integrations/model';
import { modelReady } from '@/integrations/ai/route';
import { buildProductNameMessages, PRODUCT_NAMES_PROMPT, ProductNamesSchema } from '@/integrations/llm/prompts/productNames';
import { log } from '@/lib/log';

const BATCH = 50;

/** Products with no English/Arabic name get one, 50 per request, on the itemKinds model; returns how many were named. */
export async function translateProducts(db: Db, opts: { fetchImpl?: typeof fetch } = {}): Promise<number> {
  if (!(await modelReady(db, 'itemKinds'))) return 0;
  let named = 0;
  for (;;) {
    const todo = await db.select({ id: products.id, canonical: products.canonicalName }).from(products).where(and(isNull(products.nameEn), ne(products.canonicalName, 'new'))).limit(BATCH);
    if (!todo.length) return named;
    const printed = new Map<number, string>();
    for (const p of todo) {
      const [line] = await db.select({ name: receiptItems.name }).from(receiptItems).where(eq(receiptItems.productId, p.id)).limit(1);
      printed.set(p.id, line?.name ?? p.canonical);
    }
    let rows;
    try {
      rows = (await generate(db, { task: 'itemKinds', promptVersion: PRODUCT_NAMES_PROMPT.version, messages: buildProductNameMessages(todo.map((p) => ({ canonical: p.canonical, printed: printed.get(p.id)! }))), output: { json: ProductNamesSchema }, maxTokens: 60 * todo.length + 200 }, { fetchImpl: opts.fetchImpl })).data;
    } catch (e) {
      log.warn('productNames failed', String(e).slice(0, 120));
      return named;
    }
    const by = new Map(rows.map((r) => [r.canonical, r]));
    let progress = 0;
    for (const p of todo) {
      const r = by.get(p.canonical);
      if (!r) continue;
      await db.update(products).set({ nameEn: r.name_en, nameAr: r.name_ar }).where(eq(products.id, p.id));
      named++; progress++;
    }
    if (!progress) return named; // the model answered none of them: try again next sync, never loop
  }
}
```
(Check `NEW_PRODUCT` in classify.ts — use that constant instead of `'new'` if it differs. If the per-product
`printed` lookup flags the plan guard, read the printed lines for the batch in one `IN (json_each)` query.)

`src/i18n/itemName.ts`:
```ts
import type { Lang } from '@/state/session';
import { trName } from './index';

// Shops repair Part 5: a receipt line in the app language. A product with a translation shows it, the printed line
// small under it (it still matches the paper); otherwise the word list (trName), then the print as it is.
export function itemName(i: { name: string; canonicalName: string | null; nameEn: string | null; nameAr: string | null }, lang: Lang): { main: string; printed: string | null } {
  const translated = lang === 'en' ? i.nameEn : lang === 'ar' ? i.nameAr : null;
  if (translated) return { main: translated, printed: i.name };
  return { main: trName(i.name, lang), printed: null };
}
```
`getReceipt`: left-join `products` on `receiptItems.productId` and add `nameEn`, `nameAr` to each item (one query; keep
`orderBy(asc(receiptItems.id))`). `ReceiptItemRow` gains an optional `sub?: string` shown under the name in meta
style. `ReceiptDetail.tsx` (with Task 10's groups carrying the first item's names): `const n = itemName(first, lang)`,
`name={n.main}`, `sub={n.printed ?? undefined}`. Run `translateProducts(db)` after `classifyPending` in
`syncReceipts.ts` (inside the `if (inserted)` block, with `.catch` like its neighbours) and in `runRepairs`, and once
per sync as backfill in `runRepairs` (it returns 0 at once when nothing is left).

- [ ] **Step 5: Run the tests and drift**

Run: `npx jest src/i18n src/integrations src/screens src/services/sync src/hooks/__tests__/hooks.perf.test.ts -i && node tools/design-sync/check-drift.mjs`
Expected: PASS (the model boundary test included); `no drift`.

- [ ] **Step 6: Visual references and commit**

```bash
node tools/design-sync/capture-run.mjs   # keep only the receipt-detail PNGs
git add prototype i18n design src tools/design-sync
git commit -m "Shops repair: receipt items in the app language, the printed Dutch line under them"
```

---

### Task 12: Categories and prices reviewed; batched item reads

**Files:**
- Modify: `src/integrations/receipts/classify.ts` (`findAlias` per item → one batched read)
- Test: `src/integrations/receipts/__tests__/classify.test.ts`, `src/services/stores/__tests__/queries.test.ts`, `src/hooks/__tests__/hooks.perf.test.ts`

**Interfaces:**
- Produces: `async function findAliases(db: Db, norms: string[]): Promise<Map<string, { productId: number; canonicalName: string; subcategoryId: number }>>` (classify.ts, internal).

- [ ] **Step 1: Write the failing tests**

`hooks.perf.test.ts` — next to the 200-row post-processing case:
```ts
  test('classifying 200 receipt items reads products in a batch', async () => {
    const t = await timeFn('receipts.classify200', () => classifyPending(seed.db), 1);
    record('sync: classify pending receipt items', '-', t, BUDGET.postProcessMs);
    expect(t.stmts).toBeLessThanOrEqual(40);
  });
```
(Reset 200 receipt items to unclassified first, the way the 200-row case resets transactions:
`raw.prepare('update receipt_items set product_id = null, item_kind = null where id in (select id from receipt_items order by id desc limit 200)').run();`.)
`classify.test.ts`:
```ts
// Shops repair Task 12: prices — the line total is what the item cost; a weighed line keeps its price per kg.
test('a weighed line keeps qty in kg and its unit price; the line total is qty × unit price', async () => { /* insertReceipt with { name: 'Bananen', qty: 1.234, unitPriceCents: 199, lineTotalCents: 246 } → getReceipt → qty 1.234, priceCents 246 */ });
```
Write the body with the file's `insertReceipt` helper and assert exactly those values.
`queries.test.ts`:
```ts
test('a purchase seen as a receipt and as its bank row counts once', async () => { /* a card row €6.74 at name:LIDL linked to a Lidl receipt of €6.74 → listStores row allCount 1, allCents 674 */ });
test('a merged store keeps the category of the store it was merged into', async () => { /* mergeStores(name:LIDL ← name:LIDL VEGHEL) → storeDetail(name:LIDL).categoryKey is name:LIDL's */ });
```
(Use the existing `mergeStores` helper from `src/services/stores/manual.ts`.)

- [ ] **Step 2: Run them to see them fail**

Run: `npx jest src/integrations/receipts/__tests__/classify.test.ts src/services/stores src/hooks/__tests__/hooks.perf.test.ts -i -t "batch|weighed|counts once|merged store"`
Expected: the perf case FAILs on statements; the behaviour tests pass or fail on wiring (they pin behaviour). A
behaviour test that fails on real behaviour is a bug: fix it at its cause in this task.

- [ ] **Step 3: Implement** — in `classifyItems`, replace the per-item `findAlias` loop with one read:
```ts
  const norms = [...new Set(items.map((it) => nameNorm(it.name)).filter(Boolean))];
  const hits = await findAliases(db, norms);
  for (const it of items) {
    const norm = nameNorm(it.name);
    const hit = norm ? hits.get(norm) : undefined;
    if (!hit) { misses.push({ ...it, norm }); continue; }
    await writeItem(db, it.receiptItemId, it.name, { productId: hit.productId, canonicalName: hit.canonicalName, subcategory: nameOfSub.get(hit.subcategoryId) ?? '', subcategoryId: hit.subcategoryId, source: 'alias', review: false });
    out.classified++;
  }
```
and `findAliases` as one `select … from product_aliases join products … where name_norm IN (select value from json_each(?))`
returning the same fields `findAlias` returns (read `findAlias` and keep its join and columns). Keep `findAlias` if
other callers use it.

- [ ] **Step 4: Run the tests**

Run: `npx jest src/integrations/receipts src/services/stores src/hooks/__tests__/hooks.perf.test.ts -i`
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add src/integrations/receipts src/services/stores src/hooks
git commit -m "Shops repair: item categories read in a batch; prices, single counting and merged categories pinned"
```

---

### Task 13: Performance B review follow-ups

**Files:**
- Create: `src/lib/fonts.android.ts`
- Modify: `tools/bundle-check.mjs`, `src/services/stores/manual.ts:21`, `src/services/backup/__tests__/crypto.test.ts`, `src/services/stores/purchases.ts:140`
- Test: `src/lib/__tests__/fonts.test.ts`, `src/services/stores/__tests__/manual.test.ts`

- [ ] **Step 1: Write the failing tests**

`fonts.test.ts` (append):
```ts
// Performance B review: Android embeds the faces (app.json), so its bundle requires none of the TTFs.
test('the Android module carries no font assets', () => {
  const android = require('../fonts.android');
  expect(android.FONTS).toEqual({});
  expect(android.fontsToLoad()).toEqual({});
});
```
`crypto.test.ts` (append):
```ts
test('KMP2: an appended chunk, a cut inside a chunk, or a short tail never restores', async () => {
  const blob = await encrypt(bytes(3000), 'pw', { chunk: 1024 });
  const extra = new Uint8Array(blob.length + 1040); extra.set(blob); extra.set(blob.slice(36, 36 + 1040), blob.length);
  await expect(decrypt(extra, 'pw')).rejects.toBeInstanceOf(BackupError);
  await expect(decrypt(blob.slice(0, 36 + 1040 + 500), 'pw')).rejects.toBeInstanceOf(BackupError);
  await expect(decrypt(blob.slice(0, blob.length - 5), 'pw')).rejects.toBeInstanceOf(BackupError);
});
```
`manual.test.ts` (append; insert two rows of one key with different display names, the newer second by date but first by id):
```ts
test('a store with no rule shows its newest row's name', async () => {
  // rows at name:X: id 1 '2026-09-01' "Old Name", id 2 '2026-08-01' "Older"… expect currentName → the 2026-09-01 row's name
});
```
Write it with the file's helpers; the function under test is the one `manual.ts:15-22` defines (export it as
`currentName` for the test if it is not exported).

- [ ] **Step 2: Run them to see them fail**

Run: `npx jest src/lib/__tests__/fonts.test.ts src/services/backup/__tests__/crypto.test.ts src/services/stores/__tests__/manual.test.ts`
Expected: the fonts and manual tests FAIL; the crypto test passes (it pins verified behaviour — keep it).

- [ ] **Step 3: Implement**

`src/lib/fonts.android.ts`:
```ts
// Performance B review: Android has the 16 faces embedded by the expo-font plugin (app.json), so nothing is required
// as a Metro asset here (src/lib/fonts.ts keeps them for web and iOS).
export const FONTS: Record<string, number> = {};
export function fontsToLoad(): Record<string, number> { return {}; }
```
`tools/bundle-check.mjs`: expect `fonts.length === 0` (theme faces as Metro assets on Android) and, when
`android/app/src/main/assets/fonts` exists, exactly the 16 embedded files there; update the console line and the exit
condition accordingly.
`manual.ts:21`: `.where(inArray(transactions.merchantKey, members)).orderBy(desc(transactions.bookingDate), desc(transactions.id)).limit(1);` (import `desc`).
`purchases.ts:140`: `buildLedgers` with `only == null` always passes `linkedOnly` from its one caller; replace the line with
`if (only == null) txs = await linkedRows(db);` and delete the `opts.linkedOnly` option if nothing else passes it
(`grep -rn "linkedOnly" src`), updating `storeCatalog`'s call.

- [ ] **Step 4: Run the tests and the bundle check**

Run: `npx jest src/lib src/services/backup src/services/stores src/hooks/__tests__/hooks.perf.test.ts -i && node tools/bundle-check.mjs`
Expected: PASS; bundle check exit 0 with `fonts: 0` and the JS bundle about 2 MB smaller in assets.

- [ ] **Step 5: Commit**

```bash
git add src/lib tools/bundle-check.mjs src/services/stores src/services/backup
git commit -m "Performance B review follow-ups: fonts once on Android, stable store name, tamper tests, no dead scan"
```

---

### Task 14: Full verification, live check with the owner, status

**Files:**
- Modify: `docs/STATUS.md`

- [ ] **Step 1: Full suite and gates**

Run: `npx jest > "$TEMP/full.txt" 2>&1; grep -E "^Tests:|^FAIL" "$TEMP/full.txt"`
Expected: all pass except `oauth.test.ts`; perf tests pass serially (`npx jest src/hooks/__tests__/hooks.perf.test.ts -i`).
Run: `node tools/design-sync/check-drift.mjs` → `no drift`; the visual gate → no new failure outside Stores,
StoreDetail and ReceiptDetail (whose references were re-captured).

- [ ] **Step 2: Live check on kompas-p8 with the owner** (rebuild as Task 4 Step 1, one Metro):
  1. Settings → Receipts: Lidl, AH, Jumbo connected, each with a last sync.
  2. After a sync: the 3 Oct €49.93 and 6 Sep €86.83 Lidl receipts show their real lines, merged where identical, and
     the lines add up to the total; English shows translated names with the Dutch print under them.
  3. Shops: Lidl appears once (its bank rows joined), with its all-time total, this period and last visit; no
     "Bea Google Pay …" rows; a shop's page filters by "June 2026".
  Screenshot each with `adb exec-out screencap -p`, read them, and report what was seen.

- [ ] **Step 3: Status and commit** (the PR description, when the owner asks for the PR, states that Performance B's
backup yields on the JS thread — commit 76b1bbb's "off the JS thread" is not rewritten; spec Part 6.5)

In `docs/STATUS.md` replace the "Next (owner, 3 Oct): a deep review of shops and receipts …" line with a done entry for
branch `shops-repair` (what changed, the live check result), and add "Receipt-source adapter conversion (spec + plan
to write next)" as item 1 of "Not started".
```bash
git add docs/STATUS.md
git commit -m "Shops repair: status"
```
