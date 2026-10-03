# Performance B Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Bring the last screens and paths over budget inside AGENTS.md §7: the Winkels store hooks, post-processing per row, the cold-start path, the bundled fonts and zod locales, and the backup encryption that freezes the JS thread.

**Architecture:** Each task fixes one measured cause and pins it with a test that failed first: perf-suite budgets for the store hooks and post-processing (the perf seed: 20 048 transactions, 1 505 receipts), module-load tests for the start path, a bundle check script for fonts and zod, and format tests for the backup. Behaviour stays the same except the backup file format (KMP2, chunked; KMP1 still restores).

**Tech Stack:** Expo SDK 57 / React Native, Metro, drizzle-orm + SQLite (better-sqlite3 in Jest), Jest perf suite, @noble/hashes + @noble/ciphers, expo-font.

**Spec:** `AGENTS.md` §7 (performance budgets, owner rule 28 Sep 2026) and `docs/STATUS.md` → "Not started (decided order)" item 1, Performance B. Measurements behind each task are from 3 Oct 2026 on the perf seed (see each task).

## Global Constraints

- Budgets (AGENTS §7): cold start < 2 s, nothing heavy before first paint; a view's data < 50 ms on the perf seed; screen query ≤ 10 ms and ≤ 15 statements; Insights ≤ 25 ms; stores ≤ 50 ms; post-processing ≤ 50 ms; background work never blocks input.
- `src/hooks/__tests__/hooks.perf.test.ts` and `src/screens/__tests__/lists.perf.test.tsx` stay green with plain `npx jest`; `KOMPAS_PERF_SCALE=2` only on a slow machine.
- No statement scans `transactions`, `receipts`, `receipt_items` or `alerts` without an index (the plan guard).
- Migrations come from `npm run db:generate` after a `src/data/schema.ts` change; after editing a migration run `npx jest --clearCache`.
- `theme/`, `i18n/`, `design/` are generated; no UI text changes in this plan.
- The visual gate (`npm run visual:static`, then `KOMPAS_APP_URL=http://localhost:8090 npx playwright test -c tools/design-sync/playwright.config.ts`) must not lose a passing test.
- Phone-only product: Android is the target; web is the demo/visual surface; iOS is Phase 10.

## Review Focus

1. Inline requires reorder module side effects (a polyfill or a registration that ran on import now runs late) → the app must still start and render every screen on web and on the Android emulator.
2. A backup made before this change (KMP1) must still restore; a KMP2 file cut at a chunk boundary or with chunks swapped must fail as a wrong passphrase / tampered file, never restore partial data.
3. Batched post-processing: rows of one merchant key with different counterparty names keep each their own display name; refiled rows still add no store spelling; rows an announced purchase named are left alone.
4. The store list and a store's detail return the same rows and totals after the index migration and the memoisation (existing stores tests, plus an equality check on the perf seed).
5. Embedded fonts on Android: Fraunces titles and Noto Arabic text render with the real faces in English and Arabic (no fallback font), and web still loads its fonts.

---

### Task 1: Winkels store hooks inside the 50 ms budget

Measured: `useStores` 78 ms (15 statements), `useStoreDetail` 72 ms (24 statements). Causes: `storeKeyForName` is called per receipt on every pass (1 505 receipts × several passes; one pass alone is 11.9 ms), and the unlinked-rows aggregate scans the table through `transactions_merchant_key_idx` with a row lookup per row (24 ms; 10 ms with a covering index). The stores cases are exempt in the perf suite (`REPORTED_ONLY`, `if (c.stores) return;`).

**Files:**
- Modify: `src/services/stores/purchases.ts` (buildLedgers: memoise the name → store key)
- Modify: `src/data/schema.ts` (transactions covering index for the store totals; receipts index on transaction_id)
- Create: `src/data/migrations/0023_*.sql` (generated) and its snapshot/journal entries
- Modify: `src/hooks/__tests__/hooks.perf.test.ts` (hold the stores cases to their budget and the plan guard)

**Interfaces:**
- Consumes: none.
- Produces: indexes `transactions_store_totals_idx`, `receipts_transaction_idx`; `BUDGET.storesStmts = 30`.

- [ ] **Step 1: Hold the stores cases to the budget (the failing test)**

In `src/hooks/__tests__/hooks.perf.test.ts`: delete `const REPORTED_ONLY = new Set(['useStores', 'useStoreDetail']);` and its use in the plan-guard test (`if (REPORTED_ONLY.has(owner)) continue;` and the comment above it). Add `storesStmts: 30` to `BUDGET`. In the screen-query test replace `if (c.stores) return;` and the two expects after it with:

```ts
    expect(total.stmts).toBeLessThanOrEqual(c.stores ? BUDGET.storesStmts : BUDGET.screenStmts);
    expect(total.median).toBeLessThanOrEqual(budgetMs * SCALE);
```

- [ ] **Step 2: Run it to see it fail**

Run: `npx jest src/hooks/__tests__/hooks.perf.test.ts -t "useStores|useStoreDetail|query plans" -i`
Expected: FAIL — `useStores` ~78 ms > 50 and the plan guard lists `SCAN receipts` / `SCAN t USING INDEX transactions_merchant_key_idx` rows for the stores owners.

- [ ] **Step 3: Memoise the store key per merchant name in buildLedgers**

In `src/services/stores/purchases.ts`, inside `buildLedgers`, replace the three store-key helpers with:

```ts
  // One normalisation per distinct merchant name (1 505 receipts carry a few dozen names; normaliseName costs ~8 µs).
  const byName = new Map<string, string>();
  const nameStore = (name: string) => { let k = byName.get(name); if (k === undefined) byName.set(name, (k = resolve(storeKeyForName(name)))); return k; };
  const rcStore = (r: Rc) => nameStore(r.merchant);
  const puStore = (p: Pu) => resolve(p.key);
  const lpStore = (l: Lp) => nameStore(l.merchant);
```

- [ ] **Step 4: Add the two indexes to the schema and generate the migration**

In `src/data/schema.ts`, in the `transactions` table's index list add:

```ts
  // Winkels (Performance B): the store list's per-key totals read only this index (covering), not the rows.
  index('transactions_store_totals_idx').on(t.merchantKey, t.bookingDate, t.amountCents, t.source, t.receiptId, t.displayName, t.categoryId),
```

and in the `receipts` table's index list:

```ts
  // The rows a receipt points at (stores: linked vs unlinked bank rows).
  index('receipts_transaction_idx').on(t.transactionId),
```

Run: `npm run db:generate` then `npx jest --clearCache`
Expected: a new `src/data/migrations/0023_<name>.sql` with exactly two `CREATE INDEX` statements, `migrations.js` and `meta/_journal.json` updated. If drizzle-kit also emits statements for 0022's hand-written changes, keep only the two `CREATE INDEX` lines and ledger a ruling.

- [ ] **Step 5: Run the perf cases and the stores tests**

Run: `npx jest src/hooks/__tests__/hooks.perf.test.ts -i` and `npx jest src/services/stores src/screens/__tests__/Stores* src/screens/__tests__/StoreDetail*`
Expected: all pass; `KOMPAS_PERF_REPORT=1` shows `useStores` and `useStoreDetail` ≤ 50 ms and ≤ 30 statements; the plan guard passes with no allowlist entry.

- [ ] **Step 6: Commit**

```bash
git add src/services/stores/purchases.ts src/data/schema.ts src/data/migrations src/hooks/__tests__/hooks.perf.test.ts
git commit -m "Performance B: Winkels store hooks inside the 50 ms budget (memoised store keys, covering index)"
```

### Task 2: Post-processing writes per merchant, not per row

Measured: 20 new rows → 83 statements (31 ms). Each row writes its key and name, its store spelling, its fixed category and its rule (4 statements); a 478-row statement import pays ~1 900 statements.

**Files:**
- Modify: `src/data/repos/stores.ts` (add `recordVariants`; `recordVariant` calls it)
- Modify: `src/services/sync/postProcess.ts` (steps 1 and 2 batched)
- Test: `src/services/sync/__tests__/postProcess.test.ts`, `src/hooks/__tests__/hooks.perf.test.ts`

**Interfaces:**
- Consumes: none.
- Produces: `export interface VariantSeen { aliasKey: string; rawName: string; source: VariantSource; firstSeen: string; lastSeen: string; count: number }` and `export async function recordVariants(db: Db, seen: VariantSeen[]): Promise<void>` in `src/data/repos/stores.ts`.

- [ ] **Step 1: Write the failing tests**

Add to `src/hooks/__tests__/hooks.perf.test.ts`, next to `post-processing after a sync that brought 20 rows`, a case over 200 rows of the seed's newest days with the statement budget (reuse that test's way of picking ids and `timeFn`; the ids are the 200 newest transaction ids, their `merchant_key` reset to `''` first so they are open):

```ts
  test('post-processing 200 new rows writes per merchant, not per row', async () => {
    const ids = (seed.raw.prepare('select id from transactions order by id desc limit 200').all() as { id: number }[]).map((r) => r.id);
    seed.raw.prepare(`update transactions set merchant_key = '', category_id = null, category_source = null where id in (${ids.join(',')})`).run();
    const t = await timeFn('sync.postProcess200', () => postProcessNew(seed.db, ids), 1);
    record('sync: post-processing 200 new rows (no LLM)', '-', t, BUDGET.postProcessMs);
    expect(t.stmts).toBeLessThanOrEqual(120);
    expect(t.median).toBeLessThanOrEqual(BUDGET.postProcessMs * SCALE);
  });
```

Add to `src/services/sync/__tests__/postProcess.test.ts` (use the file's existing db/account helpers to insert rows):

```ts
// Performance B: the writes go per merchant; what each row ends up with is the same.
test('two card rows of one shop: one spelling seen twice with both dates, each row its own display name', async () => {
  // rows: 'BEA, Google Pay LIDL VEGHEL,PAS123 NR:1 01.09.26/10:00' on 2026-09-01 and the same shop on 2026-09-05,
  // plus a transfer from 'J. de Vries' and one from 'Jan de Vries' with the same counterparty IBAN.
  // after postProcessNew: store_variants has ('name:LIDL VEGHEL', 'LIDL VEGHEL', 'bank') with seen_count 2,
  // first_seen '2026-09-01', last_seen '2026-09-05'; the two transfers share their iban: key and keep
  // display names 'J. de Vries' and 'Jan de Vries'.
});
```

Write the body with the file's insert helper; assert exactly the values in the comment.

- [ ] **Step 2: Run them to see them fail**

Run: `npx jest src/services/sync/__tests__/postProcess.test.ts src/hooks/__tests__/hooks.perf.test.ts -t "per merchant|two card rows" -i`
Expected: the perf case FAILs on statements (~800 > 120); the unit test passes or fails only on wiring (it pins behaviour that must not change).

- [ ] **Step 3: Add recordVariants**

In `src/data/repos/stores.ts`:

```ts
export interface VariantSeen { aliasKey: string; rawName: string; source: VariantSource; firstSeen: string; lastSeen: string; count: number }
/** Many spellings in one go (post-processing): grouped first, so each (key, name, source) is one row of the insert. */
export async function recordVariants(db: Db, seen: VariantSeen[]): Promise<void> {
  const groups = new Map<string, VariantSeen>();
  for (const v of seen) {
    const rawName = v.rawName.replace(/\s+/g, ' ').trim();
    if (!rawName || !v.aliasKey) continue;
    const k = `${v.aliasKey}\u0000${rawName}\u0000${v.source}`;
    const g = groups.get(k);
    if (!g) groups.set(k, { ...v, rawName });
    else { g.count += v.count; if (v.firstSeen < g.firstSeen) g.firstSeen = v.firstSeen; if (v.lastSeen > g.lastSeen) g.lastSeen = v.lastSeen; }
  }
  const rows = [...groups.values()];
  // 6 columns a row: 100 rows stay far below SQLite's variable limit.
  for (let i = 0; i < rows.length; i += 100) {
    await db
      .insert(storeVariants)
      .values(rows.slice(i, i + 100).map((v) => ({ aliasKey: v.aliasKey, rawName: v.rawName, source: v.source, firstSeen: v.firstSeen, lastSeen: v.lastSeen, seenCount: v.count })))
      .onConflictDoUpdate({
        target: [storeVariants.aliasKey, storeVariants.rawName, storeVariants.source],
        set: {
          seenCount: sql`${storeVariants.seenCount} + excluded.seen_count`,
          firstSeen: sql`min(${storeVariants.firstSeen}, excluded.first_seen)`,
          lastSeen: sql`max(${storeVariants.lastSeen}, excluded.last_seen)`,
        },
      });
  }
}
export async function recordVariant(db: Db, aliasKey: string, rawName: string, source: VariantSource, seenAt: string): Promise<void> {
  await recordVariants(db, [{ aliasKey, rawName, source, firstSeen: seenAt, lastSeen: seenAt, count: 1 }]);
}
```

- [ ] **Step 4: Batch steps 1 and 2 of postProcessNew**

In `src/services/sync/postProcess.ts` replace the loop of step (1) and the loop of step (2) with:

```ts
  const CHUNK = 500;
  const parts = (ids: number[]) => Array.from({ length: Math.ceil(ids.length / CHUNK) }, (_, i) => ids.slice(i * CHUNK, i * CHUNK + CHUNK));
  const ident = new Map<string, { key: string; name: string; ids: number[] }>();
  const spellings: VariantSeen[] = [];
  const fixedIds = new Map<number, number[]>();
  const open: { id: number; key: string }[] = [];
  for (const r of rows) {
    const input = { counterpartyIban: r.counterpartyIban, counterpartyName: r.counterpartyName, descriptionRaw: r.descriptionRaw, ownIbans };
    if (named.has(r.id)) { open.push({ id: r.id, key: r.merchantKey }); continue; }
    const key = merchantKey(input);
    const name = displayNameFrom(input);
    const g = `${key}\u0000${name}`;
    (ident.get(g) ?? ident.set(g, { key, name, ids: [] }).get(g)!).ids.push(r.id);
    // Winkels: the bank's own spelling of the store (stays on the phone; see recordVariants).
    if (key !== 'transfer:own' && key !== 'atm' && !refiled.has(r.id)) spellings.push({ aliasKey: key, rawName: bankSpelling(key, input), source: 'bank', firstSeen: r.bookingDate, lastSeen: r.bookingDate, count: 1 });
    const fixed = key === 'transfer:own' ? catId.get('overboeking') : key === 'atm' ? catId.get('contant') : undefined;
    if (fixed != null) { (fixedIds.get(fixed) ?? fixedIds.set(fixed, []).get(fixed)!).push(r.id); out.ruled++; }
    else open.push({ id: r.id, key });
  }
  for (const g of ident.values()) for (const p of parts(g.ids)) await db.update(transactions).set({ merchantKey: g.key, displayName: g.name }).where(inArray(transactions.id, p));
  await recordVariants(db, spellings);
  for (const [categoryId, ids] of fixedIds) for (const p of parts(ids)) await db.update(transactions).set({ categoryId, categorySource: 'rule', promptVersion: null }).where(inArray(transactions.id, p));

  // (2) merchant rules (seed, earlier LLM answers, the owner's own edits): one write per merchant.
  const rules = await getRules(db, [...new Set(open.map((o) => o.key))]);
  const left: string[] = [];
  const byKey = new Map<string, number[]>();
  for (const o of open) {
    if (!rules.has(o.key)) { left.push(o.key); continue; }
    (byKey.get(o.key) ?? byKey.set(o.key, []).get(o.key)!).push(o.id);
    out.ruled++;
  }
  for (const [key, ids] of byKey) {
    const rule = rules.get(key)!;
    for (const p of parts(ids)) await db.update(transactions).set({ categoryId: rule.categoryId, categorySource: 'rule', promptVersion: null, displayName: rule.displayName, subcategoryId: rule.subcategoryId }).where(inArray(transactions.id, p));
  }
```

Imports: `recordVariants, type VariantSeen` from `@/data/repos/stores` (replacing `recordVariant`); drop `setCategory` and `eq` if no longer used.

- [ ] **Step 5: Run the post-processing, sync, stores and perf tests**

Run: `npx jest src/services/sync src/data/repos src/services/stores src/hooks/__tests__/hooks.perf.test.ts -i`
Expected: PASS; the 200-row case ≤ 120 statements and ≤ 50 ms; the 20-row case's statement count drops from 83.

- [ ] **Step 6: Commit**

```bash
git add src/data/repos/stores.ts src/services/sync/postProcess.ts src/services/sync/__tests__/postProcess.test.ts src/hooks/__tests__/hooks.perf.test.ts
git commit -m "Performance B: post-processing writes per merchant, not per row"
```

### Task 3: Nothing heavy before first paint

The first module `app/_layout.tsx` imports is `src/services/background/task.ts`, which imports `runAppSync` and with it the whole sync graph (bank, mail, receipts, AI layers, zod). `src/components/sheets/index.ts` imports all 31 sheets. Expo's Metro default is `inlineRequires: false`, so every import is evaluated at start.

**Files:**
- Modify: `src/services/background/task.ts` (the sync is required on first use)
- Modify: `src/components/sheets/index.ts`, `src/components/OverlayHost.tsx` (sheets resolved on open)
- Modify: `metro.config.js` (inlineRequires on)
- Test: `src/services/background/__tests__/task.test.ts`, `src/components/sheets/__tests__/registry.test.ts`

**Interfaces:**
- Consumes: none.
- Produces: `SHEETS: Record<SheetId, (() => ComponentType<any>) | null>` (a getter per sheet).

- [ ] **Step 1: Write the failing tests**

`src/services/background/__tests__/task.test.ts` (append):

```ts
// Performance B: the task module is the first import of the app; the sync graph loads only when a run starts.
test('importing the task module does not load the sync', () => {
  jest.isolateModules(() => {
    let loaded = false;
    jest.doMock('@/services/sync/appSync', () => { loaded = true; return { runAppSync: jest.fn() }; });
    require('../task');
    expect(loaded).toBe(false);
  });
});
```

`src/components/sheets/__tests__/registry.test.ts`:

```ts
// Performance B: a sheet's code loads when it opens, not when the overlay host mounts.
test('the registry loads a sheet only when asked', () => {
  jest.isolateModules(() => {
    let loaded = false;
    jest.doMock('../Check', () => { loaded = true; return { Check: () => null }; });
    const { SHEETS } = require('../index');
    expect(loaded).toBe(false);
    expect(typeof SHEETS.check!()).toBe('function');
    expect(loaded).toBe(true);
  });
});
```

- [ ] **Step 2: Run them to see them fail**

Run: `npx jest src/services/background/__tests__/task.test.ts src/components/sheets/__tests__/registry.test.ts`
Expected: FAIL — `loaded` is `true` after the plain import in both.

- [ ] **Step 3: Load the sync on first use**

In `src/services/background/task.ts` remove `import { runAppSync } from '@/services/sync/appSync';` and set the default dependency to:

```ts
  // Required on first use: this module is the app's first import, and the sync graph is most of the bundle.
  sync: (t) => (require('@/services/sync/appSync') as typeof import('@/services/sync/appSync')).runAppSync(t),
```

- [ ] **Step 4: Resolve sheets on open**

In `src/components/sheets/index.ts` replace the 31 static imports and the `SHEETS` record with getters, keeping every comment and every key:

```ts
import type { ComponentType } from 'react';
import type { SheetId } from '@/state/overlay';

// Each sheet's code is required when it first opens (Performance B: nothing heavy before first paint).
export const SHEETS: Record<SheetId, (() => ComponentType<any>) | null> = {
  'explain': () => require('./HeroExplain').HeroExplain,
  'check': () => require('./Check').Check,
  // … one line per existing key, same component as today
};
```

In `src/components/OverlayHost.tsx`: `const SheetContent = sheet ? SHEETS[sheet.id]?.() ?? null : null;`

- [ ] **Step 5: Turn on inline requires**

In `metro.config.js`, before `module.exports`:

```js
// Performance B: modules are evaluated where they are first used, not all at start (Expo's default is off).
const baseTransformOptions = config.transformer.getTransformOptions;
config.transformer.getTransformOptions = async (...args) => {
  const options = await baseTransformOptions(...args);
  return { ...options, transform: { ...options.transform, inlineRequires: true } };
};
```

- [ ] **Step 6: Run the tests, then the visual gate on a fresh export**

Run: `npx jest src/services/background src/components src/screens` — Expected: PASS.
Run: `npm run visual:static` (background), then `KOMPAS_APP_URL=http://localhost:8090 npx playwright test -c tools/design-sync/playwright.config.ts` — Expected: the same passing set as before this task (record the pass count before Step 3 and compare); no test that passed before fails.

- [ ] **Step 7: Commit**

```bash
git add src/services/background/task.ts src/services/background/__tests__/task.test.ts src/components/sheets/index.ts src/components/sheets/__tests__/registry.test.ts src/components/OverlayHost.tsx metro.config.js
git commit -m "Performance B: nothing heavy before first paint (lazy sync, lazy sheets, inline requires)"
```

### Task 4: Fonts embedded, unused font files and zod locales out of the bundle

`@expo-google-fonts/*/index.js` requires every weight: 38 font files (9.4 MB) are bundled for the 16 the app uses. On native the 16 load at runtime and nothing renders until they do. zod's main entry re-exports all 257 locale files (`export * as locales`), and Metro does not tree-shake.

**Files:**
- Modify: `src/components/AppProviders.tsx` (deep imports, `useFonts` from expo-font, `fontsToLoad`)
- Create: `src/lib/fonts.ts` (the 16 faces and `fontsToLoad(os)`)
- Modify: `app.json` (expo-font plugin embeds the 16 files)
- Create: `src/lib/zodLocales.js` (only `en`); Modify: `metro.config.js` (resolve zod's locales index to it)
- Create: `tools/bundle-check.mjs`
- Test: `src/lib/__tests__/fonts.test.ts`

**Interfaces:**
- Consumes: Task 3's `metro.config.js` (append to it).
- Produces: `export const FONTS: Record<string, number>` and `export function fontsToLoad(os: string): Record<string, number>` in `src/lib/fonts.ts`.

- [ ] **Step 1: Write the failing test and the bundle check**

`src/lib/__tests__/fonts.test.ts`:

```ts
import { FONTS, fontsToLoad } from '../fonts';

// Performance B: Android has the 16 faces embedded (app.json expo-font plugin); web and iOS load them at runtime.
test('the 16 faces the theme names; none loaded at runtime on Android', () => {
  expect(Object.keys(FONTS)).toHaveLength(16);
  for (const f of ['Manrope', 'Fraunces', 'NotoSansArabic', 'NotoNaskhArabic']) for (const w of ['400Regular', '500Medium', '600SemiBold', '700Bold']) expect(FONTS[`${f}_${w}`]).toBeDefined();
  expect(fontsToLoad('android')).toEqual({});
  expect(fontsToLoad('web')).toBe(FONTS);
  expect(fontsToLoad('ios')).toBe(FONTS);
});
```

`tools/bundle-check.mjs` (exports the Android bundle and checks what is in it):

```js
// Performance B: the Android bundle carries exactly the 16 font files the theme uses and no zod locale but English.
// Usage: node tools/bundle-check.mjs   (~2 min; writes to a temp dir)
import { execSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
const out = fs.mkdtempSync(path.join(os.tmpdir(), 'kompas-bundle-'));
execSync(`npx expo export -p android --no-bytecode --dump-assetmap --output-dir "${out}"`, { stdio: 'inherit' });
const assetmap = JSON.parse(fs.readFileSync(path.join(out, 'assetmap.json'), 'utf8'));
const fonts = Object.values(assetmap).filter((a) => a.type === 'ttf').map((a) => a.name).sort();
const jsDir = path.join(out, '_expo', 'static', 'js', 'android');
const bundle = fs.readdirSync(jsDir).filter((f) => f.endsWith('.js')).map((f) => fs.readFileSync(path.join(jsDir, f), 'utf8')).join('\n');
const otherLocale = bundle.includes('Ungültige Eingabe'); // zod's German locale
const mb = (Buffer.byteLength(bundle) / 1e6).toFixed(2);
console.log(`fonts: ${fonts.length} (${fonts.join(', ')})\nzod non-English locales: ${otherLocale ? 'present' : 'absent'}\nJS bundle: ${mb} MB`);
if (fonts.length !== 16 || otherLocale) process.exit(1);
```

- [ ] **Step 2: Run them to see them fail**

Run: `npx jest src/lib/__tests__/fonts.test.ts` — Expected: FAIL (module `../fonts` not found).
Run: `node tools/bundle-check.mjs` — Expected: exit 1 with `fonts: 38` and `zod non-English locales: present`. Note the JS bundle size for the ledger. If the assetmap's field names differ (`type`/`name`), adjust the two property reads to the real ones and ledger it.

- [ ] **Step 3: The font module**

`src/lib/fonts.ts`:

```ts
import { Platform } from 'react-native';
import { Manrope_400Regular } from '@expo-google-fonts/manrope/400Regular';
import { Manrope_500Medium } from '@expo-google-fonts/manrope/500Medium';
import { Manrope_600SemiBold } from '@expo-google-fonts/manrope/600SemiBold';
import { Manrope_700Bold } from '@expo-google-fonts/manrope/700Bold';
import { Fraunces_400Regular } from '@expo-google-fonts/fraunces/400Regular';
import { Fraunces_500Medium } from '@expo-google-fonts/fraunces/500Medium';
import { Fraunces_600SemiBold } from '@expo-google-fonts/fraunces/600SemiBold';
import { Fraunces_700Bold } from '@expo-google-fonts/fraunces/700Bold';
import { NotoSansArabic_400Regular } from '@expo-google-fonts/noto-sans-arabic/400Regular';
import { NotoSansArabic_500Medium } from '@expo-google-fonts/noto-sans-arabic/500Medium';
import { NotoSansArabic_600SemiBold } from '@expo-google-fonts/noto-sans-arabic/600SemiBold';
import { NotoSansArabic_700Bold } from '@expo-google-fonts/noto-sans-arabic/700Bold';
import { NotoNaskhArabic_400Regular } from '@expo-google-fonts/noto-naskh-arabic/400Regular';
import { NotoNaskhArabic_500Medium } from '@expo-google-fonts/noto-naskh-arabic/500Medium';
import { NotoNaskhArabic_600SemiBold } from '@expo-google-fonts/noto-naskh-arabic/600SemiBold';
import { NotoNaskhArabic_700Bold } from '@expo-google-fonts/noto-naskh-arabic/700Bold';

// theme/tokens.ts `font` (kompas-ui-spec.md §2.2): Manrope UI, Fraunces display, Noto Sans / Noto Naskh Arabic. Keys are
// the names lib/theme.ts fontFamily() builds; deep imports, so only these 16 files are bundled (each package's index
// requires every weight).
export const FONTS: Record<string, number> = {
  Manrope_400Regular, Manrope_500Medium, Manrope_600SemiBold, Manrope_700Bold,
  Fraunces_400Regular, Fraunces_500Medium, Fraunces_600SemiBold, Fraunces_700Bold,
  NotoSansArabic_400Regular, NotoSansArabic_500Medium, NotoSansArabic_600SemiBold, NotoSansArabic_700Bold,
  NotoNaskhArabic_400Regular, NotoNaskhArabic_500Medium, NotoNaskhArabic_600SemiBold, NotoNaskhArabic_700Bold,
};

/**
 * What to load at runtime. Android embeds the 16 files (app.json, expo-font plugin; the family is the file name, the
 * same name fontFamily() builds), so the first frame waits for nothing. iOS (Phase 10) and web load them.
 */
export function fontsToLoad(os: string = Platform.OS): Record<string, number> {
  return os === 'android' ? {} : FONTS;
}
```

In `src/components/AppProviders.tsx` remove the four `@expo-google-fonts/*` imports, import `useFonts` from `expo-font` and `fontsToLoad` from `@/lib/fonts`, and call `useFonts(fontsToLoad())` (replacing the inline map and its comment).

In `app.json`, replace the bare `"expo-font"` plugin entry with:

```json
      [
        "expo-font",
        {
          "fonts": [
            "node_modules/@expo-google-fonts/manrope/400Regular/Manrope_400Regular.ttf",
            "node_modules/@expo-google-fonts/manrope/500Medium/Manrope_500Medium.ttf",
            "node_modules/@expo-google-fonts/manrope/600SemiBold/Manrope_600SemiBold.ttf",
            "node_modules/@expo-google-fonts/manrope/700Bold/Manrope_700Bold.ttf",
            "node_modules/@expo-google-fonts/fraunces/400Regular/Fraunces_400Regular.ttf",
            "node_modules/@expo-google-fonts/fraunces/500Medium/Fraunces_500Medium.ttf",
            "node_modules/@expo-google-fonts/fraunces/600SemiBold/Fraunces_600SemiBold.ttf",
            "node_modules/@expo-google-fonts/fraunces/700Bold/Fraunces_700Bold.ttf",
            "node_modules/@expo-google-fonts/noto-sans-arabic/400Regular/NotoSansArabic_400Regular.ttf",
            "node_modules/@expo-google-fonts/noto-sans-arabic/500Medium/NotoSansArabic_500Medium.ttf",
            "node_modules/@expo-google-fonts/noto-sans-arabic/600SemiBold/NotoSansArabic_600SemiBold.ttf",
            "node_modules/@expo-google-fonts/noto-sans-arabic/700Bold/NotoSansArabic_700Bold.ttf",
            "node_modules/@expo-google-fonts/noto-naskh-arabic/400Regular/NotoNaskhArabic_400Regular.ttf",
            "node_modules/@expo-google-fonts/noto-naskh-arabic/500Medium/NotoNaskhArabic_500Medium.ttf",
            "node_modules/@expo-google-fonts/noto-naskh-arabic/600SemiBold/NotoNaskhArabic_600SemiBold.ttf",
            "node_modules/@expo-google-fonts/noto-naskh-arabic/700Bold/NotoNaskhArabic_700Bold.ttf"
          ]
        }
      ],
```

- [ ] **Step 4: Only English zod locale**

`src/lib/zodLocales.js`:

```js
// Performance B: zod's classic entry re-exports all 257 locales (`export * as locales`) and Metro does not tree-shake.
// metro.config.js resolves that index here: the app uses zod's default English messages only.
export { default as en } from '../../node_modules/zod/v4/locales/en.js';
```

In `metro.config.js`, before `module.exports`:

```js
const path = require('path');
const zodLocales = path.resolve(__dirname, 'src/lib/zodLocales.js');
const baseResolve = config.resolver.resolveRequest;
config.resolver.resolveRequest = (context, moduleName, platform) => {
  if (moduleName === '../locales/index.js' && /[\\/]zod[\\/]v4[\\/]classic[\\/]/.test(context.originModulePath)) return { type: 'sourceFile', filePath: zodLocales };
  return (baseResolve ?? context.resolveRequest)(context, moduleName, platform);
};
```

- [ ] **Step 5: Run the test, the bundle check and the AI layer tests**

Run: `npx jest src/lib/__tests__/fonts.test.ts src/integrations src/components` — Expected: PASS.
Run: `node tools/bundle-check.mjs` — Expected: exit 0, `fonts: 16`, `zod non-English locales: absent`; record the new JS bundle size beside the old one in the ledger.

- [ ] **Step 6: Native check on the kompas-p8 emulator**

Rebuild the debug app (memory `kompas-emulator-testing`: `npx expo prebuild -p android --no-install`, the NDK linker flags, `./gradlew app:assembleDebug -PreactNativeArchitectures=x86_64`, `adb install -r`). Run Metro on a free port if 8081 is taken (`npx expo start --dev-client --port 8082`, `adb reverse tcp:8082 tcp:8082`, open `kompas://expo-development-client/?url=http%3A%2F%2Flocalhost%3A8082`). Screenshot Today in English and in Arabic.
Expected: the Fraunces title and Noto Arabic text render with their faces (compare with the web references); no font-missing warning in Metro's log.

- [ ] **Step 7: Run the visual gate on a fresh export, then commit**

Run: `npm run visual:static` + the playwright command — Expected: no test that passed before fails.

```bash
git add src/lib/fonts.ts src/lib/__tests__/fonts.test.ts src/lib/zodLocales.js src/components/AppProviders.tsx app.json metro.config.js tools/bundle-check.mjs
git commit -m "Performance B: fonts embedded on Android, unused font files and zod locales out of the bundle"
```

### Task 5: Backup encryption off the JS thread, and the status note

`encrypt`/`decrypt` run scrypt (N=2^15) and AES-GCM over the whole archive (photos included) synchronously: the automatic backup after a sync freezes input. scrypt moves to `scryptAsync` (yields every 10 ms); the archive is sealed in 1 MiB GCM chunks with a yield between chunks (format KMP2). KMP1 files still restore.

**Files:**
- Modify: `src/services/backup/crypto.ts`
- Modify: `src/services/backup/BackupService.ts` (await encrypt/decrypt)
- Test: `src/services/backup/__tests__/crypto.test.ts`
- Modify: `docs/STATUS.md` (Performance B done, numbers)

**Interfaces:**
- Consumes: none.
- Produces: `deriveKey(passphrase, salt): Promise<Uint8Array>`, `encrypt(plain, passphrase): Promise<Uint8Array>` (KMP2), `decrypt(blob, passphrase): Promise<Uint8Array>` (KMP1 and KMP2); `export const CHUNK = 1 << 20`.

- [ ] **Step 1: Write the failing tests**

Replace the synchronous calls in `src/services/backup/__tests__/crypto.test.ts` with awaited ones and add:

```ts
import { gcm } from '@noble/ciphers/aes.js';
import { scrypt } from '@noble/hashes/scrypt.js';
import { CHUNK, decrypt, encrypt, BackupError } from '../crypto';

// A KMP1 file as the previous version wrote it: 'KMP1' | salt | nonce | one GCM over the whole archive.
function kmp1(plain: Uint8Array, pass: string): Uint8Array {
  const salt = new Uint8Array(16).fill(7), nonce = new Uint8Array(12).fill(9);
  const key = scrypt(new TextEncoder().encode(pass.normalize('NFKC')), salt, { N: 2 ** 15, r: 8, p: 1, dkLen: 32 });
  const ct = gcm(key, nonce).encrypt(plain);
  return new Uint8Array([...new TextEncoder().encode('KMP1'), ...salt, ...nonce, ...ct]);
}
const bytes = (n: number) => Uint8Array.from({ length: n }, (_, i) => i % 251);

test('a KMP1 backup from the previous version still restores', async () => {
  const plain = bytes(5000);
  expect(await decrypt(kmp1(plain, 'correct horse'), 'correct horse')).toEqual(plain);
});

test('KMP2: an archive over several chunks round-trips; empty too', async () => {
  const plain = bytes(2 * CHUNK + 123);
  const blob = await encrypt(plain, 'pw');
  expect(new TextDecoder().decode(blob.slice(0, 4))).toBe('KMP2');
  expect(await decrypt(blob, 'pw')).toEqual(plain);
  expect(await decrypt(await encrypt(new Uint8Array(0), 'pw'), 'pw')).toEqual(new Uint8Array(0));
});

test('KMP2: cut at a chunk boundary, or two chunks swapped, never restores', async () => {
  const blob = await encrypt(bytes(2 * CHUNK + 10), 'pw');
  const H = 32, C = CHUNK + 16;
  await expect(decrypt(blob.slice(0, H + 2 * C), 'pw')).rejects.toBeInstanceOf(BackupError);
  const swapped = blob.slice();
  swapped.set(blob.slice(H + C, H + 2 * C), H);
  swapped.set(blob.slice(H, H + C), H + C);
  await expect(decrypt(swapped, 'pw')).rejects.toBeInstanceOf(BackupError);
  await expect(decrypt(blob, 'wrong')).rejects.toMatchObject({ code: 'wrong-passphrase' });
});
```

- [ ] **Step 2: Run them to see them fail**

Run: `npx jest src/services/backup/__tests__/crypto.test.ts`
Expected: FAIL — `CHUNK` is not exported and the format is still KMP1.

- [ ] **Step 3: Implement KMP2 with yields**

Replace the body of `src/services/backup/crypto.ts` below `BackupError` with:

```ts
const enc = new TextEncoder();
const KMP1 = enc.encode('KMP1');
const KMP2 = enc.encode('KMP2');
const HEADER = 4 + 16 + 12;
const TAG = 16;
/** KMP2 seals the archive in chunks of this many bytes, each its own GCM with a yield between (input never freezes). */
export const CHUNK = 1 << 20;

export const deriveKey = (passphrase: string, salt: Uint8Array): Promise<Uint8Array> =>
  scryptAsync(enc.encode(passphrase.normalize('NFKC')), salt, { N: 2 ** 15, r: 8, p: 1, dkLen: 32, asyncTick: 10 });

const yieldToUi = () => new Promise<void>((resolve) => setTimeout(resolve, 0));
// Chunk i's nonce: the file's nonce with i XOR-ed into its last 4 bytes; its AAD says i and whether it is the last
// chunk, so a cut, reordered or extended file fails its tag.
const chunkNonce = (base: Uint8Array, i: number) => { const n = base.slice(); const v = new DataView(n.buffer); v.setUint32(8, v.getUint32(8) ^ i); return n; };
const chunkAad = (i: number, last: boolean) => { const a = new Uint8Array(5); new DataView(a.buffer).setUint32(0, i); a[4] = last ? 1 : 0; return a; };
const isMagic = (blob: Uint8Array, magic: Uint8Array) => magic.every((b, i) => blob[i] === b);

// kompas-build-spec Phase 1 backup format, v2 (Performance B): 'KMP2' | salt(16) | nonce(12) | chunks, each AES-256-GCM
// ciphertext + tag of up to CHUNK bytes; key from the passphrase with scrypt (N=2^15, r=8, p=1).
export async function encrypt(plain: Uint8Array, passphrase: string): Promise<Uint8Array> {
  const salt = randomBytes(16);
  const nonce = randomBytes(12);
  const key = await deriveKey(passphrase, salt);
  const n = Math.max(1, Math.ceil(plain.length / CHUNK));
  const out = new Uint8Array(HEADER + plain.length + n * TAG);
  out.set(KMP2, 0);
  out.set(salt, 4);
  out.set(nonce, 20);
  let at = HEADER;
  for (let i = 0; i < n; i++) {
    const ct = gcm(key, chunkNonce(nonce, i), chunkAad(i, i === n - 1)).encrypt(plain.subarray(i * CHUNK, (i + 1) * CHUNK));
    out.set(ct, at);
    at += ct.length;
    if (i < n - 1) await yieldToUi();
  }
  return out;
}

// A wrong passphrase and a tampered file both fail a GCM tag ('wrong-passphrase'); a blob without a header is 'corrupt'.
export async function decrypt(blob: Uint8Array, passphrase: string): Promise<Uint8Array> {
  if (blob.length < HEADER + TAG) throw new BackupError('corrupt');
  const v1 = isMagic(blob, KMP1);
  if (!v1 && !isMagic(blob, KMP2)) throw new BackupError('corrupt');
  const key = await deriveKey(passphrase, blob.slice(4, 20));
  const nonce = blob.slice(20, HEADER);
  try {
    if (v1) return gcm(key, nonce).decrypt(blob.slice(HEADER));
    const parts: Uint8Array[] = [];
    let at = HEADER;
    for (let i = 0; at < blob.length; i++) {
      const take = Math.min(CHUNK + TAG, blob.length - at);
      const last = at + take === blob.length;
      parts.push(gcm(key, chunkNonce(nonce, i), chunkAad(i, last)).decrypt(blob.subarray(at, at + take)));
      at += take;
      if (!last) await yieldToUi();
    }
    const out = new Uint8Array(parts.reduce((s, p) => s + p.length, 0));
    let o = 0;
    for (const p of parts) { out.set(p, o); o += p.length; }
    return out;
  } catch {
    throw new BackupError('wrong-passphrase');
  }
}
```

Imports at the top: `import { scryptAsync } from '@noble/hashes/scrypt.js';` (replacing `scrypt`). Remove the old ponytail comment at the end.

In `src/services/backup/BackupService.ts`: `const blob = await encrypt(…)` and `unpack(await decrypt(…))`.

- [ ] **Step 4: Run the backup tests**

Run: `npx jest src/services/backup src/components/sheets/__tests__/passphrase.test.tsx src/screens/__tests__/Settings.test.tsx`
Expected: PASS (other callers that mock `encrypt`/`decrypt` return promises now; fix those mocks to `async`).

- [ ] **Step 5: Status note, full suite, commit**

In `docs/STATUS.md` move "Performance B" from "Not started" to a done line with the before/after numbers from the ledger (store hooks, post-processing statements, fonts 38 → 16, JS bundle size, backup chunked).

Run: `npx jest` — Expected: all pass except the known local `oauth.test.ts` (config/mail.json); `node tools/design-sync/check-drift.mjs` — Expected: `no drift`.

```bash
git add src/services/backup docs/STATUS.md src/components/sheets/__tests__ src/screens/__tests__
git commit -m "Performance B: backup encryption off the JS thread (scrypt async, chunked GCM KMP2; KMP1 restores)"
```
