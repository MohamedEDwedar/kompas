# Kompas Phase 6c — Klarna liability sources and Mail integration Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Purchase, invoice, BNPL and refund e-mails from allow-listed senders become `purchases` that lower safe-to-spend before the bank posts, merge with the bank row when it arrives (with the real merchant name instead of Mollie/Adyen), update commitments on invoice price changes, and feed a Klarna liability through a pluggable `LiabilitySource` registry (bank inference + mail + manual).

**Architecture:** `src/integrations/mail/` holds two thin REST providers (Gmail API, Microsoft Graph) behind one `MailProvider` shape, a pure pipeline (`classify` → `extract` → `match`) tested on recorded fixtures, and a `syncMail(account)` step that the `SyncOrchestrator` runs every 2 h. New tables from phone spec §25.5 (`mail_accounts`, `mail_senders`, `mail_messages`, `purchases`, `purchase_items`, `transactions.purchase_id`). `src/integrations/liabilities/` holds the `LiabilitySource` registry (§24.3); Klarna is the first entry. Screens already exist from D2/D3 on demo data; this phase wires them to repositories.

**Tech Stack:** expo-auth-session + expo-web-browser (OAuth PKCE), expo-secure-store (tokens), `fetch` (Gmail REST, Graph REST), zod (schemas), the Phase 1 LLM adapter `complete()`, drizzle-orm, jest-expo.

**Spec:** `docs/superpowers/specs/2026-09-17-kompas-app-design.md` §5–§6; `kompas-phone-spec.md` §24.3, §25 (all), §7 (syncMail), §11.2 (`variable_spent` includes pending purchases), §12.2; `kompas-build-spec.md` §27.5 (prompts), §21.9; `kompas-ui-spec.md` §5.34, §5.40, §5.52, §4 (TransactionRow pending/refunded, SenderCard).

## Global Constraints

- Owner decisions (`docs/DECISIONS.md` #13, #14): both Gmail and Microsoft 365 are built, Gmail first; read-only access accepted; no senders blocked up front. Before the OAuth tasks the owner creates the Google OAuth client (consent screen in production status, scope `gmail.readonly`) and the Azure app registration (delegated `Mail.Read`) and enters the client ids in `config/oauth.json` (client ids are not secrets; PKCE, no client secret). Default proposed senders include `bol.com`, `amazon.nl`/`amazon.com`, `thuisbezorgd.nl`, `coolblue.nl`, `zalando.nl`, `klarna.com`.
- Names of repositories, hooks, composers or engine helpers that this plan uses but no earlier plan defines are created in the task that first uses them, with the signature given at the use site, in the module named there; do not invent a different name for the same thing.
- Everything from Stage 0: tokens only from `theme/tokens.ts`; strings via `t()`/`tr()`/composers; money in integer cents; dates `yyyy-MM-dd`; engine takes `now`; no hex outside `theme/`.
- Assumed to exist (grep before use; if a name differs, adapt to the real one and note it in `docs/DECISIONS.md`): `getDb()`, `schema`, `useSession`, `useOverlay`, `log`, `getClock()`; Phase 1: `complete(task, messages, { schema })` in `src/integrations/llm/openaiCompatible.ts`, `merchantKey(name)` in `src/normalise/merchant.ts`, `secrets.get/set/delete(key)` in `src/integrations/secrets/secureStore.ts`; Phase 3: `variableSpentCents(db, cycle)` in `src/data/repos/budgets.ts`; Phase 5: `SyncOrchestrator.registerStep(name, { throttleMs, run })` in `src/app/sync/SyncOrchestrator.ts`; Phase 6a: `raiseAlert(db, { kind, dedupeKey, severity, payload })` in `src/app/alerts/rules.ts` and the alert rule registry; D2/D3 screens `PlanLiabilities`, `PlanConfirm` (filter `mail`), `SettingsMail`, sheets `LiabilityEdit`, `PurchaseAdd`, dialogs `mail`, `mail-disconnect`.
- Privacy contract (§25.6) is non-negotiable: discovery reads headers only; bodies of allow-listed senders only; redact e-mail addresses, phone numbers and IBAN-like strings before any LLM call; never persist bodies or attachments; read-only scopes (`https://www.googleapis.com/auth/gmail.readonly`, `Mail.Read`); disconnect revokes and wipes `mail_messages`.
- Visual test stays green: `routes.json` ids `settings-mail`, `plan-confirm-mail`, `plan-liabilities`, `tx-detail-pending`, `transactions`, `today` must still match their references in demo mode after the fixture move in Task 1.
- Commit after every task with the attribution lines from the session's system reminder.

## File structure created by this phase

```
src/data/schema.ts                              + mailAccounts, mailSenders, mailMessages, purchases, purchaseItems; transactions.purchaseId
src/data/migrations/000N_mail_purchases.sql     generated
src/data/demo/fixture.ts                        bol.com purchase moves to purchases; mail_accounts/senders rows
src/data/repos/purchases.ts · mail.ts · liabilities.ts
src/integrations/mail/types.ts                  MailProvider, MailHeader, MailMessage
src/integrations/mail/gmail.ts · graph.ts       REST providers
src/integrations/mail/oauth.ts                  connect/refresh/revoke with expo-auth-session
src/integrations/mail/senders.ts                seed allow-list, discovery keyword filter
src/integrations/mail/redact.ts · htmlToText.ts
src/integrations/mail/classify.ts · extract.ts  rules + LLM, zod schema
src/integrations/mail/match.ts                  bank match, intermediary map, merge, refund, invoice
src/integrations/mail/sync.ts                   syncMail(account)
src/integrations/mail/__tests__/*.test.ts
src/integrations/llm/prompts/mailClassify.ts · mailExtract.ts
src/integrations/liabilities/types.ts · registry.ts · klarna.ts · manual.ts
src/integrations/liabilities/__tests__/klarna.test.ts
src/app/alerts/rules/purchasePendingStale.ts · commitmentAmountChanged.ts · refundReceived.ts
src/hooks/useMailSettings.ts · useSenderProposals.ts · useLiabilities.ts
tests/fixtures/mail/*.json                      recorded, redacted messages + expected extraction
config/mail.json                                OAuth client ids, redirect scheme, seed senders
```

---

### Task 1: Schema — purchases and mail tables; move the demo pending purchase

**Files:**
- Modify: `src/data/schema.ts`, `src/data/demo/fixture.ts`, `src/data/demo/__tests__/fixture.test.ts`, `src/data/repos/transactions.ts` (unified timeline), `src/data/repos/budgets.ts` (`variableSpentCents`), `src/engine/__tests__/demo.test.ts`
- Create: `src/data/repos/purchases.ts`, `src/data/migrations/000N_*` (generated)

**Interfaces:**
- Produces:
  ```ts
  // schema additions (snake_case columns as in phone spec §25.5)
  export const mailAccounts, mailSenders, mailMessages, purchases, purchaseItems;
  // transactions gains purchaseId: integer('purchase_id')
  // repos/purchases.ts
  export type PurchaseStatus = 'pending' | 'matched' | 'refunded' | 'needs_review' | 'dismissed';
  export interface PurchaseRow { id: number; source: 'mail' | 'manual' | 'store'; merchant: string; merchantKey: string; orderId: string | null; purchasedAt: string; totalCents: number; paymentMethod: string; categoryId: number | null; status: PurchaseStatus; transactionId: number | null; receiptId: number | null; liabilityId: number | null; messageRef: string | null; rawJson: string | null; items: { name: string; qty: number; lineTotalCents: number }[] }
  export function insertPurchase(db, p: Omit<PurchaseRow, 'id'>): Promise<number>;
  export function listPendingPurchases(db, f?: { cycleStart?: string; cycleEnd?: string }): Promise<PurchaseRow[]>;
  export function getPurchase(db, idOrHash: number | string): Promise<PurchaseRow | null>;
  export function setPurchaseStatus(db, id: number, status: PurchaseStatus, patch?: Partial<Pick<PurchaseRow, 'transactionId' | 'receiptId' | 'liabilityId'>>): Promise<void>;
  export function pendingPurchaseCents(db, cycleStart: string, cycleEnd: string): Promise<number>;
  // repos/transactions.ts
  export function listTimeline(db, f): Promise<TxRowRaw[]>;  // transactions ∪ purchases WHERE status='pending', ordered by date desc; purchase rows carry kind:'purchase'
  ```

- [ ] **Step 1: Write the failing tests**

`src/data/demo/__tests__/fixture.test.ts` (add):
```ts
test('bol.com € 103 is a pending purchase, not a transaction', () => {
  expect(fixture.transactions!.find((t) => t.dedupeHash === 'demo-bol-103')).toBeUndefined();
  const p = fixture.purchases!.find((p) => p.orderId === '1027443188')!;
  expect([p.merchant, p.totalCents, p.status, p.paymentMethod, p.source]).toEqual(['bol.com', 10300, 'pending', 'klarna', 'mail']);
  expect(fixture.purchaseItems!.filter((i) => i.purchaseId === p.id).map((i) => i.lineTotalCents)).toEqual([8995, 1305]);
});
test('demo mail account and senders match the Settings → E-mail reference', () => {
  expect(fixture.mailAccounts![0]).toEqual(expect.objectContaining({ provider: 'gmail_api', status: 'connected' }));
  expect(fixture.mailSenders!.filter((s) => s.status === 'active')).toHaveLength(12);
  expect(fixture.mailSenders!.filter((s) => s.status === 'proposed').map((s) => s.displayName)).toEqual(['bol.com', 'Thuisbezorgd']);
  expect(fixture.mailSenders!.filter((s) => s.status === 'blocked')).toHaveLength(1);
});
```
`src/engine/__tests__/demo.test.ts` (adjust): `variable` now = variable transactions + pending purchases; the hero stays `41230`.

- [ ] **Step 2: Run** → `npx jest src/data/demo src/engine` → FAIL.

- [ ] **Step 3: Add the tables to `src/data/schema.ts`**

```ts
export const mailAccounts = sqliteTable('mail_accounts', {
  id: integer('id').primaryKey({ autoIncrement: true }),
  provider: text('provider', { enum: ['gmail_api', 'graph'] }).notNull(),
  address: text('address').notNull(),
  display: text('display').notNull(),
  status: text('status', { enum: ['connected', 'expired', 'error'] }).notNull(),
  lastSync: text('last_sync'),
  lastError: text('last_error'),
  secretRef: text('secret_ref').notNull(),          // SecureStore key holding the token JSON
  createdAt: text('created_at').notNull(),
});
export const mailSenders = sqliteTable('mail_senders', {
  id: integer('id').primaryKey({ autoIncrement: true }),
  mailAccountId: integer('mail_account_id'),
  addressPattern: text('address_pattern').notNull(), // 'noreply@bol.com' | '*@klarna.com'
  displayName: text('display_name').notNull(),
  kindHint: text('kind_hint'),                       // 'purchase' | 'bnpl' | 'invoice' | 'receipt'
  status: text('status', { enum: ['active', 'proposed', 'blocked'] }).notNull(),
  seeded: integer('seeded').notNull().default(0),
  sampleSubject: text('sample_subject'), sampleDate: text('sample_date'), messageCount: integer('message_count').notNull().default(0),
  createdAt: text('created_at').notNull(),
});
export const mailMessages = sqliteTable('mail_messages', {
  id: integer('id').primaryKey({ autoIncrement: true }),
  mailAccountId: integer('mail_account_id').notNull(),
  messageId: text('message_id').notNull(),
  sender: text('sender').notNull(), subject: text('subject').notNull(), receivedAt: text('received_at').notNull(),
  classification: text('classification'), processedAt: text('processed_at'), purchaseId: integer('purchase_id'),
}, (t) => [uniqueIndex('mail_messages_acct_msg').on(t.mailAccountId, t.messageId)]);
export const purchases = sqliteTable('purchases', {
  id: integer('id').primaryKey({ autoIncrement: true }),
  source: text('source', { enum: ['mail', 'manual', 'store'] }).notNull(),
  merchant: text('merchant').notNull(), merchantKey: text('merchant_key').notNull(),
  orderId: text('order_id'), purchasedAt: text('purchased_at').notNull(),
  totalCents: integer('total_cents').notNull(), currency: text('currency').notNull().default('EUR'),
  paymentMethod: text('payment_method').notNull().default('unknown'),
  categoryId: integer('category_id').references(() => categories.id),
  status: text('status', { enum: ['pending', 'matched', 'refunded', 'needs_review', 'dismissed'] }).notNull(),
  transactionId: integer('transaction_id'), receiptId: integer('receipt_id'), liabilityId: integer('liability_id'),
  messageRef: text('message_ref'), rawJson: text('raw_json'), dedupeHash: text('dedupe_hash').unique(),
  createdAt: text('created_at').notNull(),
});
export const purchaseItems = sqliteTable('purchase_items', {
  id: integer('id').primaryKey({ autoIncrement: true }),
  purchaseId: integer('purchase_id').notNull().references(() => purchases.id),
  name: text('name').notNull(), qty: real('qty').notNull().default(1), lineTotalCents: integer('line_total_cents').notNull(), itemKind: text('item_kind'),
});
```
Add `purchaseId: integer('purchase_id')` to `transactions`. `dedupeHash` on purchases is `'demo-bol-103'` for the fixture so the route `/purchases/demo-bol-103` keeps resolving (`getPurchase` accepts a hash). Run `npm run db:generate`.

- [ ] **Step 4: Move the fixture row; add mail rows**

Remove the `demo-bol-103` transaction; add `purchases` row `{ id: 1, source: 'mail', merchant: 'bol.com', merchantKey: 'bol.com', orderId: '1027443188', purchasedAt: '2026-09-11', totalCents: 10300, paymentMethod: 'klarna', categoryId: 6, status: 'pending', liabilityId: 1, messageRef: 'gmail:1:18f0aa', dedupeHash: 'demo-bol-103', createdAt: T }` and two `purchaseItems` (`Sneakers maat 43` 8995, `Sokken 3-pack` 1305). Add `mailAccounts` (`Gmail`, address `m•••••@gmail.com` is the *display*; store address `mohamed@gmail.com`, `lastSync: '2026-09-13T11:58:00.000Z'`), 15 `mailSenders` (12 active from the SettingsMail reference: bol.com, Klarna, Coolblue, Netflix, Tikkie + 7 more; proposed: bol.com? — no: the reference proposes `bol.com` and `Thuisbezorgd` on `plan-confirm-mail` while `bol.com` is also active on `settings-mail`; keep both as the prototype shows them, it is demo data), 1 blocked. Update the negative/empty overlays in `states.ts` to clear `purchases` where they clear `transactions`.

- [ ] **Step 5: Unified timeline and variable spend**

`listTimeline` = `listTransactions` results ∪ `listPendingPurchases` mapped to `TxRowRaw` with `kind: 'purchase'`, `pending: true`, `mail: source === 'mail'`, `klarnaPlan` from `rawJson.bnpl` (composer `klarnaPlanLine(n, cents, nextDay)` → `3 × € 34,33 · volgende 5 okt`). `variableSpentCents(db, cycle)` adds `pendingPurchaseCents` (phone spec §11.2). The D1 hooks `useTransactions`/`useToday` switch from `listTransactions` to `listTimeline`.

- [ ] **Step 6: Run tests, visual test for `transactions`, `today`, `tx-detail-pending`, `plan-liabilities`**

`npx jest src/data src/engine` → pass. `npx playwright test -c tools/design-sync/playwright.config.ts visual -g "transactions|today|tx-detail-pending|plan-liabilities"` → pass.

- [ ] **Step 7: Commit**

```powershell
git add src tests
git commit -m "Phase 6c: purchases and mail tables; pending purchase moves out of transactions"
```

---

### Task 2: Mail providers — Gmail API and Microsoft Graph over `fetch`

**Files:**
- Create: `src/integrations/mail/types.ts`, `gmail.ts`, `graph.ts`, `__tests__/providers.test.ts`, `tests/fixtures/mail/gmail-list.json`, `gmail-message-full.json`, `graph-list.json`, `graph-message.json`

**Interfaces:**
- Produces:
  ```ts
  export interface MailHeader { id: string; from: string; subject: string; receivedAt: string }  // from = bare address, lower-case
  export interface MailMessage extends MailHeader { text: string; html: string | null; attachments: { name: string; mime: string; data: () => Promise<Uint8Array> }[] }
  export interface MailProvider {
    id: 'gmail_api' | 'graph';
    listHeaders(token: string, q: { since: string; from?: string[]; subjectKeywords?: string[]; max?: number }): Promise<MailHeader[]>; // paginates internally
    getMessage(token: string, id: string): Promise<MailMessage>;
    profile(token: string): Promise<{ address: string }>;
  }
  export const gmail: MailProvider; export const graph: MailProvider;
  export const providers: Record<MailProvider['id'], MailProvider>;
  ```
- Two implementations of one interface is justified: both are real from day one.

- [ ] **Step 1: Write the failing test (fetch mocked with the fixtures)**

```ts
import { gmail, graph } from '../index';
const ok = (body: unknown) => Promise.resolve(new Response(JSON.stringify(body), { status: 200 }));
test('gmail.listHeaders builds a q with from: and after:, then fetches metadata per id', async () => {
  const calls: string[] = [];
  global.fetch = jest.fn((url: string) => { calls.push(url); return url.includes('/messages?') ? ok(require('../../../../tests/fixtures/mail/gmail-list.json')) : ok(require('../../../../tests/fixtures/mail/gmail-message-full.json')); }) as any;
  const h = await gmail.listHeaders('tok', { since: '2026-06-15', from: ['noreply@bol.com', '*@klarna.com'] });
  expect(decodeURIComponent(calls[0])).toContain('q=after:2026/06/15 (from:noreply@bol.com OR from:klarna.com)');
  expect(calls[1]).toContain('format=metadata&metadataHeaders=From&metadataHeaders=Subject&metadataHeaders=Date');
  expect(h[0]).toEqual({ id: '18f0aa', from: 'noreply@bol.com', subject: 'Je bestelling 1027443188', receivedAt: '2026-09-11T09:12:00.000Z' });
});
test('gmail.getMessage decodes base64url text/plain and falls back to html→text', async () => {
  global.fetch = jest.fn(() => ok(require('../../../../tests/fixtures/mail/gmail-message-full.json'))) as any;
  const m = await gmail.getMessage('tok', '18f0aa');
  expect(m.text).toContain('Totaal € 103,00');
});
test('graph.listHeaders uses $filter on receivedDateTime and from address, $select minimal fields', async () => {
  const calls: string[] = [];
  global.fetch = jest.fn((url: string) => { calls.push(url); return ok(require('../../../../tests/fixtures/mail/graph-list.json')); }) as any;
  await graph.listHeaders('tok', { since: '2026-06-15', from: ['no-reply@coolblue.nl'] });
  expect(decodeURIComponent(calls[0])).toContain("$filter=receivedDateTime ge 2026-06-15T00:00:00Z and from/emailAddress/address eq 'no-reply@coolblue.nl'");
  expect(decodeURIComponent(calls[0])).toContain('$select=id,from,subject,receivedDateTime');
});
```

- [ ] **Step 2: Run** → FAIL.

- [ ] **Step 3: Implement**

`gmail.ts` (Gmail REST; scope `https://www.googleapis.com/auth/gmail.readonly`):
```ts
const BASE = 'https://gmail.googleapis.com/gmail/v1/users/me';
const auth = (t: string) => ({ headers: { Authorization: `Bearer ${t}` } });
async function get<T>(url: string, token: string): Promise<T> {
  const r = await fetch(url, auth(token));
  if (r.status === 401) throw new MailAuthError('gmail');            // caller refreshes and retries once
  if (r.status === 429) throw new MailRateLimited('gmail');
  if (!r.ok) throw new Error(`gmail ${r.status} ${url}`);
  return r.json();
}
function qFor(q: { since: string; from?: string[]; subjectKeywords?: string[] }) {
  const parts = [`after:${q.since.replace(/-/g, '/')}`];
  if (q.from?.length) parts.push('(' + q.from.map((f) => `from:${f.replace(/^\*@/, '')}`).join(' OR ') + ')');
  if (q.subjectKeywords?.length) parts.push('(' + q.subjectKeywords.map((k) => `subject:"${k}"`).join(' OR ') + ')');
  return parts.join(' ');
}
export const gmail: MailProvider = {
  id: 'gmail_api',
  async profile(token) { const p = await get<{ emailAddress: string }>(`${BASE}/profile`, token); return { address: p.emailAddress.toLowerCase() }; },
  async listHeaders(token, q) {
    const ids: string[] = []; let pageToken: string | undefined;
    do {
      const url = `${BASE}/messages?maxResults=100&q=${encodeURIComponent(qFor(q))}${pageToken ? `&pageToken=${pageToken}` : ''}`;
      const page = await get<{ messages?: { id: string }[]; nextPageToken?: string }>(url, token);
      ids.push(...(page.messages ?? []).map((m) => m.id)); pageToken = page.nextPageToken;
    } while (pageToken && ids.length < (q.max ?? 500));
    const out: MailHeader[] = [];
    for (const id of ids) {   // ponytail: sequential; batch endpoint if >500 messages ever matters
      const m = await get<GmailMessage>(`${BASE}/messages/${id}?format=metadata&metadataHeaders=From&metadataHeaders=Subject&metadataHeaders=Date`, token);
      out.push(headerOf(m));
    }
    return out;
  },
  async getMessage(token, id) {
    const m = await get<GmailMessage>(`${BASE}/messages/${id}?format=full`, token);
    const { text, html, attachments } = walkParts(m.payload, token, id);
    return { ...headerOf(m), text: text || (html ? htmlToText(html) : ''), html, attachments };
  },
};
```
`headerOf` reads the `From` header (`Name <addr>` → bare lower-case addr), `Subject`, and `internalDate` (ms epoch → ISO). `walkParts` recurses `payload.parts`, decoding `body.data` (base64url: replace `-_` with `+/`, pad, `atob` → UTF-8 via `TextDecoder`); attachments with `body.attachmentId` become lazy loaders hitting `${BASE}/messages/${id}/attachments/${attachmentId}`. Only `application/pdf` and `text/*` attachments are exposed.

`graph.ts` (scope `Mail.Read`, delegated; personal Microsoft accounts allowed):
```ts
const BASE = 'https://graph.microsoft.com/v1.0/me';
export const graph: MailProvider = {
  id: 'graph',
  async profile(token) { const p = await get<{ mail: string | null; userPrincipalName: string }>(`${BASE}`, token); return { address: (p.mail ?? p.userPrincipalName).toLowerCase() }; },
  async listHeaders(token, q) {
    const from = q.from?.map((f) => f.startsWith('*@') ? `endswith(from/emailAddress/address,'${f.slice(1)}')` : `from/emailAddress/address eq '${f}'`);
    const filter = [`receivedDateTime ge ${q.since}T00:00:00Z`, from?.length ? `(${from.join(' or ')})` : null].filter(Boolean).join(' and ');
    let url: string | undefined = `${BASE}/messages?$filter=${encodeURIComponent(filter)}&$select=id,from,subject,receivedDateTime&$orderby=receivedDateTime desc&$top=100`;
    const out: MailHeader[] = [];
    while (url && out.length < (q.max ?? 500)) {
      const page = await get<{ value: GraphMessage[]; '@odata.nextLink'?: string }>(url, token);
      out.push(...page.value.map((m) => ({ id: m.id, from: m.from.emailAddress.address.toLowerCase(), subject: m.subject ?? '', receivedAt: m.receivedDateTime })));
      url = page['@odata.nextLink'];
    }
    return out;
  },
  async getMessage(token, id) {
    const m = await get<GraphMessage & { body: { contentType: 'text' | 'html'; content: string }; hasAttachments: boolean }>(`${BASE}/messages/${id}?$select=id,from,subject,receivedDateTime,body,hasAttachments`, token);
    const html = m.body.contentType === 'html' ? m.body.content : null;
    const attachments = m.hasAttachments ? await listGraphAttachments(token, id) : [];   // GET /me/messages/{id}/attachments → contentBytes (base64) for fileAttachment
    return { id: m.id, from: m.from.emailAddress.address.toLowerCase(), subject: m.subject ?? '', receivedAt: m.receivedDateTime, text: html ? htmlToText(html) : m.body.content, html, attachments };
  },
};
```
`$filter` with `endswith` needs `ConsistencyLevel: eventual`? No: for `/me/messages` the `endswith` on `from/emailAddress/address` is supported without it; if Graph returns `InefficientFilter`, drop the wildcard senders from the filter and post-filter client-side (keep a comment). Subject keyword discovery on Graph uses `$search="subject:bestelling"` in a separate call (cannot combine `$search` with `$filter` + `$orderby`).

- [ ] **Step 4: Fixtures**

Record real responses once with your own mailbox through the Settings test button (Task 3), redact addresses/names, and save the four JSON files. The Gmail full message fixture is a bol.com order confirmation with a `text/plain` and `text/html` part and total `€ 103,00`.

- [ ] **Step 5: Run, commit**

```powershell
git add src/integrations/mail tests/fixtures/mail
git commit -m "Phase 6c: Gmail and Graph mail providers"
```

---

### Task 3: OAuth connect, refresh, revoke; Settings → E-mail wired

**Files:**
- Create: `src/integrations/mail/oauth.ts`, `config/mail.json`, `src/data/repos/mail.ts`, `src/hooks/useMailSettings.ts`, `app/auth/mail-callback.tsx`, `src/integrations/mail/__tests__/oauth.test.ts`
- Modify: `src/screens/SettingsMail.tsx` (D3), dialogs `mail`, `mail-disconnect` in `src/components/dialogs/`, `app.json` (`scheme` already `kompas`)
- Install: `npx expo install expo-auth-session expo-web-browser expo-crypto`

**Interfaces:**
- Produces:
  ```ts
  // config/mail.json
  { "gmail_api": { "clientId": "<from Google Cloud console, Android/iOS + Web client>", "authorizationEndpoint": "https://accounts.google.com/o/oauth2/v2/auth", "tokenEndpoint": "https://oauth2.googleapis.com/token", "revocationEndpoint": "https://oauth2.googleapis.com/revoke", "scopes": ["https://www.googleapis.com/auth/gmail.readonly"] },
    "graph": { "clientId": "<Entra app registration, public client, personal + org accounts>", "authorizationEndpoint": "https://login.microsoftonline.com/common/oauth2/v2.0/authorize", "tokenEndpoint": "https://login.microsoftonline.com/common/oauth2/v2.0/token", "scopes": ["Mail.Read", "offline_access", "User.Read"] },
    "redirectScheme": "kompas", "seedSenders": [ …Task 4… ] }
  // oauth.ts
  export function useConnectMailbox(provider: 'gmail_api' | 'graph'): { ready: boolean; connect: () => Promise<{ accountId: number } | null> };
  export async function tokenFor(db, accountId: number): Promise<string>;          // refreshes when expiring in < 60 s; marks account 'expired' on invalid_grant
  export async function disconnectMailbox(db, accountId: number): Promise<void>;   // revoke (Google) / just delete (Graph has no revoke endpoint), delete secret, delete mail_messages, delete account
  // repos/mail.ts
  export function listMailAccounts(db); insertMailAccount(db, a); updateMailAccount(db, id, patch); deleteMailAccount(db, id);
  export function listSenders(db, status?); upsertSender(db, s); setSenderStatus(db, id, status);
  export function hasMessage(db, accountId, messageId); insertMessage(db, m); markProcessed(db, id, classification, purchaseId?);
  ```

- [ ] **Step 1: Write the failing test (token refresh logic)**

```ts
import { needsRefresh, storedTokenKey } from '../oauth';
test('refresh when expiring within 60 s', () => {
  expect(needsRefresh({ accessToken: 'a', refreshToken: 'r', expiresAt: Date.now() + 30_000 })).toBe(true);
  expect(needsRefresh({ accessToken: 'a', refreshToken: 'r', expiresAt: Date.now() + 600_000 })).toBe(false);
});
test('secret key per account', () => { expect(storedTokenKey(3)).toBe('mail.token.3'); });
```

- [ ] **Step 2: Run** → FAIL.

- [ ] **Step 3: Implement `oauth.ts`**

```tsx
import * as WebBrowser from 'expo-web-browser';
import { makeRedirectUri, useAuthRequest, exchangeCodeAsync, refreshAsync, revokeAsync, ResponseType } from 'expo-auth-session';
import cfg from '../../../config/mail.json';
WebBrowser.maybeCompleteAuthSession();

export type StoredToken = { accessToken: string; refreshToken: string; expiresAt: number };
export const storedTokenKey = (accountId: number) => `mail.token.${accountId}`;
export const needsRefresh = (t: StoredToken, now = Date.now()) => t.expiresAt - now < 60_000;

export function useConnectMailbox(provider: 'gmail_api' | 'graph') {
  const c = cfg[provider];
  const redirectUri = makeRedirectUri({ scheme: cfg.redirectScheme, path: 'auth/mail-callback' });
  const [request, , promptAsync] = useAuthRequest(
    { clientId: c.clientId, scopes: c.scopes, redirectUri, responseType: ResponseType.Code, usePKCE: true,
      extraParams: provider === 'gmail_api' ? { access_type: 'offline', prompt: 'consent' } : {} },
    { authorizationEndpoint: c.authorizationEndpoint, tokenEndpoint: c.tokenEndpoint, revocationEndpoint: (c as any).revocationEndpoint });
  return {
    ready: !!request,
    connect: async () => {
      const res = await promptAsync();
      if (res.type !== 'success') return null;
      const tok = await exchangeCodeAsync({ clientId: c.clientId, code: res.params.code, redirectUri, extraParams: { code_verifier: request!.codeVerifier! } }, { tokenEndpoint: c.tokenEndpoint });
      const stored: StoredToken = { accessToken: tok.accessToken, refreshToken: tok.refreshToken!, expiresAt: Date.now() + (tok.expiresIn ?? 3600) * 1000 };
      const { address } = await providers[provider].profile(stored.accessToken);
      const db = getDb();
      const accountId = await insertMailAccount(db, { provider, address, display: maskAddress(address), status: 'connected', secretRef: '', createdAt: new Date().toISOString() });
      await secrets.set(storedTokenKey(accountId), JSON.stringify(stored));
      await updateMailAccount(db, accountId, { secretRef: storedTokenKey(accountId) });
      await seedSenders(db, accountId);            // Task 4
      return { accountId };
    },
  };
}
export async function tokenFor(db: Db, accountId: number): Promise<string> {
  const acct = (await listMailAccounts(db)).find((a) => a.id === accountId)!;
  const t: StoredToken = JSON.parse((await secrets.get(acct.secretRef))!);
  if (!needsRefresh(t)) return t.accessToken;
  const c = cfg[acct.provider];
  try {
    const r = await refreshAsync({ clientId: c.clientId, refreshToken: t.refreshToken, scopes: c.scopes }, { tokenEndpoint: c.tokenEndpoint });
    const next: StoredToken = { accessToken: r.accessToken, refreshToken: r.refreshToken ?? t.refreshToken, expiresAt: Date.now() + (r.expiresIn ?? 3600) * 1000 };
    await secrets.set(acct.secretRef, JSON.stringify(next));
    return next.accessToken;
  } catch (e) {
    await updateMailAccount(db, accountId, { status: 'expired', lastError: String(e) });
    throw new MailAuthError(acct.provider);
  }
}
export async function disconnectMailbox(db: Db, accountId: number) {
  const acct = (await listMailAccounts(db)).find((a) => a.id === accountId)!;
  const raw = await secrets.get(acct.secretRef);
  if (raw && acct.provider === 'gmail_api') { try { await revokeAsync({ token: JSON.parse(raw).refreshToken, clientId: cfg.gmail_api.clientId }, { revocationEndpoint: cfg.gmail_api.revocationEndpoint }); } catch (e) { log.warn('revoke', String(e)); } }
  await secrets.delete(acct.secretRef);
  await db.delete(schema.mailMessages).where(eq(schema.mailMessages.mailAccountId, accountId));
  await deleteMailAccount(db, accountId);
}
```
`maskAddress('mohamed@gmail.com')` → `m•••••@gmail.com`. Google note from §25.2: the consent screen must be in production status or refresh tokens expire after 7 days; document in `docs/DECISIONS.md` with the client ids' origin. Graph refresh needs `offline_access` in scopes (included). Web platform: `promptAsync` works with a web client id; the visual test never connects.

- [ ] **Step 4: Wire the screen**

`SettingsMail` reads `useMailSettings()` (`{ accounts, senders: { active, proposed, blocked }, lastSync, newCount }`) instead of fixture props. `Toevoegen` → dialog `mail` rows call `useConnectMailbox('gmail_api' | 'graph').connect()`; the IMAP row stays disabled with `t('alleen-server')`. `Verbreek` → dialog `mail-disconnect` → `disconnectMailbox` → toast `t('mailbox-verbroken')`. The demo fixture still renders the reference (demo mode never calls OAuth).

- [ ] **Step 5: Manual check, tests, commit**

On the phone: connect your Gmail, see the row with `verbonden`, disconnect, confirm the Google account permissions page no longer lists Kompas. `npx jest src/integrations/mail` → pass.
```powershell
git add src config app package.json package-lock.json
git commit -m "Phase 6c: mailbox OAuth connect, refresh, revoke; Settings → E-mail live"
```

---

### Task 4: Sender allow-list, discovery and the Te bevestigen sender queue

**Files:**
- Create: `src/integrations/mail/senders.ts`, `src/hooks/useSenderProposals.ts`, `src/integrations/mail/__tests__/senders.test.ts`
- Modify: `config/mail.json` (`seedSenders`), `src/screens/PlanConfirm.tsx` (filter `mail`, D2), `SenderCard` actions

**Interfaces:**
- Produces:
  ```ts
  export const DISCOVERY_KEYWORDS: string[]; // bestelling, bestelbevestiging, order, orderbevestiging, betaling, betaalbevestiging, factuur, kassabon, bon, receipt, invoice, je aankoop, bedankt voor je bestelling
  export function matchesSender(pattern: string, address: string): boolean;   // exact or '*@domain' (also matches sub-domains)
  export async function seedSenders(db, accountId: number): Promise<void>;    // inserts seedSenders as active, seeded=1, idempotent
  export async function discoverSenders(db, provider: MailProvider, token: string, accountId: number, since: string): Promise<number>; // headers only; unknown senders whose subject matches a keyword → mail_senders 'proposed' with sample subject/date/count
  export async function confirmSender(db, senderId: number): Promise<{ parsed: number }>;  // → active, then syncMail for that sender over the last 90 days
  export async function blockSender(db, senderId: number): Promise<void>;
  ```

- [ ] **Step 1: Write the failing test**

```ts
import { matchesSender, proposalsFrom } from '../senders';
test('patterns', () => {
  expect(matchesSender('noreply@bol.com', 'NoReply@bol.com')).toBe(true);
  expect(matchesSender('*@klarna.com', 'no-reply@mail.klarna.com')).toBe(true);
  expect(matchesSender('*@klarna.com', 'klarna.com@evil.example')).toBe(false);
});
test('discovery proposes unknown senders with order-like subjects only', () => {
  const known = ['noreply@bol.com'];
  const headers = [
    { id: '1', from: 'noreply@bol.com', subject: 'Je bestelling 12345', receivedAt: '2026-09-11T09:00:00Z' },
    { id: '2', from: 'no-reply@thuisbezorgd.nl', subject: 'Bestelbevestiging #88213', receivedAt: '2026-09-09T18:00:00Z' },
    { id: '3', from: 'news@zalando.nl', subject: 'Nieuwe collectie', receivedAt: '2026-09-09T08:00:00Z' },
  ];
  expect(proposalsFrom(headers, known)).toEqual([{ addressPattern: 'no-reply@thuisbezorgd.nl', displayName: 'Thuisbezorgd', sampleSubject: 'Bestelbevestiging #88213', sampleDate: '2026-09-09', messageCount: 1 }]);
});
```

- [ ] **Step 2: Run** → FAIL.

- [ ] **Step 3: Implement**

`seedSenders` list in `config/mail.json` (pattern, displayName, kindHint): `noreply@bol.com` bol.com purchase · `no-reply@coolblue.nl` Coolblue purchase · `*@zalando.nl` Zalando purchase · `*@amazon.nl` Amazon purchase · `*@klarna.com` Klarna bnpl · `*@riverty.com` Riverty bnpl · `*@in3.nl` in3 bnpl · `no-reply@thuisbezorgd.nl` Thuisbezorgd purchase · `*@jumbo.com` Jumbo purchase · `*@ah.nl` Albert Heijn purchase · `*@paypal.com` PayPal receipt · `noreply@tikkie.me` Tikkie receipt · `info@netflix.com` Netflix invoice · `no-reply@spotify.com` Spotify invoice · `*@odido.nl` Odido invoice · `*@ziggo.nl` Ziggo invoice · `*@kpn.com` KPN invoice · `*@eneco.nl` Eneco invoice · `*@vattenfall.nl` Vattenfall invoice · `*@essent.nl` Essent invoice. `displayName` for a discovered sender = domain's second-level label, capitalised, with known overrides (`thuisbezorgd` → `Thuisbezorgd`, `bol` → `bol.com`). `discoverSenders` calls `provider.listHeaders(token, { since, subjectKeywords: DISCOVERY_KEYWORDS, max: 300 })`, drops headers from known (active/blocked/proposed) senders, groups the rest by address, upserts proposals. `confirmSender` sets `active`, then runs `syncMail(account, { onlySender: pattern, since: 90 days ago })` (Task 6) and returns the count for the toast composer `senderAddedParsed(n)` → `Afzender toegevoegd, 6 bestellingen gelezen`.

- [ ] **Step 4: Wire `PlanConfirm` filter `mail`**

`useSenderProposals()` → `SenderCard`s; `Toevoegen` → `confirmSender` → toast; `Blokkeren` → `blockSender` → toast `t('afzender-geblokkeerd')`. The `E-mail · N` filter chip count and the Plan hub chip `N afzenders` come from `proposed.length`. Settings → E-mail `Voorgesteld · N` chip navigates here (already in D3).

- [ ] **Step 5: Run, visual `plan-confirm-mail`, commit**

```powershell
git add src config
git commit -m "Phase 6c: sender allow-list seed, discovery and sender confirmation"
```

---

### Task 5: Classification and extraction pipeline (rules → LLM → zod) on fixtures

**Files:**
- Create: `src/integrations/mail/htmlToText.ts`, `redact.ts`, `classify.ts`, `extract.ts`, `src/integrations/llm/prompts/mailClassify.ts`, `mailExtract.ts`, `src/integrations/mail/__tests__/pipeline.test.ts`, `tests/fixtures/mail/bol-order.json`, `coolblue-klarna.json`, `thuisbezorgd-order.json`, `netflix-invoice-price-change.json`, `zalando-refund.json`, `tests/fixtures/mail/llm/*.json` (recorded LLM responses)

**Interfaces:**
- Produces:
  ```ts
  export function htmlToText(html: string): string;   // strips <style>/<script>, tracking pixels, quoted replies (> lines, "Op … schreef"), unsubscribe footers; collapses whitespace; keeps table cells separated by ' | '
  export function redact(text: string): string;       // e-mails → [email], NL/intl phone numbers → [tel], IBAN-like (2 letters + 2 digits + 4 alnum + 7+) → [iban], 9-digit BSN-like → [num]
  export type MailClass = 'purchase' | 'receipt' | 'bnpl' | 'invoice' | 'refund' | 'shipping' | 'marketing' | 'other';
  export function classifyByRules(h: { from: string; subject: string; kindHint?: string | null }): MailClass | null; // build spec §27.5 rules; null = ambiguous
  export async function classify(h, text600: string): Promise<MailClass>;  // rules, else complete('mailClassify', …) with a closed-set enum
  export const ExtractionSchema: z.ZodType<Extraction>;  // §25.4 schema; array form when several orders
  export interface Extraction { kind: 'purchase' | 'receipt' | 'bnpl' | 'invoice' | 'refund'; merchant: string; order_id: string | null; purchased_at: string | null; total_cents: number; currency: string; payment_method: 'ideal' | 'card' | 'paypal' | 'klarna' | 'riverty' | 'in3' | 'giftcard' | 'unknown'; items: { name: string; qty: number; line_total_cents: number }[]; bnpl: { plan: 'pay_later_30' | 'pay_in_3' | 'financing'; instalments: { due: string; amount_cents: number }[] } | null; subscription: { period_start: string | null; period_end: string | null } | null; refund_of_order_id: string | null; confidence: number }
  export async function extract(m: MailMessage, cls: MailClass): Promise<Extraction[]>;  // redacted text (+ 'ATTACHMENT_TEXT:' from PDF text) → complete('mailExtract', …) → zod parse, one retry with the validation error appended
  ```

- [ ] **Step 1: Write the failing tests**

```ts
import { htmlToText, redact, classifyByRules, extract } from '../index';
import bol from '../../../../tests/fixtures/mail/bol-order.json';
test('htmlToText drops tracking and footers but keeps totals', () => {
  const t = htmlToText(bol.html);
  expect(t).toContain('Totaal € 103,00'); expect(t).not.toMatch(/unsubscribe|afmelden/i); expect(t).not.toContain('<');
});
test('redact', () => {
  expect(redact('mail me at jan@example.com or 06-12345678, IBAN NL91ABNA0417164300')).toBe('mail me at [email] or [tel], IBAN [iban]');
});
test('rules classify the obvious cases without an LLM', () => {
  expect(classifyByRules({ from: 'noreply@bol.com', subject: 'Je bestelling 1027443188 is bevestigd' })).toBe('purchase');
  expect(classifyByRules({ from: 'no-reply@klarna.com', subject: 'Betaal in 3 delen: je betaalplan' })).toBe('bnpl');
  expect(classifyByRules({ from: 'info@netflix.com', subject: 'Je factuur van Netflix', kindHint: 'invoice' })).toBe('invoice');
  expect(classifyByRules({ from: 'noreply@bol.com', subject: 'Je pakket is onderweg' })).toBe('shipping');
  expect(classifyByRules({ from: 'noreply@zalando.nl', subject: 'Je geld is teruggestort' })).toBe('refund');
  expect(classifyByRules({ from: 'x@unknown.example', subject: 'Hoi' })).toBeNull();
});
test('extract parses each fixture into the expected structure (recorded LLM)', async () => {
  for (const name of ['bol-order', 'coolblue-klarna', 'thuisbezorgd-order', 'netflix-invoice-price-change', 'zalando-refund']) {
    const fx = require(`../../../../tests/fixtures/mail/${name}.json`);
    mockLlmWith(require(`../../../../tests/fixtures/mail/llm/${name}.json`));
    const [e] = await extract(fx.message, fx.class);
    expect(e).toEqual(fx.expected);
  }
});
test('extract retries once on schema failure and then throws', async () => {
  mockLlmWith({ garbage: true }, { garbage: true });
  await expect(extract(bol.message, 'purchase')).rejects.toThrow(/schema/);
});
```
Expected extractions: bol → purchase 10300, klarna, order `1027443188`, items Sneakers 8995 + Sokken 1305, bnpl `pay_in_3` with instalments 2026-09-11/10-05/11-05 × 3433 (rounded so they sum to 10300: 3434, 3433, 3433); coolblue → bnpl `pay_later_30` 30900 due 2026-09-28; thuisbezorgd → purchase 2450 ideal; netflix → invoice 1399, subscription period 2026-09-06..10-05; zalando → refund 3995 `refund_of_order_id`.

- [ ] **Step 2: Run** → FAIL.

- [ ] **Step 3: Implement**

`classifyByRules` follows build spec §27.5 exactly: subject regexes (`bestelbevestiging|je bestelling|order (confirmed|bevestigd)|orderbevestiging` → purchase; `betaalverzoek|tikkie|ideal.*geslaagd|betaling geslaagd|betaalbevestiging` → receipt; sender domain in `klarna|riverty|in3` and subject not matching `korting|aanbieding|nieuws` → bnpl; `factuur|invoice|maandoverzicht` and sender `kindHint === 'invoice'` → invoice; `terugbetaling|refund|teruggestort` → refund; `verzonden|onderweg|bezorgd|track` → shipping; `nieuwsbrief|aanbieding|korting|sale` → marketing; else null). `classify` calls `complete('mailClassify', [{ role: 'system', content: MAIL_CLASSIFY_PROMPT }, { role: 'user', content: JSON.stringify({ from, subject, text: redact(text).slice(0, 600) }) }], { schema: z.object({ class: z.enum([...]) }) })`. `extract` sends the system prompt from §27.5 (amounts incl. shipping after discounts; arrays for multiple orders; BNPL instalment table verbatim; invoice period; never infer a payment method) plus the redacted text and `ATTACHMENT_TEXT:` from PDFs (use `pdf-parse` only if it bundles in RN — it does not; use the vision model on the first page image via the Phase 4 `receiptVision` task only for scanned PDFs, and skip attachment text otherwise; note the ceiling with a `ponytail:` comment). Prompts are versioned (`version: 1` in the module) per the accuracy playbook.

- [ ] **Step 4: Run, commit**

```powershell
git add src tests/fixtures/mail
git commit -m "Phase 6c: mail classification and extraction pipeline on fixtures"
```

---

### Task 6: Matching — bank rows, intermediaries, merge, refunds, invoice price changes; `syncMail`

**Files:**
- Create: `src/integrations/mail/match.ts`, `sync.ts`, `src/integrations/mail/__tests__/match.test.ts`, `src/app/alerts/rules/purchasePendingStale.ts`, `commitmentAmountChanged.ts`, `refundReceived.ts`
- Modify: `src/app/sync/SyncOrchestrator.ts` (register `mail` step), `src/app/sync/postProcess.ts` (Phase 5: call `rematchPurchases` for new transaction ids), `src/screens/TransactionDetail.tsx` pending actions

**Interfaces:**
- Produces:
  ```ts
  export const INTERMEDIARIES: RegExp[]; // /mollie/i, /adyen/i, /buckaroo/i, /pay\.?nl/i, /paypal/i, /stripe/i, /multisafepay/i, /sisow/i, /ingenico|worldline/i
  export function isIntermediary(counterparty: string, description: string): boolean;
  export function scoreMatch(p: PurchaseRow, t: TxCandidate): number; // 0..1: amount ±1 cent required; |days| ≤ 5; merchant fuzzy (normalised key equality 1.0, token overlap ≥0.5, intermediary with amount+date 0.7); pick best ≥ 0.6
  export async function rematchPurchases(db, txIds?: number[]): Promise<{ matched: number; upgraded: number }>; // for each pending purchase find a bank row; on match: purchases.status='matched', transaction_id; transactions.purchase_id; if the bank counterparty is an intermediary → transactions.display_name = purchase.merchant, merchant_key = merchantKey(purchase.merchant), category_id = purchase.category_id (source 'rule'), and a merchant_rule for the intermediary+amount is NOT created; a purchase already 'refunded' that gets matched here also sets that transaction's `refunded_at` (its refund date)
  export async function applyRefund(db, e: Extraction, accountId: number): Promise<void>;    // find purchase by order id or merchant+amount within 60 days → status 'refunded'; if the purchase has a transaction_id, set transactions.refunded_at = the refund date (closeout A migration 0003: the row then shows struck through with "terugbetaald"); raise refund_received
  export async function applyInvoice(db, e: Extraction, senderDisplay: string): Promise<void>; // commitment by merchant key; if |Δ| > 2 % → update amount_cents, raise commitment_amount_changed { label, from, to }
  export async function syncMail(db, account: MailAccountRow, opts?: { onlySender?: string; since?: string }): Promise<{ fetched: number; stored: number }>;
  ```

- [ ] **Step 1: Write the failing tests**

```ts
import { scoreMatch, isIntermediary } from '../match';
const p = { merchant: 'bol.com', merchantKey: 'bol.com', totalCents: 10300, purchasedAt: '2026-09-11' } as any;
test('exact merchant and amount within 5 days matches', () => {
  expect(scoreMatch(p, { displayName: 'bol.com', merchantKey: 'bol.com', amountCents: -10300, bookingDate: '2026-09-13', descriptionRaw: '' })).toBeGreaterThanOrEqual(0.9);
});
test('Mollie/Adyen counterparties match on amount+date and are flagged as intermediary', () => {
  expect(isIntermediary('Mollie Payments B.V.', 'MOLLIE 1027443188 bol.com')).toBe(true);
  expect(scoreMatch(p, { displayName: 'Mollie Payments', merchantKey: 'mollie payments', amountCents: -10300, bookingDate: '2026-09-12', descriptionRaw: 'MOLLIE bol.com' })).toBeGreaterThanOrEqual(0.7);
});
test('amount off by 2 cents or 6 days apart does not match', () => {
  expect(scoreMatch(p, { displayName: 'bol.com', merchantKey: 'bol.com', amountCents: -10302, bookingDate: '2026-09-12', descriptionRaw: '' })).toBe(0);
  expect(scoreMatch(p, { displayName: 'bol.com', merchantKey: 'bol.com', amountCents: -10300, bookingDate: '2026-09-17', descriptionRaw: '' })).toBe(0);
});
```
Plus an integration test with an in-memory SQLite (jest runs in Node; use `better-sqlite3` dev dependency with Drizzle's `better-sqlite3` driver against the same `schema` — add it to devDependencies; Phase 1 may already have this harness under `src/data/__tests__/harness.ts`, reuse it): insert a pending bol.com purchase, insert a Mollie transaction, run `rematchPurchases` → transaction `displayName === 'bol.com'`, purchase `matched`, `variableSpentCents` unchanged (no double count). Refund test: a matched purchase + a refund extraction → `applyRefund` sets purchase `refunded` and that transaction's `refundedAt` to the refund date (and `listTransactions` returns it with `refunded: true`); a refund for a still-pending purchase leaves `refunded_at` unset until `rematchPurchases` matches it, which then sets it. Second test: Netflix commitment 1200 + invoice extraction 1399 → commitment 1399 and one `commitment_amount_changed` alert with payload `{ label: 'Netflix', fromCents: 1200, toCents: 1399 }`.

- [ ] **Step 2: Run** → FAIL.

- [ ] **Step 3: Implement `syncMail`**

```ts
export async function syncMail(db: Db, account: MailAccountRow, opts: { onlySender?: string; since?: string } = {}) {
  const provider = providers[account.provider];
  const token = await tokenFor(db, account.id);
  const since = opts.since ?? account.lastSync?.slice(0, 10) ?? isoDaysAgo(90);
  const active = (await listSenders(db, 'active')).filter((s) => !opts.onlySender || s.addressPattern === opts.onlySender);
  const headers = await provider.listHeaders(token, { since, from: active.map((s) => s.addressPattern) });
  let stored = 0;
  for (const h of headers) {
    if (await hasMessage(db, account.id, h.id)) continue;
    const sender = active.find((s) => matchesSender(s.addressPattern, h.from));
    if (!sender) continue;                                    // belt and braces: never parse a non-allow-listed sender
    const msgRow = await insertMessage(db, { mailAccountId: account.id, messageId: h.id, sender: h.from, subject: h.subject, receivedAt: h.receivedAt });
    try {
      const cls = classifyByRules({ ...h, kindHint: sender.kindHint }) ?? await classify(h, (await provider.getMessage(token, h.id)).text);
      if (!['purchase', 'receipt', 'bnpl', 'invoice', 'refund'].includes(cls)) { await markProcessed(db, msgRow, cls); continue; }
      const m = await provider.getMessage(token, h.id);
      for (const e of await extract(m, cls)) {
        if (e.kind === 'refund') await applyRefund(db, e, account.id);
        else if (e.kind === 'invoice') await applyInvoice(db, e, sender.displayName);
        else {
          const id = await storePurchase(db, e, { messageRef: `${account.provider}:${account.id}:${h.id}`, senderDisplay: sender.displayName });
          if (e.bnpl) await liabilitySources.forPaymentMethod(e.payment_method)?.onMailPurchase(db, id, e);   // Task 7
          await markProcessed(db, msgRow, cls, id); stored++;
        }
      }
      await markProcessed(db, msgRow, cls);
    } catch (err) { log.warn('mail message failed', { id: h.id, err: String(err) }); await markProcessed(db, msgRow, 'error'); }
  }
  await rematchPurchases(db);
  await updateMailAccount(db, account.id, { lastSync: new Date().toISOString(), lastError: null, status: 'connected' });
  return { fetched: headers.length, stored };
}
```
Discovery (`discoverSenders`) runs at the end of `syncMail` once per 24 h per account. `storePurchase` sets `merchantKey = merchantKey(e.merchant)`, `categoryId` from the merchant rule for that key (Phase 1) or null → `needs_review` chip, `status: 'pending'`, `dedupeHash = sha256(provider|orderId|total|date)`, items → `purchase_items`. Store receipts (`purchases` with `receiptId`) dedupe against Phase 7 store receipts by `(merchant_key, total_cents, purchased_at)`.

Register in `SyncOrchestrator`: step `mail`, `throttleMs: 2 * 3600_000`, `run: async () => { for (const a of await listMailAccounts(db)) if (a.status === 'connected') await syncMail(db, a); }`, forced on pull-to-refresh, isolated try/catch like the other steps; `MailAuthError` marks the account `expired` and raises an inbox alert `mail_account_expired` (add to the rule registry; severity warn; link `/settings/mail`). Phase 5's post-processing calls `rematchPurchases(db, newTransactionIds)` after categorisation so a bank row arriving later merges immediately.

- [ ] **Step 4: Alerts**

- `purchase_pending_stale`: at sync, pending purchases with `purchasedAt` ≤ now − 30 days → status `needs_review` + alert `{ merchant, cents }` (inbox text from the fixture: composer `purchaseNotSeen(merchant, cents)` → `bol.com € 103 niet gezien op je bankrekening`, sub `t('betaald-met-cadeaukaart-of-contant-anders-vervalt-de-aankoop')`), link `/purchases/<id>`; dedupe key `purchase:<id>`.
- `commitment_amount_changed`: raised by `applyInvoice`; inbox text composer `amountChanged(label, from, to)` → `Netflix: € 12 → € 13,99`, sub `t('nieuwe-factuur-via-e-mail-vaste-last-bijgewerkt')`, link `/plan/fixed`.
- `refund_received`: composer `refunded(merchant, cents)` → `Zalando: € 39,95 teruggestort`, sub composer `settledAgainst(day)`.

`TransactionDetail` pending actions: `Betaald met cadeaukaart of contant` → `setPurchaseStatus(id, 'matched')` with no transaction (stays counted; toast); `Negeer deze aankoop` → `'dismissed'` (excluded from spend; toast `t('aankoop-genegeerd')`).

- [ ] **Step 5: Run, commit**

```powershell
git add src package.json package-lock.json
git commit -m "Phase 6c: purchase matching, intermediary merchant upgrade, refunds, invoices, syncMail step"
```

---

### Task 7: LiabilitySource registry — Klarna (bank inference + mail + manual), Riverty, in3, manual

**Files:**
- Create: `src/integrations/liabilities/types.ts`, `registry.ts`, `klarna.ts`, `bnplCommon.ts`, `manual.ts`, `src/integrations/liabilities/__tests__/klarna.test.ts`, `src/data/repos/liabilities.ts`, `src/hooks/useLiabilities.ts`
- Modify: `src/data/schema.ts` (`liabilities` gains `paths_json TEXT`, `next_due TEXT NULL`, `next_due_cents INT NULL`, `last_payment_at TEXT NULL`, `last_payment_cents INT NULL`; new migration), `src/app/sync/postProcess.ts` (`updateLiabilitiesFromInstalments` from Phase 4 delegates to the registry), `src/screens/PlanLiabilities.tsx`, sheets `LiabilityEdit`, `PurchaseAdd`, `src/hooks/useToday.ts` (`liabilitiesCents` = Σ active `current_balance_cents`)

**Interfaces:**
- Produces:
  ```ts
  export interface LiabilitySource {
    id: 'klarna' | 'riverty' | 'in3' | 'manual';
    displayName: string;
    paths: ('psd2' | 'mail' | 'bank_inference' | 'manual')[];
    merchantKeys: string[];                     // bank counterparties that are repayments to this provider
    paymentMethods: Extraction['payment_method'][];
    onBankPayment(db, tx: TxRowRaw): Promise<void>;          // records a payment: current_balance −= |amount|; last_payment; if no liability yet → create with needs_review and raise `liability_balance_unknown` ("Eerste betaling gezien op 5 aug. Wat staat er nog open?")
    onMailPurchase(db, purchaseId: number, e: Extraction): Promise<void>; // purchase += total; instalment schedule → next_due; liability_id on the purchase
    onManualPurchase(db, p: { merchant: string; totalCents: number; plan: 'pay_later_30' | 'pay_in_3'; categoryId: number; now: Date }): Promise<number>; // creates purchase (source 'manual', status 'pending') and applies onMailPurchase logic
    activePaths(db): Promise<Record<'bank' | 'mail' | 'psd2', boolean>>;   // for the "bank ✓ · e-mail ✓ · PSD2 –" line
  }
  export const liabilitySources: { all: LiabilitySource[]; forMerchantKey(key: string): LiabilitySource | undefined; forPaymentMethod(pm: string): LiabilitySource | undefined };
  export function instalmentSchedule(totalCents: number, plan: 'pay_later_30' | 'pay_in_3', purchasedAt: string): { due: string; amountCents: number }[]; // pay_in_3: today, +30, +60 days, cents split so the sum is exact; pay_later_30: one instalment at +30
  ```

- [ ] **Step 1: Write the failing tests**

```ts
import { instalmentSchedule } from '../bnplCommon';
test('pay in 3 splits 103,00 into 34,34 + 34,33 + 34,33 at 0/30/60 days', () => {
  expect(instalmentSchedule(10300, 'pay_in_3', '2026-09-05')).toEqual([{ due: '2026-09-05', amountCents: 3434 }, { due: '2026-10-05', amountCents: 3433 }, { due: '2026-11-04', amountCents: 3433 }]);
});
test('pay later 30 is one instalment', () => {
  expect(instalmentSchedule(30900, 'pay_later_30', '2026-08-29')).toEqual([{ due: '2026-09-28', amountCents: 30900 }]);
});
```
Harness test (better-sqlite3): mail purchase Zalando 10300 pay_in_3 on 2026-09-05 → liability Klarna balance 10300, next_due 2026-10-05 / 3433; then a bank row `Klarna` −3434 on 2026-09-05 → balance 6866 (no double count: the purchase increased, the payment decreased), `last_payment_cents 3434`; `variableSpentCents` counts the purchase once and the Klarna repayment (category `Loan repayment`, kind `fixed`) not at all. Without mail configured: a bank row Klarna −10300 with no purchase → liability created `needs_review`, purchase row `Klarna (aankoop onbekend)` with `?` chip (status `needs_review`, merchant `Klarna`) counted in variable spend under category null until assigned.

- [ ] **Step 2: Run** → FAIL.

- [ ] **Step 3: Implement**

`klarna.ts` = `bnplSource({ id: 'klarna', displayName: 'Klarna', merchantKeys: ['klarna', 'klarna bank ab', 'klarna ab'], paymentMethods: ['klarna'], paths: ['bank_inference', 'mail', 'manual'] })`; `riverty` and `in3` are the same factory with their keys; `manual` has `paths: ['manual']` and no merchant keys. The factory (`bnplCommon.ts`) implements the three handlers against `repos/liabilities.ts` (`getOrCreateLiability(db, provider)`, `applyPayment`, `applyPurchase`, `recomputeNextDue` from open instalments stored in `purchases.raw_json.bnpl.instalments` minus payments). The prototype's "bank ✓ · e-mail ✓ · PSD2 –" line: `bank` = a merchant rule for one of `merchantKeys` has matched at least once; `mail` = an active sender with `kindHint === 'bnpl'` for the provider's domain; `psd2` = false (§24.3 future path; if the Phase 5 ASPSP list ever contains Klarna for NL, set true and let the bank flow handle it — no code now).

Wire `PlanLiabilities` to `useLiabilities()` (`{ totalCents, providers, nextDue, purchases, unknown, others }`), header composer `outstandingSummary(cents, n, nextDay)` → `€ 412 bij 1 aanbieder · volgende termijn 5 okt`; `LiabilityEdit` saves balance/instalment/day via `updateLiability`; `PurchaseAdd` calls `klarna.onManualPurchase` and toasts `t('aankoop-toegevoegd')`; the unknown-purchase row opens `CategoryPicker` + a merchant name field (reuse `ItemEdit`-style sheet? No: a one-field prompt inside `CategoryPicker` with `merchant` prop) to assign a shop. Today's `Openstaand` line and `liability_due` (Phase 6a rule: instalment ≤ 3 days and projected short) read `next_due`/`next_due_cents`.

- [ ] **Step 4: Run, visual `plan-liabilities`, `today`, commit**

```powershell
git add src
git commit -m "Phase 6c: LiabilitySource registry with Klarna bank inference, mail and manual paths"
```

---

### Task 8: Diagnostics, privacy card, backup exclusion, end-to-end on the phone

**Files:**
- Modify: `src/screens/SettingsDiagnostics.tsx` (mail sync runs: fetched/stored/errors per account; LLM call counter split by task `mailClassify`/`mailExtract`), `src/app/backup/BackupService.ts` (exclude `mail_messages`, `mail_accounts.secret_ref`; include `purchases`, `purchase_items`, `mail_senders`), `docs/DECISIONS.md`

- [ ] **Step 1: Backup exclusion test**

Extend the Phase 4 backup round-trip test: after backup + restore on a fresh db, `mail_messages` is empty, `mail_senders` and `purchases` are intact, and no `mail.token.*` secret exists.

- [ ] **Step 2: Manual end-to-end (owner's mailbox)**

1. Settings → E-mail → Toevoegen → Gmail → consent → row shows `verbonden`.
2. Pull-to-refresh on Today → Diagnostics shows the mail run; Plan → Te bevestigen → E-mail lists proposed senders; confirm three → toasts with counts; Transactions shows purchases from the last 90 days with `e-mail` chips; older ones are `matched` to bank rows (check a Mollie/Adyen row now shows the shop name).
3. Place a small bol.com order (or forward a past confirmation to yourself and add that sender) → next sync shows it pending and Today's safe-to-spend drops by the amount.
4. When the bank row posts (next day), it merges: one row, real merchant, purchase `matched`.
5. If you have a Netflix/Spotify invoice mail with a changed price in the window, the inbox shows `commitment_amount_changed`.
6. Disconnect → mail rows gone from Diagnostics, purchases remain.

Record findings (rate limits hit, Graph filter quirks, refresh-token behaviour) in `docs/DECISIONS.md`.

- [ ] **Step 3: Full checks and commit**

`npm test`, `npm run typecheck`, `npm run drift`, full visual run → green.
```powershell
git add src docs/DECISIONS.md
git commit -m "Phase 6c: diagnostics, backup exclusions, end-to-end notes"
```

---

## Phase 6 (mail and Klarna) exit checklist

- Connecting Gmail and confirming three senders yields purchases for the last 90 days.
- A bol.com order placed today shows as pending in Transactions and lowers safe-to-spend before the bank posts.
- When the bank row (via Mollie/Adyen) arrives it merges into one row with the real merchant name; no double count in `variable_spent`.
- A Netflix invoice with a changed price (> 2 %) raises `commitment_amount_changed` and updates the commitment.
- A Klarna purchase from mail updates the liability and Today's `Openstaand`; the later bank repayment reduces the balance and is excluded from variable spend; without mail, a Klarna repayment creates a `Klarna (aankoop onbekend)` row and asks for the balance.
- A pending purchase older than 30 days becomes `needs_review` with the gift-card/cash and ignore actions.
- Privacy: no message bodies in SQLite (`SELECT * FROM mail_messages` has no body column), redaction test green, disconnect wipes `mail_messages` and the token, backups exclude them.
- Opening the app five times in an hour makes one mail call per account (2 h throttle); pull-to-refresh forces it.
- Visual test: all 61 screens still green; `npm run drift` clean.
