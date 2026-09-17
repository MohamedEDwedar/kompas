# Kompas Phase 7 — Lidl Plus, Albert Heijn and the receipt-source registry Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Receipts from the Lidl Plus app and the Albert Heijn Bonuskaart arrive on the phone at the next app open through one `ReceiptSource` interface, get items, kinds and a bank match like photographed receipts, and a broken store client degrades to the photo path with exactly one inbox alert.

**Architecture:** `src/integrations/receipts/` gains a `ReceiptSource` interface, a registry (`photo`, `lidl`, `ah`, `mail`) and two TypeScript clients ported from the community Python projects (token refresh, receipt list, receipt detail only). One-time logins run in a `react-native-webview` that intercepts the OAuth redirect; refresh tokens live in SecureStore. `syncReceipts()` in the SyncOrchestrator iterates the registry and hands every receipt to the existing Phase 4 pipeline (upsert → kinds → match). Settings → Bonnen and the WebView login screen (built on demo data in D3) are wired to the registry. A `receipt_sources` table tracks status, last sync, last error and consecutive failures.

**Tech Stack:** react-native-webview, expo-secure-store, `fetch`, zod, drizzle-orm (one new table + migration), jest-expo with recorded JSON fixtures under `tests/fixtures/stores/`.

**Spec:** `docs/superpowers/specs/2026-09-17-kompas-app-design.md` §5–§6 (Phase 7); `kompas-phone-spec.md` §9.2, §9.3, §9.5, §7 (step 3, 6 h throttle), §16.6, §24.2, §17 Phase 7, §21 (Lidl/AH references); `kompas-ui-spec.md` §5.51 and the WebView login row of §5.50/§5.53; prototype `4-insights-settings.html` lines 175–205 (`Screen/SettingsReceipts`, `Screen/WebViewLogin`).

## Global Constraints

- Scope per `docs/DECISIONS.md` #14: Lidl Plus and Albert Heijn only. Plus and Aldi have no usable app API and stay on the photo path; bol.com and Amazon arrive through the mail integration (Phase 6c). Jumbo is Phase 9.
- Names of repositories, hooks, composers or engine helpers that this plan uses but no earlier plan defines are created in the task that first uses them, with the signature given at the use site, in the module named there; do not invent a different name for the same thing.
- Unofficial APIs (phone spec §16.6): they violate the retailers' terms and can change any day. Single user, low frequency, **max 1 retry per sync**, never a tight loop. Every failure degrades to the photo path. Endpoints, headers and the OAuth parameters are taken from the referenced projects (`ilidl`, `Andre0512/lidl-plus`, the AH gist), **not guessed**; each client file cites the upstream file and commit it mirrors.
- **Never commit real tokens, cookies, account ids or personal receipts.** Fixtures under `tests/fixtures/stores/` are recorded by the owner from their own session and anonymised (names of items may stay; ids, card numbers and store addresses are replaced). `.gitignore` gets `tests/fixtures/stores/**/raw-*.json`.
- Receipts never change spend totals (§9.5): totals come from `transactions`; a store receipt only adds items and a link.
- Dedupe key is `UNIQUE(source, external_id)` on `receipts` (already in the schema from Stage 0/Phase 4). Re-syncing inserts 0 duplicates.
- Sync throttle: a source syncs when `force || sinceLast(source) > 6 h`, inside `runSync` step 3 (phone spec §7). The orchestrator's per-step try/catch stays; a source failure never stops the rest of the sync.
- Strings only via `t(id)` / composers in `src/i18n/compose.ts`; no inline text; no hex outside `theme/`. The D3 screens already exist and pass the visual test; this phase only changes the data they read. `npm run drift` and the visual test must stay green at the end of every task.
- Interfaces assumed from earlier phases (adopt the existing names if they differ; do not create parallel ones): `NormalisedReceipt` = the §9.1 JSON shape as a zod-validated TS type (`src/integrations/receipts/types.ts`, Phase 4); `upsertReceipt(db, r: NormalisedReceipt & { source: string; externalId: string | null; imagePath?: string }): Promise<{ id: number; inserted: boolean }>`; `classifyReceiptItems(db, receiptId)`; `matchReceipt(db, receiptId)`; `rematchReceipts(db)` (Phase 4); `raiseAlert(db, { kind, title, body, link?, tone })` idempotent per `(kind, dedupeKey)` and `NotificationScheduler` (Phase 6a); `runSync(trigger)` with `sinceLast(key)` / `markSynced(key)` helpers over `sync_runs` (Phase 5); `secrets.get/set/delete(key)` over expo-secure-store (Phase 5, `src/integrations/secrets/secureStore.ts`); `log` (Stage 0).
- Commit after every task with the attribution lines from the session's system reminder.

## File structure created by this phase

```
src/integrations/receipts/source.ts            ReceiptSource interface, SourceHealth, registry helpers
src/integrations/receipts/registry.ts          receiptSources: [photo, lidl, ah, mail]
src/integrations/receipts/photo.ts             the always-on source (auth 'none', no sync)
src/integrations/receipts/lidl/client.ts       token refresh + list + detail (fetch)
src/integrations/receipts/lidl/normalise.ts    Lidl JSON/HTML → NormalisedReceipt
src/integrations/receipts/lidl/index.ts        ReceiptSource implementation
src/integrations/receipts/ah/client.ts · normalise.ts · index.ts
src/integrations/receipts/oauth.ts             buildAuthUrl / parseRedirect / PKCE helpers shared by lidl + ah
src/integrations/receipts/__tests__/           client, normalise, registry and sync tests
src/app/sync/syncReceipts.ts                   iterates the registry; failure counters; alert
src/data/schema.ts (+ migration)               receipt_sources table
src/data/repos/receiptSources.ts               status rows for Settings → Bonnen
src/hooks/useReceiptSources.ts                 rows for the settings screen (real data replaces demo)
src/screens/WebViewLogin.tsx                   real WebView behind the D3 screen
tests/fixtures/stores/lidl/ · ah/              recorded, anonymised JSON (+ HTML if NL detail is HTML)
docs/stores.md                                 how to refresh fixtures and bump App-Version; token hygiene
```

---

### Task 1: `ReceiptSource` interface, registry and the `receipt_sources` table

**Files:**
- Create: `src/integrations/receipts/source.ts`, `src/integrations/receipts/registry.ts`, `src/integrations/receipts/photo.ts`, `src/data/repos/receiptSources.ts`, `src/integrations/receipts/__tests__/registry.test.ts`
- Modify: `src/data/schema.ts` (add `receiptSources` table), run `npm run db:generate`

**Interfaces:**
- Produces:
  ```ts
  export type SourceAuth = 'webview_oauth' | 'token_paste' | 'email_api' | 'none';
  export interface SourceHealth { loggedIn: boolean; lastSyncAt: string | null; lastError: string | null; consecutiveFailures: number }
  export interface ReceiptSummary { externalId: string; purchasedAt: string; totalCents: number; store?: string | null }
  export interface LoginContext { openWebView(opts: { startUrl: string; redirectPrefix: string; title: string }): Promise<string> } // resolves with the intercepted redirect URL
  export interface ReceiptSource {
    id: 'photo' | 'lidl' | 'ah' | 'mail' | string;
    displayName: string;              // shown as-is (brand names are not translated)
    noteId: string;                   // i18n id of the one-line note ("Bonnen uit de Lidl Plus-app")
    auth: SourceAuth;
    merchantAliases: string[];        // seeds for merchant_rules display-name matching
    login(ctx: LoginContext): Promise<void>;
    logout(): Promise<void>;
    health(db: Db): Promise<SourceHealth>;
    listReceipts(since: Date): Promise<ReceiptSummary[]>;
    getReceipt(externalId: string): Promise<NormalisedReceipt>;
  }
  export const receiptSources: ReceiptSource[];                     // registry order = Settings order after Foto
  export function sourceById(id: string): ReceiptSource | undefined;
  // repos/receiptSources.ts
  export function getSourceRow(db, id): Promise<{ sourceId: string; status: 'ok' | 'not_logged_in' | 'error'; lastSyncAt: string | null; lastError: string | null; consecutiveFailures: number; configJson: string | null } | null>;
  export function upsertSourceRow(db, row: Partial<SourceRow> & { sourceId: string }): Promise<void>;
  export function countReceiptsThisCycle(db, sourceId: string, cycleStart: string, cycleEnd: string): Promise<number>;
  ```
- Schema (phone spec §24.2): `receipt_sources (source_id TEXT PK, status TEXT, last_sync TEXT NULL, last_error TEXT NULL, consecutive_failures INT DEFAULT 0, config_json TEXT NULL, updated_at TEXT)`.

- [ ] **Step 1: Write the failing test**

`src/integrations/receipts/__tests__/registry.test.ts`:
```ts
import { receiptSources, sourceById } from '../registry';
test('registry ships photo, lidl, ah, mail in that order', () => {
  expect(receiptSources.map((s) => s.id)).toEqual(['photo', 'lidl', 'ah', 'mail']);
});
test('photo is always on and never syncs', async () => {
  const photo = sourceById('photo')!;
  expect(photo.auth).toBe('none');
  await expect(photo.listReceipts(new Date())).resolves.toEqual([]);
});
test('every source has merchant aliases and an i18n note id', () => {
  for (const s of receiptSources) { expect(s.merchantAliases.length).toBeGreaterThan(0); expect(typeof s.noteId).toBe('string'); }
});
```

- [ ] **Step 2: Run it** → `npx jest src/integrations/receipts` → FAIL, module not found.

- [ ] **Step 3: Implement**

`source.ts` holds the types above. `photo.ts`:
```ts
import type { ReceiptSource } from './source';
export const photoSource: ReceiptSource = {
  id: 'photo', displayName: 'Foto', noteId: 'scan-met-de-camera', auth: 'none', merchantAliases: ['*'],
  async login() {}, async logout() {},
  async health() { return { loggedIn: true, lastSyncAt: null, lastError: null, consecutiveFailures: 0 }; },
  async listReceipts() { return []; },
  async getReceipt() { throw new Error('photo source has no remote receipts'); },
};
```
(`displayName` "Foto" is a label the prototype translates; use `t('foto')` at render time when `id === 'photo'`; brand names render verbatim.)

`registry.ts`:
```ts
import { photoSource } from './photo';
import { lidlSource } from './lidl';
import { ahSource } from './ah';
import { mailSource } from './mail';   // Phase 6c's mail integration wrapped as a ReceiptSource (Task 6)
export const receiptSources = [photoSource, lidlSource, ahSource, mailSource];
export const sourceById = (id: string) => receiptSources.find((s) => s.id === id);
```
Until Tasks 3–6 exist, export `lidlSource`/`ahSource`/`mailSource` as stubs that throw `not implemented` from `listReceipts` (the test only checks ids, auth and aliases).

Schema addition in `src/data/schema.ts`:
```ts
export const receiptSources = sqliteTable('receipt_sources', {
  sourceId: text('source_id').primaryKey(),
  status: text('status', { enum: ['ok', 'not_logged_in', 'error'] }).notNull().default('not_logged_in'),
  lastSync: text('last_sync'),
  lastError: text('last_error'),
  consecutiveFailures: integer('consecutive_failures').notNull().default(0),
  configJson: text('config_json'),
  updatedAt: text('updated_at').notNull(),
});
```
Run `npm run db:generate`; commit the migration. Add demo rows to `src/data/demo/fixture.ts` (`lidl` ok, last sync `2026-09-13T11:58:00Z`; `ah` ok; `photo` ok; `mail` ok) so the D3 settings screen keeps rendering the reference ("ingelogd · laatste sync 13:58 · 12 bonnen").

- [ ] **Step 4: Run tests, drift, commit**

`npx jest src/integrations/receipts src/data` → pass. `npm run drift` → `no drift`.
```powershell
git add src/integrations/receipts src/data
git commit -m "Phase 7: ReceiptSource interface, registry and receipt_sources table"
```

---

### Task 2: OAuth helpers and the real WebView login screen

**Files:**
- Create: `src/integrations/receipts/oauth.ts`, `src/integrations/receipts/__tests__/oauth.test.ts`, `src/screens/WebViewLogin.tsx` (replaces the D3 demo body), `src/state/webviewLogin.ts`
- Modify: `app/settings/receipts/login/[source].tsx`
- Install: `npx expo install react-native-webview`

**Interfaces:**
- Produces:
  ```ts
  // oauth.ts (pure, tested)
  export function pkce(): { verifier: string; challenge: string };                     // S256, RFC 7636, via expo-crypto digest
  export function buildAuthUrl(base: string, params: Record<string, string>): string;
  export function parseRedirect(url: string, redirectPrefix: string): { code?: string; state?: string; error?: string } | null; // null when url is not the redirect
  // state/webviewLogin.ts — a one-shot promise bridge between a source's login() and the screen
  export const webviewLogin: { start(opts: { startUrl: string; redirectPrefix: string; titleId: string; sourceId: string }): Promise<string>; resolve(url: string): void; reject(err: Error): void; current(): Opts | null };
  ```
- The screen reads `webviewLogin.current()`, renders `WebView` with `incognito` (no cookies survive between logins), `onShouldStartLoadWithRequest` returning `false` and resolving the bridge when `request.url.startsWith(redirectPrefix)` (react-native-webview docs: "Use onShouldStartLoadWithRequest to intercept and control navigation. Return true to allow the request or false to block it."), and `onNavigationStateChange` as a fallback for sources whose redirect is an `https` page rather than a custom scheme. Top bar per the prototype: `x` close button + `t('log-in-bij-…')` composer `loginAt(displayName)` → "Log in bij Lidl Plus; daarna keer je vanzelf terug."

- [ ] **Step 1: Write the failing tests**

```ts
import { parseRedirect, buildAuthUrl, pkce } from '../oauth';
test('parseRedirect extracts code from a custom-scheme redirect', () => {
  expect(parseRedirect('appie://login-exit?code=abc123&state=xyz', 'appie://login-exit')).toEqual({ code: 'abc123', state: 'xyz' });
  expect(parseRedirect('https://login.ah.nl/step2', 'appie://login-exit')).toBeNull();
  expect(parseRedirect('com.lidlplus.app://callback?error=access_denied', 'com.lidlplus.app://callback')).toEqual({ error: 'access_denied' });
});
test('buildAuthUrl encodes params', () => {
  expect(buildAuthUrl('https://x/auth', { client_id: 'appie', redirect_uri: 'appie://login-exit' })).toBe('https://x/auth?client_id=appie&redirect_uri=appie%3A%2F%2Flogin-exit');
});
test('pkce challenge is base64url of sha256(verifier)', async () => {
  const { verifier, challenge } = await pkce();
  expect(verifier).toMatch(/^[A-Za-z0-9._~-]{43,128}$/); expect(challenge).not.toMatch(/[+/=]/);
});
```

- [ ] **Step 2: Run** → FAIL.

- [ ] **Step 3: Implement**

`oauth.ts`:
```ts
import * as Crypto from 'expo-crypto';
const b64url = (s: string) => s.replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
export async function pkce() {
  const bytes = await Crypto.getRandomBytesAsync(64);
  const verifier = b64url(btoa(String.fromCharCode(...bytes))).slice(0, 96);
  const digest = await Crypto.digestStringAsync(Crypto.CryptoDigestAlgorithm.SHA256, verifier, { encoding: Crypto.CryptoEncoding.BASE64 });
  return { verifier, challenge: b64url(digest) };
}
export function buildAuthUrl(base: string, params: Record<string, string>) {
  return `${base}?${Object.entries(params).map(([k, v]) => `${encodeURIComponent(k)}=${encodeURIComponent(v)}`).join('&')}`;
}
export function parseRedirect(url: string, redirectPrefix: string) {
  if (!url.startsWith(redirectPrefix)) return null;
  const q = url.slice(url.indexOf('?') + 1);
  const p = new URLSearchParams(url.includes('?') ? q : '');
  const out: { code?: string; state?: string; error?: string } = {};
  for (const k of ['code', 'state', 'error'] as const) { const v = p.get(k); if (v) out[k] = v; }
  return out;
}
```
(`expo-crypto` is installed with `npx expo install expo-crypto`; Phase 5 may already use react-native-quick-crypto for RS256 — reuse whichever exists for SHA-256 rather than adding a second.)

`state/webviewLogin.ts` keeps one pending `{ opts, resolve, reject }`; `start()` pushes `/settings/receipts/login/<sourceId>` via `router.push` and returns the promise; the screen's close button calls `reject(new Error('cancelled'))`.

`src/screens/WebViewLogin.tsx`:
```tsx
import { WebView } from 'react-native-webview';
import { router } from 'expo-router';
import { View } from 'react-native';
import { ScreenHeader } from '@/components/ScreenHeader';
import { webviewLogin } from '@/state/webviewLogin';
import { loginAt } from '@/i18n/compose';
import { useSession } from '@/state/session';

export function WebViewLogin({ demo }: { demo: boolean }) {
  const cur = webviewLogin.current();
  if (demo || !cur) return <DemoLoginBody />;   // the D3 static body that matches design/reference/*/settings-webview.png
  return (
    <View style={{ flex: 1 }}>
      <ScreenHeader back={{ label: '', icon: 'x', onPress: () => { webviewLogin.reject(new Error('cancelled')); router.back(); } }} right={loginAt(cur.displayName)} />
      <WebView
        source={{ uri: cur.startUrl }}
        incognito
        onShouldStartLoadWithRequest={(req) => {
          if (req.url.startsWith(cur.redirectPrefix)) { webviewLogin.resolve(req.url); router.back(); return false; }
          return true;
        }}
        onNavigationStateChange={(nav) => { if (nav.url && nav.url.startsWith(cur.redirectPrefix)) { webviewLogin.resolve(nav.url); router.back(); } }}
      />
    </View>
  );
}
```
Keep the D3 `DemoLoginBody` unchanged so `settings-webview` still matches its reference in `?demo=1`.

- [ ] **Step 4: Run tests, visual test for `settings-webview`, commit**

`npx jest src/integrations/receipts` → pass; `npx playwright test -c tools/design-sync/playwright.config.ts visual -g "settings-webview"` → 3 passed.
```powershell
git add src app package.json package-lock.json
git commit -m "Phase 7: OAuth helpers and WebView login bridge"
```

---

### Task 3: Lidl Plus client and normaliser (fixtures first)

**Files:**
- Create: `src/integrations/receipts/lidl/client.ts`, `lidl/normalise.ts`, `lidl/index.ts`, `src/integrations/receipts/__tests__/lidl.test.ts`, `tests/fixtures/stores/lidl/README.md`, `tests/fixtures/stores/lidl/receipts-list.json`, `tests/fixtures/stores/lidl/receipt-detail.json` (or `.html`), `tests/fixtures/stores/lidl/token.json`, `docs/stores.md`

**Interfaces:**
- Produces:
  ```ts
  // client.ts — mirrors ilidl / Andre0512/lidl-plus (cite file + commit in the header comment)
  export interface LidlConfig { country: 'NL'; language: 'nl'; appVersion: string; clientId: string; redirectUri: string; authBase: string; apiBase: string }
  export function lidlConfig(settings: Record<string, string>): LidlConfig;      // appVersion from settings['lidl.appVersion'] (owner can bump without a rebuild)
  export function exchangeCode(cfg, code: string, verifier: string, fetchImpl = fetch): Promise<{ accessToken: string; refreshToken: string; expiresAt: string }>;
  export function refresh(cfg, refreshToken: string, fetchImpl = fetch): Promise<{ accessToken: string; refreshToken: string; expiresAt: string }>;
  export function listReceipts(cfg, accessToken: string, since: Date, fetchImpl = fetch): Promise<LidlReceiptSummaryRaw[]>; // follows pagination until an item older than `since`
  export function getReceipt(cfg, accessToken: string, id: string, fetchImpl = fetch): Promise<LidlReceiptRaw>;
  // normalise.ts
  export function normaliseLidl(raw: LidlReceiptRaw): NormalisedReceipt & { externalId: string; store: string | null };
  // index.ts
  export const lidlSource: ReceiptSource;   // auth 'webview_oauth', merchantAliases ['lidl'], noteId 'bonnen-uit-de-lidl-plus-app'
  ```
- Every network function takes `fetchImpl` so tests inject a fixture-backed fake; production uses global `fetch` with `Accept-Language: nl-NL`, `App-Version`, and the `Authorization: Bearer` header exactly as the upstream project sends them. Max one retry on 5xx/network error; 401 → one refresh then retry once; a second 401 → `not_logged_in` (owner must log in again).

- [ ] **Step 1: Record fixtures (owner, one-time) and document it**

`tests/fixtures/stores/lidl/README.md` and `docs/stores.md`: the owner runs `ilidl` (Python) on the PC once — `pip install ilidl`, `ilidl login` (per its docs), then `ilidl receipts --json > raw-list.json` and `ilidl receipt <id> --json > raw-detail.json` (exact commands per the current `ilidl` README) — and copies them to `receipts-list.json` / `receipt-detail.json` after replacing ids, card numbers, store addresses and any personal field with placeholders (`"id": "lidl-fixture-1"`). `token.json` contains `{ "access_token": "fixture", "refresh_token": "fixture", "expires_in": 3600 }`. Record whether NL detail is JSON or HTML (§9.2: UK is HTML). `raw-*.json` is git-ignored. This step is blocked on the owner; the client code is written against the fixture shape the upstream project documents, then adjusted once the real fixture lands.

- [ ] **Step 2: Write the failing tests**

```ts
import fs from 'node:fs'; import path from 'node:path';
import { lidlConfig, listReceipts, getReceipt, refresh } from '../lidl/client';
import { normaliseLidl } from '../lidl/normalise';
const fx = (n: string) => JSON.parse(fs.readFileSync(path.join(__dirname, '../../../../tests/fixtures/stores/lidl', n), 'utf8'));
const cfg = lidlConfig({ 'lidl.appVersion': '99.99.9' });
const fakeFetch = (routes: Record<string, unknown>) => jest.fn(async (url: string, init?: RequestInit) => {
  const key = Object.keys(routes).find((k) => url.includes(k));
  if (!key) return new Response('nope', { status: 404 });
  return new Response(JSON.stringify(routes[key]), { status: 200, headers: { 'content-type': 'application/json' } });
});

test('listReceipts returns summaries newer than since, sends App-Version and bearer', async () => {
  const f = fakeFetch({ '/tickets': fx('receipts-list.json') });
  const out = await listReceipts(cfg, 'tok', new Date('2026-08-01'), f as any);
  expect(out.length).toBeGreaterThan(0);
  const [, init] = f.mock.calls[0];
  expect((init!.headers as Record<string, string>)['App-Version']).toBe('99.99.9');
  expect((init!.headers as Record<string, string>).Authorization).toBe('Bearer tok');
});
test('normaliseLidl maps a detail fixture to the §9.1 shape and the items sum to the total ± 5 cents', () => {
  const r = normaliseLidl(fx('receipt-detail.json'));
  expect(r.externalId).toBe('lidl-fixture-1');
  expect(r.merchant).toBe('Lidl');
  expect(r.currency).toBe('EUR');
  const sum = r.items.reduce((a, i) => a + i.line_total_cents - i.discount_cents, 0);
  expect(Math.abs(sum - r.total_cents)).toBeLessThanOrEqual(5);
  expect(r.items.every((i) => typeof i.name === 'string' && i.name.length > 0)).toBe(true);
});
test('a 401 triggers one refresh, then the call is retried once', async () => {
  let calls = 0;
  const f = jest.fn(async (url: string) => {
    if (url.includes('/token')) return new Response(JSON.stringify(fx('token.json')), { status: 200 });
    calls++; return new Response(calls === 1 ? '' : JSON.stringify(fx('receipts-list.json')), { status: calls === 1 ? 401 : 200 });
  });
  const src = await import('../lidl');
  const out = await src.lidlSource.listReceipts.call({ ...src.lidlSource, __fetch: f }, new Date('2026-08-01'));
  expect(calls).toBe(2); expect(out.length).toBeGreaterThan(0);
});
```
(Adapt the endpoint substrings `/tickets`, `/token` to the upstream paths once read; the test's structure stays.)

- [ ] **Step 3: Run** → FAIL.

- [ ] **Step 4: Implement**

`client.ts` header comment: `// Ported from https://github.com/Andre0512/lidl-plus/blob/<commit>/lidlplus/api.py — only refresh, tickets list, ticket detail.` Config defaults (`authBase`, `apiBase`, `clientId`, `redirectUri`, scopes) copied from that file; `appVersion` default = the value in the upstream file at port time, overridable by `settings['lidl.appVersion']`. `listReceipts` walks pages (`page` param as upstream) until the oldest item on a page is older than `since`. `normalise.ts` maps upstream fields: ticket id → `externalId`, store name → `store`, `date` → `purchased_at` ISO, `totalAmount` (comma-decimal string) → `total_cents` via a `parseEuro()` helper that handles `"12,34"` and `"12.34"`, items → `{ name, qty, unit_price_cents, line_total_cents, discount_cents }` with `Bonus`/`Korting`/discount lines folded into `discount_cents` of the preceding item as §9.1 describes; `Statiegeld` kept as an item so kinds can mark it `other`. If NL detail is HTML, `normalise.ts` parses it with a small regex-based extractor (no DOM library on device; `ponytail: regex HTML extraction, swap for a parser if Lidl changes markup twice`).

`index.ts`:
```ts
export const lidlSource: ReceiptSource = {
  id: 'lidl', displayName: 'Lidl Plus', noteId: 'bonnen-uit-de-lidl-plus-app', auth: 'webview_oauth', merchantAliases: ['lidl', 'lidl plus'],
  async login(ctx) {
    const { verifier, challenge } = await pkce();
    const cfg = lidlConfig(await settingsMap());
    const url = buildAuthUrl(`${cfg.authBase}/connect/authorize`, { client_id: cfg.clientId, redirect_uri: cfg.redirectUri, response_type: 'code', scope: cfg.scope, code_challenge: challenge, code_challenge_method: 'S256', 'Country': 'NL', language: 'nl-NL' });
    const redirect = await ctx.openWebView({ startUrl: url, redirectPrefix: cfg.redirectUri, title: 'Lidl Plus' });
    const { code, error } = parseRedirect(redirect, cfg.redirectUri) ?? {};
    if (error || !code) throw new Error(error ?? 'no code');
    const tok = await exchangeCode(cfg, code, verifier);
    await secrets.set('lidl.refreshToken', tok.refreshToken);
    await upsertSourceRow(getDb(), { sourceId: 'lidl', status: 'ok', lastError: null, consecutiveFailures: 0 });
  },
  async logout() { await secrets.delete('lidl.refreshToken'); await upsertSourceRow(getDb(), { sourceId: 'lidl', status: 'not_logged_in' }); },
  async health(db) { const row = await getSourceRow(db, 'lidl'); return { loggedIn: !!(await secrets.get('lidl.refreshToken')), lastSyncAt: row?.lastSync ?? null, lastError: row?.lastError ?? null, consecutiveFailures: row?.consecutiveFailures ?? 0 }; },
  async listReceipts(since) { return withAccessToken('lidl', (tok, cfg) => listReceipts(cfg, tok, since)).then((rows) => rows.map(summarise)); },
  async getReceipt(id) { return withAccessToken('lidl', (tok, cfg) => getReceipt(cfg, tok, id)).then(normaliseLidl); },
};
```
`withAccessToken(sourceId, fn)` (in `source.ts`): refresh token from SecureStore → access token cached in memory with `expiresAt` → run `fn`; on 401 refresh once and rerun; on a second 401 set `not_logged_in` and throw `NotLoggedIn`. The exact authorize/token URLs, scope and the `Country`/`language` parameters come from the upstream file; do not invent them.

- [ ] **Step 5: Run tests, commit**

```powershell
git add src/integrations/receipts tests/fixtures/stores/lidl docs/stores.md .gitignore
git commit -m "Phase 7: Lidl Plus client, normaliser and source"
```

---

### Task 4: Albert Heijn client and normaliser

**Files:**
- Create: `src/integrations/receipts/ah/client.ts`, `ah/normalise.ts`, `ah/index.ts`, `src/integrations/receipts/__tests__/ah.test.ts`, `tests/fixtures/stores/ah/README.md`, `receipts-list.json`, `receipt-detail.json`, `token.json`

**Interfaces:**
- Produces the same shape as Task 3 with `ahConfig` (`clientId: 'appie'`, `redirectUri: 'appie://login-exit'`, authorize URL on `login.ah.nl`, the mobile-auth token endpoint and the receipts list/detail endpoints from the gist `jabbink/8bfa44bdfc535d696b340c46d228fdd1` and the Home Assistant AH integrations named in §9.3), `normaliseAh(raw)` and `ahSource` (auth `webview_oauth`, aliases `['albert heijn', 'ah', 'ah to go', 'albert heijn to go']`, noteId `'bonnen-van-je-bonuskaart'`).
- AH items have names and prices but **no barcodes/product ids** (§9.3): `normaliseAh` sets `unit_price_cents` only when the line carries a quantity × price; matching downstream is name-based, which Phase 4's `classifyReceiptItems` already does through `item_kind_cache` by normalised name.

- [ ] **Step 1: Fixtures** — same procedure as Task 3 Step 1, using the gist's curl examples from the owner's own session (code captured once via the WebView on the phone, or via a desktop browser as the gist describes). Precondition noted in the README: the Bonuskaart is linked to the AH account and scanned at checkout, otherwise the list is empty.

- [ ] **Step 2: Write the failing tests** — mirror Task 3's three tests with `ah` fixtures, plus:
```ts
test('AH bonus lines become discount_cents on the preceding item, not negative items', () => {
  const r = normaliseAh(fx('receipt-detail.json'));
  expect(r.items.every((i) => i.line_total_cents >= 0)).toBe(true);
  expect(r.items.some((i) => i.discount_cents > 0)).toBe(true);
});
```

- [ ] **Step 3: Run** → FAIL. **Step 4: Implement** as in Task 3 with the AH endpoints; header comment cites the gist revision. `login()` uses `buildAuthUrl` on the `login.ah.nl` authorize URL with `client_id=appie`, `redirect_uri=appie://login-exit`, `response_type=code` (and PKCE only if the gist shows the app sends it; otherwise omit — match upstream).

- [ ] **Step 5: Run tests, commit**

```powershell
git add src/integrations/receipts/ah src/integrations/receipts/__tests__/ah.test.ts tests/fixtures/stores/ah
git commit -m "Phase 7: Albert Heijn client, normaliser and source"
```

---

### Task 5: `syncReceipts` over the registry, failure counters, `receipt_source_failing`

**Files:**
- Create: `src/app/sync/syncReceipts.ts`, `src/app/sync/__tests__/syncReceipts.test.ts`
- Modify: `src/app/sync/SyncOrchestrator.ts` (step 3 calls `syncReceipts(db, { force })` instead of the Phase 4 photo-only stub)

**Interfaces:**
- Produces:
  ```ts
  export async function syncReceipts(db: Db, opts: { force: boolean; now: Date; sources?: ReceiptSource[] }): Promise<{ [sourceId: string]: { inserted: number; skipped: number; error?: string } }>;
  export async function syncOneSource(db: Db, src: ReceiptSource, since: Date): Promise<{ inserted: number; skipped: number }>;
  ```
- Behaviour (phone spec §7 step 3, §9.2, §16.6, §12.2):
  1. For each registry source with `auth !== 'none'` and `health().loggedIn`: skip unless `force || sinceLast('receipts:' + id) > 6 h`.
  2. `since` = `lastSync − 3 days` (receipts post late; dedupe absorbs the overlap), first run = 90 days.
  3. `listReceipts(since)` → for each summary not yet in `receipts (source, external_id)`: `getReceipt` → `upsertReceipt` → `classifyReceiptItems` → `matchReceipt`. Count inserted/skipped.
  4. Success: `upsertSourceRow({ status: 'ok', lastSync: now, lastError: null, consecutiveFailures: 0 })`, `markSynced('receipts:' + id)`.
  5. Failure (any throw): `log.warn`, `consecutiveFailures + 1`, `lastError`, `status: 'error'`; if `consecutiveFailures === 3` → `raiseAlert({ kind: 'receipt_source_failing', dedupeKey: id, tone: 'warn', title: composer sourceFailingTitle(displayName), body: t('bonnen-fotograferen-tot-de-koppeling-weer-werkt'), link: '/settings/receipts' })`. Exactly one alert while the counter stays ≥ 3 (idempotent by dedupeKey); it is raised again only after a success resets the counter and it fails 3 more times. `NotLoggedIn` sets `status: 'not_logged_in'` and raises the same alert once immediately (the owner must act).
  6. One source failing never affects the others; the function never throws.
  7. After all sources: `rematchReceipts(db)` (receipts whose bank row arrived since).

- [ ] **Step 1: Write the failing tests**

```ts
import { syncReceipts } from '../syncReceipts';
import { photoSource } from '@/integrations/receipts/photo';
import type { ReceiptSource } from '@/integrations/receipts/source';
import { openTestDb } from '@/data/__tests__/testDb';   // in-memory sqlite helper from Phase 1 tests
import { listAlerts } from '@/data/repos/alerts';
import { getSourceRow } from '@/data/repos/receiptSources';

const fakeSource = (over: Partial<ReceiptSource>): ReceiptSource => ({
  id: 'fake', displayName: 'Fake', noteId: 'x', auth: 'token_paste', merchantAliases: ['fake'],
  async login() {}, async logout() {},
  async health() { return { loggedIn: true, lastSyncAt: null, lastError: null, consecutiveFailures: 0 }; },
  async listReceipts() { return [{ externalId: 'r1', purchasedAt: '2026-09-12', totalCents: 3418 }]; },
  async getReceipt() { return { merchant: 'Fake', store: null, purchased_at: '2026-09-12', currency: 'EUR', total_cents: 3418, items: [{ name: 'Melk', qty: 1, unit_price_cents: null, line_total_cents: 3418, discount_cents: 0 }], confidence: 1, externalId: 'r1' } as any; },
  ...over,
});
const now = new Date('2026-09-13T12:00:00Z');

test('a receipt is inserted once; a second sync skips it', async () => {
  const db = await openTestDb();
  const s = fakeSource({});
  expect(await syncReceipts(db, { force: true, now, sources: [photoSource, s] })).toEqual({ fake: { inserted: 1, skipped: 0 } });
  expect(await syncReceipts(db, { force: true, now, sources: [photoSource, s] })).toEqual({ fake: { inserted: 0, skipped: 1 } });
});
test('a broken client yields one alert after three failures and never throws', async () => {
  const db = await openTestDb();
  const broken = fakeSource({ async listReceipts() { throw new Error('boom'); } });
  for (let i = 0; i < 5; i++) await expect(syncReceipts(db, { force: true, now, sources: [broken] })).resolves.toBeDefined();
  const alerts = (await listAlerts(db)).filter((a) => a.kind === 'receipt_source_failing');
  expect(alerts).toHaveLength(1);
  expect((await getSourceRow(db, 'fake'))?.consecutiveFailures).toBe(5);
});
test('throttle: without force a source synced 1 h ago is skipped', async () => {
  const db = await openTestDb();
  const s = fakeSource({});
  await syncReceipts(db, { force: true, now, sources: [s] });
  const spy = jest.spyOn(s, 'listReceipts');
  await syncReceipts(db, { force: false, now: new Date(now.getTime() + 3600_000), sources: [s] });
  expect(spy).not.toHaveBeenCalled();
});
test('a failing source does not stop the next one', async () => {
  const db = await openTestDb();
  const broken = fakeSource({ id: 'broken', async listReceipts() { throw new Error('boom'); } });
  const ok = fakeSource({ id: 'ok' });
  const r = await syncReceipts(db, { force: true, now, sources: [broken, ok] });
  expect(r.ok.inserted).toBe(1); expect(r.broken.error).toBe('boom');
});
```

- [ ] **Step 2: Run** → FAIL.

- [ ] **Step 3: Implement**

```ts
import { receiptSources } from '@/integrations/receipts/registry';
import { NotLoggedIn } from '@/integrations/receipts/source';
import { upsertReceipt, receiptExists, classifyReceiptItems, matchReceipt, rematchReceipts } from '@/integrations/receipts/pipeline';
import { getSourceRow, upsertSourceRow } from '@/data/repos/receiptSources';
import { sinceLast, markSynced } from './syncRuns';
import { raiseAlert } from '@/app/alerts/raiseAlert';
import { sourceFailingTitle } from '@/i18n/compose';
import { t } from '@/i18n';
import { log } from '@/lib/log';

const SIX_H = 6 * 3600_000, THREE_D = 3 * 86_400_000, FIRST = 90 * 86_400_000;

export async function syncReceipts(db, { force, now, sources = receiptSources }) {
  const out: Record<string, { inserted: number; skipped: number; error?: string }> = {};
  for (const src of sources) {
    if (src.auth === 'none') continue;
    const health = await src.health(db);
    if (!health.loggedIn) continue;
    const last = await sinceLast(db, `receipts:${src.id}`);      // ms since last success, Infinity when never
    if (!force && last < SIX_H) continue;
    const since = new Date(now.getTime() - (last === Infinity ? FIRST : last + THREE_D));
    try {
      out[src.id] = await syncOneSource(db, src, since);
      await upsertSourceRow(db, { sourceId: src.id, status: 'ok', lastSync: now.toISOString(), lastError: null, consecutiveFailures: 0 });
      await markSynced(db, `receipts:${src.id}`, now);
    } catch (e) {
      const msg = e instanceof Error ? e.message : String(e);
      const row = await getSourceRow(db, src.id);
      const failures = (row?.consecutiveFailures ?? 0) + 1;
      const notLoggedIn = e instanceof NotLoggedIn;
      await upsertSourceRow(db, { sourceId: src.id, status: notLoggedIn ? 'not_logged_in' : 'error', lastError: msg, consecutiveFailures: failures });
      log.warn(`syncReceipts ${src.id} failed`, { msg, failures });
      if (failures === 3 || notLoggedIn) await raiseAlert(db, { kind: 'receipt_source_failing', dedupeKey: src.id, tone: 'warn', title: sourceFailingTitle(src.displayName), body: t('bonnen-fotograferen-tot-de-koppeling-weer-werkt'), link: '/settings/receipts' });
      out[src.id] = { inserted: 0, skipped: 0, error: msg };
    }
  }
  await rematchReceipts(db);
  return out;
}

export async function syncOneSource(db, src, since) {
  let inserted = 0, skipped = 0;
  for (const s of await src.listReceipts(since)) {
    if (await receiptExists(db, src.id, s.externalId)) { skipped++; continue; }
    const r = await src.getReceipt(s.externalId);
    const { id } = await upsertReceipt(db, { ...r, source: src.id, externalId: s.externalId });
    await classifyReceiptItems(db, id);
    await matchReceipt(db, id);
    inserted++;
  }
  return { inserted, skipped };
}
```
The two new strings (`bonnen-fotograferen-tot-de-koppeling-weer-werkt`, and the composer's Dutch template `Bonnen van {store} komen niet binnen`) do not exist in the prototype: add them through the design-change path (prototype dictionaries → `extract` → `gen-strings`) in the same commit, per AGENTS.md §3. The Inbox reference images do not change (the demo inbox does not show this alert).

`SyncOrchestrator` step 3 becomes `await step('receipts', () => syncReceipts(db, { force, now }))`.

- [ ] **Step 4: Run tests, drift, commit**

```powershell
git add src/app/sync prototype design i18n
git commit -m "Phase 7: syncReceipts over the registry with failure alerts"
```

---

### Task 6: Mail as a `ReceiptSource` (wrapper only)

**Files:**
- Create: `src/integrations/receipts/mail.ts`, `src/integrations/receipts/__tests__/mail-source.test.ts`

**Interfaces:**
- Produces `mailSource: ReceiptSource` with `id: 'mail'`, `displayName: 'E-mail'` (rendered through `t('e-mail')`), `noteId: 'bonnen-uit-je-e-mail'`, `auth: 'email_api'`, `merchantAliases: []`. `login()` navigates to `/settings/mail` (Phase 6c owns the Gmail/Graph consent); `logout()` is a no-op that also navigates there; `health()` reads Phase 6c's `mail_accounts` (`loggedIn = at least one account connected`); `listReceipts()` returns `[]` and `getReceipt()` throws — mail purchases already flow through Phase 6c's `syncMail` (§7 step 3b) into `purchases`/`receipts`, so the wrapper exists only so Settings → Bonnen renders the row from the registry (UI spec §5.51: `E-mail · verbonden · Beheer`).

- [ ] **Step 1: Test**: `mailSource.auth === 'email_api'`, `listReceipts` resolves `[]`, `health()` on a db with one `mail_accounts` row returns `loggedIn: true`.
- [ ] **Step 2: Implement** as described; register in `registry.ts` (already ordered in Task 1).
- [ ] **Step 3: Commit** `git commit -m "Phase 7: mail wrapper in the receipt-source registry"`.

---

### Task 7: Settings → Bonnen from the registry

**Files:**
- Create: `src/hooks/useReceiptSources.ts`, `src/hooks/__tests__/useReceiptSources.test.ts`
- Modify: `src/screens/SettingsReceipts.tsx` (D3), `src/data/demo/fixture.ts` (demo `receipt_sources` rows if not added in Task 1)

**Interfaces:**
- Produces:
  ```ts
  export interface SourceRowModel { id: string; name: string; note: string; status: 'ok' | 'not_logged_in' | 'error' | 'always'; statusLabel: string; sub: string; action: { label: string; kind: 'login' | 'logout' | 'manage' } | null }
  export function buildSourceRows(input: { sources: ReceiptSource[]; rows: Record<string, SourceRow | null>; counts: Record<string, number>; lang: Lang; now: Date }): SourceRowModel[];
  export function useReceiptSources(): UseQueryResult<SourceRowModel[]>;
  ```
- Rendering rules (UI spec §5.50/§5.51, prototype lines 175–189): order = registry order with **Foto first** ("altijd aan" chip, sub composer `photoSub(countThisCycle)` → "scan met de camera · 3 bonnen deze periode", no action); then each source: `ok` → chip fine `t('ingelogd')`, sub composer `lastSyncReceipts(time, count)` → "laatste sync 13:58 · 12 bonnen", action `t('uitloggen')`; `not_logged_in` → no chip, sub = `t(noteId)` (e.g. `t('alleen-online-bestellingen')`), action `t('inloggen')` → `source.login(ctx)`; `error` → chip tight composer `errorSince(day)` → "fout sinds 3 sep", action `t('inloggen')`; `mail` → chip fine `t('verbonden')`, sub `t('bestellingen-van-goedgekeurde-afzenders-…')` composer, action `t('beheer')` → `/settings/mail`. Demo mode must still produce exactly the reference rows (Lidl Plus ingelogd 13:58 · 12, Albert Heijn 13:58 · 9, Jumbo `alleen online bestellingen` + Inloggen, Foto, E-mail). Jumbo is Phase 9: until then it is a registry entry with `auth: 'webview_oauth'` whose `listReceipts` throws `not implemented` and whose row shows `Inloggen` only in demo mode; in real mode hide sources whose module is a stub (flag `available: false` on the stub).

- [ ] **Step 1: Write the failing test** for `buildSourceRows` reproducing the five demo rows (labels via `t(…, 'nl')`).
- [ ] **Step 2: Run** → FAIL. **Step 3: Implement** `buildSourceRows` (pure) + `useReceiptSources` (`useQuery(['receiptSources'])` over `getSourceRow` per source, `countReceiptsThisCycle`, `source.health`); the screen maps rows to `ListRow`-style two-line rows with the action as `Button variant="text"`. `login` action: `await src.login({ openWebView: (o) => webviewLogin.start({ ...o, sourceId: src.id }) })` then `invalidateQueries(['receiptSources'])` and `runSync('manual')` so the first receipts appear immediately; toast composer `sourceConnected(name)`. `logout`: `src.logout()` → invalidate.
- [ ] **Step 4: Visual test** `-g "settings-receipts|settings-webview"` → 6 passed; `npm run drift` clean.
- [ ] **Step 5: Commit** `git commit -m "Phase 7: Settings → Bonnen rendered from the registry"`.

---

### Task 8: Merchant aliases into the rule table and the matcher

**Files:**
- Modify: `src/normalise/seedRules.ts` (Phase 1) or wherever seed merchant rules live; `src/match/receipt.ts` (Phase 4)
- Create: `src/match/__tests__/receipt-aliases.test.ts`

- [ ] **Step 1: Test**: a receipt from source `lidl` with `merchant: 'Lidl'` matches a transaction whose `display_name` is `LIDL 512 VEGHEL`-normalised `lidl` on the same date and amount; an AH receipt matches `Albert Heijn 1633`; the `merchantAliases` of every registry source are present in the seed rules' display-name alias list.
- [ ] **Step 2: Implement**: `matchReceipt` gets the alias list from `sourceById(receipt.source)?.merchantAliases` and treats any alias as a merchant match candidate before the fuzzy compare (Phase 4's rule: debits within ±3 days, amount ±1 cent, one → 1.0, several → nearest date 0.6). Seed rules: append `merchantAliases` of each source as `display_name` aliases at first run (`seedFromRegistry(db)` called once from Phase 1's seeding, idempotent).
- [ ] **Step 3: Run `npx jest src/match src/normalise`, commit** `git commit -m "Phase 7: registry merchant aliases feed the matcher"`.

---

### Task 9: Device verification and PR

- [ ] **Step 1: On the phone** (`npx expo run:android --device`, demo off): Settings → Bonnen → Lidl Plus → Inloggen → WebView → log in → return; row shows `ingelogd`; pull-to-refresh on Today → after sync, Transactions shows the last Lidl purchase with the receipt icon once the bank row exists (or unlinked in Receipts until it does). Repeat for Albert Heijn (Bonuskaart precondition).
- [ ] **Step 2: Break it on purpose**: set `settings['lidl.appVersion']` to `0.0.0` in Diagnostics → three manual syncs → exactly one inbox alert "Bonnen van Lidl Plus komen niet binnen"; the app keeps working; the photo path still scans. Restore the version, sync, alert does not repeat.
- [ ] **Step 3: Full checks**: `npm test`, `npm run typecheck`, `npm run drift`, full visual run (all 61 done, green).
- [ ] **Step 4: PR** "Phase 7: Lidl Plus, Albert Heijn, receipt-source registry" listing: fixture provenance and anonymisation, the upstream files/commits mirrored, the two new strings added through the prototype, and the note that the unofficial APIs may change (bump `lidl.appVersion` first, refresh fixtures second, port again third).

---

## Phase exit checklist (phone spec §17 Phase 7 acceptance)

- A Lidl Plus purchase (scanned with the app) and an AH Bonuskaart purchase appear as receipts with items at the next app open, and link to the bank transaction once it posts (`receipts.transaction_id` set by `matchReceipt`/`rematchReceipts`).
- A broken client (wrong `App-Version`, expired token, changed endpoint) produces exactly one `receipt_source_failing` inbox alert after three consecutive failures and no crash; the photo path keeps working.
- Re-running `syncReceipts` inserts 0 duplicates (`UNIQUE(source, external_id)`).
- Settings → Bonnen renders from the registry: Foto first, then Lidl Plus, Albert Heijn, Jumbo (Phase 9 stub), E-mail; demo mode still matches `design/reference/*/settings-receipts.png` and `settings-webview.png`.
- No real tokens, cookies or personal receipts in the repository; `tests/fixtures/stores/**/raw-*.json` ignored; `docs/stores.md` explains how the owner refreshes fixtures.
- `npm test`, `npm run typecheck`, `npm run drift` and the full visual test are green.
