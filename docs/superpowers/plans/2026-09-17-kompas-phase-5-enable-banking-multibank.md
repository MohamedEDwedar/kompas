# Kompas Phase 5 — Enable Banking sync-on-open and multi-bank Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Opening the app pulls new transactions and balances from every connected bank through Enable Banking, with per-connection consent, throttles and expiry alerts, a live bank picker, pluggable description parsers and statement importers, and the full `SyncOrchestrator` wired to cold start, foreground and pull-to-refresh.

**Architecture:** One aggregator client (`src/integrations/bank/enableBanking.ts`) speaks to `https://api.enablebanking.com` with RS256 JWTs minted on the device from an RSA key kept AES-GCM-encrypted in app storage. `bank_connections` replaces `bank_sessions`; every account belongs to at most one connection. `syncBank()` iterates connections and accounts, maps rows to `transactions` with the CAMT `dedupe_hash`, and caches balances in `settings`. `SyncOrchestrator.runSync(trigger)` (phone spec §7) is implemented step for step; steps that belong to later phases are no-ops that log. Bank-specific knowledge lives only in `src/integrations/bank/parsers/*` and `src/integrations/import/*` registries.

**Tech Stack:** react-native-quick-crypto (RS256 sign, AES-256-GCM, SHA-256), expo-secure-store, expo-file-system, expo-web-browser (`openAuthSessionAsync`), expo-linking (`kompas://bank/callback`), React Native `AppState`, drizzle-orm migration, TanStack Query, existing components (`ListRow`, `Chip`, `Switch`, `Dialog`, `SyncStatus`, `SearchField`, `Tile`).

**Spec:** `docs/superpowers/specs/2026-09-17-kompas-app-design.md` §5–§6; `kompas-phone-spec.md` §7, §8.2, §12.2 (rules `bank_session_expiring`, `stale_data`), §16.2–§16.3, §17 Phase 5, §21, §24.1, §24.4; `kompas-ui-spec.md` §4 SyncStatus, §5.33, §5.50; prototype `4c-extra-screens.html` (SettingsBanks, SettingsBankAdd/AspspPicker), `4-insights-settings.html` lines 154–171 (SettingsBank), `5b-extra-sheets.html` lines 1–15 (Sheet/Accounts), 149 and 151 (dlg-disconnect, dlg-consent).

## Global Constraints

- Owner preconditions (`docs/DECISIONS.md` #2, #12): before Task 3 the owner registers a Restricted Production application at enablebanking.com and stores the application id and the RSA private key on the phone only (never in the repo or chat). Scope: ABN AMRO only, current account **and** the savings account, which is linked to the Buffer goal (`goals.savingsAccountId`) when the consent completes. Other banks are reachable through the generic ASPSP picker but are not part of this phase's acceptance.
- Names of repositories, hooks, composers or engine helpers that this plan uses but no earlier plan defines are created in the task that first uses them, with the signature given at the use site, in the module named there; do not invent a different name for the same thing.
- Stage 0, D1–D3 and Phases 1–4 are done: the three bank screens (`settings-banks`, `settings-bank-add`, `settings-bank`), the `Accounts` sheet, `Dialog` ids `consent` and `disconnect`, `SyncStatus`, the CAMT importer (`src/integrations/camt/parser.ts`, `dedupeHash()` from Phase 1), `normaliseAndCategorise`, `matchCommitmentsAndIncome`, `detectRecurringCandidates`, `rematchReceipts`, `updateLiabilitiesFromInstalments` and `BackupService.maybeBackup()` exist. This phase replaces their demo data sources with real ones and must keep every `done` screen within the visual threshold.
- **Read https://enablebanking.com/docs/ before Task 3** and correct any endpoint, header or claim named below against the current docs; record deviations in `docs/DECISIONS.md`. The owner has a Restricted Production application (own accounts only), its `application_id` and private key PEM, and `kompas://bank/callback` registered as redirect URL.
- No hex/rgb literals outside `theme/`; no inline user-facing text; composed strings in `src/i18n/compose.ts`.
- Money integer cents; dates `yyyy-MM-dd`; timestamps ISO-8601 UTC. Amount strings from the API are parsed as strings split on `.`, never `parseFloat`.
- Secrets (application id, session ids, AES key) live in SecureStore; the RSA key lives encrypted in `documentDirectory/secrets/eb.key.enc`; nothing secret is logged or backed up.
- Throttle: one bank call per connection per account at most every 3 h unless forced; hard cap 4 per account per day; 429 → back off and mark the run `throttled`.
- Every integration test runs on recorded fixtures under `tests/fixtures/enablebanking/`; live calls happen only through the Settings screens.
- Commit after every task with the attribution lines from the session's system reminder.

## File structure created by this phase

```
src/data/schema.ts                         + bankConnections; accounts + connectionId, accountKind; drop bankSessions
src/data/migrations/000N_*.sql             generated
src/data/repos/bankConnections.ts          CRUD + status derivation
src/integrations/secrets/secureStore.ts    get/set/delete (exists from Phase 1 for LLM keys; extended)
src/integrations/secrets/largeSecret.ts    AES-GCM file secrets (§16.3)
src/integrations/bank/jwt.ts               mintJwt(applicationId, pem, now)
src/integrations/bank/enableBanking.ts     typed client: aspsps, auth, sessions, accounts, transactions, balances
src/integrations/bank/mapTransaction.ts    EB transaction → transactions insert row
src/integrations/bank/parsers/{index,generic,abnamro}.ts   IDescriptionParser registry
src/integrations/bank/syncBank.ts          syncBank(db, opts) over all connections
src/integrations/bank/connect.ts           connectBank(aspsp) end to end; renewConsent; disconnect
src/integrations/import/{index,camt053,mt940}.ts           IStatementImporter registry (+ sniff)
src/app/sync/SyncOrchestrator.ts           runSync(trigger) per §7
src/app/sync/useSyncTriggers.ts            cold start, AppState, pull-to-refresh hook
src/app/sync/throttle.ts                   pure: shouldCall(), callsToday()
src/app/alerts/rules/bankSessionExpiring.ts, staleData.ts   the two Phase 5 rules (rule registry from Phase 6 is not needed yet: a tiny `evaluateAlerts` runs these two)
src/hooks/useBanks.ts · useAspsps.ts · useAccounts.ts · useSyncStatus.ts
src/screens/SettingsBanks.tsx · SettingsBankAdd.tsx · SettingsBank.tsx   (replace demo-only data paths)
app/auth/bank-callback.tsx                 deep link target
tests/fixtures/enablebanking/*.json        recorded responses
tests/fixtures/mt940/abnamro.sta           MT940 sample
```

---

### Task 1: Schema — `bank_connections`, account columns, migration

**Files:**
- Modify: `src/data/schema.ts`, `src/data/demo/fixture.ts` (add two connections and `connectionId` on accounts), `src/data/__tests__/schema.test.ts`
- Create: `src/data/repos/bankConnections.ts`, `src/data/repos/__tests__/bankConnections.test.ts`, migration via `npm run db:generate`

**Interfaces:**
- Produces:
  ```ts
  export const bankConnections = sqliteTable('bank_connections', { id, aggregator: 'enablebanking', aspspName, aspspCountry, psuType: 'personal', sessionIdRef, validUntil, status: 'active'|'expiring'|'expired'|'revoked'|'error', lastSync, lastError, createdAt });
  // accounts gains: connectionId (int, null), accountKind ('current'|'savings'|'card'|'credit'|'other', default 'current'); `inBudget` (Stage 0) is the spec's include_in_budget.
  export interface Connection { id: number; aspspName: string; aspspCountry: string; validUntil: string; status: 'active'|'expiring'|'expired'|'revoked'|'error'; lastSync: string | null; lastError: string | null; accounts: { id: number; name: string; ibanMasked: string; iban: string; accountKind: string; inBudget: boolean; externalId: string; balanceCents: number | null; balanceAsOf: string | null }[] }
  export function listConnections(db: Db, now: Date): Promise<Connection[]>;        // status derived: expired if validUntil < now, expiring if < now + 14 d, else stored status
  export function insertConnection(db, c: { aspspName; aspspCountry; validUntil; sessionIdRef }): Promise<number>;
  export function setConnectionStatus(db, id, status, error?: string | null): Promise<void>;
  export function upsertAccountsForConnection(db, connectionId, accounts: { externalId; iban; name; accountKind }[]): Promise<number[]>;
  export function setAccountInBudget(db, accountId, inBudget: boolean): Promise<void>;
  export function deleteConnection(db, id): Promise<void>;                            // keeps accounts and transactions; sets accounts.connectionId = null
  export function maskIban(iban: string): string;                                     // 'NL•• •••• 1234'
  ```

- [ ] **Step 1: Write the failing tests**

`src/data/__tests__/schema.test.ts` (add):
```ts
test('bank_connections exists and bank_sessions is gone', () => {
  expect(names).toContain('bank_connections'); expect(names).not.toContain('bank_sessions');
  const cols = getTableColumns(schema.accounts); expect(cols.connectionId).toBeDefined(); expect(cols.accountKind.default).toBe('current');
});
```
`src/data/repos/__tests__/bankConnections.test.ts` (pure part):
```ts
import { deriveStatus, maskIban } from '../bankConnections';
const now = new Date('2026-09-13T12:00:00+02:00');
test('status derivation', () => {
  expect(deriveStatus({ status: 'active', validUntil: '2027-03-12' }, now)).toBe('active');
  expect(deriveStatus({ status: 'active', validUntil: '2026-09-16' }, now)).toBe('expiring');
  expect(deriveStatus({ status: 'active', validUntil: '2026-09-12' }, now)).toBe('expired');
  expect(deriveStatus({ status: 'revoked', validUntil: '2027-03-12' }, now)).toBe('revoked');
});
test('maskIban keeps only the last four digits', () => { expect(maskIban('NL91ABNA0417161234')).toBe('NL•• •••• 1234'); });
```

- [ ] **Step 2: Run** → `npx jest src/data` → FAIL.

- [ ] **Step 3: Implement**

Schema additions:
```ts
export const bankConnections = sqliteTable('bank_connections', {
  id: integer('id').primaryKey({ autoIncrement: true }),
  aggregator: text('aggregator').notNull().default('enablebanking'),
  aspspName: text('aspsp_name').notNull(),
  aspspCountry: text('aspsp_country').notNull().default('NL'),
  psuType: text('psu_type').notNull().default('personal'),
  sessionIdRef: text('session_id_ref').notNull(),          // SecureStore key: `eb.session.<id>`
  validUntil: text('valid_until').notNull(),
  status: text('status', { enum: ['active', 'expiring', 'expired', 'revoked', 'error'] }).notNull().default('active'),
  lastSync: text('last_sync'),
  lastError: text('last_error'),
  createdAt: text('created_at').notNull(),
});
// accounts: add
connectionId: integer('connection_id').references(() => bankConnections.id),
accountKind: text('account_kind', { enum: ['current', 'savings', 'card', 'credit', 'other'] }).notNull().default('current'),
```
Remove `bankSessions` from the schema (Phase 1 never wrote to it). Closeout B reads it in `src/data/repos/banks.ts` (`listBankConnections`, `countUnlinkedAccounts`, used by `useSettingsData.ts` and the Settings hub/Banken tests): port both to `bank_connections` in this task — connections = non-revoked `bank_connections` rows with their accounts via `accounts.connection_id`; unlinked = `accounts.connection_id IS NULL` — and keep those tests green. Run `npm run db:generate`; open the generated SQL and confirm it creates `bank_connections`, alters `accounts`, drops `bank_sessions`.

`bankConnections.ts`:
```ts
export function deriveStatus(c: { status: string; validUntil: string }, now: Date): Connection['status'] {
  if (c.status === 'revoked' || c.status === 'error') return c.status;
  const until = new Date(c.validUntil + 'T23:59:59Z').getTime();
  if (until < now.getTime()) return 'expired';
  if (until < now.getTime() + 14 * 86_400_000) return 'expiring';
  return 'active';
}
export const maskIban = (iban: string) => `${iban.slice(0, 2)}•• •••• ${iban.slice(-4)}`;
```
`listConnections` joins accounts and reads balances from `settings` keys `balance.<iban>` (`{ cents, asOf }`, written by Task 6). Demo fixture: connection 1 ABN AMRO `validUntil 2027-03-12` with accounts 1 and 2; connection 2 bunq `validUntil 2026-09-16` (expiring in 3 days) with account 3; balances `{1812.40 @ 14:02, 960.00, 240.15 @ 13:40}` — the values the `Accounts` sheet and `settings-banks` references show.

- [ ] **Step 4: Run tests, visual check `settings-banks`, `settings-bank`, `today` still green, commit**

```powershell
git add src/data
git commit -m "Phase 5: bank_connections schema, account kinds, connection repo"
```

---

### Task 2: Secrets — SecureStore wrapper and encrypted large secret

**Files:**
- Modify: `src/integrations/secrets/secureStore.ts`
- Create: `src/integrations/secrets/largeSecret.ts`, `src/integrations/secrets/__tests__/largeSecret.test.ts`
- Modify: `app/_layout.tsx` (call `install()` from react-native-quick-crypto once, first import), `package.json`

**Interfaces:**
- Produces:
  ```ts
  // secureStore.ts (exists): getSecret(key): Promise<string | null>; setSecret(key, value): Promise<void>; deleteSecret(key): Promise<void>
  // keys used in this phase: 'eb.applicationId', 'eb.session.<connectionId>', 'secrets.aesKey' (base64, 32 bytes)
  export function encryptGcm(key: Buffer, plain: string): string;                 // JSON {iv, tag, content} base64
  export function decryptGcm(key: Buffer, payload: string): string;
  export async function putLargeSecret(name: string, value: string): Promise<void>;   // documentDirectory/secrets/<name>.enc
  export async function getLargeSecret(name: string): Promise<string | null>;
  export async function deleteLargeSecret(name: string): Promise<void>;
  ```

- [ ] **Step 1: Install and wire quick-crypto**

```powershell
npx expo install react-native-quick-crypto react-native-nitro-modules
npm install buffer
```
First line of `app/_layout.tsx` (before other imports that may touch crypto):
```ts
import { install } from 'react-native-quick-crypto'; install();
```
On web (Playwright) `react-native-quick-crypto` is not available; add `src/integrations/secrets/crypto.ts` that exports `{ createSign, createCipheriv, createDecipheriv, randomBytes, createHash }` from `react-native-quick-crypto` on native and from a minimal `webcrypto`-less stub on web that throws `Error('crypto unavailable on web')` — bank connect is never exercised on web, and demo mode reads no secrets. Rebuild the dev client (`npx expo run:android`).

- [ ] **Step 2: Write the failing test (runs under jest with Node's crypto via moduleNameMapper)**

Add to `package.json` jest config: `"moduleNameMapper": { "^react-native-quick-crypto$": "crypto" }` so the same code runs on Node in tests.
```ts
import { encryptGcm, decryptGcm } from '../largeSecret';
import { randomBytes } from 'crypto';
test('round trip and tamper detection', () => {
  const key = randomBytes(32);
  const pem = '-----BEGIN PRIVATE KEY-----\nMIIEv…\n-----END PRIVATE KEY-----';
  const enc = encryptGcm(key, pem);
  expect(decryptGcm(key, enc)).toBe(pem);
  const bad = JSON.parse(enc); bad.content = bad.content.slice(0, -2) + 'AA';
  expect(() => decryptGcm(key, JSON.stringify(bad))).toThrow();
});
```

- [ ] **Step 3: Implement** (from the react-native-quick-crypto secure-storage guide)

```ts
import { createCipheriv, createDecipheriv, randomBytes } from './crypto';
import { Buffer } from 'buffer';
import * as FS from 'expo-file-system';
import { getSecret, setSecret } from './secureStore';

export function encryptGcm(key: Buffer, plain: string): string {
  const iv = randomBytes(12);
  const c = createCipheriv('aes-256-gcm', key, iv);
  const content = c.update(plain, 'utf8', 'base64') + c.final('base64');
  return JSON.stringify({ iv: iv.toString('base64'), tag: c.getAuthTag().toString('base64'), content });
}
export function decryptGcm(key: Buffer, payload: string): string {
  const { iv, tag, content } = JSON.parse(payload);
  const d = createDecipheriv('aes-256-gcm', key, Buffer.from(iv, 'base64'));
  d.setAuthTag(Buffer.from(tag, 'base64'));
  return d.update(content, 'base64', 'utf8') + d.final('utf8');
}
async function aesKey(): Promise<Buffer> {
  let b64 = await getSecret('secrets.aesKey');
  if (!b64) { b64 = randomBytes(32).toString('base64'); await setSecret('secrets.aesKey', b64); }
  return Buffer.from(b64, 'base64');
}
const dir = `${FS.documentDirectory}secrets/`;
const file = (name: string) => `${dir}${name}.enc`;
export async function putLargeSecret(name: string, value: string) {
  await FS.makeDirectoryAsync(dir, { intermediates: true });
  await FS.writeAsStringAsync(file(name), encryptGcm(await aesKey(), value));
}
export async function getLargeSecret(name: string) {
  const info = await FS.getInfoAsync(file(name)); if (!info.exists) return null;
  return decryptGcm(await aesKey(), await FS.readAsStringAsync(file(name)));
}
export async function deleteLargeSecret(name: string) { await FS.deleteAsync(file(name), { idempotent: true }); }
```

- [ ] **Step 4: Run tests, commit**

```powershell
git add src/integrations/secrets app/_layout.tsx package.json package-lock.json
git commit -m "Phase 5: encrypted large secrets and quick-crypto wiring"
```

---

### Task 3: RS256 JWT minting

**Files:**
- Create: `src/integrations/bank/jwt.ts`, `src/integrations/bank/__tests__/jwt.test.ts`, `tests/fixtures/enablebanking/test-key.pem` (a throwaway 2048-bit key generated for tests: `openssl genpkey -algorithm RSA -pkeyopt rsa_keygen_bits:2048 -out tests/fixtures/enablebanking/test-key.pem`; it is a test vector, never a real credential)

**Interfaces:**
- Produces:
  ```ts
  export function mintJwt(applicationId: string, privateKeyPem: string, now: Date, ttlSeconds = 3600): string;
  // header {"typ":"JWT","alg":"RS256","kid":<applicationId>}; payload {"iss":"enablebanking.com","aud":"api.enablebanking.com","iat":<now s>,"exp":<now s + ttl>}
  // — verify these claims against https://enablebanking.com/docs/api/reference/ (Authentication) before shipping; the test pins whatever the docs say.
  export function b64url(input: Buffer | string): string;
  ```

- [ ] **Step 1: Write the failing test (verify with Node's crypto)**

```ts
import { mintJwt } from '../jwt';
import { createVerify, createPublicKey } from 'crypto';
import fs from 'node:fs';
const pem = fs.readFileSync('tests/fixtures/enablebanking/test-key.pem', 'utf8');
test('mints a verifiable RS256 JWT with the documented claims', () => {
  const now = new Date('2026-09-13T10:00:00Z');
  const jwt = mintJwt('app-123', pem, now);
  const [h, p, s] = jwt.split('.');
  expect(JSON.parse(Buffer.from(h, 'base64url').toString())).toEqual({ typ: 'JWT', alg: 'RS256', kid: 'app-123' });
  expect(JSON.parse(Buffer.from(p, 'base64url').toString())).toEqual({ iss: 'enablebanking.com', aud: 'api.enablebanking.com', iat: 1789293600, exp: 1789297200 });
  const v = createVerify('RSA-SHA256'); v.update(`${h}.${p}`);
  expect(v.verify(createPublicKey(pem), Buffer.from(s, 'base64url'))).toBe(true);
});
```

- [ ] **Step 2: Run** → FAIL.

- [ ] **Step 3: Implement**

```ts
import { createSign } from '@/integrations/secrets/crypto';
import { Buffer } from 'buffer';
export const b64url = (i: Buffer | string) => (typeof i === 'string' ? Buffer.from(i) : i).toString('base64').replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
export function mintJwt(applicationId: string, privateKeyPem: string, now: Date, ttlSeconds = 3600): string {
  const iat = Math.floor(now.getTime() / 1000);
  const header = b64url(JSON.stringify({ typ: 'JWT', alg: 'RS256', kid: applicationId }));
  const payload = b64url(JSON.stringify({ iss: 'enablebanking.com', aud: 'api.enablebanking.com', iat, exp: iat + ttlSeconds }));
  const s = createSign('RSA-SHA256'); s.update(`${header}.${payload}`);
  return `${header}.${payload}.${b64url(s.sign(privateKeyPem))}`;
}
```
(react-native-quick-crypto: `createSign('SHA256')` and `'RSA-SHA256'` both sign RSA PKCS#1 v1.5 with SHA-256 for an RSA key; keep `'RSA-SHA256'` so Node's `crypto` in tests matches.)

- [ ] **Step 4: Run tests, commit**

```powershell
git add src/integrations/bank/jwt.ts src/integrations/bank/__tests__/jwt.test.ts tests/fixtures/enablebanking/test-key.pem
git commit -m "Phase 5: RS256 JWT minting with test vector"
```

---

### Task 4: Enable Banking client with recorded fixtures

**Files:**
- Create: `src/integrations/bank/enableBanking.ts`, `src/integrations/bank/__tests__/enableBanking.test.ts`, `tests/fixtures/enablebanking/{application,aspsps,auth,sessions,accounts-transactions-p1,accounts-transactions-p2,balances,error-429}.json`

**Interfaces:**
- Produces:
  ```ts
  export interface EbAspsp { name: string; country: string; logo: string | null; psu_types: string[] }
  export interface EbAccount { uid: string; iban: string | null; name: string | null; currency: string; cash_account_type: string | null; product: string | null }
  export interface EbTransaction { entry_reference: string | null; transaction_amount: { amount: string; currency: string }; credit_debit_indicator: 'CRDT' | 'DBIT'; status: 'BOOK' | 'PDNG'; booking_date: string | null; value_date: string | null; creditor?: { name?: string }; debtor?: { name?: string }; creditor_account?: { iban?: string }; debtor_account?: { iban?: string }; remittance_information?: string[]; bank_transaction_code?: { description?: string } }
  export interface EbBalance { name: string; balance_amount: { amount: string; currency: string }; balance_type: string; reference_date?: string }
  export class EbError extends Error { constructor(public status: number, public body: unknown) }
  export interface EbClient {
    application(): Promise<{ name: string; redirect_urls: string[] }>;
    aspsps(country: string, psuType: 'personal'): Promise<EbAspsp[]>;
    auth(i: { aspsp: { name: string; country: string }; redirectUrl: string; validUntil: string; state: string }): Promise<{ url: string; authorization_id: string }>;
    session(code: string): Promise<{ session_id: string; accounts: EbAccount[]; access: { valid_until: string } }>;
    transactions(accountUid: string, dateFrom: string, continuationKey?: string): Promise<{ transactions: EbTransaction[]; continuation_key: string | null }>;
    balances(accountUid: string): Promise<EbBalance[]>;
  }
  export function makeEbClient(deps: { fetch: typeof fetch; token: () => Promise<string>; baseUrl?: string }): EbClient; // baseUrl default 'https://api.enablebanking.com'
  ```
  Every method sends `Authorization: Bearer <jwt>` and throws `EbError` on non-2xx. Endpoint paths: `GET /application`, `GET /aspsps?country=NL&psu_type=personal`, `POST /auth`, `POST /sessions {code}`, `GET /accounts/{uid}/transactions?date_from=&continuation_key=`, `GET /accounts/{uid}/balances` — confirm each against the docs in the same task and adjust the fixtures' recorded shapes accordingly.

- [ ] **Step 1: Record fixtures**

With the owner's Restricted Production credentials, run a one-off Node script (`tools/eb-record.mjs`, using Node's `crypto` for the JWT — same `mintJwt` logic) that calls `/application`, `/aspsps`, and after one manual consent `/sessions`, `/accounts/{uid}/transactions` (two pages) and `/balances`, and writes the responses to `tests/fixtures/enablebanking/*.json` **with IBANs, names and amounts replaced** by the demo dataset values (a `scrub()` step in the script maps real IBANs to `NL00ABNA0000001234`, counterparty names to the prototype merchants, amounts to the fixture rows). Commit the fixtures; never commit the script's `.env`. If the owner cannot consent yet, hand-write the fixtures from the documented response schemas and mark them `"_source": "docs"` so they are re-recorded later.

- [ ] **Step 2: Write the failing tests**

```ts
import { makeEbClient, EbError } from '../enableBanking';
import fs from 'node:fs';
const fx = (n: string) => JSON.parse(fs.readFileSync(`tests/fixtures/enablebanking/${n}.json`, 'utf8'));
const fetchMock = (routes: Record<string, { status: number; body: unknown }>) => jest.fn(async (url: string, init?: RequestInit) => {
  const key = `${init?.method ?? 'GET'} ${new URL(url).pathname}${new URL(url).search}`;
  const r = routes[key] ?? { status: 404, body: {} };
  return new Response(JSON.stringify(r.body), { status: r.status, headers: { 'content-type': 'application/json' } });
});
const client = (routes: Parameters<typeof fetchMock>[0]) => makeEbClient({ fetch: fetchMock(routes) as any, token: async () => 'jwt' });

test('sends the bearer token and parses aspsps', async () => {
  const f = fetchMock({ 'GET /aspsps?country=NL&psu_type=personal': { status: 200, body: fx('aspsps') } });
  const c = makeEbClient({ fetch: f as any, token: async () => 'jwt' });
  const list = await c.aspsps('NL', 'personal');
  expect(list.some((a) => a.name === 'ABN AMRO')).toBe(true);
  expect(f.mock.calls[0][1].headers.Authorization).toBe('Bearer jwt');
});
test('follows continuation keys', async () => {
  const c = client({ 'GET /accounts/u1/transactions?date_from=2026-09-01': { status: 200, body: fx('accounts-transactions-p1') }, 'GET /accounts/u1/transactions?date_from=2026-09-01&continuation_key=abc': { status: 200, body: fx('accounts-transactions-p2') } });
  const p1 = await c.transactions('u1', '2026-09-01'); expect(p1.continuation_key).toBe('abc');
  const p2 = await c.transactions('u1', '2026-09-01', 'abc'); expect(p2.continuation_key).toBeNull();
});
test('429 becomes EbError with status', async () => {
  const c = client({ 'GET /accounts/u1/balances': { status: 429, body: fx('error-429') } });
  await expect(c.balances('u1')).rejects.toBeInstanceOf(EbError);
});
```

- [ ] **Step 3: Implement** with one private `req<T>(method, path, body?)` that mints the token via `deps.token()`, sets `Authorization`, `Content-Type: application/json`, `Accept: application/json`, and throws `EbError(status, json)` on non-2xx. Log method+path+status (never bodies) through `log.info`.

- [ ] **Step 4: Run, commit**

```powershell
git add src/integrations/bank/enableBanking.ts src/integrations/bank/__tests__ tests/fixtures/enablebanking tools/eb-record.mjs
git commit -m "Phase 5: Enable Banking client on recorded fixtures"
```

---

### Task 5: Description parsers and transaction mapping

**Files:**
- Create: `src/integrations/bank/parsers/index.ts`, `generic.ts`, `abnamro.ts`, `src/integrations/bank/parsers/__tests__/parsers.test.ts`, `src/integrations/bank/mapTransaction.ts`, `src/integrations/bank/__tests__/mapTransaction.test.ts`
- Modify: `src/integrations/camt/parser.ts` — its ABN AMRO description handling moves into `parsers/abnamro.ts` and CAMT calls the registry too (one parser, two callers).

**Interfaces:**
- Produces:
  ```ts
  export interface ParsedDescription { counterpartyName: string | null; counterpartyIban: string | null; descriptionRaw: string; merchantHint: string | null } // merchantHint feeds normalise/merchant.ts
  export interface IDescriptionParser { id: string; matches(aspspName: string): boolean; parse(i: { remittance: string[]; counterpartyName: string | null; counterpartyIban: string | null; bankCode: string | null }): ParsedDescription }
  export const descriptionParsers: IDescriptionParser[]; // [abnamro, generic] — first match wins; generic matches everything
  export function parserFor(aspspName: string): IDescriptionParser;
  export function mapEbTransaction(t: EbTransaction, acct: { id: number; iban: string; aspspName: string }, now: Date): InferInsertModel<typeof transactions> | null; // null for PDNG (pending) rows
  ```
  `dedupe_hash` = `dedupeHash(iban, bookingDate, amountCents, externalRef ?? (counterpartyIban | first 80 chars of normalised description))` — the Phase 1 function, unchanged, so a CAMT row and its Enable Banking twin hash identically only when `external_ref` matches; the plan therefore passes `entry_reference` as `externalRef` **only if** CAMT's `AcctSvcrRef` carries the same value for ABN AMRO (check on the first real sync against the Phase 1 import: if not equal, pass `null` so the fallback key is used and record the finding in `docs/DECISIONS.md`).

- [ ] **Step 1: Write the failing tests**

```ts
import { parserFor } from '../index';
test('ABN AMRO card payment: merchant from BEA line', () => {
  const p = parserFor('ABN AMRO').parse({ remittance: ['BEA, Betaalpas', 'ALBERT HEIJN 1633 VEGHEL,PAS123', 'NR:8H2K3L 12.09.26/14:31'], counterpartyName: null, counterpartyIban: null, bankCode: null });
  expect(p.merchantHint).toBe('ALBERT HEIJN 1633 VEGHEL'); expect(p.counterpartyName).toBeNull();
});
test('ABN AMRO SEPA incasso: Naam field wins', () => {
  const p = parserFor('ABN AMRO').parse({ remittance: ['SEPA Incasso algemeen doorlopend', 'Incassant: NL12ZZZ…', 'Naam: Ziggo Services BV', 'Omschrijving: Factuur 2026-09'], counterpartyName: null, counterpartyIban: null, bankCode: null });
  expect(p.counterpartyName).toBe('Ziggo Services BV'); expect(p.merchantHint).toBe('Ziggo Services BV');
});
test('generic parser uses structured fields', () => {
  const p = parserFor('bunq').parse({ remittance: ['Coffee'], counterpartyName: 'Coffee Company', counterpartyIban: 'NL00BUNQ0000000001', bankCode: null });
  expect(p.merchantHint).toBe('Coffee Company'); expect(p.descriptionRaw).toBe('Coffee');
});
```
`mapTransaction.test.ts`:
```ts
test('DBIT becomes negative cents parsed from the string amount', () => {
  const row = mapEbTransaction({ ...fx('accounts-transactions-p1').transactions[0], transaction_amount: { amount: '67.42', currency: 'EUR' }, credit_debit_indicator: 'DBIT', status: 'BOOK', booking_date: '2026-09-12', entry_reference: 'ref-1' } as any, { id: 1, iban: 'NL00ABNA0000001234', aspspName: 'ABN AMRO' }, new Date());
  expect(row?.amountCents).toBe(-6742); expect(row?.source).toBe('enablebanking'); expect(row?.externalRef).toBe('ref-1');
});
test('pending rows are skipped', () => { expect(mapEbTransaction({ status: 'PDNG' } as any, { id: 1, iban: 'x', aspspName: 'y' }, new Date())).toBeNull(); });
```

- [ ] **Step 2: Run** → FAIL.

- [ ] **Step 3: Implement**

`abnamro.ts` patterns (from ABN AMRO's export formats, already handled in Phase 1's CAMT code — move them): `BEA, Betaalpas` / `GEA, Betaalpas` → merchant = second line up to `,PAS`; `SEPA Incasso` / `SEPA Overboeking` → `Naam:` value, `IBAN:` value, `Omschrijving:` text; `iDEAL` → `Naam:`; fallback → generic. `generic.ts`: counterparty name from structured field, `merchantHint = counterpartyName ?? first remittance line`. `mapEbTransaction`: `amountCents = parseCents(amount) * (DBIT ? -1 : 1)` where `parseCents('67.42')` splits on `.` and pads; `merchantKey = normaliseMerchant(merchantHint)` (Phase 1 `src/normalise/merchant.ts`); `categoryId = null`, `needsReview = 0` (categorisation runs in the sync post-processing).

- [ ] **Step 4: Run all tests including the Phase 1 CAMT suite, commit**

```powershell
git add src/integrations/bank src/integrations/camt
git commit -m "Phase 5: description parser registry and EB transaction mapping"
```

---

### Task 6: `syncBank()` over all connections with throttle and balances

**Files:**
- Create: `src/app/sync/throttle.ts`, `src/app/sync/__tests__/throttle.test.ts`, `src/integrations/bank/syncBank.ts`, `src/integrations/bank/__tests__/syncBank.test.ts`
- Modify: `src/data/repos/settings.ts` (typed helpers `getSettingJson`, `setSettingJson`)

**Interfaces:**
- Produces:
  ```ts
  // throttle.ts (pure)
  export interface CallLog { [date: string]: number }                       // settings key `bank.calls.<connectionId>.<accountId>` → { '2026-09-13': 2 }
  export function callsToday(log: CallLog, now: Date): number;
  export function shouldCall(i: { lastSuccess: string | null; force: boolean; now: Date; log: CallLog; minGapHours?: number; dailyCap?: number }): { ok: true } | { ok: false; reason: 'throttled' | 'cap' };
  // syncBank.ts
  export interface SyncBankResult { perConnection: { connectionId: number; accounts: { accountId: number; inserted: number; skipped: number; status: 'ok' | 'throttled' | 'cap' | 'error'; error?: string }[] }[]; newTransactionIds: number[] }
  export async function syncBank(db: Db, deps: { client: EbClient; now: Date; force: boolean }): Promise<SyncBankResult>;
  ```
  For each active/expiring connection and each of its accounts: `shouldCall` → `GET transactions?date_from=<max(booking_date) − 7 d | now − 180 d>` following continuation keys, `INSERT OR IGNORE` mapped rows (`onConflictDoNothing` on `dedupe_hash`), then `balances` → `settings['balance.<iban>'] = { cents, asOf: now }` picking the `CLBD`/`closingBooked`-type balance (fall back to the first); increment the call log by the number of HTTP calls made; on `EbError 429` mark `throttled`, on other `EbError` mark `error` and set `connection.lastError`; 401 → `setConnectionStatus('expired')`. Always `connection.lastSync = now` on any `ok` account.

- [ ] **Step 1: Write the failing tests**

```ts
import { shouldCall, callsToday } from '../throttle';
const now = new Date('2026-09-13T12:00:00+02:00');
test('3 h gap unless forced', () => {
  expect(shouldCall({ lastSuccess: '2026-09-13T10:30:00+02:00', force: false, now, log: {} })).toEqual({ ok: false, reason: 'throttled' });
  expect(shouldCall({ lastSuccess: '2026-09-13T10:30:00+02:00', force: true, now, log: {} })).toEqual({ ok: true });
  expect(shouldCall({ lastSuccess: '2026-09-13T08:30:00+02:00', force: false, now, log: {} })).toEqual({ ok: true });
});
test('hard cap of 4 per day even when forced', () => {
  expect(shouldCall({ lastSuccess: null, force: true, now, log: { '2026-09-13': 4 } })).toEqual({ ok: false, reason: 'cap' });
  expect(callsToday({ '2026-09-12': 4, '2026-09-13': 1 }, now)).toBe(1);
});
```
`syncBank.test.ts` runs against an in-memory SQLite (`better-sqlite3` dev dependency with `drizzle-orm/better-sqlite3`, migrations applied from `src/data/migrations`; `makeTestDb()` from `src/data/__tests__/testDb.ts`, created in Phase 1):
```ts
test('inserts new rows once, caches balances, counts calls', async () => {
  const db = await makeTestDb(); await seedDemo(db, null);
  const client = fakeClient({ transactions: fx('accounts-transactions-p1'), balances: fx('balances') });
  const r1 = await syncBank(db, { client, now, force: true });
  expect(r1.perConnection[0].accounts[0].inserted).toBeGreaterThan(0);
  const r2 = await syncBank(db, { client, now: new Date(now.getTime() + 4 * 3_600_000), force: false });
  expect(r2.perConnection[0].accounts[0].inserted).toBe(0);
  expect(await getSettingJson(db, 'balance.NL00ABNA0000001234')).toMatchObject({ cents: 181240 });
  expect(callsToday(await getSettingJson(db, 'bank.calls.1.1') ?? {}, now)).toBe(4); // 2 tx pages + 1 balances call per run… assert the real count your fake makes
});
test('429 marks the account throttled and continues with the next connection', async () => { /* fake client throws EbError(429) for connection 1, ok for 2 */ });
```

- [ ] **Step 2: Run** → FAIL.

- [ ] **Step 3: Implement** `throttle.ts`:
```ts
export const dayKey = (d: Date) => d.toISOString().slice(0, 10);
export const callsToday = (log: CallLog, now: Date) => log[dayKey(now)] ?? 0;
export function shouldCall({ lastSuccess, force, now, log, minGapHours = 3, dailyCap = 4 }: Parameters<typeof shouldCall>[0]) {
  if (callsToday(log, now) >= dailyCap) return { ok: false as const, reason: 'cap' as const };
  if (!force && lastSuccess && now.getTime() - new Date(lastSuccess).getTime() < minGapHours * 3_600_000) return { ok: false as const, reason: 'throttled' as const };
  return { ok: true as const };
}
// ponytail: the cap counts HTTP calls per account per day; if Enable Banking counts differently (per session), adjust dailyCap from settings 'bank.dailyCap'.
```
`syncBank.ts` as specified; every account is wrapped in try/catch so one failure never stops the loop; `newTransactionIds` are the ids returned by the insert (`returning({ id })` with `onConflictDoNothing`).

- [ ] **Step 4: Run, commit**

```powershell
git add src/app/sync src/integrations/bank/syncBank.ts src/integrations/bank/__tests__ src/data
git commit -m "Phase 5: syncBank over all connections with throttle and balances"
```

---

### Task 7: `SyncOrchestrator.runSync()` and its triggers

**Files:**
- Create: `src/app/sync/SyncOrchestrator.ts`, `src/app/sync/__tests__/SyncOrchestrator.test.ts`, `src/app/sync/useSyncTriggers.ts`, `src/app/alerts/evaluateAlerts.ts`, `src/app/alerts/rules/bankSessionExpiring.ts`, `src/app/alerts/rules/staleData.ts`, `src/app/alerts/rules/__tests__/phase5rules.test.ts`
- Modify: `app/_layout.tsx` (mount `useSyncTriggers()` inside `AppProviders`, native only, not in demo), `src/hooks/useSyncStatus.ts`, `src/screens/Today.tsx` (pull-to-refresh → `runSync('manual')`; toast on `cap`), `src/data/repos/syncRuns.ts`

**Interfaces:**
- Produces:
  ```ts
  export type SyncTrigger = 'open' | 'foreground' | 'manual';
  export interface SyncDeps { db: Db; now: () => Date; bankClient: () => Promise<EbClient | null>; steps: { rolloverCyclesIfNeeded; syncReceipts?; syncMail?; normaliseAndCategorise; matchCommitmentsAndIncome; detectRecurringCandidates; rematchReceipts; updateLiabilitiesFromInstalments; verifyPaydaySavings?; reschedule?; maybeBackup }; invalidate: () => void }
  export function createOrchestrator(deps: SyncDeps): { runSync(trigger: SyncTrigger): Promise<SyncSummary>; isRunning(): boolean };
  export interface SyncSummary { startedAt: string; finishedAt: string; steps: { name: string; status: 'ok' | 'skipped' | 'throttled' | 'cap' | 'error'; error?: string; inserted?: number }[] }
  export function useSyncStatus(): { state: 'ok' | 'syncing' | 'stale' | 'error' | 'never'; text: string; lastSuccess: string | null; run(trigger: SyncTrigger): Promise<void> };
  export async function evaluateAlerts(db: Db, now: Date): Promise<number>;   // runs the registered rules; Phase 6 replaces the registry, keeps the signature
  ```
  `runSync` implements phone spec §7 in this order and with these guards: (1) `rolloverCyclesIfNeeded` always; (2) bank when a client exists, via `syncBank` with `force = trigger === 'manual'`; (3) receipts and (3b) mail only if the step function is provided (Phases 6–7 inject them); (4) post-processing on `newTransactionIds` only; (5) `evaluateAlerts`; (6) `reschedule` if provided; (7) `maybeBackup`; then `invalidate()`, write `sync_runs` (`job: 'sync'`, plus one row per bank account with `job: 'bank:<iban>'`), update `settings.lastSyncAt` only when the bank step (or, with no bank connected, the whole run) succeeded. A second call while running returns immediately. Every step is isolated in try/catch and logged. A crossed cycle boundary is closed **before** alerts (step 1 already guarantees the order).

- [ ] **Step 1: Write the failing tests**

```ts
test('runs steps in order, isolates a failing step, records sync_runs', async () => {
  const calls: string[] = [];
  const step = (n: string, fail = false) => async () => { calls.push(n); if (fail) throw new Error('boom'); };
  const o = createOrchestrator({ db, now: () => now, bankClient: async () => null, invalidate: () => calls.push('invalidate'), steps: { rolloverCyclesIfNeeded: step('rollover'), normaliseAndCategorise: step('categorise', true), matchCommitmentsAndIncome: step('match'), detectRecurringCandidates: step('recurring'), rematchReceipts: step('receipts'), updateLiabilitiesFromInstalments: step('liab'), maybeBackup: step('backup') } });
  const s = await o.runSync('open');
  expect(calls).toEqual(['rollover', 'categorise', 'match', 'recurring', 'receipts', 'liab', 'backup', 'invalidate']);
  expect(s.steps.find((x) => x.name === 'categorise')?.status).toBe('error');
  expect((await db.select().from(schema.syncRuns)).length).toBe(1);
});
test('concurrent call is a no-op', async () => { const p1 = o.runSync('open'); const p2 = o.runSync('foreground'); expect(await p2).toEqual(expect.objectContaining({ steps: [] })); await p1; });
test('manual forces the bank step; cap yields status cap', async () => { /* bankClient returns a fake; settings call log at 4 → summary step 'bank' status 'cap' */ });
```
`phase5rules.test.ts`:
```ts
test('bank_session_expiring at 14 d and 3 d, once per connection per threshold', async () => {
  // connection validUntil = now + 3 d → one alert kind 'bank_session_expiring' dedupe_key 'bank_session_expiring:2:3d', severity 'critical'; running twice inserts nothing new
});
test('stale_data when last bank success > 3 days', async () => { /* settings.lastSyncAt = now − 4 d → one 'stale_data' info alert; dedupe_key includes the date so it nudges once per day */ });
```

- [ ] **Step 2: Run** → FAIL.

- [ ] **Step 3: Implement**

`SyncOrchestrator.ts` follows the §7 pseudo-code literally; a `run(name, fn)` helper does the try/catch and pushes the step summary. `useSyncTriggers()`:
```ts
export function useSyncTriggers(run: (t: SyncTrigger) => Promise<unknown>) {
  const demo = useSession((s) => s.demo);
  useEffect(() => {
    if (demo || Platform.OS === 'web') return;
    void run('open');
    const sub = AppState.addEventListener('change', (st) => { if (st === 'active') void run('foreground'); });
    return () => sub.remove();
  }, [demo, run]);
}
```
`useSyncStatus()` derives the header state: `syncing` while running; `never` when `settings.lastSyncAt` is null; `stale` when older than 3 days (`tr('niet bijgewerkt sinds N dagen')` via composer `staleSince(days)`); `error` when the last `sync_runs` row for `bank:*` has status `error` (`t('niet-bijgewerkt')`, tap → `/settings/diagnostics`); otherwise `ok` with composer `updatedAt('14:02')`. Today's `RefreshControl` calls `run('manual')`; if the summary's bank step is `cap`, toast `t('bank-limiet-bereikt-morgen-weer')` (add this Dutch string to the prototype dictionaries through the design-change path if the id does not exist: it is UI-spec copy from §7).

Rules: `bankSessionExpiring(db, now)` → for each connection with `deriveStatus` `expiring`/`expired`, insert alert `{ kind: 'bank_session_expiring', dedupeKey: \`bank_session_expiring:${id}:${bucket}\`, severity: bucket === '14d' ? 'warn' : 'critical', payload: { connectionId, aspspName, validUntil }, scheduledFor: null }` with `bucket ∈ {'14d','3d','expired'}` using `INSERT OR IGNORE` on `dedupe_key`. `staleData(db, now)` → when `lastSyncAt` older than 3 d, alert `{ kind: 'stale_data', dedupeKey: \`stale_data:${dayKey(now)}\`, severity: 'info' }`. Scheduling the local notification for these two is Phase 6 (`reschedule` is injected there); until then they appear in the Inbox only.

- [ ] **Step 4: Run tests, run the app on the device: open → foreground → pull-to-refresh produce three `sync_runs` rows visible in Settings → Diagnostics; commit**

```powershell
git add src/app app/_layout.tsx src/hooks src/screens/Today.tsx src/data/repos/syncRuns.ts
git commit -m "Phase 5: SyncOrchestrator with open/foreground/pull triggers and Phase 5 alert rules"
```

---

### Task 8: Connect flow — application setup, ASPSP picker, consent, callback, renew, disconnect

**Files:**
- Create: `src/integrations/bank/connect.ts`, `src/integrations/bank/__tests__/connect.test.ts`, `app/auth/bank-callback.tsx`, `src/hooks/useAspsps.ts`, `src/hooks/useBanks.ts`
- Modify: `src/screens/SettingsBanks.tsx`, `src/screens/SettingsBankAdd.tsx`, `src/screens/SettingsBank.tsx`, `src/components/sheets/index.ts` (no new sheet), `app.json` (scheme `kompas` already set in Stage 0; add `"intentFilters"` only if the Android build does not open `kompas://bank/callback` — test first)

**Interfaces:**
- Produces:
  ```ts
  export async function saveApplication(i: { applicationId: string; privateKeyPem: string }): Promise<void>; // SecureStore 'eb.applicationId' + putLargeSecret('eb.key'); validates by calling GET /application
  export async function ebClient(): Promise<EbClient | null>;                 // null until saveApplication succeeded; token() mints a fresh JWT each call (ttl 1 h)
  export async function startConnect(db: Db, aspsp: { name: string; country: string }, now: Date): Promise<{ authorizationUrl: string; state: string }>;
  export async function openConsent(url: string): Promise<{ type: 'success'; url: string } | { type: 'cancel' | 'dismiss' | 'locked' | 'opened' }>; // WebBrowser.openAuthSessionAsync(url, 'kompas://bank/callback')
  export async function completeConnect(db: Db, callbackUrl: string, now: Date): Promise<{ connectionId: number; accounts: number }>; // parses ?code=&state=, POST /sessions, stores session id in SecureStore 'eb.session.<id>', inserts connection + accounts (accountKind from cash_account_type: CACC→current, SVGS→savings, CARD→card, else other), then syncBank for that connection only
  export async function renewConsent(db: Db, connectionId: number, now: Date): Promise<void>;  // startConnect with the same aspsp → openConsent → completeConnect replacing the session on the same connection row
  export async function disconnect(db: Db, connectionId: number): Promise<void>;             // deleteSecret + deleteConnection
  export function useAspsps(): UseQueryResult<EbAspsp[]>;  // GET /aspsps cached 24 h in settings 'eb.aspsps' {fetchedAt, list}; ABN AMRO first, then alphabetical; marks already-connected names
  ```
  `WebBrowser.openAuthSessionAsync(url: string, redirectUrl: string, options?)` resolves to `{ type: 'success', url }` when the browser lands on `redirectUrl`, otherwise `{ type: 'cancel' | 'dismiss' | 'locked' | 'opened' }` (expo-web-browser reference; verify in the SDK's `WebBrowser.types.ts`). `app/auth/bank-callback.tsx` exists for the case where Android delivers the deep link to the app instead of the auth session (cold start): it reads `useLocalSearchParams<{ code: string; state: string }>()`, calls `completeConnect`, and `router.replace('/settings/banks')`.

- [ ] **Step 1: Write the failing tests (pure parts and the state machine with a fake client)**

```ts
test('state round-trips and a mismatched state is rejected', async () => {
  const { state } = await startConnect(db, { name: 'ING', country: 'NL' }, now);
  await expect(completeConnect(db, `kompas://bank/callback?code=abc&state=wrong`, now)).rejects.toThrow(/state/);
  const r = await completeConnect(db, `kompas://bank/callback?code=abc&state=${state}`, now);
  expect(r.accounts).toBe(fx('sessions').accounts.length);
  expect((await listConnections(db, now)).some((c) => c.aspspName === 'ING')).toBe(true);
});
test('validUntil is now + 180 days in the auth request', async () => { /* inspect the fake client's auth call: validUntil === '2027-03-12' for now 2026-09-13 */ });
test('disconnect keeps transactions', async () => { /* count transactions before/after; accounts.connectionId becomes null */ });
```

- [ ] **Step 2: Run** → FAIL.

- [ ] **Step 3: Implement**

`startConnect`: `state = b64url(randomBytes(16))` stored in `settings 'eb.pendingConnect'` as `{ state, aspsp, startedAt }`; `validUntil = toIso(addDays(now, 180))` formatted per the docs (ISO 8601 date-time with timezone — check); `client.auth({ aspsp, redirectUrl: 'kompas://bank/callback', validUntil, state })`. `completeConnect`: `Linking.parse(url).queryParams` → verify `state`, `client.session(code)`, `setSecret(\`eb.session.${id}\`, session_id)`, `insertConnection`, `upsertAccountsForConnection`, clear the pending record, `syncBank` scoped to the new connection (add an optional `connectionIds?: number[]` to `syncBank` deps). Screen wiring:

- `SettingsBanks` (`4c-extra-screens.html` 126–139): title `t('banken')`, meta composer `connectionsSummary(2, 3)` (`2 koppelingen · 3 rekeningen`), `List card` of `ListRow two` per connection: `Tile bank` (brand for the first, category colours after), name + status chip (`verbonden` fine / composer `expiresIn(3)` tight / `t('verlopen')` over), l2 composer `connectionMeta(accounts, validUntilDay, updatedAt)`; final row `t('geimporteerd-camt')` with `t('1-rekening-geen-koppeling')` for CAMT-only accounts; `Button primary` `t('voeg-bank-toe')` → `/settings/banks/add`; footer paragraph `t('je-logt-in-bij-je-bank-…')` (find the id) + composer `bankRequestsToday(used, cap)`. If no application is configured yet, show a `Banner` `t('enable-banking-instellen')` leading to an inline form (application id `TextInput`, key PEM paste via `expo-document-picker` or clipboard) that calls `saveApplication` — strings added through the prototype path if missing.
- `SettingsBankAdd` (141–160): `SearchField` `t('zoek-een-bank-in-nederland')`, `AspspPicker` = `List card` of `ListRow` per `useAspsps()` result filtered by the query, `al gekoppeld` sm chip when connected; tap → `Dialog consent` (title composer `goToBank(name)`, body composer `consentBody(name)`, `t('annuleren')` secondary, `t('doorgaan')` primary → `startConnect` → `openConsent` → on success `completeConnect` → `router.replace('/settings/banks')` + toast composer `bankConnected(name, accounts)`; on cancel nothing; on error toast `t('koppelen-mislukt')`).
- `SettingsBank` (`4-insights-settings.html` 154–171): title = aspsp name; status block (name + status chip, composer `consentValidUntil(date)`); `SectionHeader t('rekeningen')` + `List card` of rows: name + kind chip (`betaal`/`spaar`/`krediet`), l2 `ibanMasked · updatedAt · balance (· doel Buffer for the goal-linked savings account)`, trailing `t('meetellen')` + `Switch` → `setAccountInBudget` + `invalidate('today')`; composer `bankRequestsToday(used, 4)` from the call log of the connection's first account; `Button secondary t('vernieuw-toestemming')` → `renewConsent` (toast `t('opent-abn-amro-in-de-browser')` variant: composer `opensBankInBrowser(name)`); paragraph; danger text `t('verbinding-verbreken')` → `Dialog disconnect` (title composer `disconnectBank(name)`, body `t('nieuwe-transacties-komen-niet-meer-binnen-…')`, `t('annuleren')` autofocus, `t('verbreken')` danger → `disconnect` → back + toast `t('verbinding-verbroken')`).

Demo mode: `useBanks()` reads the fixture connections; `startConnect` and friends are never called on web (the picker's tap in demo only opens the dialog and its primary toasts, as the prototype does).

- [ ] **Step 4: Visual test for `settings-banks`, `settings-bank-add`, `settings-bank` stays green in three languages; device test: connect ABN AMRO end to end (consent in the ABN AMRO app, return via `kompas://bank/callback`, accounts listed, first sync inserts rows, CAMT duplicates = 0); commit**

```powershell
git add src/integrations/bank/connect.ts src/integrations/bank/__tests__ app/auth src/hooks src/screens
git commit -m "Phase 5: generic bank connect flow with live ASPSP picker, renew and disconnect"
```

---

### Task 9: Engine input from included accounts, Accounts sheet, Transactions account filter

**Files:**
- Modify: `src/hooks/useToday.ts` (`buildToday` balance = Σ `balance.<iban>` of accounts with `inBudget && accountKind === 'current'`; `asOf` = oldest of those; `accounts` count), `src/components/sheets/Accounts.tsx` (real rows from `useAccounts()`, `telt niet mee` chip, footer `Saldo voor budget` sum, `t('rekeningen-beheren')` → `/settings/banks`), `src/hooks/useTransactions.ts` and `src/screens/Transactions.tsx` (Rekening filter chip opens a small chooser sheet listing accounts with short names; `accountId` filter; rows show `accountShort` in l2 only when more than one account is connected), `src/normalise/transfers.ts` (own-account transfer detection across **all** owned IBANs → category kind `transfer`), `src/hooks/__tests__/useToday.test.ts`, `src/normalise/__tests__/transfers.test.ts`

- [ ] **Step 1: Write the failing tests**

```ts
test('balance sums only included current accounts', () => {
  const m = buildToday({ ...views, accounts: [{ ...abn, balanceCents: 181240, inBudget: true, accountKind: 'current' }, { ...spaar, balanceCents: 96000, inBudget: false, accountKind: 'savings' }, { ...bunq, balanceCents: 24015, inBudget: true, accountKind: 'current' }] });
  expect(m.balance).toEqual(expect.objectContaining({ cents: 205255, accounts: 2 }));
});
test('a transfer between two owned IBANs is kind transfer, not spend', () => {
  expect(isOwnTransfer({ counterpartyIban: 'NL00BUNQ0000009012' }, new Set(['NL00ABNA0000001234', 'NL00BUNQ0000009012']))).toBe(true);
});
```

- [ ] **Step 2: Run** → FAIL (the Today test currently counts all accounts or reads a fixture constant).

- [ ] **Step 3: Implement** the three changes; `normaliseAndCategorise` (Phase 1) calls `isOwnTransfer` before rules and assigns the `transfer` category (`categories.kind = 'transfer'`, seed row exists from Phase 1). Transactions filter: chip label `t('rekening')` ▾; selected → chip shows the short name in pressed state.

- [ ] **Step 4: Run tests; visual test for `today`, `transactions`, `settings-bank` green; commit**

```powershell
git add src/hooks src/components/sheets/Accounts.tsx src/screens/Transactions.tsx src/normalise
git commit -m "Phase 5: balance from included accounts, accounts sheet, account filter, own transfers"
```

---

### Task 10: Statement importer registry — `camt053` and `mt940`, content sniffing

**Files:**
- Create: `src/integrations/import/index.ts`, `src/integrations/import/camt053.ts` (thin adapter over Phase 1's parser), `src/integrations/import/mt940.ts`, `src/integrations/import/__tests__/importers.test.ts`, `tests/fixtures/mt940/abnamro.sta`
- Modify: `src/screens/SettingsImport.tsx` (D3) — picker accepts `*/*`, sniffs, falls back to a format `Segmented` (`CAMT.053` / `MT940`)

**Interfaces:**
- Produces:
  ```ts
  export interface ImportedStatement { accounts: { iban: string; name: string | null }[]; rows: InferInsertModel<typeof transactions>[] }
  export interface IStatementImporter { id: 'camt053' | 'mt940'; sniff(head: string): boolean; parse(content: string, now: Date): ImportedStatement }
  export const statementImporters: IStatementImporter[];
  export function importerFor(content: string, forced?: IStatementImporter['id']): IStatementImporter | null;
  export async function importStatement(db: Db, content: string, now: Date, forced?): Promise<{ inserted: number; skipped: number; accounts: number; newIds: number[] }>; // then runSync('manual')
  ```
  MT940 (ABN AMRO flavour): `:20:`, `:25:<IBAN>`, `:28C:`, `:60F:`, repeated `:61:YYMMDD[MMDD]D|C amount N<code>//<ref>` + `:86:` free text (ABN's `:86:` carries the same `BEA, Betaalpas …` / `SEPA …` structure → `parserFor('ABN AMRO')`), `:62F:`. Amount `12,34` uses a comma; `D` → negative. `dedupe_hash` with `external_ref` = the `//` reference when present.

- [ ] **Step 1: Write the failing tests**

```ts
test('sniffs CAMT by root element and MT940 by :20: tag', () => {
  expect(importerFor('<?xml version="1.0"?><Document xmlns="urn:iso:std:iso:20022:tech:xsd:camt.053.001.02">')?.id).toBe('camt053');
  expect(importerFor(':20:ABN AMRO BANK NV\n:25:NL91ABNA0417161234')?.id).toBe('mt940');
  expect(importerFor('hello')).toBeNull();
});
test('parses the ABN AMRO MT940 fixture', () => {
  const s = importerFor(fx)!.parse(fx, now);
  expect(s.accounts[0].iban).toBe('NL91ABNA0417161234');
  expect(s.rows[0]).toEqual(expect.objectContaining({ amountCents: -6742, bookingDate: '2026-09-12', merchantKey: 'albert heijn' }));
  expect(new Set(s.rows.map((r) => r.dedupeHash)).size).toBe(s.rows.length);
});
test('re-import inserts 0', async () => { const a = await importStatement(db, fx, now); const b = await importStatement(db, fx, now); expect(b.inserted).toBe(0); expect(b.skipped).toBe(a.inserted); });
```
Write `tests/fixtures/mt940/abnamro.sta` by hand with six `:61:`/`:86:` pairs mirroring the demo transactions (AH card payment, Lidl, Ziggo incasso, salary credit, rent transfer, NS).

- [ ] **Step 2: Run** → FAIL. **Step 3: Implement** (`mt940.ts` ≈ 60 lines: split on `\r?\n:` keeping tags, a small state machine per `:61:`; `ponytail: ABN AMRO dialect only; other banks' :86: sub-field codes (/NAME/, /REMI/) can be added in parsers/`). **Step 4: Run, commit**

```powershell
git add src/integrations/import src/screens/SettingsImport.tsx tests/fixtures/mt940
git commit -m "Phase 5: statement importer registry with CAMT.053 and MT940"
```

---

### Task 11: Diagnostics, README, DECISIONS, exit

**Files:**
- Modify: `src/hooks/useDiagnostics.ts` (closeout C already reads `sync_runs` in Task 6's shape: `listSyncRuns({ job: 'bank' })` matches `bank` and `bank:<iban>`, `bank:*` rows read as "Bank", `sync` summary rows and `throttled`/`cap` rows are left out of the list and the request count): only split `bankRequestsToday(used, 4)` per connection; `README.md` (outbound hosts: `api.enablebanking.com`, the chosen LLM host; device-loss steps: Find My Device wipe + revoke consent in ABN AMRO Internet Bankieren, §16.4); `docs/DECISIONS.md` (JWT claims as verified, `entry_reference` vs `AcctSvcrRef` finding, daily cap interpretation, deep-link behaviour on Android cold start).

- [ ] **Step 1: Make the changes; run `npm test`, `npm run typecheck`, `npm run drift`, full visual run** → all green (61 done screens still within threshold).

- [ ] **Step 2: Commit and open the PR "Phase 5: Enable Banking sync-on-open, multi-bank"** listing touched screen ids (`today`, `transactions`, `settings-banks`, `settings-bank-add`, `settings-bank`, `settings-diagnostics`, `settings-import`) with drift and visual output pasted.

```powershell
git add src/hooks/useDiagnostics.ts README.md docs/DECISIONS.md
git commit -m "Phase 5: diagnostics sync runs, README hosts, decisions"
```

---

## Phase 5 exit checklist (phone spec §17 acceptance)

- [ ] After connecting ABN AMRO, opening the app the next day pulls the new transactions (visible in Transactions; `sync_runs` shows `bank:<iban>` ok with `inserted > 0`).
- [ ] Duplicates versus the Phase 1 CAMT import = 0 (query: `select count(*) from transactions group by dedupe_hash having count(*) > 1` returns nothing; a spot check of five rows shows one row per bank entry).
- [ ] Opening the app five times within an hour makes one bank call per connection per account (`bank.calls.<c>.<a>` increments once; `sync_runs` shows `throttled` for the other four).
- [ ] A second bank (Enable Banking's mock ASPSP, or bunq) connects through the same picker with no code change; both connections list their accounts, expiry and daily budget in Settings → Banken.
- [ ] Pull-to-refresh past the daily cap shows "bank limiet bereikt, morgen weer" and records the run as `cap`.
- [ ] A connection whose consent expires in 3 days shows the `tight` chip in Banken and an Inbox alert `bank_session_expiring`; an app last synced 4 days ago shows `SyncStatus` stale and one `stale_data` Inbox row.
- [ ] Toggling "Meetellen in budget" on bunq changes Today's balance row and the Accounts sheet total immediately.
- [ ] Importing an MT940 file inserts rows once; re-import inserts 0.
- [ ] `npm test`, `npm run typecheck`, `npm run drift` and the full visual test are green.
