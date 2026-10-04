# Receipt-source adapters Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Put every receipt source behind the receipts interface as an adapter with a descriptor, chosen by a
registry and `config/receipts.json`, so feature code never names a store and adding a store is one adapter plus one
config entry.

**Architecture:** Move `lidl/`, `ah/`, `jumbo/`, `photo.ts`, `mail.ts` under `src/integrations/receipts/providers/`,
each exporting `source` and `descriptor`; `registry.ts` is the only importer; callers read `descriptors()` /
`descriptorOf(id)`. A boundary test with a shrinking allowlist drives the caller changes; the last task empties it.

**Tech Stack:** TypeScript, Expo / React Native, drizzle-orm + SQLite, Jest.

**Spec:** `docs/superpowers/specs/2026-10-03-receipt-source-adapters-design.md`

## Global Constraints

- Runs after the shops & receipts repair (`docs/superpowers/plans/2026-10-03-shops-receipts-repair.md`) is complete;
  branch `receipt-adapters` cut from `shops-repair`'s head.
- AGENTS.md §6: feature code talks to the interface only; only an adapter knows its vendor's hosts, headers and wire
  format; adding a vendor is one adapter file plus config; a boundary test enforces it.
- Store ids never change: `photo`, `lidl`, `ah`, `jumbo`, `mail` (persisted in `receipts.source`,
  `receipt_sources.source_id`, `sync_runs.job`).
- Behaviour and screens stay identical; the only visible change is the WebView login placeholder line naming the
  store ("Sign in at {store}; you'll return here automatically.").
- UI text rules (AGENTS.md §3): English in the prototype, Dutch / Arabic in `prototype/parts/10-extra-i18n.html`
  (RULES / AR_RULES pair for the composed line); regenerate; never hand-edit `theme/`, `i18n/`, `design/`;
  `node tools/design-sync/check-drift.mjs` → `no drift`.
- Brand names are data shown as written (`trName` / as-is), never i18n entries.
- Parallel execution (owner rule): Tasks 2, 3, 4 and 5 touch disjoint files and run at once in separate worktrees
  after Task 1; Task 6 last. Implementers on Sonnet 5.5; reviews on Opus 5.5.
- Known local failure to ignore: `src/integrations/mail/__tests__/oauth.test.ts`; pre-existing `tsc` route-typing
  errors in screens.

## Review Focus

1. A store disabled in `config/receipts.json` while it still has stored receipts: its receipts stay visible
   (Transactions, receipt screen, Shops) and only its sync and Settings row disappear — pinned in Task 1.
2. A stored receipt whose `source` is not in the registry any more (an adapter removed later): screens still show it
   with the stored merchant name; nothing throws — pinned in Task 2.
3. A store id that is a prefix of a sync-run job (`bank:<iban>`, `mail`): diagnostics labels stay correct — pinned in
   Task 5.
4. Arabic: the store name inside the composed login line keeps its own direction (`⁨…⁩`) — pinned in Task 4.
5. The demo (`demo: true`) keeps its prototype rows exactly — pinned in Task 3.

---

### Task 1: Adapters under providers/, descriptors, registry, config, boundary test

**Files:**
- Move: `src/integrations/receipts/{lidl,ah,jumbo}/` → `src/integrations/receipts/providers/{lidl,ah,jumbo}/`; `photo.ts` → `providers/photo/index.ts`; `mail.ts` → `providers/mail/index.ts` (use `git mv`)
- Modify: each moved `index.ts` (add `descriptor`), `src/integrations/receipts/registry.ts`, `src/integrations/receipts/source.ts`
- Create: `config/receipts.json`, `src/integrations/receipts/__tests__/boundary.test.ts`
- Modify: every import of the moved modules (tests included) — `grep -rn "integrations/receipts/\(lidl\|ah\|jumbo\|photo\|mail\)\|receipts/\(lidl\|ah\|jumbo\)'\|from '\.\./\(lidl\|ah\|jumbo\|photo\|mail\)" src app`
- Test: `src/integrations/receipts/__tests__/registry.test.ts`, `boundary.test.ts`

**Interfaces:**
- Produces: `export interface SourceDescriptor { id: string; name: string; kind: 'store' | 'photo' | 'mail'; auth: SourceAuth; brand?: { color: string; fg: string }; loginUrl?: string; onlineOnly?: boolean; chain?: { pattern: RegExp; label: string }; merchantAliases: string[] }` (source.ts); registry exports `receiptSources(): ReceiptSource[]`, `descriptors(): SourceDescriptor[]`, `descriptorOf(id: string): SourceDescriptor | undefined`, `sourceById(id: string): ReceiptSource | undefined`, `isSourceId(id: string): boolean`; `ReceiptSource.id: string`.

- [ ] **Step 1: Write the failing tests**

`registry.test.ts` (replace the file's current content that asserts the static array, keeping any behaviour it pins):
```ts
import { descriptorOf, descriptors, isSourceId, receiptSources } from '../registry';

test('the sources come in config order with their descriptors', () => {
  expect(receiptSources().map((s) => s.id)).toEqual(['photo', 'lidl', 'ah', 'jumbo', 'mail']);
  expect(descriptors().map((d) => [d.id, d.kind])).toEqual([['photo', 'photo'], ['lidl', 'store'], ['ah', 'store'], ['jumbo', 'store'], ['mail', 'mail']]);
  expect(descriptorOf('jumbo')).toMatchObject({ name: 'Jumbo', auth: 'credentials', onlineOnly: true });
  expect(descriptorOf('lidl')!.chain!.pattern.test('LIDL VEGHEL')).toBe(true);
  expect(isSourceId('ah')).toBe(true);
  expect(isSourceId('plus')).toBe(false);
});

test('a store disabled in config leaves the sources and descriptors', () => {
  jest.isolateModules(() => {
    jest.doMock('../../../../config/receipts.json', () => ({ sources: [{ id: 'photo' }, { id: 'lidl', enabled: false }, { id: 'ah' }, { id: 'jumbo' }, { id: 'mail' }] }));
    const r = require('../registry');
    expect(r.receiptSources().map((s: { id: string }) => s.id)).toEqual(['photo', 'ah', 'jumbo', 'mail']);
    expect(r.descriptorOf('lidl')).toBeDefined(); // still known: stored Lidl receipts keep their name
    expect(r.isSourceId('lidl')).toBe(true);
  });
});
```
`boundary.test.ts`:
```ts
import fs from 'node:fs';
import path from 'node:path';

// AGENTS.md §6 for the receipt sources: only src/integrations/receipts/providers/ knows a store. Feature code reads
// the registry (descriptors()), never an adapter, a store host or a store id literal.
const ROOT = path.join(__dirname, '..', '..', '..', '..');
const PROVIDERS = path.join(ROOT, 'src', 'integrations', 'receipts', 'providers') + path.sep;
const REGISTRY = path.join(ROOT, 'src', 'integrations', 'receipts', 'registry.ts');
const EXEMPT = [path.join(ROOT, 'src', 'data', 'demo') + path.sep, path.join(ROOT, 'src', 'test-utils') + path.sep, __filename];
const HOSTS = /lidl\.com|lidlplus\.com|\bah\.nl\b|jumbo\.com/;
const ID_LITERAL = /(===?|!==?|case)\s*'(lidl|ah|jumbo)'|'(lidl|ah|jumbo)'\s*\||\|\s*'(lidl|ah|jumbo)'|\bid:\s*'(lidl|ah|jumbo)'|\b(lidl|ah|jumbo):\s*(await|\{|null|storeState)/;
const IMPORT = /(?:from\s+|require\(\s*|jest\.(?:mock|doMock|requireActual)\(\s*)['"][^'"]*receipts\/providers\//;

// Files still to convert (Tasks 2–5 remove their own lines; Task 6 asserts it is empty).
export const ALLOWLIST: string[] = [
  'src/data/schema.ts', 'src/data/repos/receipts.ts', 'src/data/repos/import.ts', 'src/data/repos/syncRuns.ts', 'src/data/repos/products.ts',
  'src/hooks/useDiagnostics.ts', 'src/hooks/useSettingsData.ts', 'src/hooks/useSettingsDemo.ts', 'src/screens/settings/Receipts.tsx',
  'src/screens/settings/WebViewLogin.tsx', 'src/integrations/receipts/storeBrands.ts', 'src/services/sync/steps/repairStoreReceipts.ts',
];

function files(dir: string, out: string[] = []): string[] {
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    if (e.name === 'node_modules' || e.name.startsWith('.')) continue;
    const p = path.join(dir, e.name);
    if (e.isDirectory()) files(p, out);
    else if (/\.(ts|tsx)$/.test(e.name)) out.push(p);
  }
  return out;
}

test('no file outside providers/ imports an adapter, names a store host or switches on a store id', () => {
  const bad: string[] = [];
  for (const f of [...files(path.join(ROOT, 'src')), ...files(path.join(ROOT, 'app'))]) {
    if (f.startsWith(PROVIDERS) || EXEMPT.some((e) => f.startsWith(e))) continue;
    const rel = path.relative(ROOT, f).split(path.sep).join('/');
    if (ALLOWLIST.includes(rel) || rel.includes('/__tests__/')) continue;
    const src = fs.readFileSync(f, 'utf8');
    if (f !== REGISTRY && IMPORT.test(src)) bad.push(`${rel}: imports an adapter`);
    if (HOSTS.test(src)) bad.push(`${rel}: names a store host`);
    if (ID_LITERAL.test(src)) bad.push(`${rel}: store id literal`);
  }
  expect(bad).toEqual([]);
});
```

- [ ] **Step 2: Run them to see them fail**

Run: `npx jest src/integrations/receipts/__tests__/registry.test.ts src/integrations/receipts/__tests__/boundary.test.ts`
Expected: FAIL — `receiptSources` is an array not a function; `descriptors` missing; the boundary test flags
`src/integrations/receipts/registry.ts`'s neighbours (`source.ts` union `'photo' | 'lidl' | …`) and any non-allowlisted
file. (Files that fail and are not in the allowlist are converted in this task: `source.ts`, `registry.ts`,
`syncReceipts.ts` if it names an id.)

- [ ] **Step 3: Implement**

`git mv` the five sources into `providers/` and fix every import the grep in **Files** lists (run `npx tsc --noEmit -p .`
until only the known route-typing errors remain). In `source.ts`: `id: string` in `ReceiptSource`, add
`SourceDescriptor` (Interfaces). Each adapter's `index.ts` exports `descriptor`:
```ts
// providers/lidl/index.ts
export const descriptor: SourceDescriptor = { id: 'lidl', name: 'Lidl Plus', kind: 'store', auth: 'webview_oauth', chain: { pattern: /\blidl\b/i, label: 'Lidl' }, merchantAliases: ['lidl', 'lidl plus'] };
// providers/ah/index.ts
export const descriptor: SourceDescriptor = { id: 'ah', name: 'Albert Heijn', kind: 'store', auth: 'webview_oauth', chain: { pattern: /albert\s*heijn|^ah\b/i, label: 'Albert Heijn' }, merchantAliases: ['albert heijn', 'ah'] };
// providers/jumbo/index.ts — colours from storeBrands.ts (third-party brand colours, drift-check marker kept)
export const descriptor: SourceDescriptor = { id: 'jumbo', name: 'Jumbo', kind: 'store', auth: 'credentials', onlineOnly: true,
  brand: { color: '#EEB717', fg: '#222222' }, // eslint-disable-line design
  loginUrl: 'about:blank', chain: { pattern: /\bjumbo\b/i, label: 'Jumbo' }, merchantAliases: ['jumbo'] };
// providers/photo/index.ts
export const descriptor: SourceDescriptor = { id: 'photo', name: 'Photo', kind: 'photo', auth: 'none', merchantAliases: [] };
// providers/mail/index.ts
export const descriptor: SourceDescriptor = { id: 'mail', name: 'E-mail', kind: 'mail', auth: 'email_api', merchantAliases: [] };
```
(Copy each source's existing `merchantAliases` and `auth` from its `ReceiptSource` object rather than the values
above if they differ, and have the source object reuse `descriptor.merchantAliases`.)
`config/receipts.json`:
```json
{ "sources": [ { "id": "photo" }, { "id": "lidl" }, { "id": "ah" }, { "id": "jumbo" }, { "id": "mail" } ] }
```
`registry.ts`:
```ts
import type { ReceiptSource, SourceDescriptor } from './source';
import * as photo from './providers/photo';
import * as lidl from './providers/lidl';
import * as ah from './providers/ah';
import * as jumbo from './providers/jumbo';
import * as mail from './providers/mail';
import config from '../../../config/receipts.json';

// AGENTS.md §6: the one place that knows the adapters. config/receipts.json turns each on or off and orders them; a
// disabled adapter stays known (descriptorOf) so its stored receipts keep their name, but it neither syncs nor shows
// in Settings.
const ADAPTERS: { source: ReceiptSource; descriptor: SourceDescriptor }[] = [photo, lidl, ah, jumbo, mail].map((m) => ({ source: m.source, descriptor: m.descriptor }));
const byId = new Map(ADAPTERS.map((a) => [a.descriptor.id, a]));
for (const e of config.sources) if (!byId.has(e.id)) throw new Error(`config/receipts.json: no adapter for "${e.id}"`);
const enabled = config.sources.filter((e) => (e as { enabled?: boolean }).enabled !== false).map((e) => byId.get(e.id)!);

export const receiptSources = (): ReceiptSource[] => enabled.map((a) => a.source);
export const descriptors = (): SourceDescriptor[] => enabled.map((a) => a.descriptor);
export const descriptorOf = (id: string): SourceDescriptor | undefined => byId.get(id)?.descriptor;
export const sourceById = (id: string): ReceiptSource | undefined => byId.get(id)?.source;
export const isSourceId = (id: string): boolean => byId.has(id);
```
Each adapter exports its `source` under the name `source` (keep the old `lidlSource` etc. exported too while
callers move; remove them in Task 6). Callers of the old array `receiptSources` (e.g. `syncReceipts.ts`
`opts.sources ?? receiptSources`, `repairStoreReceipts.ts`) call `receiptSources()`.

- [ ] **Step 4: Run the tests**

Run: `npx jest src/integrations/receipts src/services/sync src/screens/settings && npx tsc --noEmit -p . 2>&1 | grep -v "\"/scan\"" | grep error | head`
Expected: PASS; no new tsc errors.

- [ ] **Step 5: Commit**

```bash
git add -A src/integrations/receipts config/receipts.json src app
git commit -m "Receipt adapters: sources under providers/ with descriptors, a registry and config/receipts.json"
```

---

### Task 2: Repos and schema take any registered source id

**Files:**
- Modify: `src/data/schema.ts:98`, `src/data/repos/receipts.ts:82,94`, `src/data/repos/import.ts:41`, `src/data/repos/syncRuns.ts:8`, `src/data/repos/products.ts:63-71`, `src/integrations/receipts/__tests__/boundary.test.ts` (remove these five lines from `ALLOWLIST`)
- Test: `src/data/__tests__/products.test.ts` (or the file testing `chainOf` / `storeLabel`), `src/data/__tests__/receipts.test.ts`

**Interfaces:**
- Consumes: Task 1 `descriptors()`, `descriptorOf()`, `isSourceId()`.

- [ ] **Step 1: Write the failing tests**
```ts
// products: the chain of a photographed receipt comes from the descriptors
test('a photographed receipt naming a chain belongs to that chain; a store receipt to its source', () => {
  expect(chainOf('photo', 'LIDL VEGHEL')).toBe('lidl');
  expect(chainOf('ah', 'whatever')).toBe('ah');
  expect(chainOf('photo', 'Bakkerij Jansen')).toBe('Bakkerij Jansen');
  expect(storeLabel('ah')).toBe('Albert Heijn');
});
// receipts: an unknown source id is refused on write; a stored one from a removed adapter still reads
test('insertReceipt refuses a source the registry does not know', async () => {
  const { db } = makeTestDb();
  await expect(insertReceipt(db, { source: 'plus', merchant: 'Plus', store: null, purchasedAt: '2026-10-01', totalCents: 100, imagePath: null, rawJson: '{}', status: 'parsed' }, [])).rejects.toThrow(/unknown receipt source/);
});
test('a receipt stored under a source no adapter knows any more still reads with its merchant', async () => {
  const { db, raw } = makeTestDb();
  raw.prepare("insert into receipts (source, merchant, purchased_at, total_cents, status, created_at) values ('oldstore', 'Old Store', '2026-01-01', 100, 'parsed', 't')").run();
  expect((await getReceipt(db, 1))!.merchant).toBe('Old Store');
});
```
(Export `chainOf` from products.ts for the test if it is private.)

- [ ] **Step 2: Run them to see them fail**

Run: `npx jest src/data -t "chain|refuses|no adapter knows"` — Expected: FAIL (no source check; `chainOf` private or hard-coded).

- [ ] **Step 3: Implement**
- `schema.ts:98`: `source: text('source').notNull(),` with the comment "a registered receipt source id (src/integrations/receipts/registry.ts)".
- `receipts.ts`: `NewReceipt.source: string`; `countReceiptsSince(db, source: string, since)`; at the top of `insertReceipt`:
  `if (!isSourceId(r.source)) throw new Error(\`unknown receipt source "${r.source}"\`);` (import from `@/integrations/receipts/registry`).
- `import.ts:41`: `source: string` (a receipt source id, or `camt` / `bank` / `bank:<iban>` / `mail`).
- `syncRuns.ts`: the comment names "a receipt source id" instead of the list.
- `products.ts`:
  ```ts
  const chains = () => descriptors().filter((d) => d.chain).map((d) => ({ id: d.id, ...d.chain! }));
  export function chainOf(source: string, merchant: string): string {
    if (chains().some((c) => c.id === source)) return source;
    return chains().find((c) => c.pattern.test(merchant))?.id ?? merchant.trim();
  }
  export const storeLabel = (store: string): string => descriptorOf(store)?.chain?.label ?? store;
  ```
- Remove the five files from `ALLOWLIST`.

- [ ] **Step 4: Run the tests**

Run: `npx jest src/data src/integrations/receipts src/services` — Expected: PASS (boundary test included).

- [ ] **Step 5: Commit**
```bash
git add src/data src/integrations/receipts/__tests__/boundary.test.ts
git commit -m "Receipt adapters: repos and schema take any registered source id; chains from the descriptors"
```

---

### Task 3: Settings → Receipts built from the registry

**Files:**
- Modify: `src/hooks/useSettingsData.ts:36-84`, `src/hooks/useSettingsDemo.ts:118,386-411`, `src/screens/settings/Receipts.tsx`, `src/integrations/receipts/__tests__/boundary.test.ts` (remove three lines)
- Test: the test files of `realReceiptSourcesModel` and `Receipts.tsx`

**Interfaces:**
- Consumes: Task 1 `descriptors()`, `descriptorOf()`, `sourceById()`.
- Produces: `SettingsSnapshot.receiptSources: Record<string, StoreSourceState | null> & { mail: { connected: boolean; orders: number } }`.

- [ ] **Step 1: Write the failing tests**
```ts
test('one row per store descriptor in config order, then photo and e-mail', () => {
  const rows = realReceiptSourcesModel(snapshotWith({}), 'en', NOW);
  expect(rows.map((r) => r.name)).toEqual(['Lidl Plus', 'Albert Heijn', 'Jumbo', 'Photo', 'E-mail']);
  expect(rows[2].sub).toBe('Online orders only');   // Jumbo signed out: descriptor.onlineOnly
});
test('a fourth store adapter shows as a row with no screen edit', () => {
  jest.isolateModules(() => {
    jest.doMock('@/integrations/receipts/registry', () => {
      const real = jest.requireActual('@/integrations/receipts/registry');
      const extra = { id: 'teststore', name: 'Test Store', kind: 'store', auth: 'credentials', merchantAliases: [] };
      return { ...real, descriptors: () => [...real.descriptors().slice(0, 4), extra, ...real.descriptors().slice(4)], descriptorOf: (id: string) => (id === 'teststore' ? extra : real.descriptorOf(id)) };
    });
    const { realReceiptSourcesModel: model } = require('@/hooks/useSettingsDemo');
    expect(model(snapshotWith({}), 'en', NOW).map((r: { name: string }) => r.name)).toContain('Test Store');
  });
});
test('the demo rows stay the prototype rows', () => {
  expect(receiptSourcesModel('en').map((r) => r.name)).toEqual(/* the current demo names, copied from the existing demo test */);
});
```
(`snapshotWith` builds a snapshot the way the file's existing tests do.) In the Receipts screen test, assert that
pressing "Sign in" on the Jumbo row calls `login` with an `askCredentials` context and on Lidl with `openWebView`
(as today), now driven by `descriptor.auth`.

- [ ] **Step 2: Run them to see them fail**

Run: `npx jest src/hooks src/screens/settings -t "descriptor|fourth store|prototype rows|askCredentials"` — Expected: FAIL.

- [ ] **Step 3: Implement**
- `useSettingsData.ts`: `storeState(db, id: string, cycle)`; build
  `receiptSources: { ...Object.fromEntries(await Promise.all(descriptors().filter((d) => d.kind === 'store').map(async (d) => [d.id, await storeState(db, d.id, cycle)]))), mail: await mailState(db, cycle) }`.
- `useSettingsDemo.ts` `realReceiptSourcesModel`: replace the three `store(...)` calls with
  `...descriptors().filter((d) => d.kind === 'store').map((d) => store(d.id, d.name))`; inside `store`, the signed-out
  sub is `t(descriptorOf(source)?.onlineOnly ? 'online-orders-only' : 'not-signed-in', lang)`; `source` typed `string`.
  Line 118's hub badge: count signed-in stores over `descriptors()` (pass the counts to `receiptSourcesState` in the
  same order it takes them today).
- `Receipts.tsx`: `login(id: string)`, `logout(id: string)`; the context passes `askCredentials` only when
  `descriptorOf(id)?.auth === 'credentials'`, else `openWebView`; `actionFor` reads `descriptorOf(row.source)?.kind === 'store'`
  instead of the id comparison; demo routing `/settings/receipts/login/${row.source}`.
- Remove the three files from `ALLOWLIST`.

- [ ] **Step 4: Run the tests and drift**

Run: `npx jest src/hooks src/screens src/integrations/receipts && node tools/design-sync/check-drift.mjs` — Expected: PASS; `no drift`.

- [ ] **Step 5: Commit**
```bash
git add src/hooks src/screens/settings src/integrations/receipts/__tests__/boundary.test.ts
git commit -m "Receipt adapters: Settings → Receipts rows and logins from the registry"
```

---

### Task 4: The login screen reads the descriptor

**Files:**
- Modify: `prototype/parts/4-insights-settings.html` (Screen/WebViewLogin line), `prototype/parts/10-extra-i18n.html` (RULES / AR_RULES pair), regenerate
- Modify: `src/screens/settings/WebViewLogin.tsx`, `src/i18n/compose.ts` (composed helper if the generator does not produce one)
- Delete: `src/integrations/receipts/storeBrands.ts`
- Modify: `src/integrations/receipts/__tests__/boundary.test.ts` (remove two lines)
- Test: `src/screens/settings/__tests__/WebViewLogin.test.tsx`

**Interfaces:**
- Consumes: Task 1 `descriptorOf()` (`name`, `brand`, `loginUrl`).

- [ ] **Step 1: Prototype** — the WebViewLogin header line becomes "Sign in at Jumbo; you'll return here automatically."
built from a composed rule: English `'Sign in at {store}; you\'ll return here automatically.'`, Dutch
`'Log in bij {store}; je komt hier vanzelf terug.'`, Arabic `'سجّل الدخول في {store}؛ ستعود إلى هنا تلقائيًا.'` with the
store name wrapped in `⁨…⁩` in Arabic. Rebuild and regenerate.

- [ ] **Step 2: Write the failing tests** (WebViewLogin.test.tsx):
```ts
test('the placeholder names the store it is for, with its brand colours', async () => {
  const { getByText } = await render(<WebViewLogin source="ah" />);
  expect(getByText("Sign in at Albert Heijn; you'll return here automatically.")).toBeTruthy();
});
test('Arabic keeps the store name in its own direction', async () => {
  useSession.setState({ lang: 'ar' });
  const { getByText } = await render(<WebViewLogin source="jumbo" />);
  expect(getByText(/⁨Jumbo⁩/)).toBeTruthy();
});
```
- [ ] **Step 3: Run them to see them fail** — `npx jest src/screens/settings/__tests__/WebViewLogin.test.tsx -t "names the store|own direction"` → FAIL.
- [ ] **Step 4: Implement** — `const d = descriptorOf(source) ?? descriptorOf('jumbo')!;` replaces `STORE_BRANDS[source] ?? STORE_BRANDS.jumbo`
(`d.name`, `d.brand ?? { color: color.brand, fg: color['on-brand'] }`), `d.loginUrl ?? 'about:blank'` replaces
`STORE_LOGIN_URL[source]`, and the header line uses the composed helper with `d.name` (for a live login `live.title`
as today). Delete `storeBrands.ts`; remove its import. Remove the two files from `ALLOWLIST`.
- [ ] **Step 5: Run the tests and drift** — `npx jest src/screens/settings src/integrations/receipts && node tools/design-sync/check-drift.mjs` → PASS; `no drift`. Re-capture the WebViewLogin screens only (`node tools/design-sync/capture-run.mjs`, keep those PNGs).
- [ ] **Step 6: Commit**
```bash
git add prototype i18n design src tools/design-sync
git commit -m "Receipt adapters: the login screen reads the store's descriptor; storeBrands.ts removed"
```

---

### Task 5: Diagnostics and the receipt repair read the registry

**Files:**
- Modify: `src/hooks/useDiagnostics.ts:30-45`, `src/services/sync/steps/repairStoreReceipts.ts` (`SOURCES`), `src/integrations/receipts/__tests__/boundary.test.ts` (remove two lines)
- Test: `src/hooks/__tests__/useDiagnostics.test.ts`, `src/services/sync/__tests__/repairStoreReceipts.test.ts`

**Interfaces:**
- Consumes: Task 1 `descriptorOf()`, `descriptors()`.
- Produces: `SourceDescriptor.repairReceipts?: boolean` (Lidl: true) — the repair's source list.

- [ ] **Step 1: Write the failing tests**
```ts
test('a sync job is labelled by its source descriptor; bank, import and mail as before', () => {
  expect(jobLabel('lidl', 'en')).toBe('Lidl Plus');
  expect(jobLabel('bank:NL91ABNA0417164300', 'en')).toBe('Bank');
  expect(jobLabel('mail', 'en')).toBe('E-mail');
  expect(jobLabel('teststore', 'en')).toBe('teststore');
});
```
(export `jobLabel` for the test if private.) In `repairStoreReceipts.test.ts` add: a descriptor without
`repairReceipts` is not repaired (stub the registry with `jest.doMock` as Task 3 does).
- [ ] **Step 2: Run them to see them fail** — `npx jest src/hooks src/services/sync -t "labelled|not repaired"` → FAIL.
- [ ] **Step 3: Implement** — `jobLabel`: after the `bank` / `camt` / `mail` cases, `default: return descriptorOf(job.split(':')[0])?.name ?? job;`
and delete the three store cases. `providers/lidl/index.ts` descriptor gains `repairReceipts: true`; `SourceDescriptor`
gains `repairReceipts?: boolean`; `repairStoreReceipts.ts` iterates `descriptors().filter((d) => d.repairReceipts).map((d) => d.id)`
instead of `SOURCES`. Remove the two files from `ALLOWLIST`.
- [ ] **Step 4: Run the tests** — `npx jest src/hooks src/services/sync src/integrations/receipts` → PASS.
- [ ] **Step 5: Commit**
```bash
git add src/hooks src/services/sync src/integrations/receipts
git commit -m "Receipt adapters: diagnostics labels and the receipt repair read the registry"
```

---

### Task 6: The allowlist is empty; one adapter plus config proves it; full verification

**Files:**
- Modify: `src/integrations/receipts/__tests__/boundary.test.ts`, each adapter's `index.ts` (drop the old `lidlSource` / `ahSource` / … aliases once no caller uses them), `docs/STATUS.md`
- Create: `src/integrations/receipts/__tests__/newStore.test.ts`

- [ ] **Step 1: Write the failing tests**

`boundary.test.ts`: add
```ts
test('every file is converted: the allowlist is empty', () => { expect(ALLOWLIST).toEqual([]); });
```
`newStore.test.ts`:
```ts
// The §6 promise: a store is one adapter plus one config entry. A fake adapter registered only here syncs and shows.
test('a fourth store syncs and appears in Settings → Receipts with no other edit', async () => {
  const fake = {
    source: { id: 'teststore', displayName: 'Test Store', auth: 'credentials', merchantAliases: [], login: jest.fn(), logout: jest.fn(),
      health: async () => ({ loggedIn: true, lastSyncAt: null, lastError: null, consecutiveFailures: 0 }),
      listReceipts: async () => [{ externalId: 'x1', purchasedAt: '2026-10-01', totalCents: 250 }],
      getReceipt: async () => ({ merchant: 'Test Store', store: null, purchased_at: '2026-10-01', currency: 'EUR', total_cents: 250, confidence: 1, items: [{ name: 'Brood', qty: 1, unit: null, unit_price_cents: null, line_total_cents: 250, discount_cents: 0 }] }) },
    descriptor: { id: 'teststore', name: 'Test Store', kind: 'store', auth: 'credentials', merchantAliases: [] },
  };
  jest.doMock('../providers/lidl', () => fake); // the registry's adapter list, one slot swapped for the fake
  jest.doMock('../../../../config/receipts.json', () => ({ sources: [{ id: 'photo' }, { id: 'teststore' }, { id: 'ah' }, { id: 'jumbo' }, { id: 'mail' }] }));
  await jest.isolateModulesAsync(async () => {
    const { syncReceipts } = require('@/services/sync/syncReceipts');
    const { makeTestDb } = require('@/data/__tests__/testDb');
    const { db } = makeTestDb();
    const out = await syncReceipts(db, { force: true, now: new Date('2026-10-03T10:00:00Z') });
    expect(out.teststore).toEqual({ inserted: 1, skipped: 0 });
    const { realReceiptSourcesModel } = require('@/hooks/useSettingsDemo');
    // …build a snapshot as Task 3's tests do, with receiptSources.teststore set …
  });
});
```
Complete the Settings half with Task 3's `snapshotWith` helper and assert a row named "Test Store".

- [ ] **Step 2: Run them to see them fail** — `npx jest src/integrations/receipts -t "allowlist is empty|fourth store"`
→ the allowlist test fails if any line remains; the new-store test fails on whatever still names a store.
- [ ] **Step 3: Implement** — empty `ALLOWLIST` (the remaining file is `repairStoreReceipts.ts` if Task 5 left it, and
any file the test lists); fix what the new-store test exposes at its cause; drop the old `*Source` aliases
(`grep -rn "lidlSource\|ahSource\|jumboSource\|photoSource\|mailSource" src app`).
- [ ] **Step 4: Full verification**

Run: `npx jest > "$TEMP/full.txt" 2>&1; grep -E "^Tests:|^FAIL" "$TEMP/full.txt"` → all pass except `oauth.test.ts`.
Run: `npx jest src/hooks/__tests__/hooks.perf.test.ts -i` → PASS. `node tools/design-sync/check-drift.mjs` → `no drift`.
Visual gate (`npm run visual:static` + playwright) → no new failure outside the WebViewLogin screens.

- [ ] **Step 5: Status and commit**

`docs/STATUS.md`: mark the receipt-source step of "Adapter conversions" done (one line: providers/, registry, config,
boundary test) and leave the remaining conversions listed.
```bash
git add src docs/STATUS.md
git commit -m "Receipt adapters: every receipt source behind the registry; a new store is one adapter plus config"
```
