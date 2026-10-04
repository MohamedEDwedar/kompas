# Adapter conversions Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Put every remaining external dependency (secrets, OAuth, bank aggregator, pay-later providers, backup
destination, mail providers, image store, platform facilities, notifications copy, statement importers and the bank
directory) behind a provider-neutral interface with adapters under `providers/`, a registry plus one config file per
module, and a boundary test per module, so feature code never names a vendor and adding a vendor is one adapter plus
config.

**Architecture:** The pattern of `src/integrations/receipts/` (`registry.ts` is the only adapter importer, `config/<concern>.json`
orders/enables, `__tests__/boundary.test.ts` with a shrinking allowlist, a fake adapter proves "one adapter plus
config"). Each task starts by recording a golden of today's output (Step 0), so "byte-identical" is a test against a
recording.

**Tech Stack:** TypeScript, Expo / React Native, drizzle-orm + SQLite, Jest.

**Spec:** `docs/superpowers/specs/2026-10-04-adapter-conversions-design.md` (section numbers below are its §3.x)

## Global Constraints

- Branch `adapter-conversions` cut from `main` after the receipt-adapters PR is merged (it includes the registry split into
  `receipts/descriptors.ts` (pure data), `registry.ts` (sources) and `hosts.ts` (UI hosts)). Store hosts and store ids are
  allowed in any `src/integrations/*/providers/` folder (controller ruling R2, 4 Oct).
  One PR; tasks are cherry-picked in the merge order below, each gated alone.
- AGENTS.md §6: feature code talks to the interface only; only an adapter knows a vendor's endpoints, SDK, wire field
  names and errors; adding a vendor is one adapter file plus config; a boundary test per module enforces it.
- No product behaviour change, no screen change, no string change, no migration (a schema `enum` becomes plain `text`:
  a TypeScript type change only, as `receipts.source` did). So no prototype/i18n/design edit; `node tools/design-sync/check-drift.mjs` must still say `no drift`.
- Byte-identical set (spec §7): secret key strings and value JSON, backup format KMP2 (and KMP1 restore), OAuth redirect
  URIs, the Enable Banking JWT and request bodies, `accounts.provider`/`transactions.source` = `enablebanking`,
  `dedupeHash`/`statementKeys`, pay-later provider keys and the model wire fixtures, mail `provider` values and
  open-message URLs, `receipts.image_path` shapes, notification channel ids and `data`. Each has a test written from the
  OLD code in Step 0 of its task, committed first.
- Never edit a wire fixture (`classifier/providers/__fixtures__/wire-requests.json`, `model/providers/__tests__/fixtures/wire/*`)
  or an existing test's expectation to make a task pass; a failing old expectation means the task changed behaviour.
- Moves use `git mv`; after a move run `npx tsc --noEmit -p . 2>&1 | grep -v "\"/scan\"" | grep error | head` until only
  the known route-typing errors remain.
- Exemptions in every boundary test: `src/data/demo/`, `src/test-utils/`, `tests/fixtures/`, `__tests__/` and
  `__fixtures__/` folders, `config/`, the module's own `providers/`.
- Parallel execution (owner rule): see the table below; tasks in one wave touch disjoint files and run at once in
  separate worktrees; a task starts only when everything in its "after" column is merged. Implementers on Sonnet 5.5;
  reviews on Opus 5.5 (orchestrator reads the diff, not the report).
- Tests: an async body inside isolated modules uses `await jest.isolateModulesAsync(async () => …)` (never
  `jest.isolateModules(async …)`, which does not await); every test asserts behaviour, never just `toBeDefined()`.
  Test code in this plan was written without running it: adjust helper names to the repo, never the asserted values.
- Known local failures to ignore: `src/integrations/mail/__tests__/oauth.test.ts`; pre-existing `tsc` route-typing
  errors in screens; main's ~33-50 failing visual screens (baseline, not ours).
- Owner-blocked (spec §6): live Enable Banking, live Outlook (no Entra client id), live Gmail reconnect after the OAuth
  change, existing sessions on the owner's phone. Every one has a fake/fixture/golden path in its task; none blocks a merge.

## Execution table

| Wave | Task | Concern | After | Disjoint from (parallel with) |
|---|---|---|---|---|
| A | 1 | SecretStore | – | 5, 9, 11, 13 |
| A | 5 | Pay-later registry (A) | – | 1, 9, 11, 13 |
| A | 9 | ImageStore (A) | – | 1, 5, 11, 13 |
| A | 11 | Platform shims (A: new files only) | – | 1, 5, 9, 13 |
| A | 13 | Notifications copy | – | 1, 5, 9, 11 |
| B | 2 | OAuthProvider | 1 | 3, 6, 7, 10 |
| B | 3 | BankAggregator (A) | 1 | 2, 6, 7, 10 |
| B | 6 | Pay-later registry (B) | 5 | 2, 3, 7, 10 |
| B | 7 | BackupStore | 1 | 2, 3, 6 |
| B | 10 | ImageStore (B: callers) | 9, 7 | 2, 3, 6 |
| C | 4 | BankAggregator (B: callers) | 3 | 8, 12 |
| C | 8 | Mail polish | 2 | 4 |
| C | 12 | Platform shims (B: callers) | 11, 2, 3, 4, 7, 8, 10 | – (touches hooks everyone touches; run last in C or in D) |
| D | 14 | Statement importers | 4 | 12 |
| D | 15 | Bank directory + app launcher | 14, 12 | – |
| D | 16 | Close-out | all | – |

**Merge order** (the task numbers): 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15, 16. Parallel execution does not
change merge order; a later task is rebased on the earlier merges before its gate. Tasks 7 and 10 both touch
`services/history.ts`/`reset.ts` (Task 10 owns them; Task 7 must not). Tasks 4 and 14 both touch `bank/mapTransaction.ts`
imports of `camt/parser` (Task 4 first, Task 14 rebases).

## Review Focus

1. A persisted string or file format changed by even one byte (a secret key, a KMP2 byte, a redirect URI, a JWT, a
   dedupe hash, a channel id): every task's Step 0 golden must exist, be committed before the change, and still pass.
2. A vendor identifier or SDK import left outside `providers/`: each module's boundary allowlist must be empty at the
   end of its last task (Task 16 asserts all of them).
3. Error mapping: a vendor status or SDK error reaching feature code (`EbError.status`, `AuthSession` result types, a
   SecureStore exception); neutral errors only, with the old catch behaviour (429 → throttled, 401 → expired) intact.
4. The web build and the demo: a capability or adapter that defaults wrong on web hides a demo screen; the demo rows
   stay exactly the prototype's.
5. Disabled/unknown vendor ids: a stored row whose provider/source is not in a registry any more still reads and shows
   its stored name; nothing throws.

---

### Task 1: SecretStore module, keystore/memory/encrypted-file adapters, key registry

Spec §3.1. **Files:**
- Create: `src/integrations/secrets/{types.ts,keys.ts,registry.ts}`, `src/integrations/secrets/providers/{keystore/index.ts,keystore/index.web.ts,memory/index.ts,encrypted-file/index.ts}`, `config/secrets.json`
- Move: `src/integrations/secrets/largeSecret.ts` → `providers/encrypted-file/index.ts` (keep `encryptGcm`/`decryptGcm` exports); `src/integrations/secrets/secureStore.ts` → thin re-export of the registry for this task
- Modify: `src/integrations/llm/secrets.ts`, `src/integrations/bank/connect.ts:7-8`, `src/integrations/bank/credentials.ts:1-2`, `src/integrations/mail/oauth.ts:7`, `src/integrations/receipts/providers/{lidl,ah,jumbo}/index.ts`, `src/integrations/receipts/storeAuth.ts:9,42-43`, `src/services/backup/platform.ts:2,78-79`
- Test: `src/integrations/secrets/__tests__/{keys.test.ts,registry.test.ts,boundary.test.ts}` plus the 7 existing tests that mock the vendor or the wrapper (they keep passing)

**Interfaces:**
- Produces: `SecretStore`, `LargeSecretStore`, `SecretStoreError` (spec §3.1); `secretKey` builders; `secretStore()`, `largeSecretStore()`, `__setSecretStoreForTests(s)` from `secrets/registry.ts`; the old `getSecret/setSecret/deleteSecret/putLargeSecret/getLargeSecret` stay exported from `secrets/index.ts` until Task 16.

- [ ] **Step 0: Record the key strings from today's code**

Run `git grep -nE "eb\.applicationId|eb\.key|eb\.session|mail\.token|llm\.key|backup\.passphrase|secrets\.aesKey|\.refreshToken|\.accessToken|jumbo\.signedIn" -- src ':!*__tests__*'` and put each literal into the table below
(do not type them from the spec). Commit `keys.test.ts` first, failing on the missing `keys.ts`:
```ts
import { LARGE, secretKey } from '../keys';
test('every secret key string is exactly what phones already hold', () => {
  expect([
    secretKey.llm('deepseek'), secretKey.bankApplicationId, secretKey.bankSession('st4te'), secretKey.mailToken(7),
    secretKey.storeRefresh('lidl'), secretKey.storeAccess('ah'), secretKey.storeMarker('jumbo'),
    secretKey.backupPassphrase, secretKey.aesKey, LARGE.bankKey,
  ]).toEqual(['llm.key.deepseek', 'eb.applicationId', 'eb.session.st4te', 'mail.token.7', 'lidl.refreshToken', 'ah.accessToken', 'jumbo.signedIn', 'backup.passphrase', 'secrets.aesKey', 'eb.key']);
});
```
Run: `npx jest src/integrations/secrets/__tests__/keys.test.ts` → FAIL (module missing).

- [ ] **Step 1: Write the other failing tests**
```ts
// registry.test.ts — one adapter plus config
test('a fake store chosen by config is what callers get', async () => {
  jest.isolateModules(() => {
    jest.doMock('../../../../config/secrets.json', () => ({ store: 'memory', large: 'memory' }));
    const { secretStore } = require('../registry');
    const s = secretStore();
    return s.set('k', 'v').then(async () => { expect(await s.get('k')).toBe('v'); await s.delete('k'); expect(await s.get('k')).toBeNull(); await s.delete('missing'); });
  });
});
test('the keystore adapter maps a thrown vendor error to SecretStoreError', async () => {
  await jest.isolateModulesAsync(async () => {
    jest.doMock('expo-secure-store', () => ({ getItemAsync: async () => { throw new Error('keystore locked'); }, setItemAsync: async () => {}, deleteItemAsync: async () => {} }));
    const { keystore } = require('../providers/keystore');
    await expect(keystore.get('x')).rejects.toMatchObject({ name: 'SecretStoreError', kind: 'failed' });
  });
});
// legacy value reads: a session written by the old code is read by the new keeper
test('a Lidl session stored under the old key is still found', async () => {
  const { createMemory } = require('../providers/memory');
  const mem = createMemory({ 'lidl.refreshToken': 'rt-old' });
  const { createTokenKeeper } = require('@/integrations/receipts/storeAuth');
  const k = createTokenKeeper({ sourceId: 'lidl', secrets: mem, db: () => ({}) as never, refresh: async () => ({ accessToken: 'a', refreshToken: 'rt-new', expiresIn: 3600 }) });
  expect(await k.withAccess(async (t) => t)).toBe('a'); // the old refresh token was found and used
  expect(await mem.get('lidl.refreshToken')).toBe('rt-new');
});
```
`boundary.test.ts` (style of the receipts one):
```ts
import fs from 'node:fs'; import path from 'node:path';
const ROOT = path.join(__dirname, '..', '..', '..', '..');
const PROVIDERS = path.join(ROOT, 'src', 'integrations', 'secrets', 'providers') + path.sep;
const KEYS = path.join(ROOT, 'src', 'integrations', 'secrets', 'keys.ts');
const EXEMPT = [path.join(ROOT, 'src', 'data', 'demo') + path.sep, path.join(ROOT, 'src', 'test-utils') + path.sep, __filename];
const VENDOR = /from\s+['"]expo-secure-store['"]|require\(\s*['"]expo-secure-store['"]/;
const KEY_LITERAL = /['"`](llm\.key\.|eb\.(applicationId|key|session)|mail\.token\.|backup\.passphrase|secrets\.aesKey)/;
const OWN_STORE = /interface\s+SecretStore\b/;
export const ALLOWLIST: string[] = [/* Task 1 starts with the files it converts, and empties this */];
function files(dir: string, out: string[] = []): string[] { for (const e of fs.readdirSync(dir, { withFileTypes: true })) { if (e.name === 'node_modules' || e.name.startsWith('.')) continue; const p = path.join(dir, e.name); if (e.isDirectory()) files(p, out); else if (/\.(ts|tsx)$/.test(e.name)) out.push(p); } return out; }
test('only secrets/providers/ imports the keystore; key strings live in keys.ts; one SecretStore type', () => {
  const bad: string[] = [];
  for (const f of [...files(path.join(ROOT, 'src')), ...files(path.join(ROOT, 'app'))]) {
    const rel = path.relative(ROOT, f).split(path.sep).join('/');
    if (f.startsWith(PROVIDERS) || EXEMPT.some((e) => f.startsWith(e)) || rel.includes('/__tests__/') || ALLOWLIST.includes(rel)) continue;
    const src = fs.readFileSync(f, 'utf8');
    if (VENDOR.test(src)) bad.push(`${rel}: imports expo-secure-store`);
    if (f !== KEYS && KEY_LITERAL.test(src)) bad.push(`${rel}: key literal`);
    if (OWN_STORE.test(src) && !rel.endsWith('secrets/types.ts')) bad.push(`${rel}: its own SecretStore`);
  }
  expect(bad).toEqual([]);
});
```
- [ ] **Step 2: Run them to see them fail** — `npx jest src/integrations/secrets` → FAIL (no registry/providers; boundary lists `llm/secrets.ts`, `backup/platform.ts`, `storeAuth.ts`, the key literals).
- [ ] **Step 3: Implement.** `types.ts` as spec §3.1; `keys.ts` with the builders from Step 0's literals; `providers/keystore/index.ts`:
```ts
import * as SecureStore from 'expo-secure-store';
import { SecretStoreError, type SecretStore } from '../../types';
const wrap = async <T>(run: () => Promise<T>): Promise<T> => { try { return await run(); } catch (e) { throw new SecretStoreError('failed', e); } };
export const keystore: SecretStore = {
  get: (k) => wrap(() => SecureStore.getItemAsync(k)),
  set: (k, v) => wrap(() => SecureStore.setItemAsync(k, v)),
  delete: (k) => wrap(() => SecureStore.deleteItemAsync(k)),
};
```
(no options passed, exactly as today). `memory` exports `createMemory(seed?)` and `memory`. `encrypted-file` = the moved
`largeSecret.ts` implementing `LargeSecretStore` over `secretStore()` for `secrets.aesKey`. `registry.ts` reads
`config/secrets.json` `{ "store": "keystore", "large": "encrypted-file" }`, requires the chosen adapter lazily (so tests and web
never load `expo-secure-store`), throws on an unknown id, exposes `__setSecretStoreForTests`. Convert callers: the six
wrapper importers keep importing `secrets/secureStore` (now a re-export), `llm/secrets.ts` becomes
`getApiKey = (id) => secretStore().get(secretKey.llm(id))` (null/empty deletes, as today); `backup/platform.ts` `getSecret/setSecret` call
`secretStore()` (`value ? set : delete`); `storeAuth.ts` imports `SecretStore` from `@/integrations/secrets/types`
and the three store adapters pass `{ get, set, delete }` (rename `del` → `delete` in their defaults and tests); every key
literal becomes a `secretKey.*` call. Empty the ALLOWLIST.
- [ ] **Step 4: Run the tests** — `npx jest src/integrations src/services/backup 2>&1 | tail -15; npx tsc --noEmit -p . 2>&1 | grep -v "\"/scan\"" | grep error | head` → PASS (oauth.test.ts known).
- [ ] **Step 5: Commit** — `git add -A src config && git commit -m "SecretStore: one interface, keystore/memory/encrypted-file adapters, one key registry, boundary test"` (trailer `Co-Authored-By: Claude Sonnet 5.5 <noreply@anthropic.com>`).

---

### Task 2: OAuthProvider module, auth-session and webview-pkce adapters

Spec §3.2. **After Task 1.** **Files:**
- Create: `src/integrations/oauth/{types.ts,pkce.ts,redirect.ts,registry.ts}`, `oauth/providers/{auth-session/index.ts,webview-pkce/index.ts,memory/index.ts}`, `config/oauth.json`
- Move: `src/integrations/receipts/oauth.ts` → `oauth/pkce.ts` + `oauth/redirect.ts` (`pkce`, `buildAuthUrl`, `parseRedirect`); update `receipts/providers/{lidl,ah}/**` imports
- Modify: `src/integrations/mail/oauth.ts` (consent, refresh, revoke call the interface; token storage/kind detection stay for now)
- Test: `src/integrations/oauth/__tests__/{redirect.test.ts,connect.test.ts,boundary.test.ts}`; existing `mail/__tests__/oauth.test.ts` unchanged

**Interfaces:**
- Consumes: Task 1 `secretStore()`, `secretKey.mailToken`.
- Produces: `OAuthApp`, `OAuthTokens`, `OAuthProvider`, `OAuthRefreshRejected`, `OAuthDenied`, `OAuthNetworkError`; `oauthFlow('browser' | 'webview'): OAuthProvider`; `needsRefresh(t, now?)`; `connectMailbox(deps)` (the hook's body as a pure function).

- [ ] **Step 0: Record today's redirects and authorize inputs.** Commit this test first (it passes on old code via `redirectFor`):
```ts
// src/integrations/mail/__tests__/redirectGolden.test.ts
import { redirectFor } from '../oauth';
test('redirect URIs the Google and Microsoft clients are registered with', () => {
  expect(redirectFor('gmail_api')).toEqual({ native: 'nl.kompas.app:/auth/mail-callback', scheme: 'nl.kompas.app', path: 'auth/mail-callback' });
  expect(redirectFor('graph')).toEqual({ scheme: 'kompas', path: 'auth/mail-callback' });
});
```
Run `npx jest src/integrations/mail/__tests__/redirectGolden.test.ts` → PASS (record).
- [ ] **Step 1: Write the failing tests**
```ts
// redirect.test.ts
import { buildAuthUrl, parseRedirect } from '../redirect';
test('parseRedirect reads code/state/error only from the redirect prefix', () => {
  expect(parseRedirect('appie://login-exit?code=abc&state=s%201', 'appie://login-exit')).toEqual({ code: 'abc', state: 's 1' });
  expect(parseRedirect('https://elsewhere/?code=x', 'appie://login-exit')).toBeNull();
  expect(buildAuthUrl('https://a/b', { x: '1 2' })).toBe('https://a/b?x=1%202');
});
// connect.test.ts — the connect flow through the fake provider, no expo-auth-session
import { createMemoryOAuth } from '../providers/memory';
import { OAuthRefreshRejected } from '../types';
test('authorize returns tokens; cancel returns null; a rejected refresh is a typed error', async () => {
  const p = createMemoryOAuth({ authorize: [{ accessToken: 'a', refreshToken: 'r', expiresAt: 2e12, idToken: null }, null], refresh: [new OAuthRefreshRejected('invalid_grant')] });
  const app = { clientId: 'c', authorizationEndpoint: 'https://x/auth', tokenEndpoint: 'https://x/token', scopes: ['s'], redirect: { scheme: 'kompas', path: 'auth/mail-callback' } };
  expect((await p.authorize(app))!.accessToken).toBe('a');
  expect(await p.authorize(app)).toBeNull();
  await expect(p.refresh(app, 'r')).rejects.toBeInstanceOf(OAuthRefreshRejected);
});
test('the auth-session adapter maps a refresh failure and builds the golden request', async () => {
  await jest.isolateModulesAsync(async () => {
    const calls: unknown[] = [];
    jest.doMock('expo-auth-session', () => ({
      ResponseType: { Code: 'code' }, makeRedirectUri: (o: { native?: string }) => o.native ?? 'kompas://auth/mail-callback',
      AuthRequest: class { codeVerifier = 'v'; constructor(public o: unknown) { calls.push(o); } promptAsync = async () => ({ type: 'success', params: { code: 'c' } }); },
      exchangeCodeAsync: async () => ({ accessToken: 'a', refreshToken: 'r', expiresIn: 3600, idToken: null }),
      refreshAsync: async () => { throw new Error('invalid_grant'); },
    }));
    jest.doMock('expo-web-browser', () => ({ maybeCompleteAuthSession: () => {} }));
    const { authSession } = require('../providers/auth-session');
    const app = { clientId: 'gid', authorizationEndpoint: 'https://accounts.google.com/o/oauth2/v2/auth', tokenEndpoint: 'https://oauth2.googleapis.com/token', scopes: ['https://www.googleapis.com/auth/gmail.readonly'], redirect: { scheme: 'nl.kompas.app', path: 'auth/mail-callback', native: 'nl.kompas.app:/auth/mail-callback' }, extraAuthParams: { access_type: 'offline', prompt: 'consent' } };
    await authSession.authorize(app);
    expect(calls[0]).toMatchObject({ clientId: 'gid', redirectUri: 'nl.kompas.app:/auth/mail-callback', responseType: 'code', usePKCE: true, extraParams: { access_type: 'offline', prompt: 'consent' } });
    await expect(authSession.refresh(app, 'r')).rejects.toMatchObject({ name: 'OAuthRefreshRejected' });
  });
});
```
`boundary.test.ts` as Task 1's skeleton with: `expo-auth-session|expo-web-browser|expo-crypto` imported only under `oauth/providers/` and `oauth/pkce.ts` (crypto), `AuthRequest|exchangeCodeAsync|refreshAsync|revokeAsync|code_verifier` not outside `oauth/` (store adapters' token POST bodies move to `oauth/providers/webview-pkce`).
- [ ] **Step 2: Run them to see them fail** — `npx jest src/integrations/oauth` → FAIL (module missing).
- [ ] **Step 3: Implement.** Types per spec §3.2. `auth-session` adapter = the lazy-`require` body of `useConnectMailbox`/`tokenFor`/`disconnectMailbox` (same `AuthRequest` options, `exchangeCodeAsync` with `code_verifier`, `expiresAt = Date.now() + (expiresIn ?? 3600) * 1000`, any `refreshAsync` throw → `OAuthRefreshRejected(String(e))`). `webview-pkce` takes `openWebView` from the login context and the shared helpers; the Lidl/AH `exchangeCode`/`refreshTokens` keep their endpoint and client constants but call `oauth`'s token POST (same form fields, same order: assert with a recorded body in each store's existing test, which must pass unchanged). `registry.ts` reads `config/oauth.json` `{ "flows": { "browser": "auth-session", "webview": "webview-pkce" } }`. In `mail/oauth.ts`: `useConnectMailbox` calls `oauthFlow('browser').authorize(appOf(provider))`; `tokenFor` catches `OAuthRefreshRejected` → `updateMailAccount(… status: 'expired')` + `MailAuthError` exactly as before; `disconnectMailbox` calls `revoke` only when `app.revocationEndpoint`. `appOf(provider)` builds `OAuthApp` from `config/mail.json` (unchanged file) + `redirectFor`.
- [ ] **Step 4: Run the tests** — `npx jest src/integrations/oauth src/integrations/mail src/integrations/receipts` → PASS (known `oauth.test.ts` result unchanged); tsc as Task 1.
- [ ] **Step 5: Commit** — `git commit -m "OAuthProvider: auth-session and webview-pkce adapters, shared PKCE and redirect helpers, boundary test"`.

---

### Task 3: BankAggregator interface, Enable Banking adapter, fake, registry (additive)

Spec §3.3, task A. **After Task 1.** **Files:**
- Create: `src/integrations/bank/{types.ts,registry.ts}`, `bank/providers/enablebanking/{index.ts,client.ts,map.ts}`, `bank/providers/fake/index.ts`, `config/bank.json`, `tests/fixtures/bank-golden/{jwt.json,rows.json}`
- Move: `bank/enableBanking.ts` → `providers/enablebanking/client.ts`; `bank/jwt.ts` → `providers/enablebanking/jwt.ts` (leave `bank/enableBanking.ts` and `bank/jwt.ts` as one-line re-exports until Task 4)
- Test: `bank/__tests__/{jwtGolden.test.ts,mapGolden.test.ts,contract.ts,contract.test.ts}`

**Interfaces:**
- Produces: `Bank`, `AggregatorAccount`, `BankTransaction`, `BankBalance`, `BankAggregator`, `BankAuthError`, `BankRateLimited`, `BankHttpError`, `BankNetworkError` (spec §3.3); `aggregatorFor(id, deps)`, `defaultAggregator(deps)`; `makeEnableBanking(deps: { fetch: typeof fetch; now: () => Date; credentials: () => Promise<{ applicationId: string; privateKeyPem: string }> }): BankAggregator`.

- [ ] **Step 0: Goldens from the OLD code.** Commit before any move:
```ts
// bank/__tests__/jwtGolden.test.ts — RS256 PKCS#1 v1.5 is deterministic: fixed key + clock + app id gives fixed bytes
import fs from 'node:fs';
import { mintJwt } from '../jwt';
const KEY = fs.readFileSync('tests/fixtures/enablebanking/test-key.pem', 'utf8'); // use the key the existing jwt test already uses; if none is committed, generate one with `openssl genrsa 2048` and commit it as a TEST-ONLY fixture
test('the JWT for a fixed key, app id and clock', () => {
  const token = mintJwt('app-123', KEY, new Date('2026-10-04T10:00:00Z'));
  expect(token).toBe(JSON.parse(fs.readFileSync('tests/fixtures/bank-golden/jwt.json', 'utf8')).token);
});
```
Generate `jwt.json` once with `GOLDEN=1` (`if (process.env.GOLDEN) fs.writeFileSync(...)`), commit it, and the test. Same for
`mapGolden.test.ts`: run every `tests/fixtures/enablebanking/*transactions*.json` through `mapEbTransaction(t, { id: 1, iban: 'NL00ABNA0000001234', aspspName: 'ABN AMRO' }, new Date('2026-10-04T10:00:00Z'))` and write `rows.json`; the test compares with it. Run both → PASS on old code; commit `test: golden JWT and mapped rows (pre-conversion)`.
- [ ] **Step 1: Write the failing tests**
```ts
// contract.ts — one suite, run against every BankAggregator
export function bankAggregatorContract(name: string, make: () => Promise<{ agg: import('../types').BankAggregator; script: (s: 'ok' | '401' | '429' | '500' | 'offline') => void }>) {
  describe(`BankAggregator contract: ${name}`, () => {
    test('transactions are neutral: signed cents, booked flag, yyyy-MM-dd', async () => {
      const { agg, script } = await make(); script('ok');
      const page = await agg.transactions('acct-1', '2026-04-01');
      expect(page.items.length).toBeGreaterThan(0);
      for (const t of page.items) { expect(Number.isInteger(t.amountCents)).toBe(true); expect(typeof t.booked).toBe('boolean'); if (t.bookingDate) expect(t.bookingDate).toMatch(/^\d{4}-\d{2}-\d{2}$/); expect(Array.isArray(t.remittance)).toBe(true); }
    });
    test.each([['401', 'BankAuthError'], ['429', 'BankRateLimited'], ['500', 'BankHttpError'], ['offline', 'BankNetworkError']] as const)('%s → %s', async (s, cls) => {
      const { agg, script } = await make(); script(s);
      await expect(agg.balances('acct-1')).rejects.toMatchObject({ name: cls });
    });
  });
}
// contract.test.ts
import { bankAggregatorContract } from './contract';
import { makeEnableBanking } from '../providers/enablebanking';
import { makeFake } from '../providers/fake';
bankAggregatorContract('fake', async () => { const f = makeFake(); return { agg: f.agg, script: f.script }; });
bankAggregatorContract('enablebanking (fixtures through a stub fetch)', async () => {
  let mode = 'ok';
  const fx = (n: string) => JSON.parse(require('node:fs').readFileSync(`tests/fixtures/enablebanking/${n}`, 'utf8'));
  const fetchStub = (async (url: string) => {
    if (mode === 'offline') throw new TypeError('network');
    if (mode !== 'ok') return new Response(JSON.stringify({ message: 'x' }), { status: Number(mode) });
    return new Response(JSON.stringify(String(url).includes('/balances') ? fx('balances.json') : fx('transactions.json')), { status: 200 });
  }) as unknown as typeof fetch;
  const agg = makeEnableBanking({ fetch: fetchStub, now: () => new Date('2026-10-04T10:00:00Z'), credentials: async () => ({ applicationId: 'app-123', privateKeyPem: require('node:fs').readFileSync('tests/fixtures/enablebanking/test-key.pem', 'utf8') }) });
  return { agg, script: (s) => { mode = s; } };
});
test('a second aggregator is one adapter plus config', () => {
  jest.isolateModules(() => {
    jest.doMock('../../../../config/bank.json', () => ({ aggregators: [{ id: 'fake' }], redirectUrl: 'https://r/', consentDays: 90, historyDays: 30 }));
    expect(require('../registry').defaultAggregator({}).id).toBe('fake');
  });
});
```
(Adjust fixture file names to the real ones in `tests/fixtures/enablebanking/`; list with `ls` first.) Golden tests above must now run against `providers/enablebanking/{jwt,map}`: change their imports in the same commit and assert unchanged.
- [ ] **Step 2: Run them to see them fail** — `npx jest src/integrations/bank` → FAIL (no registry, adapter, fake).
- [ ] **Step 3: Implement.** `git mv` the two files; `client.ts` keeps `makeEbClient` and the wire types unexported from the adapter's `index.ts`;
`map.ts` holds `mapTransaction` (wire → `BankTransaction`: `parseCents` + `credit_debit_indicator` sign + `status === 'BOOK'`), `kindOf`,
`pickBalance` (returns `BankBalance[]`); `index.ts` `makeEnableBanking(deps)` implements `BankAggregator` over `makeEbClient` (token = `mintJwt(applicationId, pem, now())` read through `deps.credentials()`), converting `EbError` by status (0 → `BankNetworkError`, 401 → `BankAuthError`, 429 → `BankRateLimited`, else `BankHttpError(status)`) and `verifyCredentials` = the old `saveApplication` check. `registry.ts` reads `config/bank.json` (`aggregators`, `redirectUrl`, `consentDays`, `historyDays`, values copied from `connect.ts:18-19` and `syncBank.ts:18`). No caller changes yet.
- [ ] **Step 4: Run the tests** — `npx jest src/integrations/bank src/services/sync` → PASS (old callers still use the re-exports); tsc as Task 1.
- [ ] **Step 5: Commit** — `git commit -m "BankAggregator: neutral interface, Enable Banking adapter, fake, registry; JWT and row goldens"`.

---

### Task 4: BankAggregator callers and boundary

Spec §3.3, task B. **After Task 3.** **Files:**
- Modify: `bank/connect.ts`, `bank/syncBank.ts`, `bank/credentials.ts`, `bank/mapTransaction.ts`, `src/hooks/useBankConnect.ts`, `src/hooks/useSettingsDemo.ts:14-15`, `src/services/sync/{appSync.ts,SyncOrchestrator.ts}`, `src/services/reset.ts`, `src/screens/settings/BankAdd.tsx:7`, `src/data/schema.ts:47,265`, `src/data/repos/{bankConnections.ts,transactions.ts}`
- Delete: the Task 3 re-export stubs `bank/enableBanking.ts`, `bank/jwt.ts`
- Test: `bank/__tests__/{boundary.test.ts,syncBank.neutral.test.ts}`; existing `connect.test.ts`, `credentials.test.ts`, `syncBank.test.ts` updated to build a `fake` aggregator instead of an `EbClient` (expectations unchanged)

**Interfaces:**
- Consumes: Task 3 `BankAggregator`, `defaultAggregator`, errors. Produces: `startConnect(db, agg, bank, now, connectionId?)`, `completeConnect(db, agg, callbackUrl, now)`, `syncBank(db, { aggregator, now, force })`, `hasApplication()`, `saveApplication(input, deps)` (delegating to `verifyCredentials` then storing via SecretStore).

- [ ] **Step 0: The golden from Task 3 plus a requests recording.** Add `requests.golden.test.ts` that drives old `startConnect`→`completeConnect`→`syncBank` with a recording `fetch` and compares method + path + body with `tests/fixtures/bank-golden/requests.json` (generate with `GOLDEN=1` on the pre-task code, commit first).
- [ ] **Step 1: Write the failing tests**
```ts
// syncBank.neutral.test.ts
import { makeFake } from '../providers/fake';
import { syncBank } from '../syncBank';
test('401 expires the connection, 429 is throttled, 500 is an error kept on the connection — from neutral errors', async () => {
  for (const [mode, status] of [['401', 'error'], ['429', 'throttled'], ['500', 'error']] as const) {
    const { db, connectionId } = await seededConnection();                 // helper from storeFixture / bank tests
    const f = makeFake(); f.script(mode);
    const out = await syncBank(db, { aggregator: f.agg, now: new Date('2026-10-04T10:00:00Z'), force: true });
    expect(out.perConnection[0].accounts[0].status).toBe(status);
    if (mode === '401') expect((await listConnections(db, new Date('2026-10-04T10:00:00Z')))[0].status).toBe('expired');
  }
});
```
`boundary.test.ts`: only `bank/providers/` contains `enablebanking|Eb[A-Z]\w+|api\.enablebanking\.com|mintJwt|eb\.(applicationId|key|session|aspsps|pendingConnect)` (the `eb.*` keys via `secretKey` and a `bankSettingKey` in `bank/keys.ts`); no `'enablebanking'` literal outside `providers/`, `schema.ts`, migrations, `bankConnections.ts` (written from `aggregator.id`); `bankClientFromStore` and `EbClient` absent from `src/`.
- [ ] **Step 2: Run them to see them fail** — `npx jest src/integrations/bank` → FAIL (callers still on `EbClient`).
- [ ] **Step 3: Implement.** Replace `EbClient` with `BankAggregator` in every listed file; `syncBank` maps `BankAuthError` → connection expired, `BankRateLimited` → `throttled`, others → `error` (messages as today); `mapTransaction.ts` becomes `bankTransactionToRow(t: BankTransaction, acct, aggregatorId, now)` producing the identical insert row (the Task 3 `rows.json` golden compares); `source: aggregatorId`; `schema.ts` `transactions.source` and `bank_connections.aggregator` become `text` (`.notNull()`, keep `.default('enablebanking')` on the column so the generated SQL does not change; run `npx drizzle-kit generate --check` or the repo's migration-drift test and confirm no new migration); `BankAdd.tsx` reads `bankConfig.redirectUrl`; `reset.ts` and `useBankConnect.ts` obtain the aggregator from the registry (`aggregatorFor(connection.aggregator)`), `useSettingsDemo.ts` calls `listBanksCached(db, agg, now)`. Empty the allowlist.
- [ ] **Step 4: Run the tests** — `npx jest src/integrations/bank src/services src/hooks src/data 2>&1 | tail -15` → PASS; perf suite `npx jest src/hooks/__tests__/hooks.perf.test.ts -i` → PASS; tsc as Task 1.
- [ ] **Step 5: Commit** — `git commit -m "BankAggregator: connect, sync, reset and hooks on the neutral interface; Enable Banking only in its adapter"`.

---

### Task 5: Pay-later registry (A): config, registry, derived lists, pins

Spec §3.4. **No dependency.** **Files:**
- Create: `config/paylater.json`, `src/integrations/liabilities/{paylater.ts}` (types + loader + derived lists), `src/integrations/liabilities/__tests__/{pins.test.ts,paylater.test.ts}`
- Modify: `src/integrations/liabilities/registry.ts` (build `liabilitySources` from the descriptors; same exports), `src/normalise/payLater.ts` (re-export from the registry; behaviour unchanged)
- Test: as above

**Interfaces:**
- Produces: `PayLaterDescriptor` (spec §3.4); `payLaterProviders()`, `payLaterLabel(name, provider?)`, `creditProviderIds()`, `bnplSenderDomain`, `extractionMethods()`, `debtMethods()`, `seedSenderEntries()`, `promptNames()`, `defaultProviderId()`.

- [ ] **Step 0: Pins — the old literals as expected values.** Write `pins.test.ts` from the current sources (read each, copy the literal):
```ts
import { PAYLATER_PROVIDER_LABEL, payLaterLabel } from '@/normalise/payLater';
import { CREDIT_PROVIDERS } from '@/integrations/ai/classifyQuestions';
import { METHOD_OPTIONS, DEBT_METHODS } from '@/integrations/mail/extractQuestions';
import { liabilitySources } from '@/integrations/liabilities/registry';
test('today\'s five lists, as they are', () => {
  expect(PAYLATER_PROVIDER_LABEL).toEqual({ klarna: 'Klarna', riverty: 'Riverty', in3: 'in3', afterpay: 'AfterPay', billink: 'Billink' });
  expect([...CREDIT_PROVIDERS]).toEqual(['klarna', 'riverty', 'in3', 'afterpay', 'billink', 'credit_card', 'other_credit', 'none']);
  expect([...METHOD_OPTIONS]).toEqual(['ideal', 'card', 'paypal', 'klarna', 'riverty', 'in3', 'giftcard', 'pay_later_30', 'pay_in_3', 'financing', 'unknown']);
  expect([...DEBT_METHODS].sort()).toEqual(['financing', 'in3', 'klarna', 'pay_in_3', 'pay_later_30', 'riverty']);
  expect(liabilitySources.all.map((s) => s.id)).toEqual(['klarna', 'riverty', 'in3']);
  expect(payLaterLabel('Klarna Bank AB')).toBe('Klarna');
  expect(payLaterLabel('Billink BV')).toBe('Billink');
  expect(payLaterLabel('Coolblue', 'afterpay')).toBe('AfterPay');
});
```
Run → PASS on old code; commit it first (this file is the contract of Task 6).
- [ ] **Step 1: Write the failing tests** (`paylater.test.ts`): derived lists equal the Step 0 literals, plus the BNPL regex, prompt prose and seed senders:
```ts
import { bnplSenderDomain, creditProviderIds, extractionMethods, payLaterProviders, promptNames, seedSenderEntries, defaultProviderId } from '../paylater';
test('every derived list reproduces today\'s literal', () => {
  expect(creditProviderIds()).toEqual(['klarna', 'riverty', 'in3', 'afterpay', 'billink']);
  expect(extractionMethods()).toEqual(['klarna', 'riverty', 'in3']);
  expect(promptNames()).toBe('Klarna, Riverty, in3, AfterPay, Billink');
  expect(['a@klarna.com', 'b@mail.riverty.nl', 'c@in3.nl', 'd@afterpay.com'].every((a) => bnplSenderDomain.test(a))).toBe(true);
  expect(bnplSenderDomain.test('x@bol.com')).toBe(false);
  expect(seedSenderEntries().map((s) => [s.addressPattern, s.displayName])).toEqual([['*@klarna.com', 'Klarna'], ['*@riverty.com', 'Riverty'], ['*@in3.nl', 'in3']]);
  expect(defaultProviderId()).toBe('klarna');
});
test('a provider added in config only (no code) appears everywhere it is flagged', () => {
  jest.isolateModules(() => {
    jest.doMock('../../../../config/paylater.json', () => ({ defaultProvider: 'klarna', answerExtras: ['none'], providers: [{ id: 'klarna', name: 'Klarna', nameTokens: ['KLARNA'], senderDomains: ['klarna.com'], seedSender: true, extractionMethod: true, jevProvider: true, paths: ['bank_inference', 'mail', 'manual'], promptOrder: 1 }, { id: 'zip', name: 'Zip', nameTokens: ['ZIP'], senderDomains: ['zip.co'], seedSender: false, extractionMethod: false, jevProvider: true, paths: ['bank_inference'], promptOrder: 2 }] }));
    const p = require('../paylater');
    expect(p.creditProviderIds()).toEqual(['klarna', 'zip']);
    expect(p.payLaterLabel('ZIP PAY')).toBe('Zip');
  });
});
```
- [ ] **Step 2: Run them to see them fail** — `npx jest src/integrations/liabilities` → `pins` PASS, `paylater` FAIL (module missing).
- [ ] **Step 3: Implement.** `config/paylater.json`: the five providers in today's order with flags chosen so each derived list equals the pin (klarna/riverty/in3: `extractionMethod`, `seedSender`; afterpay: `methodFoldsInto: 'riverty'`, domain `afterpay.com`/`afterpay.nl`; billink: no domain, `jevProvider`), `answerExtras: ["credit_card","other_credit","none"]`, `defaultProvider: "klarna"`. `paylater.ts` loads and validates (unique ids, `methodFoldsInto` names a known id, `defaultProvider` known) and derives the lists; `bnplSenderDomain = new RegExp(`@(?:[\\w-]+\\.)*(${domains.join('|')})\\.[a-z]+$`, 'i')` built from the sender-domain stems, checked against the old regex in the test. `registry.ts` builds `liabilitySources` from descriptors with `paths.includes('mail')` and `extractionMethod`; `normalise/payLater.ts` re-exports `PAYLATER_PROVIDER_LABEL`, `payLaterLabel`, `PayLaterProvider`. Do not touch the other copies yet.
- [ ] **Step 4: Run the tests** — `npx jest src/integrations src/normalise src/data 2>&1 | tail -10` → PASS; tsc as Task 1.
- [ ] **Step 5: Commit** — `git commit -m "Pay-later registry: one descriptor list in config/paylater.json, derived lists pinned to today's literals"`.

---

### Task 6: Pay-later registry (B): replace the copies, boundary

Spec §3.4. **After Task 5.** **Files:**
- Modify: `src/integrations/ai/classifyQuestions.ts:55,140`, `src/integrations/llm/prompts/mailExtract.ts:14,29`, `src/integrations/mail/{extractQuestions.ts:18,21,35,methodCheck.ts:29,classify.ts:12,senders.ts:26}`, `src/integrations/llm/prompts/categorise.v1.ts:5-6,30,95`, `config/mail.json` (seed senders generated from the registry at load; the file keeps its keys byte-identical, see Step 3), `src/hooks/useLiabilityWrites.ts:26`, `src/data/repos/liabilities.ts:62` (comment), `src/screens/PlanLiabilities.tsx:47,50,56`, `src/services/recurring/recurringQuestions.ts:37`, `src/data/repos/payLater.ts:15`
- Create: `src/integrations/liabilities/__tests__/boundary.test.ts`
- Test: Task 5's `pins.test.ts` (must still pass untouched), the model wire fixture tests, mail extraction/Inbox tests

**Interfaces:** Consumes Task 5 exports. Produces nothing new.

- [ ] **Step 0:** `pins.test.ts` from Task 5 and `npx jest src/integrations/model src/integrations/classifier` are green on the starting commit; note the pass count.
- [ ] **Step 1: Write the failing test**
```ts
// liabilities/__tests__/boundary.test.ts
import fs from 'node:fs'; import path from 'node:path';
const ROOT = path.join(__dirname, '..', '..', '..', '..');
const EXEMPT = ['src/data/demo/', 'src/test-utils/', 'src/i18n', 'src/integrations/liabilities/paylater.ts'];
const LITERAL = /['"`](klarna|riverty|in3|afterpay|billink)['"`]/;      // a provider id literal (t('klarna') is an i18n id: stripped below)
const PROSE = /\bklarna\b.*\briverty\b|\briverty\b.*\bin3\b/i;           // a list of providers in a string or regex
const strip = (s: string) => s.replace(/\bt\(\s*'klarna'[^)]*\)/g, '');
export const ALLOWLIST: string[] = [];
function files(dir: string, out: string[] = []): string[] { for (const e of fs.readdirSync(dir, { withFileTypes: true })) { if (e.name === 'node_modules' || e.name.startsWith('.')) continue; const p = path.join(dir, e.name); if (e.isDirectory()) files(p, out); else if (/\.(ts|tsx)$/.test(e.name)) out.push(p); } return out; }
test('provider names come from the registry', () => {
  const bad: string[] = [];
  for (const f of [...files(path.join(ROOT, 'src')), ...files(path.join(ROOT, 'app'))]) {
    const rel = path.relative(ROOT, f).split(path.sep).join('/');
    if (EXEMPT.some((e) => rel.startsWith(e)) || /\/(__tests__|__fixtures__)\//.test(rel) || ALLOWLIST.includes(rel)) continue;
    const src = strip(fs.readFileSync(f, 'utf8'));
    if (LITERAL.test(src)) bad.push(`${rel}: provider id literal`);
    if (PROSE.test(src)) bad.push(`${rel}: provider list in prose`);
  }
  expect(bad).toEqual([]);
});
```
- [ ] **Step 2: Run it to see it fail** — `npx jest src/integrations/liabilities/__tests__/boundary.test.ts` → FAIL listing the ~14 files above.
- [ ] **Step 3: Implement**, one file at a time, rerunning Task 5's pins and the wire-fixture tests after each: `CREDIT_PROVIDERS = [...creditProviderIds(), ...answerExtras] as const`-equivalent (keep the exported type loose: `readonly string[]`); `mailExtract.ts` `payment_method: z.enum(['ideal','card','paypal', ...extractionMethods(), 'giftcard','unknown'] as [string, ...string[]])` and the prompt string assembled with `extractionMethods().join('|')` in the old position; `METHOD_OPTIONS`/`DEBT_METHODS`/`EXTRACTION_METHODS` derived; the question text `'Klarna (klarna); Riverty or AfterPay (riverty)'` built from descriptors (`name (id)` joined, with `methodFoldsInto` producing "Riverty or AfterPay (riverty)"); `classify.ts` imports `bnplSenderDomain`; `categorise.v1.ts` uses `promptNames()` + `, ICS` in the old sentences; `senders.ts` `NAME_OVERRIDES` loses `in3` only if `payLaterProviders()` supplies it (else keep the key under a `name` field); mail seed senders: `seedSenders()` in `mail/senders.ts` merges `config/mail.json.seedSenders` non-pay-later entries with `seedSenderEntries()` in the original order (a test pins the merged order equal to the old file). `config/mail.json` is not edited in this task (its pay-later seed entries are removed in Task 8 together with its `providers` block, with the merged-order test guarding). `useLiabilityWrites.ts:26` uses `defaultProviderId()`. Empty the ALLOWLIST.
- [ ] **Step 4: Run the tests** — `npx jest src/integrations src/normalise src/services src/hooks src/screens 2>&1 | tail -15` → PASS (wire fixtures unchanged); tsc as Task 1.
- [ ] **Step 5: Commit** — `git commit -m "Pay-later registry: the ten copies read one registry; boundary test"`.

---

### Task 7: BackupStore ports, folder/memory adapters, service on ports

Spec §3.6. **After Task 1.** **Files:**
- Move: `src/services/backup/*` → `src/integrations/backup/` (`git mv`); leave `src/services/backup/BackupService.ts` as `export * from '@/integrations/backup/BackupService'` for the five importers (`Passphrase.tsx:12`, `useBackup.ts:6`, `useSettingsDemo.ts:35`, `importCamt.ts:15`, `appSync.ts:5`) until Task 16
- Create: `backup/{types.ts,registry.ts}`, `backup/providers/{folder/index.ts,folder/index.web.ts,memory/index.ts,local-photos/index.ts}`, `config/backup.json`, `tests/fixtures/backup-golden/{kmp2.bin,kmp1.bin,sample.kompas-backup.enc}`
- Modify: `BackupService.ts` (ports), delete `platform.ts`/`platform.web.ts` (split into adapters; `reload` uses a temporary `appReload()` from `src/platform/reload.ts` created here as a 6-line module, replaced by Task 11)
- Do not touch: `src/services/history.ts`, `src/services/reset.ts` (they keep calling `deleteFile` through a `platform` shim `services/backup/platform.ts` re-exporting `{ deleteFile }` until Task 10)
- Test: `backup/__tests__/{goldenFormat.test.ts,service.test.ts,boundary.test.ts}`; existing `BackupService.test.ts`, `archive.test.ts`, `crypto.test.ts`, `platform.test.ts` ported (expectations unchanged)

**Interfaces:**
- Consumes: Task 1 `secretStore()`, `secretKey.backupPassphrase`. Produces: `BackupStore`, `DatabaseSnapshot`, `PhotoVault`, `BackupStoreError` (spec §3.6); `makeBackupService(deps)`; default `backupService`.

- [ ] **Step 0: Record the format from the OLD code.** In a scratch test on the starting commit generate with fixed salt/nonce hooks (`encrypt` takes `opts.chunk`; add `opts.salt`/`opts.nonce` test seams only if absent: they default to `randomBytes`, so the seam is additive):
```ts
// backup/__tests__/goldenFormat.test.ts
import fs from 'node:fs';
import { decrypt, encrypt } from '../crypto';
import { pack, unpack } from '../archive';
const plain = pack([{ path: 'kompas.db', bytes: new Uint8Array([1, 2, 3]) }, { path: 'receipts/2026/a.jpg', bytes: new Uint8Array([9, 9]) }], '2026-10-04T10:00:00.000Z');
test('KMP2 bytes for fixed salt/nonce are exactly the recorded ones', async () => {
  const blob = await encrypt(plain, 'correct horse', { chunk: 1 << 20, salt: new Uint8Array(16).fill(7), nonce: new Uint8Array(12).fill(5) });
  expect(Buffer.from(blob).toString('base64')).toBe(fs.readFileSync('tests/fixtures/backup-golden/kmp2.b64', 'utf8').trim());
});
test('the recorded KMP1 and KMP2 files and a real-format sample still restore', async () => {
  for (const f of ['kmp1.b64', 'kmp2.b64']) expect(unpack(await decrypt(Uint8Array.from(Buffer.from(fs.readFileSync(`tests/fixtures/backup-golden/${f}`, 'utf8').trim(), 'base64')), 'correct horse')).files.length).toBe(2);
});
```
Generate `kmp2.b64`/`kmp1.b64` with the old `encrypt` (KMP1 from the old single-GCM path if still reachable, else from a committed pre-Performance-B file in git history `git log --all -- 'src/services/backup/crypto.ts'`), commit as fixtures, run → PASS on old code; commit first.
- [ ] **Step 1: Write the failing tests**
```ts
// service.test.ts — the service on ports, no phone
import { makeBackupService } from '../BackupService';
import { createMemoryBackupStore } from '../providers/memory';
import { createMemory } from '@/integrations/secrets/providers/memory';
test('export writes one named file, prunes to config.keep, remembers the passphrase only when asked', async () => {
  const store = createMemoryBackupStore(); const secrets = createMemory();
  const svc = makeBackupService({ store, secrets, db: { serialize: async () => new Uint8Array([1]), scrub: async (b) => b, replace: async () => {} }, photos: { readAll: async () => [], writeAll: async () => {} }, reload: async () => {}, config: { keep: 2 } });
  const dest = await svc.pickFolder(fakeDb());
  for (const d of ['2026-10-01T09:00:00Z', '2026-10-02T09:00:00Z', '2026-10-03T09:00:00Z']) await svc.exportBackup(fakeDb(), { includeImages: false, passphrase: 'pw', now: new Date(d) });
  expect((await store.list(dest!)).map((f) => f.name)).toEqual(['kompas-backup-20261002-1100.enc', 'kompas-backup-20261003-1100.enc'].sort().reverse().sort());
  expect(await secrets.get('backup.passphrase')).toBeNull();
});
test('a backup store that is not available says so with a typed error', async () => {
  const { unavailableBackupStore } = require('../providers/folder/index.web');
  await expect(unavailableBackupStore.write('d', 'n', new Uint8Array())).rejects.toMatchObject({ name: 'BackupStoreError', kind: 'unavailable' });
});
```
(`fakeDb()` = the helper the existing `BackupService.test.ts` uses; adjust the expected names to the Amsterdam-clock output the old test pins.) `boundary.test.ts`: `expo-file-system|expo-updates|DevSettings|expo-secure-store` not imported in `integrations/backup/` outside `providers/`; no `BackupPlatform` or `platform.` object in `src/`.
- [ ] **Step 2: Run them to see them fail** — `npx jest src/integrations/backup` → FAIL (`makeBackupService`, memory adapter missing).
- [ ] **Step 3: Implement.** Types per spec; `folder` adapter = the `Directory`/`File` code of old `platform.ts:30-48` (sync calls wrapped in `async`; `pickFolder` catch → `null`); `local-photos` = old `readReceipts/writeReceipts` bodies (ponytail note: Task 10 replaces with the ImageStore); `DatabaseSnapshot` default = `{ serialize: () => serializeDb('kompas.db'), scrub: scrubSerialized, replace: (b) => replaceDb('kompas.db', b) }`; `config/backup.json` `{ "store": "folder", "keep": 14, "timeZone": "Europe/Amsterdam" }` read by the registry (the file-name regex stays in the service: the name pattern is a format fact); `BackupService` functions take `deps` with a default instance so the five callers import unchanged; `getSecret/setSecret` → `secrets.get/set/delete`.
- [ ] **Step 4: Run the tests** — `npx jest src/integrations/backup src/services src/hooks src/screens/settings 2>&1 | tail -12` → PASS; tsc as Task 1.
- [ ] **Step 5: Commit** — `git commit -m "BackupStore: ports and adapters under integrations/backup, KMP2 pinned by golden bytes"`.

---

### Task 8: Mail provider descriptors, registry, config

Spec §3.7. **After Task 2** (and Task 6's `mail.json` note). **Files:**
- Move: `src/integrations/mail/{gmail.ts,graph.ts}` (+ their tests) → `mail/providers/{gmail,graph}/index.ts`; `mail/oauth.ts` account-kind and URL helpers → the Graph adapter
- Create: `mail/registry.ts`, `mail/__tests__/{registry.test.ts,openUrl.test.ts,boundary.test.ts}`
- Modify: `mail/index.ts`, `mail/types.ts:14`, `mail/oauth.ts`, `config/mail.json` (add `providers`; remove the three pay-later seed entries only if Task 6's merged-order test passes, else leave), `src/data/schema.ts:421`, `src/data/repos/tasks.ts:115`, `src/hooks/{useMailSettings.ts:14,useTasks.ts:58}`, `src/screens/settings/Mail.tsx:27-97`
- Test: the moved gmail/graph tests unchanged; new tests above

**Interfaces:**
- Consumes: Task 2 `OAuthApp`, `oauthFlow`. Produces: `MailProviderDescriptor` (spec §3.7), `mailProviders()`, `mailProviderOf(id)`, `descriptors()`, `isMailProviderId(id)`; `MailProvider.id: string`.

- [ ] **Step 0: Record URLs and config.** Commit first (passes on old code by calling the current `useTasks.ts` function, exported for the test, and hashing `config/mail.json`):
```ts
// mail/__tests__/openUrl.test.ts
import { openMessageUrl } from '@/hooks/useTasks';   // export the existing helper at useTasks.ts:58 as-is for this test
test('open-message URLs for every provider case', () => {
  expect(openMessageUrl('gmail_api', 'me+x@gmail.com', '18c9')).toBe('https://mail.google.com/mail/?authuser=me%2Bx%40gmail.com#all/18c9');
  expect(openMessageUrl('graph', 'me@outlook.com', 'AAMk', 'consumer')).toMatch(/^https:\/\/outlook\.live\.com\//);
  expect(openMessageUrl('graph', 'me@corp.nl', 'AAMk', 'work')).toMatch(/^https:\/\/outlook\.office\.com\//);
});
```
(Copy the real expected strings from the old function's output: run it and paste.) Also `configHash.test.ts` asserting `sha1(config/mail.json minus the new "providers" key)` equals the recorded hash.
- [ ] **Step 1: Write the failing tests**
```ts
// registry.test.ts
import { descriptors, isMailProviderId, mailProviderOf } from '../registry';
test('providers come in config order with names, oauth apps and URLs', () => {
  expect(descriptors().map((d) => [d.id, d.name])).toEqual([['gmail_api', 'Gmail'], ['graph', 'Outlook']]);
  expect(mailProviderOf('gmail_api')!.descriptor.oauth.redirect).toEqual({ scheme: 'nl.kompas.app', path: 'auth/mail-callback', native: 'nl.kompas.app:/auth/mail-callback' });
  expect(descriptors()[1].configured()).toBe(false);      // no Entra client id yet (owner-blocked)
  expect(isMailProviderId('imap')).toBe(false);
});
test('a mail provider added by config + one adapter shows up with no screen edit', () => {
  jest.isolateModules(() => {
    jest.doMock('../providers/graph', () => ({ provider: { id: 'fakemail', listHeaders: async () => [], getMessage: async () => { throw new Error('n/a'); }, profile: async () => ({ address: 'a@b.c' }) }, descriptor: { id: 'fakemail', name: 'FakeMail', oauth: {}, openMessageUrl: () => 'x://m', configured: () => true } }));
    jest.doMock('../../../../config/mail.json', () => ({ ...jest.requireActual('../../../../config/mail.json'), providers: [{ id: 'gmail_api' }, { id: 'fakemail' }] }));
    expect(require('../registry').descriptors().map((d: { id: string }) => d.id)).toEqual(['gmail_api', 'fakemail']);
  });
});
```
`boundary.test.ts`: no `gmail_api|graph` literal and no `mail\.google\.com|googleapis\.com|graph\.microsoft\.com|login\.microsoftonline\.com|outlook\.(live|office)\.com` outside `mail/providers/`, `config/`, demo, tests (the OAuth endpoints are in `config/mail.json`).
- [ ] **Step 2: Run them to see them fail** — `npx jest src/integrations/mail/__tests__/registry.test.ts src/integrations/mail/__tests__/boundary.test.ts` → FAIL.
- [ ] **Step 3: Implement** per spec §3.7: adapters export `provider` and `descriptor`; registry imports both, reads `config/mail.json.providers`, throws on an unknown id, keeps a disabled provider known (`mailProviderOf`); `useConnectMailbox(providerId: string)`; `Mail.tsx` lists `descriptors()` (rows keep order and the dialog copy: labels are `d.name`); `useMailSettings` and `useTasks` read the descriptor; `schema.ts` `provider: text('provider').notNull()`; `tasks.ts:115` `provider: string`. Empty the allowlist.
- [ ] **Step 4: Run the tests** — `npx jest src/integrations/mail src/hooks src/screens/settings src/data 2>&1 | tail -12` → PASS (known `oauth.test.ts`); tsc as Task 1.
- [ ] **Step 5: Commit** — `git commit -m "Mail providers: descriptors, registry and config; no vendor id or host outside providers/"`.

---

### Task 9: ImageStore ports, documents/manipulator/gallery/memory adapters, naming rules (additive)

Spec §3.9, task A. **No dependency.** **Files:**
- Create: `src/integrations/images/{types.ts,naming.ts,registry.ts}`, `images/providers/{documents/index.ts,manipulator/index.ts,gallery/index.ts,memory/index.ts}`, `config/images.json`
- Modify: `src/integrations/receipts/capture.ts` (re-export the pure rules from `images/naming.ts`; its vendor-using functions stay for Task 10)
- Test: `images/__tests__/{naming.test.ts,store.test.ts,processor.test.ts}`

**Interfaces:**
- Produces: `ImageStore`, `ImageProcessor`, `ImageSource`, `ImageStoreError` (spec §3.9); `imageStore()`, `imageProcessor()`, `imageSource()`; naming: `receiptPath(now, uuid, part?)`, `receiptImageFiles(firstUri)`, `targetLongestEdge(lines)`, `resizeFor(w, h, edge)` (moved verbatim from `capture.ts:11-30`).

- [ ] **Step 0: Pins for the pure rules from today's tests.** `naming.test.ts` copies the cases of the existing `capture` tests (year folder, `-2` suffix, 1600/2000 edge, `resizeFor` null when small) as expected values; run it against `capture.ts` exports first (PASS), commit, then point it at `images/naming`.
- [ ] **Step 1: Write the failing tests**
```ts
// store.test.ts — contract run on memory and on documents (expo-file-system mocked in memory)
import { createMemoryImageStore } from '../providers/memory';
test('save moves under a relative path; base64, exists, delete, readAll/writeAll round-trip', async () => {
  const s = createMemoryImageStore({ '/tmp/a.jpg': new Uint8Array([1, 2, 3]) });
  const saved = await s.save('/tmp/a.jpg', 'receipts/2026/u1.jpg');
  expect(saved.path).toBe('receipts/2026/u1.jpg');
  expect(await s.exists(saved.path)).toBe(true);
  expect(await s.base64(saved.path)).toBe('AQID');
  expect(await s.readAll()).toEqual([{ path: 'receipts/2026/u1.jpg', bytes: new Uint8Array([1, 2, 3]) }]);
  await s.delete(saved.path); await s.delete(saved.path);                      // twice: missing is fine
  expect(await s.exists(saved.path)).toBe(false);
});
// processor.test.ts — the manipulator adapter asks the library for exactly what capture.ts asks today
test('normalise applies resize then saves JPEG at quality 0.85', async () => {
  const calls: unknown[] = [];
  jest.doMock('expo-image-manipulator', () => ({ SaveFormat: { JPEG: 'jpeg' }, ImageManipulator: { manipulate: () => ({ resize: (r: unknown) => { calls.push(['resize', r]); }, renderAsync: async () => ({ saveAsync: async (o: unknown) => { calls.push(['save', o]); return { uri: 'file:///x.jpg', width: 1200, height: 1600 }; } }) }) } }));
  const { manipulator } = require('../providers/manipulator');
  await manipulator.normalise('file:///in.jpg', { resize: { height: 2000 }, quality: 0.85 });
  expect(calls).toEqual([['resize', { height: 2000 }], ['save', { compress: 0.85, format: 'jpeg' }]]);
});
```
(Shape the mock like the real `expo-image-manipulator` calls in `capture.ts:32-36`; read them first.)
- [ ] **Step 2: Run them to see them fail** — `npx jest src/integrations/images` → FAIL.
- [ ] **Step 3: Implement.** `documents` = the `File/Directory/Paths` code of `capture.ts:40-42`, `vision.ts:12`, `backup/providers/local-photos` (year folders and legacy flat files), `useReceiptWrites.ts:44` delete; `manipulator` = `capture.ts:31-37`; `gallery` = `capture.ts:47-50`; `config/images.json` per spec (`quality` 0.85, edges 1600/2000). No caller changes.
- [ ] **Step 4: Run the tests** — `npx jest src/integrations/images src/integrations/receipts` → PASS; tsc as Task 1.
- [ ] **Step 5: Commit** — `git commit -m "ImageStore: ports, documents/manipulator/gallery/memory adapters, naming rules moved (additive)"`.

---

### Task 10: ImageStore callers and boundary

Spec §3.9, task B. **After Tasks 9 and 7.** **Files:**
- Modify: `src/integrations/receipts/{capture.ts,vision.ts}`, `src/hooks/useReceiptWrites.ts:2,41-44`, `src/services/history.ts:5,58`, `src/services/reset.ts:8,92`, `src/integrations/backup/providers/local-photos` (delete; `BackupService` default `photos` = `{ readAll: () => imageStore().readAll(), writeAll: (f) => imageStore().writeAll(f) }`), `src/services/backup/platform.ts` (delete the Task 7 shim)
- Create: `src/integrations/images/__tests__/boundary.test.ts`
- Test: existing capture/vision/history/reset/backup tests (updated to inject the memory store; expectations unchanged), `images/__tests__/callers.test.ts`

**Interfaces:** Consumes Task 9 and Task 7 exports. Produces nothing new.

- [ ] **Step 0:** the Task 9 naming pins and the Task 7 golden are green; run `npx jest src/services/__tests__ src/integrations/receipts 2>&1 | tail -5` and note the count.
- [ ] **Step 1: Write the failing tests**
```ts
// callers.test.ts
import { createMemoryImageStore } from '../providers/memory';
import { __setImageStoreForTests } from '../registry';
test('deleting a receipt removes every photo file of it, and a missing file is not an error', async () => {
  const s = createMemoryImageStore({}); __setImageStoreForTests(s);
  await s.save('/t/1', 'receipts/2026/u.jpg'); await s.save('/t/2', 'receipts/2026/u-2.jpg');
  const { deleteReceiptPhotos } = require('@/hooks/useReceiptWrites');            // extract the loop at useReceiptWrites.ts:41-44 as this named function
  await deleteReceiptPhotos('receipts/2026/u.jpg');
  expect(await s.readAll()).toEqual([]);
  await expect(deleteReceiptPhotos('receipts/2026/u.jpg')).resolves.toBeUndefined();
});
test('prune and reset delete photos through the image store, not through backup', async () => {
  const src = require('node:fs').readFileSync('src/services/history.ts', 'utf8') + require('node:fs').readFileSync('src/services/reset.ts', 'utf8');
  expect(src).not.toMatch(/services\/backup|integrations\/backup/);
});
```
`boundary.test.ts`: `expo-image-manipulator|expo-image-picker` only in `images/providers/`; `expo-file-system` only under `images/providers/`, `secrets/providers/`, `backup/providers/`, `src/platform/providers/` (and `lib/logStore*` until Task 12 moves it: allowlist that one file with its reason); no `receipts/` + year path built outside `images/naming.ts` (`/['"`]receipts\//`).
- [ ] **Step 2: Run them to see them fail** — `npx jest src/integrations/images` → FAIL.
- [ ] **Step 3: Implement.** `capture.ts` `preprocess` = `imageProcessor().normalise` then `imageStore().save(tmp, receiptPath(...))` returning the same `CapturedImage`; `pickFromGallery` = `imageSource().pickFromGallery()`; `vision.ts` `images = await Promise.all(uris.map((u) => imageStore().base64(u)))`; `history.ts`/`reset.ts` call `imageStore().delete(uri)`; remove the temporary shim. Empty the allowlist (except the logStore line).
- [ ] **Step 4: Run the tests** — `npx jest src/integrations src/services src/hooks 2>&1 | tail -12; npx jest src/hooks/__tests__/hooks.perf.test.ts -i` → PASS; tsc as Task 1. Emulator pass (orchestrator): scan a receipt from camera and gallery on kompas-p8, delete it, make a backup with photos and restore it.
- [ ] **Step 5: Commit** — `git commit -m "ImageStore: capture, vision, deletes and backup photos on the image store; boundary test"`.

---

### Task 11: Platform shims (A): runtime, capabilities, facility interfaces and adapters (new files only)

Spec §3.10, task A. **No dependency.** **Files:**
- Create: `src/platform/{runtime.ts,capabilities.ts,types.ts,registry.ts}`, `src/platform/providers/{clipboard,urlOpener,filePicker,fileReader,appReload,fileSharer,backgroundTasks,camera}.ts` and `.web.ts` variants (or fakes), `config/platform.json`, `src/platform/__tests__/{runtime.test.ts,contract.test.ts}`
- Modify: nothing outside `src/platform/` (the temporary `src/platform/reload.ts` Task 7 created is replaced by `providers/appReload.ts` here only if Task 7 is merged; otherwise Task 12 does it)
- Test: as above

**Interfaces:**
- Produces: `runtime`, `capabilities`, and the interfaces `Clipboard`, `UrlOpener`, `FilePicker`, `FileReader`, `AppReload`, `FileSharer`, `BackgroundTasks`, `CameraAccess` (spec §3.10) with `clipboard()`, `urlOpener()`, `filePicker()`, `fileReader()`, `appReload()`, `fileSharer()`, `backgroundTasks()`, `cameraAccess()` accessors and `__setPlatformForTests(partial)`.

- [ ] **Step 0:** nothing to record (additive). List the call sites to migrate in Task 12 with `git grep -nE "expo-(clipboard|document-picker|linking|updates|sharing|background-task|task-manager|camera|intent-launcher)|Platform\.(OS|select)" -- src app ':!*__tests__*' > $TEMP/platform-sites.txt` and keep the count in the commit message.
- [ ] **Step 1: Write the failing tests**
```ts
// runtime.test.ts
test('capabilities follow the runtime and config can switch one off', () => {
  jest.isolateModules(() => {
    jest.doMock('react-native', () => ({ Platform: { OS: 'android', select: (o: Record<string, unknown>) => o.android ?? o.default } }));
    jest.doMock('../../../config/platform.json', () => ({ capabilities: { backgroundSync: false } }));
    const { capabilities, runtime } = require('../capabilities');
    expect(runtime.isWeb).toBe(false);
    expect(capabilities).toMatchObject({ backup: true, camera: true, webViewLogin: true, backgroundSync: false });
  });
  jest.isolateModules(() => {
    jest.doMock('react-native', () => ({ Platform: { OS: 'web', select: (o: Record<string, unknown>) => o.web ?? o.default } }));
    const { capabilities } = require('../capabilities');
    expect(capabilities).toMatchObject({ backup: false, camera: false, webViewLogin: false, backgroundSync: false, localNotifications: false });
  });
});
// contract.test.ts — each facility's fake satisfies the same contract as the native adapter with its Expo module mocked
test('urlOpener: open resolves, canOpen is boolean, a rejecting scheme is a rejected promise (as Linking.openURL)', async () => {
  jest.doMock('expo-linking', () => ({ openURL: async (u: string) => { if (u.startsWith('nope:')) throw new Error('no handler'); }, canOpenURL: async (u: string) => !u.startsWith('nope:') }));
  const { urlOpener } = require('../providers/urlOpener');
  await expect(urlOpener.open('https://x')).resolves.toBeUndefined();
  await expect(urlOpener.open('nope://x')).rejects.toThrow();
  expect(await urlOpener.canOpen('nope://x')).toBe(false);
});
test('filePicker returns null on cancel and {uri,name} on pick', async () => {
  jest.doMock('expo-document-picker', () => ({ getDocumentAsync: jest.fn().mockResolvedValueOnce({ canceled: true }).mockResolvedValueOnce({ canceled: false, assets: [{ uri: 'file:///c/a.zip', name: 'a.zip' }] }) }));
  const { filePicker } = require('../providers/filePicker');
  expect(await filePicker.pick({})).toBeNull();
  expect(await filePicker.pick({})).toEqual({ uri: 'file:///c/a.zip', name: 'a.zip' });
});
```
- [ ] **Step 2: Run them to see them fail** — `npx jest src/platform` → FAIL.
- [ ] **Step 3: Implement.** `runtime.ts` is the only `Platform.OS` reader in the new code; `capabilities` = `{ backup: !web, camera: !web, webViewLogin: !web, backgroundSync: !web, batteryExemption: os === 'android', localNotifications: !web, share: !web }` overlaid with `config/platform.json.capabilities`; each provider wraps its Expo module with the exact options the call sites use today (`DocumentPicker.getDocumentAsync({ type: '*/*', copyToCacheDirectory: true })`, `Clipboard.setStringAsync`, `Updates.reloadAsync` / `DevSettings.reload` in dev, `Sharing.shareAsync(uri, { mimeType, dialogTitle })`, the existing `services/background/task.ts` register/unregister bodies); `.web.ts` variants = today's web behaviour (no-op / null / throws "not available on web" where the old code threw). `camera` exposes `usePermission()` and a `Camera` component wrapper around `CameraView` with `takePicture()`.
- [ ] **Step 4: Run the tests** — `npx jest src/platform` → PASS; tsc as Task 1.
- [ ] **Step 5: Commit** — `git commit -m "Platform shims: runtime, capabilities and facility adapters (additive)"`.

---

### Task 12: Platform shims (B): callers, boundary

Spec §3.10, task B. **After Tasks 11, 2, 3, 4, 7, 8, 10** (it edits hooks those tasks edit). **Files:**
- Modify: `src/hooks/{useBackup.ts:2,13,36,useImport.ts:2,useDiagnostics.ts:5,useBankConnect.ts:2,useScan.ts:3,13,useToday.ts:382-383}`, `src/screens/settings/{Ai.tsx:3,Diagnostics.tsx:120,Language.tsx:3,50,WebViewLogin.tsx:36}`, `src/screens/ScanCamera.tsx:4`, `src/components/sheets/Task.tsx:52`, `src/components/DbGate.tsx:81`, `src/lib/{bankApp.ts:8,logStore.ts:1-2}`, `src/services/{background/task.ts,import/importCamt.ts:1}`, `src/state/session.ts:32,76,90`, `src/integrations/backup/providers/folder` (reload via `appReload()`)
- Create: `src/platform/__tests__/boundary.test.ts`
- Test: existing tests of those files (expectations unchanged), `platform/__tests__/callers.test.ts`

**Interfaces:** Consumes Task 11 accessors/capabilities. Produces nothing new.

- [ ] **Step 0:** `npx jest 2>&1 | grep -E "^Tests:|^FAIL" > $TEMP/before.txt` (record the pass/fail baseline; the web visual gate's baseline is main's).
- [ ] **Step 1: Write the failing test**
```ts
// platform/__tests__/boundary.test.ts
import fs from 'node:fs'; import path from 'node:path';
const ROOT = path.join(__dirname, '..', '..', '..');
const PLATFORM = path.join(ROOT, 'src', 'platform') + path.sep;
const FS_OWNERS = ['src/integrations/secrets/providers/', 'src/integrations/backup/providers/', 'src/integrations/images/providers/', 'src/platform/providers/'];
const MODULES = /from\s+['"](expo-clipboard|expo-document-picker|expo-linking|expo-updates|expo-background-task|expo-task-manager|expo-sharing|expo-camera|expo-intent-launcher|expo-notifications)['"]/;
const FS = /from\s+['"]expo-file-system['"]/;
const PLATFORM_OS = /\bPlatform\.(OS|select)\b/;
// Layout, not a dependency: rendering differences between web and native. Each has its reason.
export const LAYOUT_ALLOWLIST: Record<string, string> = {
  'src/components/AppProviders.tsx': 'web document dir/lang and shell dir attribute', 'src/components/Dialog.tsx': 'autofocus on native only',
  'src/components/LogViewer.tsx': 'monospace font family', 'src/components/Sheet.tsx': 'iOS sheet geometry', 'src/components/sheets/Menu.tsx': 'native driver flag',
  'src/components/Table.tsx': 'RTL header alignment differs on web', 'src/lib/a11yFocus.ts': 'focus API exists on native only', 'src/lib/fonts.ts': 'font set per OS',
  'src/integrations/receipts/providers/jumbo/Host.tsx': 'adapter-internal',
};
function files(dir: string, out: string[] = []): string[] { for (const e of fs.readdirSync(dir, { withFileTypes: true })) { if (e.name === 'node_modules' || e.name.startsWith('.')) continue; const p = path.join(dir, e.name); if (e.isDirectory()) files(p, out); else if (/\.(ts|tsx)$/.test(e.name)) out.push(p); } return out; }
test('Expo platform modules only in platform/providers; Platform.OS only in platform/ and the layout list', () => {
  const bad: string[] = [];
  for (const f of [...files(path.join(ROOT, 'src')), ...files(path.join(ROOT, 'app'))]) {
    const rel = path.relative(ROOT, f).split(path.sep).join('/');
    if (/\/(__tests__|__fixtures__)\//.test(rel) || rel.startsWith('src/data/demo/') || rel.startsWith('src/test-utils/')) continue;
    const src = fs.readFileSync(f, 'utf8');
    const inPlatformProviders = f.startsWith(PLATFORM + 'providers' + path.sep);
    if (MODULES.test(src) && !inPlatformProviders) bad.push(`${rel}: Expo platform module`);
    if (FS.test(src) && !FS_OWNERS.some((o) => rel.startsWith(o))) bad.push(`${rel}: expo-file-system`);
    if (PLATFORM_OS.test(src) && !f.startsWith(PLATFORM) && !(rel in LAYOUT_ALLOWLIST)) bad.push(`${rel}: Platform.OS`);
  }
  expect(bad).toEqual([]);
});
```
`callers.test.ts`: `useScan` mounts no camera when `capabilities.camera` is false (inject through `__setPlatformForTests`); `useBackup` is disabled when `capabilities.backup` is false; `openBankApp` calls `urlOpener().open('abnamro://')` and falls back to the Play Store URL when it rejects (the existing `bankApp` test passes `open` injected: keep it).
- [ ] **Step 2: Run them to see them fail** — `npx jest src/platform/__tests__` → FAIL listing the files above.
- [ ] **Step 3: Implement.** One file at a time, rerunning its own tests: `Platform.OS !== 'web'` → `capabilities.<x>` or `!runtime.isWeb`; `Linking.openURL` → `urlOpener().open`; `Clipboard` → `clipboard()`; `Updates.reloadAsync` in `Language.tsx` → `appReload().reload()` (keep the `I18nManager.isRTL` condition); `DocumentPicker` → `filePicker().pick`; `logStore.ts` file ops → `src/platform/providers/logFiles` implementing the existing `LogFileFs` seam (`lib/logFile.ts` already has it) and `Sharing` → `fileSharer()`; `importCamt.ts` `new File(uri).text()/bytes()` → `fileReader()`; `task.ts` → `backgroundTasks()`; `CameraView` in `ScanCamera.tsx` → the `Camera` wrapper. `src/state/session.ts:32,76,90` read `runtime.isWeb`.
- [ ] **Step 4: Run the tests** — `npx jest 2>&1 | grep -E "^Tests:|^FAIL"` equals `before.txt` plus the new tests; `npx jest src/hooks/__tests__/hooks.perf.test.ts -i` → PASS; `node tools/design-sync/check-drift.mjs` → `no drift`; visual gate `npm run visual:static` + playwright → no new failure vs main's baseline. Emulator pass (orchestrator, kompas-p8): share logs, copy to clipboard, language switch to Arabic and back, camera, background-task toggle.
- [ ] **Step 5: Commit** — `git commit -m "Platform shims: callers on runtime, capabilities and facility adapters; boundary test"`.

---

### Task 13: Notifications adapter without copy

Spec §3.11. **No dependency.** **Files:**
- Modify: `src/platform/notificationsTypes.ts` (`PlannedMessage`, `ChannelSpec`; `schedule(m: PlannedMessage)`, `ensureChannels(specs: ChannelSpec[])`), `src/platform/notifications.ts` (drop `@/i18n`, `@/services/alerts/copy`, `@/state/session`), `src/platform/notifications.web.ts`, `src/services/notifications/Scheduler.ts:11-40` (builds copy and channel specs), `src/services/notifications/plan.ts` (exports `PlannedMessage` helper type)
- Create: `src/platform/notificationChannels.ts` (channel ids/importances), `src/platform/providers-memory/notifications.ts` or `src/services/notifications/__tests__/memoryAdapter.ts` (records calls), `src/platform/__tests__/notificationsBoundary.test.ts`
- Test: `src/services/notifications/__tests__/copyTable.test.ts`, existing scheduler tests (switch their hand-written fake to the memory adapter; expectations unchanged)

**Interfaces:**
- Produces: `PlannedMessage`, `ChannelSpec`; `NotificationsAdapter.schedule(m)`, `.ensureChannels(specs)`; `channelSpecs(lang): ChannelSpec[]` (in `Scheduler.ts`, the only place that calls `t()` for channel names).

- [ ] **Step 0: Record channels and copy from the OLD adapter.** Commit first a test that runs the old adapter with `expo-notifications` mocked:
```ts
// src/platform/__tests__/notificationsGolden.test.ts
test('channels and a scheduled message exactly as the OS receives them today', async () => {
  const calls: unknown[] = [];
  jest.doMock('expo-notifications', () => ({ setNotificationHandler: () => {}, AndroidImportance: { DEFAULT: 3, HIGH: 4, MAX: 5 }, SchedulableTriggerInputTypes: { DATE: 'date' },
    setNotificationChannelAsync: async (id: string, o: unknown) => { calls.push(['channel', id, o]); }, scheduleNotificationAsync: async (o: unknown) => { calls.push(['schedule', o]); return 'id1'; } }));
  jest.doMock('react-native', () => ({ Platform: { OS: 'android' } }));
  const { useSession } = require('@/state/session'); useSession.setState({ lang: 'en' });
  const { notifications } = require('../notifications');
  await notifications.ensureChannels();
  await notifications.schedule({ alertId: 4, kind: 'commitment_due', severity: 'info', fireAt: new Date('2026-10-05T07:00:00Z'), channel: 'kompas-info', route: '/plan', payload: SAMPLE_PAYLOAD });
  expect(calls).toMatchSnapshot('old-adapter');
});
```
(`SAMPLE_PAYLOAD` from the existing `alerts/copy` test.) Run `npx jest src/platform/__tests__/notificationsGolden.test.ts` → writes the snapshot on old code; commit test + snapshot.
- [ ] **Step 1: Write the failing tests**
```ts
// copyTable.test.ts — the scheduler builds copy; the adapter receives strings
import { createMemoryNotifications } from './memoryAdapter';
import { alertCopy } from '@/services/alerts/copy';
test.each(['en', 'nl', 'ar'] as const)('every alert kind reaches the adapter with its %s title and body', async (lang) => {
  const mem = createMemoryNotifications();
  await scheduleThrough(mem, lang, ALL_KINDS_SAMPLES);                        // the Scheduler entry point with the adapter injected
  for (const [i, s] of ALL_KINDS_SAMPLES.entries()) expect(mem.scheduled[i]).toMatchObject({ title: alertCopy(s.kind, s.payload, lang).title, body: alertCopy(s.kind, s.payload, lang).body, channel: s.channel });
});
test('channel specs keep the ids and importances the devices already hold', () => {
  const { channelSpecs } = require('../Scheduler');
  expect(channelSpecs('en').map((c: { id: string; importance: string; bypassDnd?: boolean }) => [c.id, c.importance, !!c.bypassDnd])).toEqual([['kompas-info', 'default', false], ['kompas-warn', 'high', false], ['kompas-critical', 'max', true]]);
});
// notificationsBoundary.test.ts
test('the notifications adapter imports no copy, store or feature code', () => {
  const src = require('node:fs').readFileSync('src/platform/notifications.ts', 'utf8');
  expect(src).not.toMatch(/from\s+['"]@\/(i18n|services|state)/);
  expect(src).not.toMatch(/useSession|alertCopy/);
});
```
- [ ] **Step 2: Run them to see them fail** — `npx jest src/services/notifications src/platform/__tests__/notificationsBoundary.test.ts` → FAIL.
- [ ] **Step 3: Implement.** `Scheduler.ts` gains `channelSpecs(lang)` (names `t('kompas')`, `t('kompas-attention')`, `t('kompas-urgent')`, ids/importances from `notificationChannels.ts`) and, before `adapter.schedule`, builds `{ ...planned, title, body }` with `alertCopy(kind, payload, lang)` (language from the session at call time, as the adapter did). The adapter's `ensureChannels(specs)` loops `setNotificationChannelAsync(id, { name, importance: map[importance], bypassDnd })` with the same constants; `schedule(m)` posts `{ title: m.title, body: m.body, data: { app: 'kompas', alertId: m.alertId, route: m.route, kind: m.kind } }`, trigger `{ type: DATE, date: m.fireAt, channelId: m.channel }`. Re-run the golden: its snapshot must match (the adapter is now called with strings, so the golden test is rewritten to call through the Scheduler and compare the same snapshot).
- [ ] **Step 4: Run the tests** — `npx jest src/services src/platform 2>&1 | tail -10` → PASS (snapshot unchanged); tsc as Task 1. Emulator pass (orchestrator): a scheduled alert fires on kompas-p8 with the right title/body and appears in the same Android channel.
- [ ] **Step 5: Commit** — `git commit -m "Notifications: the adapter takes title, body and channel specs; copy built by the scheduler"`.

---

### Task 14: Statement importers under a registry; neutral statement types

Spec §3.12 (a). **After Task 4** (shares `bank/mapTransaction.ts` imports); parallel with Task 12 (disjoint files). **Files:**
- Move: `src/integrations/camt/parser.ts` → `src/integrations/import/providers/camt053/index.ts` (+ its tests); `import/mt940.ts` → `providers/mt940/index.ts`; `import/csv.ts` → `providers/csv/index.ts` (+ tests)
- Create: `import/{types.ts,registry.ts,decode.ts}`, `config/import.json`, `import/__tests__/{registry.test.ts,golden.test.ts,boundary.test.ts}`, `tests/fixtures/import-golden/out.json`
- Modify: `import/index.ts` (re-exports the registry API), `src/data/repos/import.ts:2`, `src/integrations/bank/mapTransaction.ts:3`, `src/services/import/importCamt.ts:8-10`
- Test: moved parser tests unchanged; new tests above

**Interfaces:**
- Produces: `IStatementImporter { id: string; descriptor: { id; name; extensions; priority }; sniff; parse }`; `importers()`, `importerFor(content, forced?)`, `importerOf(id)`; neutral `ParsedStatement`, `ParsedEntry`, `statementKeys`, `dedupeHash`, `ImportError` (`CamtError extends ImportError`), `decodeStatement`.

- [ ] **Step 0: Golden outputs from the OLD code.** On the starting commit, a test runs `importerFor(content).parse(content)` for every statement file under `tests/fixtures/` (CAMT.053, MT940, the six CSV layouts: list with `git ls-files tests/fixtures | grep -Ei "camt|mt940|csv|statement"`), reduces each to `{ id, statements: [{ iban, entries: n, firstKey: statementKeys(entries)[0], firstHash: dedupeHash(entries[0]) }] }` and writes/compares `tests/fixtures/import-golden/out.json` (`GOLDEN=1` to write). Commit test + fixture first.
- [ ] **Step 1: Write the failing tests**
```ts
// registry.test.ts
import { importerFor, importerOf, importers } from '../registry';
test('importers in config order; sniff picks by content; forced id wins', () => {
  expect(importers().map((i) => i.id)).toEqual(['camt053', 'mt940', 'csv']);
  expect(importerFor('<Document xmlns="urn:iso:std:iso:20022:tech:xsd:camt.053.001.02"><BkToCstmrStmt/></Document>')!.id).toBe('camt053');
  expect(importerFor(':20:STARTUMS\n:25:NL00ABNA0000001234')!.id).toBe('mt940');
  expect(importerFor('nothing a bank would write')).toBeNull();
  expect(importerFor('anything', 'csv')!.id).toBe('csv');
  expect(importerOf('mt940')!.descriptor.extensions).toContain('sta');
});
test('a fourth format is one adapter plus config', () => {
  jest.isolateModules(() => {
    jest.doMock('../providers/mt940', () => ({ importer: { id: 'fake', descriptor: { id: 'fake', name: 'Fake', extensions: ['fk'], priority: 0 }, sniff: (h: string) => h.startsWith('FAKE'), parse: () => [] } }));
    jest.doMock('../../../../config/import.json', () => ({ importers: [{ id: 'fake' }, { id: 'camt053' }, { id: 'csv' }] }));
    expect(require('../registry').importerFor('FAKE...')!.id).toBe('fake');
  });
});
```
`golden.test.ts` = Step 0's test pointed at the new registry (same fixture, unchanged). `boundary.test.ts`: nothing outside `import/providers/` and `import/registry.ts` imports `…/providers/(camt053|mt940|csv)`; `src/integrations/camt` no longer exists; no `'camt053'|'mt940'` literal outside `import/`, config, tests.
- [ ] **Step 2: Run them to see them fail** — `npx jest src/integrations/import` → FAIL.
- [ ] **Step 3: Implement.** `git mv` the three parsers; each exports `importer` (the old object) and keeps its pure functions; `types.ts` holds `ParsedStatement`/`ParsedEntry` and `statementKeys`/`dedupeHash`/`amountToCents`/`slashFields` copied verbatim from `camt/parser.ts:14-34,117-134` (import them from `types.ts` inside the camt adapter); `CamtError` stays exported from the camt adapter as a subclass of `ImportError` and `importCamt.ts` catches `ImportError`; `decode.ts` = `decodeStatement`; `registry.ts` reads `config/import.json` `{ "importers": [{ "id": "camt053" }, { "id": "mt940" }, { "id": "csv" }] }`, orders by it, throws on an unknown id. Update the three importers of the old paths.
- [ ] **Step 4: Run the tests** — `npx jest src/integrations src/services/import src/data 2>&1 | tail -12` → PASS (golden unchanged); tsc as Task 1.
- [ ] **Step 5: Commit** — `git commit -m "Statement importers: registry and config, neutral statement types, parsers under providers/"`.

---

### Task 15: Bank directory and bank app launcher

Spec §3.12 (b)(c). **After Tasks 14 and 12** (uses `urlOpener`). **Files:**
- Create: `config/banks.json`, `src/integrations/banks/{types.ts,registry.ts,launcher.ts}`, `src/integrations/banks/__tests__/{registry.test.ts,launcher.test.ts,boundary.test.ts}`
- Modify: `src/integrations/import/banks.ts` (derive `IMPORT_BANKS`, `bankOfIban`, `isImportBank`, `ImportBankId = string` from the registry; export names unchanged), `src/lib/bankApp.ts` (re-export `openBankApp` from `banks/launcher` for `Today.tsx:2`), `src/integrations/bank/connect.ts:113` (the "pin first" bank from config), `src/integrations/bank/parsers/index.ts` (`aspspMatch` from config for the matcher id), `src/screens/settings/ImportBank.tsx:19`
- Test: existing `import/banks` and `bankApp` tests unchanged

**Interfaces:**
- Produces: `BankInfo { id; name; ibanCode?; importSteps: string[]; app?: { scheme: string; storeUrl: string }; pinFirst?: boolean; aspspMatch?: string }`; `banks()`, `bankOfIban(iban)`, `importStepsOf(id)`, `appOf(id)`, `primaryBankId()`, `isBankId(id)`; `openBankApp(bankId?, { opener? })`.

- [ ] **Step 0: Pins from today's tables.** `registry.test.ts` first, from the old file contents (copy the real literals when writing):
```ts
test('the IBAN-code table and the eight banks\' step lists are exactly today\'s', () => {
  expect(bankOfIban('NL00ABNA0000001234')).toBe('ABN AMRO');
  expect(bankOfIban('NL00INGB0000000001')).toBe('ING');
  expect(bankOfIban('REVOLUT-EUR')).toBe('Revolut');
  expect(bankOfIban('NL00ZZZZ0000000001')).toBeNull();
  expect(Object.keys(IMPORT_BANKS)).toEqual(['abnamro', 'ing', 'rabobank', 'bunq', 'revolut', 'triodos', 'asn', 'other']);
  expect(IMPORT_BANKS.abnamro.steps).toEqual([/* the three strings of banks.ts:7, pasted */]);
});
```
Run against the old `import/banks.ts` → PASS; commit first, then repoint.
- [ ] **Step 1: Write the failing tests**
```ts
// launcher.test.ts
import { openBankApp } from '../launcher';
test('opens the bank app, falls back to its Play Store page when nothing handles the scheme', async () => {
  const opened: string[] = [];
  await openBankApp('abnamro', { opener: { open: async (u) => { opened.push(u); if (u === 'abnamro://') throw new Error('no handler'); }, canOpen: async () => false } });
  expect(opened).toEqual(['abnamro://', 'https://play.google.com/store/apps/details?id=com.abnamro.nl.mobile.payments']);
});
test('a bank without app data throws a typed error instead of guessing a scheme', async () => {
  await expect(openBankApp('ing', { opener: { open: async () => {}, canOpen: async () => true } })).rejects.toThrow(/no app/i);
});
test('a bank added in config appears in the IBAN map and the import steps with no code', () => {
  jest.isolateModules(() => {
    jest.doMock('../../../../config/banks.json', () => ({ banks: [{ id: 'testbank', name: 'Test Bank', ibanCode: 'TEST', importSteps: ['Do x.'], pinFirst: true }] }));
    const r = require('../registry');
    expect(r.bankOfIban('NL00TEST0000000001')).toBe('Test Bank');
    expect(r.primaryBankId()).toBe('testbank');
  });
});
```
`boundary.test.ts`: no `/\b(ABNA|INGB|RABO|BUNQ|REVO|TRIO|ASNB|SNSB|RBRB|KNAB)\b/`, `abnamro://` or `play.google.com/store` outside `config/banks.json`, `bank/parsers/abnamro.ts` (adapter), demo, tests.
- [ ] **Step 2: Run them to see them fail** — `npx jest src/integrations/banks` → FAIL.
- [ ] **Step 3: Implement.** `config/banks.json` from the old tables verbatim (all 8 `importSteps`, all IBAN codes with names, ABN `app` data from `lib/bankApp.ts:5-6`, `pinFirst: true` on ABN AMRO, `aspspMatch: "ABN AMRO"` where `bank/parsers/abnamro.ts` matches); `registry.ts` validates unique ids/codes; `launcher.ts` = `lib/bankApp.ts` logic over `urlOpener()` (inject for tests) with a bank-id argument defaulting to `primaryBankId()`; `connect.ts:113` orders by `pinFirst` then A–Z as today. Empty the allowlist.
- [ ] **Step 4: Run the tests** — `npx jest src/integrations src/screens src/hooks src/lib 2>&1 | tail -12` → PASS; tsc as Task 1.
- [ ] **Step 5: Commit** — `git commit -m "Bank directory: one config for names, IBAN codes, import steps and app launch; launcher on UrlOpener"`.

---

### Task 16: Close-out: aliases removed, one boundary run, STATUS

**After all.** **Files:**
- Modify: delete the temporary re-exports (`secrets/secureStore.ts` wrappers `getSecret/setSecret/deleteSecret`, `services/backup/BackupService.ts` shim, `normalise/payLater.ts` re-exports, `bank` and `capture.ts` stubs, `import/index.ts` legacy names); `docs/STATUS.md`
- Create: `src/__tests__/adapterBoundaries.test.ts`
- Test: every module's boundary test plus the umbrella test

- [ ] **Step 1: Write the failing test**
```ts
// src/__tests__/adapterBoundaries.test.ts — every module has a boundary test with an empty allowlist
import fs from 'node:fs'; import path from 'node:path';
const MODULES = ['classifier', 'model', 'receipts', 'secrets', 'oauth', 'bank', 'liabilities', 'backup', 'mail', 'images', 'import', 'banks'];
test.each(MODULES)('%s has a boundary test and its allowlist is empty', (m) => {
  const p = path.join(__dirname, '..', 'integrations', m, '__tests__', 'boundary.test.ts');
  expect(fs.existsSync(p)).toBe(true);
  const src = fs.readFileSync(p, 'utf8');
  const m2 = /export const ALLOWLIST[^=]*=\s*\[([\s\S]*?)\]/.exec(src);
  if (m2) expect(m2[1].replace(/\/\/.*$/gm, '').trim()).toBe('');
});
test('platform has a boundary test with only the named layout exceptions', () => {
  expect(fs.existsSync(path.join(__dirname, '..', 'platform', '__tests__', 'boundary.test.ts'))).toBe(true);
});
test('no config file names a provider without an adapter or descriptor', () => {
  for (const f of ['secrets', 'oauth', 'bank', 'backup', 'images', 'import', 'receipts', 'mail', 'paylater', 'banks', 'platform']) expect(fs.existsSync(path.join(__dirname, '..', '..', 'config', `${f}.json`))).toBe(true);
});
```
- [ ] **Step 2: Run it to see it fail** — `npx jest src/__tests__/adapterBoundaries.test.ts` → FAIL on whatever Tasks 1-15 left (a missing boundary test, a non-empty allowlist, a missing config).
- [ ] **Step 3: Implement** — remove the aliases (`git grep -nE "getSecret|setSecret|deleteSecret|putLargeSecret|getLargeSecret|services/backup/BackupService|PAYLATER_PROVIDER_LABEL" -- src app ':!*__tests__*'` shows each caller to point at the new API), fix what the umbrella test lists at its cause, and update `docs/STATUS.md`: "Adapter conversions" moved from "Not started" to "Merged" with one line per concern and the remaining owner-blocked checks (Enable Banking live, Outlook client id, Gmail reconnect, sessions on the phone).
- [ ] **Step 4: Full verification**

Run: `npx jest > "$TEMP/full.txt" 2>&1; grep -E "^Tests:|^FAIL" "$TEMP/full.txt"` → all pass except `mail/__tests__/oauth.test.ts`.
Run: `npx jest src/hooks/__tests__/hooks.perf.test.ts src/screens/__tests__/lists.perf.test.tsx -i` → PASS.
Run: `npx tsc --noEmit -p . 2>&1 | grep -v "\"/scan\"" | grep error | head` → only the known route-typing errors.
Run: `node tools/design-sync/check-drift.mjs` → `no drift`; `node tools/design-sync/gen-strings.mjs --check` → clean.
Visual gate (`npm run visual:static`, then `KOMPAS_APP_URL=http://localhost:8090 npx playwright test -c tools/design-sync/playwright.config.ts`) → no new failure beyond main's baseline.
Emulator pass on kompas-p8 (orchestrator): sessions still signed in, Gmail reconnect, receipt scan, backup export + restore, notification, language switch.

- [ ] **Step 5: Commit**
```bash
git add -A src config docs/STATUS.md
git commit -m "Adapter conversions: aliases removed, one boundary run over every module, STATUS"
```
