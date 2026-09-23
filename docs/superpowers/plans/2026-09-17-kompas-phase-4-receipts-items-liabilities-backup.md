# Kompas Phase 4 — Receipts, Item Taxonomy, Liabilities, Auto-backup Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** A photographed receipt becomes line items linked to a bank transaction and classified into a category → subcategory → product tree; Klarna instalments maintain a liability; an encrypted backup lands in the owner's folder after every sync. The Scan, Receipt, Openstaand and Insights → Groceries/Subcategory/Product screens built in D1–D2 run on real data while the demo visual test stays green.

**Architecture:** Capture and preprocessing live in `src/integrations/receipts/`; the vision and item-classification calls go through the Phase 1 LLM adapter with zod schemas and recorded fixtures; validation, matching and analytics are pure modules (`src/match/`, `src/engine/analytics.ts`) with unit tests; the sync post-processing steps `rematchReceipts()`, `classifyItems()`, `updateLiabilitiesFromInstalments()` and `BackupService.maybeBackup()` are added to `SyncOrchestrator.runSync()`. Screens keep their D1/D2 components and only swap demo-fed hooks for repository-backed ones.

**Tech Stack:** expo-camera, expo-image-picker, expo-image-manipulator, expo-file-system (SAF), react-native-quick-crypto (AES-256-GCM, PBKDF2), drizzle-orm migrations, zod, jest-expo, Playwright visual test.

**Spec:** `docs/superpowers/specs/2026-09-17-kompas-app-design.md` §5–§6 (Stage 4); `kompas-phone-spec.md` §9.1, §9.5, §6 (`receipts`, `receipt_items`, `liabilities`), §13.2, §15.9, §16.1, §17 Phase 4, §18, §19, §24.3; `kompas-build-spec.md` §26.1–§26.3, §27.3–§27.4; `kompas-ui-spec.md` §5.9–§5.12, §5.34–§5.35, §5.40, §5.43–§5.45; prototype `3-scan-plan.html` 1–78, `4b-extra-screens.html` 212–236, `4c-extra-screens.html` 2–60, `5b-extra-sheets.html` 16–41 and 68–93.

## Global Constraints

- Owner decisions (`docs/DECISIONS.md` #3, #5, #6, #8): no credit card; vision runs on DeepSeek's Flash line (verify with the eval fixture, keep `ai.receiptVision` separately routable); auto backup excludes images; liabilities start empty and are entered in Plan → Openstaand.
- Names of repositories, hooks, composers or engine helpers that this plan uses but no earlier plan defines are created in the task that first uses them, with the signature given at the use site, in the module named there; do not invent a different name for the same thing.
- Stage 0, D1–D3 and Phases 1–3 are done. Assumed interfaces (use the real names if the earlier plan chose different ones; do not create parallel ones):
  - Phase 1 exposes `complete<T>(db, task: LlmTask, messages: ChatMessage[], opts: CompleteOptions<T>): Promise<CompleteResult<T>>` and `LlmError` (codes `not-configured | auth | network | invalid-json | schema | rate-limit | no-vision`) from `src/integrations/llm/openaiCompatible.ts`, `getTaskConfig(db, task)` from `src/integrations/llm/settings.ts`, `postProcessNew(db, ids)` from `src/app/sync/postProcess.ts`, and `exportBackup(db, { includeImages })` / `restoreBackup(...)` from `src/app/backup/BackupService.ts`. Phase 3 added `rolloverCyclesIfNeeded(db, now)` in `src/app/sync/`.
  - This plan's Task 1 adds two thin wrappers used throughout: `llmJson<T>(db, task, messages, schema: ZodType<T>, opts?: { retry?: number }): Promise<T>` in `src/integrations/llm/json.ts` (calls `complete` with `{ schema }`, one retry, rethrows `LlmError`) and `providerSupports(db, task): Promise<{ vision: boolean }>` in `src/integrations/llm/providers.ts` (reads the task config's model against the preset's `recommended.vision` patterns or a cached `/models` probe; a missing vision model makes receipt parsing show `t('kies-een-model-dat-afbeeldingen-ondersteunt')`, never a silent failure).
  - `runSync(trigger)` does not exist yet (Phase 5 builds the full `SyncOrchestrator`). This plan's Task 1 creates the minimal `src/app/sync/SyncOrchestrator.ts` with `runSync(trigger: 'open' | 'foreground' | 'manual')` running: Phase 3's `runOnOpen` (cycle rollover, leak alert) → `postProcessNew` for rows imported since the last run → the steps this plan adds (`rematchReceipts`, `classifyItems`, `updateLiabilitiesFromInstalments`, `BackupService.maybeBackup`), each in its own try/catch that logs and records `sync_runs`. Phase 5 extends it in place; it does not replace it.
  - `BackupService.exportNow(passphrase, dirUri, includeImages)` in the text below means Phase 1's `exportBackup(db, { includeImages })` with the passphrase key from SecureStore; use the Phase 1 name in code.
  - `normaliseMerchantKey(descriptionRaw, counterpartyName)` in `src/normalise/merchant.ts` (Phase 1).
  - Engine and hooks from Phase 3: `cycleFor`, `useToday`, `listBudgetsWithSpend`.
- Spend totals always come from `transactions`; receipt items add detail and never double count (phone spec §9.5). Never auto-adjust a parsed price to force a sum (build spec §27.3).
- Data minimisation: the vision call receives the image only; the item call receives item names, store and price; never IBANs or account names.
- Money integer cents; dates `yyyy-MM-dd`; all engine functions take `now`/cycle inputs, no I/O.
- No hex/rgb outside `theme/`; no inline user-facing text; new strings go through the prototype dictionaries first (`AGENTS.md` §3).
- The visual test (`npx playwright test -c tools/design-sync/playwright.config.ts`) must remain green for all 61 screens after every task; demo mode feeds the same repositories and engine.
- Commit after every task with the attribution lines from the session's system reminder.

## File structure created or modified by this phase

```
src/data/schema.ts                              += subcategories, products, productAliases; receiptItems/transactions/merchantRules columns
src/data/migrations/0002_taxonomy.sql           generated + hand-written data migration (item_kind_cache → product_aliases)
src/data/seed/subcategories.ts                  §26.1 list with discretionary flags
src/data/repos/receipts.ts                      += insertReceipt, updateReceipt, listUnlinked, setItems, updateItem
src/data/repos/products.ts                      aliases, products, subcategories
src/data/repos/liabilities.ts                   liabilities, purchases (manual), payments
src/integrations/receipts/capture.ts            camera/gallery → preprocessed JPEG file(s)
src/integrations/receipts/vision.ts             image(s) → ParsedReceipt (zod) via llmJson
src/integrations/receipts/classify.ts           item names → product/subcategory (alias cache + LLM batch)
src/integrations/llm/prompts/receiptVision.ts   §27.3 system prompt (versioned)
src/integrations/llm/prompts/itemProducts.ts    §27.4 system prompt (versioned)
src/match/receiptValidate.ts                    validation ladder (pure)
src/match/receipt.ts                            transaction matcher (pure)
src/normalise/item.ts                           name_norm, quantity/unit extraction, levenshtein
src/engine/analytics.ts                         spendTree, ranked, compare, movers, patterns, discretionarySplit, receiptCoverage
src/app/receipts/ReceiptPipeline.ts             capture → parse → validate → classify → match → persist
src/app/liabilities/instalments.ts              updateLiabilitiesFromInstalments
src/app/backup/BackupService.ts                 += maybeBackup, prune, shouldBackup
src/app/sync/SyncOrchestrator.ts                += rematchReceipts, classifyItems, updateLiabilitiesFromInstalments, maybeBackup
src/hooks/useScan.ts · useReceipt.ts · useSpendTree.ts · useRanked.ts · useProductPatterns.ts · useLiabilities.ts · useBackupStatus.ts
src/components/sheets/ItemEdit.tsx · LinkReceipt.tsx · LiabilityEdit.tsx · PurchaseAdd.tsx   persist instead of toast
tests/fixtures/receipts/<n>/{image.jpg,expected.json,llm-response.json}   10 receipts
tests/fixtures/receipts/match.json              matcher cases
tests/fixtures/llm/items.json                   10 item names → product/subcategory
tools/llm-eval.ts                               += --task receipt, --task items
```

---

### Task 1: Taxonomy migration — subcategories, products, aliases

**Files:**
- Modify: `src/data/schema.ts`
- Create: `src/data/seed/subcategories.ts`, `src/data/migrations/0002_*` (generated), `src/data/__tests__/taxonomy.test.ts`
- Modify: `src/data/demo/fixture.ts` (subcategories, products, aliases and `receiptItems.productId/subcategoryId` so the D2 groceries screens read through the same tables)

**Interfaces:**
- Produces (Drizzle tables, snake_case in SQL):
  ```ts
  subcategories   { id, categoryId, name, discretionary: 0|1, seeded: 0|1 }
  products        { id, subcategoryId, canonicalName (unique), unit: 'kg'|'l'|'pc'|null, createdAt }
  productAliases  { id, productId, nameNorm (unique), store: string|null, source: 'llm'|'manual' }
  receiptItems   += productId, subcategoryId, quantityNorm: real|null, unitNorm: text|null, needsReview: 0|1
  transactions   += subcategoryId
  merchantRules  += subcategoryId
  export const SUBCATEGORIES: { category: string; name: string; discretionary: boolean }[]; // §26.1, category = categories.key
  export function itemKindOf(subcategoryName: string): ItemKind;  // derived; 'staple'|'fresh'|'snack'|'drink'|'alcohol'|'ready_meal'|'household'|'personal_care'|'nonfood'|'other'
  ```
- `item_kind_cache` is dropped; its rows become `product_aliases` rows with `source: 'llm'` pointing at products created from `canonical_name` under the subcategory derived from `item_kind` (`snack` → Snacks & zoet, `drink` → Frisdrank & koffie, `alcohol` → Alcohol, `ready_meal` → Kant-en-klaar, `household` → Huishouden, `personal_care` → Verzorging, `nonfood` → Non-food, `fresh`/`staple`/`other` → Onbekend).

- [ ] **Step 1: Write the failing test**

```ts
import { getTableColumns } from 'drizzle-orm';
import * as schema from '../schema';
import { SUBCATEGORIES, itemKindOf } from '../seed/subcategories';

test('taxonomy tables and columns exist', () => {
  expect(getTableColumns(schema.products).canonicalName.isUnique).toBe(true);
  expect(getTableColumns(schema.productAliases).nameNorm.isUnique).toBe(true);
  expect(getTableColumns(schema.receiptItems).productId).toBeDefined();
  expect(getTableColumns(schema.transactions).subcategoryId).toBeDefined();
  expect((schema as any).itemKindCache).toBeUndefined();
});
test('seed has the §26.1 groceries subcategories with discretionary flags', () => {
  const g = SUBCATEGORIES.filter((s) => s.category === 'boodschappen').map((s) => s.name);
  expect(g).toEqual(expect.arrayContaining(['Fruit', 'Groente', 'Zuivel & eieren', 'Vlees & vis', 'Brood', 'Snacks & zoet', 'Frisdrank & koffie', 'Alcohol', 'Kant-en-klaar', 'Huishouden', 'Verzorging', 'Non-food', 'Statiegeld & korting', 'Onbekend']));
  expect(SUBCATEGORIES.find((s) => s.name === 'Snacks & zoet')!.discretionary).toBe(true);
  expect(SUBCATEGORIES.find((s) => s.name === 'Fruit')!.discretionary).toBe(false);
  expect(SUBCATEGORIES.filter((s) => s.category === 'uiteten').map((s) => s.name)).toEqual(['Restaurant', 'Café', 'Fastfood', 'Bezorging']);
});
test('item kind derives from the subcategory', () => {
  expect(itemKindOf('Snacks & zoet')).toBe('snack'); expect(itemKindOf('Fruit')).toBe('fresh'); expect(itemKindOf('Brood')).toBe('staple');
});
```

- [ ] **Step 2: Run** → `npx jest src/data/__tests__/taxonomy` → FAIL.

- [ ] **Step 3: Implement**

Add to `src/data/schema.ts`:
```ts
export const subcategories = sqliteTable('subcategories', {
  id: integer('id').primaryKey({ autoIncrement: true }),
  categoryId: integer('category_id').notNull().references(() => categories.id),
  name: text('name').notNull(),
  discretionary: integer('discretionary').notNull().default(0),
  seeded: integer('seeded').notNull().default(1),
}, (t) => [uniqueIndex('subcategories_cat_name').on(t.categoryId, t.name)]);

export const products = sqliteTable('products', {
  id: integer('id').primaryKey({ autoIncrement: true }),
  subcategoryId: integer('subcategory_id').notNull().references(() => subcategories.id),
  canonicalName: text('canonical_name').notNull().unique(),
  unit: text('unit', { enum: ['kg', 'l', 'pc'] }),
  createdAt: text('created_at').notNull(),
});

export const productAliases = sqliteTable('product_aliases', {
  id: integer('id').primaryKey({ autoIncrement: true }),
  productId: integer('product_id').notNull().references(() => products.id),
  nameNorm: text('name_norm').notNull().unique(),
  store: text('store'),
  source: text('source', { enum: ['llm', 'manual'] }).notNull(),
});
```
Add the columns to `receiptItems` (`productId`, `subcategoryId`, `quantityNorm: real('quantity_norm')`, `unitNorm: text('unit_norm')`, `needsReview: integer('needs_review').notNull().default(0)`), `transactions.subcategoryId`, `merchantRules.subcategoryId`. Delete `itemKindCache` from the schema.

`src/data/seed/subcategories.ts`:
```ts
export type ItemKind = 'staple' | 'fresh' | 'snack' | 'drink' | 'alcohol' | 'ready_meal' | 'household' | 'personal_care' | 'nonfood' | 'other';
const G = (name: string, kind: ItemKind, discretionary = false) => ({ category: 'boodschappen', name, kind, discretionary });
export const SUBCATEGORIES = [
  G('Fruit', 'fresh'), G('Groente', 'fresh'), G('Zuivel & eieren', 'staple'), G('Vlees & vis', 'fresh'), G('Brood', 'staple'),
  G('Voorraad', 'staple'), G('Diepvries', 'staple'), G('Snacks & zoet', 'snack', true), G('Frisdrank & koffie', 'drink', true),
  G('Alcohol', 'alcohol', true), G('Kant-en-klaar', 'ready_meal', true), G('Huishouden', 'household'), G('Verzorging', 'personal_care'),
  G('Baby & huisdier', 'nonfood'), G('Non-food', 'nonfood'), G('Statiegeld & korting', 'other'), G('Onbekend', 'other'),
  { category: 'uiteten', name: 'Restaurant', kind: 'other' as ItemKind, discretionary: false },
  { category: 'uiteten', name: 'Café', kind: 'other' as ItemKind, discretionary: false },
  { category: 'uiteten', name: 'Fastfood', kind: 'other' as ItemKind, discretionary: true },
  { category: 'uiteten', name: 'Bezorging', kind: 'other' as ItemKind, discretionary: true },
  { category: 'vervoer', name: 'Brandstof', kind: 'other' as ItemKind, discretionary: false },
  { category: 'vervoer', name: 'OV', kind: 'other' as ItemKind, discretionary: false },
  { category: 'vervoer', name: 'Parkeren', kind: 'other' as ItemKind, discretionary: false },
  { category: 'vervoer', name: 'Taxi', kind: 'other' as ItemKind, discretionary: true },
];
export function itemKindOf(name: string): ItemKind { return SUBCATEGORIES.find((s) => s.name === name)?.kind ?? 'other'; }
```
Other categories get one `Algemeen` subcategory lazily when first needed (`getOrCreateSubcategory(db, categoryId, 'Algemeen')` in `repos/products.ts`).

Run `npm run db:generate`. Append to the generated `0002_*.sql` a data migration block:
```sql
INSERT INTO subcategories (category_id, name, discretionary, seeded) SELECT c.id, s.name, s.disc, 1 FROM categories c JOIN (VALUES ('boodschappen','Fruit',0), …) AS s(cat, name, disc) ON s.cat = c.key;
INSERT INTO products (subcategory_id, canonical_name, created_at) SELECT (SELECT id FROM subcategories WHERE name = CASE k.item_kind WHEN 'snack' THEN 'Snacks & zoet' WHEN 'drink' THEN 'Frisdrank & koffie' WHEN 'alcohol' THEN 'Alcohol' WHEN 'ready_meal' THEN 'Kant-en-klaar' WHEN 'household' THEN 'Huishouden' WHEN 'personal_care' THEN 'Verzorging' WHEN 'nonfood' THEN 'Non-food' ELSE 'Onbekend' END LIMIT 1), COALESCE(k.canonical_name, k.name_norm), k.updated_at FROM item_kind_cache k WHERE NOT EXISTS (SELECT 1 FROM products p WHERE p.canonical_name = COALESCE(k.canonical_name, k.name_norm));
INSERT INTO product_aliases (product_id, name_norm, source) SELECT p.id, k.name_norm, 'llm' FROM item_kind_cache k JOIN products p ON p.canonical_name = COALESCE(k.canonical_name, k.name_norm);
DROP TABLE item_kind_cache;
```
(Generate the `VALUES` list from `SUBCATEGORIES` with a tiny node one-liner and paste; the seed file stays the source of truth for tests.) `migrations.js` is regenerated by drizzle-kit; keep both.

- [ ] **Step 4: Demo fixture** — add `subcategories` (the seeded list with fixed ids), `products` (banaan, ei, halfvolle melk, paprika chips, cola, kipfilet, volkoren brood, kaas, wasmiddel, pizza, …) and `productAliases` for every `receiptItems.name` in the fixture, and set `productId`/`subcategoryId` on those items so the Groceries tree of `4c-extra-screens.html` (Fruit € 41,80, Banaan € 14,20, 6×) is reproducible from tables. The D2 screens currently reading demo-only view models switch to the analytics hooks in Task 8.

- [ ] **Step 5: Run tests, demo seed on web, commit**

`npx jest src/data` → pass; `http://localhost:8081/insights/groceries?demo=1` still renders.
```powershell
git add src/data
git commit -m "Phase 4: taxonomy migration (subcategories, products, aliases)"
```

---


- [ ] **Step 7: Wrappers and the minimal orchestrator this phase relies on** (see Global Constraints)

`src/integrations/llm/json.ts`:
```ts
import type { ZodType } from 'zod';
import { complete, LlmError } from './openaiCompatible';
import type { ChatMessage, LlmTask } from './openaiCompatible';
import type { Db } from '@/data/db';
export async function llmJson<T>(db: Db, task: LlmTask, messages: ChatMessage[], schema: ZodType<T>, opts: { retry?: number } = {}): Promise<T> {
  const r = await complete<T>(db, task, messages, { schema, retry: opts.retry ?? 1 });
  return r.value;
}
export { LlmError };
```
`src/integrations/llm/providers.ts`: `providerSupports(db, task)` returns `{ vision: true }` when the configured model for `task` matches one of the preset's `recommended.vision` patterns or the settings key `ai.<task>.visionOk` is `true` (set by the AiTest sheet after a successful image probe); otherwise `{ vision: false }`. Test: a DeepSeek text model → `false`; a model containing `flash` → `true`.
`src/app/sync/SyncOrchestrator.ts` minimal version:
```ts
export async function runSync(trigger: 'open' | 'foreground' | 'manual'): Promise<void> {
  if (running) return; running = true;
  const db = getDb(); const now = getClock()();
  const steps: [string, () => Promise<unknown>][] = [
    ['onOpen', () => runOnOpen(db, now)],   // Phase 3: rollover + leak alert
    ['postProcess', async () => postProcessNew(db, await newTransactionIdsSinceLastRun(db))],
    ['rematchReceipts', () => rematchReceipts(db)],
    ['classifyItems', () => classifyItems(db)],
    ['liabilities', () => updateLiabilitiesFromInstalments(db)],
    ['backup', () => maybeBackup(db, now)],
  ];
  for (const [name, fn] of steps) { try { await fn(); } catch (e) { log.error(`sync:${name}`, String(e)); } }
  await recordSyncRun(db, { source: 'camt', startedAt: now.toISOString(), finishedAt: new Date().toISOString(), ok: true, newCount: 0, dupCount: 0 });
  queryClient.invalidateQueries(); running = false;
}
```
Steps that do not exist yet in this task are imported from the modules later tasks create; add each import when its task lands (the orchestrator compiles at the end of Task 6). Test: `SyncOrchestrator.test.ts` makes one step throw and asserts the following steps still run and `log.lines()` contains `sync:<name>`.

### Task 2: Capture and preprocessing

**Files:**
- Create: `src/integrations/receipts/capture.ts`, `src/integrations/receipts/__tests__/capture.test.ts`
- Modify: `app.json` (camera and media-library permission strings via the `expo-camera` / `expo-image-picker` plugins), `src/screens/ScanCamera.tsx`

**Interfaces:**
- Produces:
  ```ts
  export interface CapturedImage { uri: string; width: number; height: number }  // file:// under documentDirectory/receipts/yyyy/<uuid>[-2].jpg
  export function receiptPath(now: Date, uuid: string, part?: number): string;    // documentDirectory + 'receipts/2026/<uuid>.jpg' | '<uuid>-2.jpg'
  export function targetLongestEdge(estimatedLines: number | null): 1600 | 2000;  // 2000 when > 30 lines
  export async function preprocess(srcUri: string, opts: { longestEdge: 1600 | 2000; now: Date; uuid: string; part?: number }): Promise<CapturedImage>; // expo-image-manipulator: resize to longest edge, JPEG q85, save to receiptPath
  export async function takePhoto(cam: CameraView): Promise<string>;              // native only; returns a temp uri
  export async function pickFromGallery(): Promise<string | null>;                 // expo-image-picker
  ```
- EXIF auto-rotate is done by `expo-image-manipulator` on load. Deskew/greyscale/contrast (build spec §27.3) are not available without a native OpenCV module: skip them and record the ceiling with a `// ponytail:` comment; the eval fixture (Task 11) shows whether they are needed.

- [ ] **Step 1: Write the failing test**

```ts
import { receiptPath, targetLongestEdge } from '../capture';
test('receipt path is per year and uuid', () => {
  expect(receiptPath(new Date('2026-09-13T12:00:00+02:00'), 'abc')).toMatch(/receipts\/2026\/abc\.jpg$/);
  expect(receiptPath(new Date('2026-09-13T12:00:00+02:00'), 'abc', 2)).toMatch(/receipts\/2026\/abc-2\.jpg$/);
});
test('long receipts get 2000 px', () => { expect(targetLongestEdge(12)).toBe(1600); expect(targetLongestEdge(31)).toBe(2000); expect(targetLongestEdge(null)).toBe(1600); });
```

- [ ] **Step 2: Run** → FAIL. **Step 3: Implement** with `expo-image-manipulator` (`manipulateAsync(uri, [{ resize: width >= height ? { width: edge } : { height: edge } }], { compress: 0.85, format: SaveFormat.JPEG })`, then `FileSystem.moveAsync` into `receiptPath`, creating the year directory with `makeDirectoryAsync({ intermediates: true })`). Wire `ScanCamera`: shutter → `takePhoto` → `preprocess` → push `/scan?state=processing&uri=<encoded>`; the "Nog een foto (lange bon)" pill keeps the first uri in `useScan` (Task 6) and captures `part: 2`. Gallery button → `pickFromGallery`. On web the camera view stays the solid placeholder (D1) and the gallery button uses the picker's web file input.

- [ ] **Step 4: Run tests, commit**

```powershell
git add src/integrations/receipts app.json src/screens/ScanCamera.tsx
git commit -m "Phase 4: receipt capture and preprocessing"
```

---

### Task 3: Vision parse and the validation ladder

**Files:**
- Create: `src/integrations/llm/prompts/receiptVision.ts`, `src/integrations/receipts/vision.ts`, `src/match/receiptValidate.ts`, `src/match/__tests__/receiptValidate.test.ts`, `src/integrations/receipts/__tests__/vision.test.ts`, `tests/fixtures/receipts/README.md`, `tests/fixtures/receipts/01-lidl/{image.jpg,expected.json,llm-response.json}` … `10-other/`

**Interfaces:**
- Produces:
  ```ts
  export const ReceiptSchema: z.ZodType<ParsedReceipt>;
  export interface ParsedReceipt { merchant: string; store: string | null; purchased_at: string | null; currency: string; total_cents: number;
    items: { name: string; qty: number; unit?: 'kg' | 'l' | 'pc' | null; unit_price_cents: number | null; line_total_cents: number; discount_cents: number }[]; confidence: number }
  export const RECEIPT_VISION_PROMPT: { version: 'v1'; system: string };          // §27.3 verbatim
  export async function parseReceiptImages(images: { uri: string }[], opts: { retryHint?: string }): Promise<ParsedReceipt>; // data URLs, one call; throws LlmUnavailable / LlmInvalidJson
  export type Validation = { status: 'parsed' } | { status: 'needs_review'; reason: 'sum_mismatch' | 'one_line_off' | 'date_invalid' | 'no_items'; lineIndex?: number; diffCents: number } | { status: 'retry'; hint: string };
  export function validateReceipt(r: ParsedReceipt, now: Date, attempt: 1 | 2): Validation; // ladder a–d of §27.3; date must be within [now − 400 days, now + 1 day]
  export function itemSum(items: ParsedReceipt['items']): number;                     // Σ line_total_cents (negative lines included)
  ```
- Fixtures: 10 anonymised real receipts (Lidl ×3, AH ×3, Jumbo ×2, other ×2; ask the owner for photos; strip any loyalty-card numbers by cropping). `expected.json` holds `{ total_cents, item_count, purchased_at, merchant }`; `llm-response.json` is the recorded provider answer used by the unit test (no network in tests).

- [ ] **Step 1: Write the failing tests**

```ts
import { validateReceipt, itemSum } from '../receiptValidate';
const now = new Date('2026-09-13T12:00:00+02:00');
const base = { merchant: 'Lidl', store: 'Veghel', purchased_at: '2026-09-12', currency: 'EUR', total_cents: 3418, confidence: 0.9, items: [
  { name: 'Halfvolle melk 2L', qty: 1, unit_price_cents: 229, line_total_cents: 229, discount_cents: 0 },
  { name: 'Chips paprika', qty: 1, unit_price_cents: 149, line_total_cents: 149, discount_cents: 0 },
  { name: 'Kipfilet 600g', qty: 1, unit_price_cents: 699, line_total_cents: 699, discount_cents: 0 },
  { name: 'Wasmiddel', qty: 1, unit_price_cents: 799, line_total_cents: 799, discount_cents: 0 },
  { name: 'Kaas jong belegen', qty: 1, unit_price_cents: 527, line_total_cents: 527, discount_cents: 0 },
  { name: 'Pizza salami', qty: 1, unit_price_cents: 349, line_total_cents: 349, discount_cents: 0 },
  { name: 'Brood volkoren', qty: 1, unit_price_cents: 219, line_total_cents: 219, discount_cents: 0 },
  { name: 'Cola zero 1,5L', qty: 1, unit_price_cents: 189, line_total_cents: 189, discount_cents: 0 },
  { name: 'Bananen 1kg', qty: 1, unit_price_cents: 179, line_total_cents: 179, discount_cents: 0 },
  { name: 'Chocolade reep', qty: 1, unit_price_cents: 129, line_total_cents: 129, discount_cents: 0 },
  { name: 'Bonus korting', qty: 1, unit_price_cents: null, line_total_cents: -50, discount_cents: 50 },
] };
test('sum within 5 cents → parsed', () => { expect(itemSum(base.items)).toBe(3418); expect(validateReceipt(base, now, 1)).toEqual({ status: 'parsed' }); });
test('off by exactly one line → that line needs review', () => {
  const r = { ...base, total_cents: 3418 - 699 };
  expect(validateReceipt(r, now, 1)).toEqual({ status: 'needs_review', reason: 'one_line_off', lineIndex: 2, diffCents: 699 });
});
test('other mismatch → retry once with a hint, then needs_review', () => {
  const r = { ...base, total_cents: 3000 };
  expect(validateReceipt(r, now, 1)).toEqual({ status: 'retry', hint: 'The items you returned sum to 34,18 but the total is 30,00; re-read the receipt and fix' });
  expect(validateReceipt(r, now, 2)).toEqual({ status: 'needs_review', reason: 'sum_mismatch', diffCents: 418 });
});
test('future or ancient dates need review', () => {
  expect(validateReceipt({ ...base, purchased_at: '2027-01-01' }, now, 1).status).toBe('needs_review');
  expect(validateReceipt({ ...base, purchased_at: null }, now, 1)).toEqual({ status: 'parsed' }); // null date is allowed; matcher uses today
});
```

`vision.test.ts` mocks `llmJson` to return `tests/fixtures/receipts/01-lidl/llm-response.json` and asserts `parseReceiptImages` returns a schema-valid `ParsedReceipt` whose `total_cents` equals `expected.json`.

- [ ] **Step 2: Run** → FAIL. **Step 3: Implement**

`receiptValidate.ts`:
```ts
export function itemSum(items: ParsedReceipt['items']): number { return items.reduce((a, i) => a + i.line_total_cents, 0); }
const fmt = (c: number) => `${Math.floor(Math.abs(c) / 100)},${String(Math.abs(c) % 100).padStart(2, '0')}`;
export function validateReceipt(r: ParsedReceipt, now: Date, attempt: 1 | 2): Validation {
  if (!r.items.length) return { status: 'needs_review', reason: 'no_items', diffCents: r.total_cents };
  if (r.purchased_at) {
    const d = new Date(r.purchased_at + 'T12:00:00');
    const age = (now.getTime() - d.getTime()) / 86_400_000;
    if (Number.isNaN(age) || age > 400 || age < -1) return { status: 'needs_review', reason: 'date_invalid', diffCents: 0 };
  }
  const diff = itemSum(r.items) - r.total_cents;
  if (Math.abs(diff) <= 5) return { status: 'parsed' };
  const idx = r.items.findIndex((i) => Math.abs(i.line_total_cents - diff) <= 5);
  if (idx >= 0) return { status: 'needs_review', reason: 'one_line_off', lineIndex: idx, diffCents: Math.abs(diff) };
  if (attempt === 1) return { status: 'retry', hint: `The items you returned sum to ${fmt(itemSum(r.items))} but the total is ${fmt(r.total_cents)}; re-read the receipt and fix` };
  return { status: 'needs_review', reason: 'sum_mismatch', diffCents: Math.abs(diff) };
}
```
`vision.ts`: read each image as base64 (`FileSystem.readAsStringAsync(uri, { encoding: 'base64' })`), build `image_url` parts `data:image/jpeg;base64,…`, user text "Transcribe this receipt." (+ for two images: "These are two overlapping photos of one long receipt; merge and dedupe the overlap."; + `retryHint` when given), call `llmJson(db, 'receiptVision', …, ReceiptSchema)`. `ReceiptSchema` with zod: `total_cents: z.number().int()`, `items: z.array(...).max(200)`, `confidence: z.number().min(0).max(1)`, `purchased_at: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).nullable()` and a `.transform` that converts `dd-mm-yyyy`/`dd/mm/yy` if the model returns those.

- [ ] **Step 4: Run tests, commit**

```powershell
git add src/integrations src/match tests/fixtures/receipts
git commit -m "Phase 4: receipt vision parse and validation ladder"
```

---

### Task 4: Transaction matcher and rematch step

**Files:**
- Create: `src/match/receipt.ts`, `src/match/__tests__/receipt.test.ts`, `tests/fixtures/receipts/match.json`
- Modify: `src/data/repos/receipts.ts` (`listUnlinked`, `linkReceipt`), `src/data/repos/transactions.ts` (`listDebitsAround(db, date, days)`), `src/app/sync/SyncOrchestrator.ts` (`rematchReceipts` step)

**Interfaces:**
- Produces:
  ```ts
  export interface MatchCandidate { id: number; bookingDate: string; amountCents: number; merchantKey: string; displayName: string | null; receiptId: number | null }
  export interface MatchResult { transactionId: number | null; confidence: 0 | 0.6 | 1.0; alternatives: number[] }
  export function matchReceipt(r: { merchant: string; purchasedAt: string | null; totalCents: number }, candidates: MatchCandidate[], now: Date): MatchResult;
  // rules (§9.1): candidates are debits within ±3 days of purchasedAt (today when null) with |amount| == total ± 1 cent, not already linked;
  // merchant match = normaliseMerchantKey(receipt merchant) equals candidate.merchantKey, or one contains the other, or Levenshtein ≤ 2;
  // one merchant-matched candidate → 1.0; several → nearest date 0.6 (ties: latest); none merchant-matched but exactly one amount+date match → 0.6; else null.
  export async function rematchReceipts(db: Db, now: Date): Promise<{ linked: number }>;   // receipts with transaction_id NULL and status != 'needs_review'? — no: all unlinked
  ```

- [ ] **Step 1: Write the failing tests** from `tests/fixtures/receipts/match.json` (cases: exact one → 1.0; two Lidl debits same amount 2 days apart → nearest 0.6; amount off by 2 cents → null; merchant `ALBERT HEIJN 1633` vs receipt `Albert Heijn` → 1.0 via merchant key; already-linked candidate excluded; null date uses now):

```ts
import cases from '../../../tests/fixtures/receipts/match.json';
import { matchReceipt } from '../receipt';
for (const c of cases) test(c.name, () => { expect(matchReceipt(c.receipt, c.candidates, new Date(c.now))).toEqual(c.expected); });
```

- [ ] **Step 2: Run** → FAIL. **Step 3: Implement** with `normaliseMerchantKey` from Phase 1 and `levenshtein` from `src/normalise/item.ts` (Task 5; implement the 15-line DP there first if Task 5 has not run). `rematchReceipts`: for each unlinked receipt → `listDebitsAround` → `matchReceipt` → `linkReceipt(db, receiptId, txId, confidence)` when not null; set `transactions.receipt_id` too (one statement in a transaction). Add the step to `runSync` after `matchCommitmentsAndIncome`.

- [ ] **Step 4: Run tests, commit**

```powershell
git add src/match src/data/repos src/app/sync tests/fixtures/receipts/match.json
git commit -m "Phase 4: receipt-to-transaction matcher and rematch step"
```

---

### Task 5: Item normalisation and classification pipeline

**Files:**
- Create: `src/normalise/item.ts`, `src/normalise/__tests__/item.test.ts`, `src/integrations/llm/prompts/itemProducts.ts`, `src/integrations/receipts/classify.ts`, `src/integrations/receipts/__tests__/classify.test.ts`, `src/data/repos/products.ts`, `tests/fixtures/llm/items.json`

**Interfaces:**
- Produces:
  ```ts
  // normalise/item.ts (pure)
  export function nameNorm(raw: string): string;   // lowercase, NFKD strip accents, expand HV/VV/MV/BIO/VRS abbreviations, drop sizes/units ("600g", "1,5l", "6st", "1kg"), collapse spaces
  export function extractQuantity(raw: string): { quantity: number; unit: 'kg' | 'l' | 'pc' } | null; // "Bananen 1kg" → {1,'kg'}; "Cola zero 1,5L" → {1.5,'l'}; "Eieren 6st" → {6,'pc'}; "0,842 kg x 2,49" → {0.842,'kg'}
  export function levenshtein(a: string, b: string): number;
  // integrations/receipts/classify.ts
  export interface ClassifiedItem { nameNorm: string; productId: number; subcategoryId: number; confidence: number; source: 'alias' | 'llm' }
  export async function classifyItems(db: Db, items: { receiptItemId: number; name: string; store: string | null; priceCents: number }[]): Promise<{ classified: number; needsReview: number; llmCalls: number }>;
  // 1. nameNorm; 2. alias hit → write product/subcategory; 3. misses batched ≤100 → llmJson(db, 'itemKinds', …, ItemMapSchema) with SUBCATEGORIES + known product names per subcategory;
  // 4. validate subcategory ∈ list; product reused when nameNorm-equal or Levenshtein ≤ 2 to a known canonical; store alias 'llm'; confidence < 0.7 → receipt_items.needs_review = 1;
  // 5. LlmUnavailable → leave items unclassified (subcategory Onbekend), return; retried next sync by classifyPending().
  export async function classifyPending(db: Db): Promise<void>;       // items with product_id NULL and receipt status != 'needs_review'
  export async function correctItem(db: Db, receiptItemId: number, productCanonical: string, subcategoryId: number): Promise<{ reapplied: number }>; // manual alias + reapply to same name_norm (§26.2 step 5)
  export const ITEM_PRODUCTS_PROMPT: { version: 'v1'; system: string }; // §27.4 verbatim
  // repos/products.ts
  export function findAlias(db, nameNorm): Promise<{ productId; subcategoryId } | null>;
  export function listProducts(db, subcategoryId?): Promise<{ id; canonicalName; subcategoryId; unit }[]>;
  export function upsertProduct(db, canonicalName, subcategoryId, unit): Promise<number>;
  export function upsertAlias(db, nameNorm, productId, store, source): Promise<void>;
  export function subcategoryByName(db, categoryKey, name): Promise<number | null>;
  ```

- [ ] **Step 1: Write the failing tests**

```ts
import { nameNorm, extractQuantity, levenshtein } from '../item';
test('name normalisation', () => {
  expect(nameNorm('BIO HV MELK 1L')).toBe('biologisch halfvolle melk');
  expect(nameNorm('Kipfilet 600g')).toBe('kipfilet');
  expect(nameNorm('Bananen  1kg')).toBe('bananen');
});
test('quantity extraction', () => {
  expect(extractQuantity('Bananen 1kg')).toEqual({ quantity: 1, unit: 'kg' });
  expect(extractQuantity('Cola zero 1,5L')).toEqual({ quantity: 1.5, unit: 'l' });
  expect(extractQuantity('Eieren 6st')).toEqual({ quantity: 6, unit: 'pc' });
  expect(extractQuantity('0,842 kg x 2,49')).toEqual({ quantity: 0.842, unit: 'kg' });
  expect(extractQuantity('Chips paprika')).toBeNull();
});
test('levenshtein', () => { expect(levenshtein('banaan', 'bananen')).toBe(2); expect(levenshtein('ei', 'ei')).toBe(0); });
```

`classify.test.ts` (mocks `llmJson` with `tests/fixtures/llm/items.json` and an in-memory `Db` created by `openDb('kompas-demo.db')` seeded with the fixture — on Node use `better-sqlite3` through `drizzle-orm/better-sqlite3` behind the same `schema`; use Phase 1's `makeTestDb()` from `src/data/__tests__/testDb.ts` (better-sqlite3 behind the same schema); every later phase reuses it):
```ts
test('alias hit needs no LLM; misses are batched once; near-duplicate product merges', async () => {
  const db = await makeTestDb();
  const r = await classifyItems(db, [
    { receiptItemId: 1, name: 'Bananen 1kg', store: 'Lidl', priceCents: 179 },   // alias exists in fixture → banaan
    { receiptItemId: 2, name: 'Bio bananen', store: 'AH', priceCents: 249 },      // LLM says "bananen" → merges into banaan (Levenshtein 2)
    { receiptItemId: 3, name: 'Doritos nacho', store: 'AH', priceCents: 219 },    // LLM → paprika chips? no: new product "tortilla chips", Snacks & zoet, 0.85
    { receiptItemId: 4, name: '<onleesbaar>', store: 'AH', priceCents: 100 },     // LLM → Onbekend 0.4 → needs_review
  ]);
  expect(r).toEqual({ classified: 4, needsReview: 1, llmCalls: 1 });
  expect((await findAlias(db, nameNorm('Bio bananen')))!.productId).toBe((await findAlias(db, 'bananen'))!.productId);
});
```

- [ ] **Step 2: Run** → FAIL. **Step 3: Implement** as specified; the LLM user message is JSON `{ store, items: [{ name, price_cents }], SUBCATEGORIES: [...names for this category], KNOWN_PRODUCTS: { subcategory: [canonical…] } }`; response schema `z.array(z.object({ name_norm, product_canonical: z.string().nullable(), subcategory, unit: z.enum(['kg','l','pc']).nullable().optional(), quantity: z.number().nullable().optional(), confidence: z.number() }))`. Merchant-rule subcategories for no-receipt categories (§26.2 step 6): extend the Phase 1 seed rules with `subcategoryId` for Thuisbezorgd/Uber Eats → Bezorging, NS → OV, Shell/TinQ → Brandstof, Q-Park → Parkeren; `normaliseAndCategorise` (Phase 1) copies `merchant_rules.subcategory_id` to `transactions.subcategory_id` when set — one-line change there.

- [ ] **Step 4: Run tests, commit**

```powershell
git add src/normalise src/integrations src/data tests/fixtures/llm tests/helpers package.json package-lock.json
git commit -m "Phase 4: item normalisation and product/subcategory classification"
```

---

### Task 6: The scan pipeline and the review/edit/link screens on real data

**Files:**
- Create: `src/app/receipts/ReceiptPipeline.ts`, `src/hooks/useScan.ts`, `src/app/receipts/__tests__/pipeline.test.ts`
- Modify: `src/screens/ScanProcessing.tsx`, `src/screens/ReceiptReview.tsx`, `src/screens/ReceiptDetail.tsx`, `src/components/sheets/ItemEdit.tsx`, `src/components/sheets/LinkReceipt.tsx`, `src/data/repos/receipts.ts`, `src/state/session.ts` (nothing new; the `processing`/`failed` demo states keep working)

**Interfaces:**
- Produces:
  ```ts
  export type ScanStep = 'reading' | 'classifying' | 'linking';
  export type ScanState = { phase: 'idle' } | { phase: 'captured'; images: CapturedImage[] } | { phase: 'processing'; step: ScanStep; images: CapturedImage[] } | { phase: 'review'; receiptId: number } | { phase: 'failed'; step: ScanStep; reason: string; images: CapturedImage[] };
  export const useScan: UseBoundStore<StoreApi<ScanState & { start(images: CapturedImage[]): Promise<void>; addImage(i: CapturedImage): void; reset(): void }>>;
  export async function runReceiptPipeline(db: Db, images: CapturedImage[], now: Date, onStep: (s: ScanStep) => void): Promise<{ receiptId: number; status: 'parsed' | 'needs_review'; transactionId: number | null }>;
  // reading: parseReceiptImages (retry once on Validation 'retry'); insertReceipt(source 'photo', image_path = first uri, raw_json, status) + setItems
  // classifying: classifyItems (LlmUnavailable → skip silently; items stay Onbekend)
  // linking: matchReceipt over listDebitsAround → linkReceipt
  // throws PipelineError { step, cause } → useScan goes to 'failed'; the receipt row is still saved when parsing succeeded (Handmatig invoeren opens it)
  ```
- `ReceiptReview` reads `useReceipt(id)` (repo-backed; D1 read the fixture through the same repo), edits go through `updateItem`/`updateReceipt`; `Bevestigen` sets `status = 'confirmed'`, navigates to `/` and toasts `receiptSavedLinked(merchant, totalCents)` or `t('bon-opgeslagen')` when unlinked. `ItemEdit` persists name/price and calls `correctItem` for product/subcategory (chips list from `subcategories` of the receipt's category); shows the composer `alsoAppliedToEarlier(n)` from the `reapplied` count preview (`countSameNameNorm`). `LinkReceipt` lists `listUnlinked(db, aroundDate, 3)` and links on tap; `Scan bon` opens the camera. `ReceiptDetail` delete → `deleteReceipt` (removes items, clears `transactions.receipt_id`, deletes the image file).

- [ ] **Step 1: Write the failing pipeline test** (mocks `parseReceiptImages`, `llmJson`; uses `makeTestDb()`):

```ts
test('happy path: parsed, 11 items classified, linked to the Lidl debit with confidence 1', async () => {
  const db = await makeTestDb(); const steps: string[] = [];
  const r = await runReceiptPipeline(db, [{ uri: 'file:///x.jpg', width: 1200, height: 1600 }], new Date('2026-09-13T12:00:00+02:00'), (s) => steps.push(s));
  expect(steps).toEqual(['reading', 'classifying', 'linking']);
  expect(r.status).toBe('parsed'); expect(r.transactionId).toBe(2);
});
test('vision unavailable → PipelineError at reading, nothing inserted', async () => { /* mock throws LlmUnavailable */ });
test('classifier unavailable → receipt saved, items unclassified, still linked', async () => { /* mock classify throws LlmUnavailable */ });
```

- [ ] **Step 2: Run** → FAIL. **Step 3: Implement** the pipeline and the store; `ScanProcessing` renders `Steps` from `useScan().step` (demo `?state=processing` keeps rendering the static first step; `?state=failed` the static failed frame). On `review` → `router.replace('/scan/review/<receiptId>')`; `[id].tsx` accepts numeric ids and the demo hash.

- [ ] **Step 4: Run tests, visual test for `scan-*`, `receipt-detail`, `tx-detail*`; commit**

```powershell
git add src/app/receipts src/hooks src/screens src/components/sheets src/data/repos
git commit -m "Phase 4: scan pipeline, receipt review, item edit and link sheets on real data"
```

---

### Task 7: Analytics engine (pure)

**Files:**
- Create: `src/engine/analytics.ts`, `src/engine/__tests__/analytics.test.ts`, `tests/fixtures/analytics/six-cycles.json`

**Interfaces:**
- Produces (all inputs are plain arrays the repos return; no I/O):
  ```ts
  export interface ItemLine { cycleIdx: number; date: string; store: string | null; categoryKey: string; subcategoryId: number; subcategoryName: string; discretionary: boolean; productId: number | null; productName: string | null; lineTotalCents: number; quantityNorm: number | null; unitNorm: 'kg' | 'l' | 'pc' | null; receiptId: number; transactionId: number | null }
  export interface TxLine { cycleIdx: number; date: string; categoryKey: string; subcategoryId: number | null; amountCents: number; receiptId: number | null }
  export interface AnalyticsInput { cycles: { idx: number; start: string; end: string }[]; current: number; items: ItemLine[]; transactions: TxLine[] }
  export interface TreeNode { key: string; label: string; totalCents: number; shareOfParent: number; count: number; discretionary?: boolean; children?: TreeNode[]; noReceipt?: boolean }
  export function spendTree(i: AnalyticsInput, cycleIdx?: number): TreeNode[];        // category → subcategory → product, plus 'no_receipt' node per category = category tx total − Σ tx totals that have a receipt
  export interface Ranked { key: string; label: string; totalCents: number; count: number; avgUnitPriceCents: number | null; unit: string | null; prevTotalCents: number; median6Cents: number; deltaPrevCents: number; deltaMedianPct: number | null; trend: 'rising' | 'stable' | 'falling'; firstSeen: string; lastSeen: string; sparkline: number[]; discretionary?: boolean }
  export function ranked(i: AnalyticsInput, level: 'category' | 'subcategory' | 'product', parentKey: string | null, cycleIdx: number, limit?: number): Ranked[];
  export function compare(i: AnalyticsInput, a: number, b: number, level, parentKey): { key; label; aCents; bCents; deltaCents }[];
  export function movers(i: AnalyticsInput, cycleIdx: number): { up: Ranked[]; down: Ranked[] };  // top 10 each, subcategory + product levels
  export function patterns(i: AnalyticsInput, level: 'product' | 'subcategory', key: string, cycleIdx: number): { buysPerCycle: number; typicalWeekday: number | null; perBuy: { quantity: number | null; unit: string | null; cents: number }; unitPriceNowCents: number | null; unitPrice6AgoCents: number | null; priceDriftPct: number | null; storeSplit: { store: string; totalCents: number; unitPriceCents: number | null }[]; sameMonthLastYearCents: number | null };
  export function discretionarySplit(i: AnalyticsInput, cycleIdx: number): Record<'boodschappen' | 'uiteten', { discretionaryCents: number; stapleCents: number }>;
  export function receiptCoverage(i: AnalyticsInput, cycleIdx: number, categoryKey: string): { coveredCents: number; totalCents: number; share: number };
  export function trendOf(series: number[]): 'rising' | 'stable' | 'falling';           // least-squares slope over the last 6 values; ±10 % of the mean per cycle is stable
  export function median(xs: number[]): number;
  ```

- [ ] **Step 1: Write the failing tests** on `tests/fixtures/analytics/six-cycles.json` (synthetic: 7 cycles of groceries items with banaan rising 179→220 cents/kg, snacks up, alcohol down, one receiptless Jumbo transaction) plus the demo fixture:

```ts
import fx from '../../../tests/fixtures/analytics/six-cycles.json';
import { spendTree, ranked, movers, patterns, receiptCoverage, trendOf, median } from '../analytics';
test('tree shares sum to 1 per parent and no_receipt equals uncovered spend', () => {
  const tree = spendTree(fx, 6); const g = tree.find((n) => n.key === 'boodschappen')!;
  expect(g.children!.reduce((a, c) => a + c.shareOfParent, 0)).toBeCloseTo(1, 5);
  expect(g.children!.find((c) => c.noReceipt)!.totalCents).toBe(11800);
});
test('ranked products under Fruit', () => {
  const r = ranked(fx, 'product', 'fruit', 6);
  expect(r[0].label).toBe('banaan'); expect(r[0].trend).toBe('rising'); expect(r[0].sparkline).toHaveLength(12);
});
test('movers up includes snacks, down includes alcohol', () => {
  const m = movers(fx, 6); expect(m.up.map((x) => x.label)).toContain('Snacks & zoet'); expect(m.down.map((x) => x.label)).toContain('Alcohol');
});
test('patterns: unit price drift + 14 % over 6 cycles', () => {
  const p = patterns(fx, 'product', 'banaan', 6); expect(p.priceDriftPct).toBeCloseTo(14, 0); expect(p.storeSplit.map((s) => s.store)).toEqual(['Lidl', 'Jumbo', 'Albert Heijn']);
});
test('coverage', () => { expect(receiptCoverage(fx, 6, 'boodschappen').share).toBeCloseTo(0.78, 2); });
test('trend and median helpers', () => { expect(trendOf([10, 10, 11, 10, 10, 10])).toBe('stable'); expect(trendOf([10, 12, 14, 16, 18, 20])).toBe('rising'); expect(median([3, 1, 2])).toBe(2); });
```

- [ ] **Step 2: Run** → FAIL. **Step 3: Implement** in one file (~250 lines): group with `Map`s keyed by `cycleIdx|key`; `sparkline` is the last 12 cycle totals (zeros where absent); `median6` over the previous 6 cycles (excluding current); `deltaMedianPct = null` when median is 0; `typicalWeekday` = mode of `new Date(date).getDay()`; `sameMonthLastYearCents` only when a cycle exists 12 cycles back. `// ponytail: everything is recomputed per call over the whole input; memoise per (cycle) in the hook if Insights feels slow past ~50k lines.`

- [ ] **Step 4: Run tests, commit**

```powershell
git add src/engine tests/fixtures/analytics
git commit -m "Phase 4: analytics engine (spend tree, ranked, movers, patterns)"
```

---

### Task 8: Insights → Groceries, Subcategory, Product on real data

**Files:**
- Create: `src/hooks/useAnalytics.ts` (loads `AnalyticsInput` for the last 13 cycles once per db version; `useSpendTree`, `useRanked`, `useMovers`, `usePatterns`, `useCoverage` derive from it), `src/data/repos/analytics.ts` (`loadAnalyticsInput(db, cycles)`)
- Modify: `src/screens/InsightsGroceries.tsx`, `InsightsSubcategory.tsx`, `InsightsProduct.tsx`, `InsightsMovers.tsx`, `InsightsCompare.tsx` (D2 screens: replace their demo view-model hooks with these), `src/data/demo/fixture.ts` (only if a figure cannot be reproduced from rows; the reference PNG wins — see below)

- [ ] **Step 1: Repo** — `loadAnalyticsInput` joins `receipt_items` → `receipts` → `transactions` and `products`/`subcategories`, plus all transactions in the window, and assigns `cycleIdx` from the `cycles` table (Phase 3). One query per table, mapped in JS.

- [ ] **Step 2: Hooks and screens** — `InsightsGroceries` header total comes from `listBudgetsWithSpend` (transactions, § 9.5); `CoverageBar` from `useCoverage`; subcategory `RankedRow`s from `useRanked('subcategory','boodschappen')` with the trailing `Zonder bon` row from the tree; the `BasketCompare` card stays fed by a fixture-only hook until Phase 9 (F27) and is hidden when it returns null outside demo mode. `InsightsSubcategory` shows `useRanked('product', sub)`; `InsightsProduct` shows `usePatterns` and the 12-cycle sparkline. Link "Product of subcategorie corrigeren" → `ItemEdit` for the product's most recent item.

- [ ] **Step 3: Demo consistency** — Run the visual test for `insights-groceries`, `insights-subcategory`, `insights-product`, `insights-movers`, `insights-compare`. Where the analytics output differs from the reference (e.g. the reference shows Groceries `€ 312 van € 480` while the UI spec §11.2 narrative says € 540,20), the reference PNG wins: adjust fixture rows until the engine reproduces the PNG, never the screen code. Record the reconciled numbers in `docs/DECISIONS.md`.

- [ ] **Step 4: Commit**

```powershell
git add src/hooks src/data src/screens docs/DECISIONS.md
git commit -m "Phase 4: Insights groceries tree on the analytics engine"
```

---

### Task 9: Liabilities — bank inference, manual sheets, Openstaand and Today

**Files:**
- Create: `src/app/liabilities/instalments.ts`, `src/app/liabilities/__tests__/instalments.test.ts`, `src/data/repos/liabilities.ts`, `src/hooks/useLiabilities.ts`
- Modify: `src/data/schema.ts` (+ `liability_purchases`, `liability_payments` tables in the next generated migration, `0004_*` — `0003` is closeout A's `0003_stormy_the_executioner` (`transactions.refunded_at`); keep the drizzle-kit name, do not rename), `src/data/seed/rules.ts` (Phase 1 seed: Klarna, Riverty, in3, ICS, loan providers → category `aflossing` kind `transfer`, label "Loan repayment"; add the `aflossing` category to the seed and the `category.aflossing` colour request through the prototype if it is missing from `theme/tokens.ts`), `src/screens/PlanLiabilities.tsx`, `src/components/sheets/LiabilityEdit.tsx`, `PurchaseAdd.tsx`, `src/hooks/useToday.ts` (`liabilitiesCents` from the repo), `src/app/sync/SyncOrchestrator.ts` (step `updateLiabilitiesFromInstalments`)

**Interfaces:**
- Produces:
  ```ts
  liabilityPurchases { id, liabilityId, merchant, amountCents, plan: 'pay_later_30' | 'in_3' | 'financing', firstDue: string | null, instalments: number, remainingCents, source: 'manual' | 'mail' | 'bank', transactionId: number | null, categoryId, createdAt }
  liabilityPayments  { id, liabilityId, transactionId (unique), amountCents, date }
  export async function updateLiabilitiesFromInstalments(db: Db, newTransactionIds: number[], now: Date): Promise<{ created: number; payments: number }>;
  // debits whose merchant rule category is 'aflossing' (Klarna, Riverty, in3, ICS): find/create the liability by provider (label from the rule display name);
  // first ever → liability with opening_balance NULL, needs_review flag in a settings row `liability.<id>.needsBalance` = 1 and an alert `liability_needs_balance` (Phase 6 delivers it; here only the alerts row);
  // insert a payment (idempotent on transaction_id) and decrease current_balance_cents (never below 0); set instalment_cents = amount, due_day = day of month when 2+ payments share it.
  export function nextInstalment(l: { instalmentCents: number | null; dueDay: number | null }, now: Date): { amountCents: number; date: string } | null;
  export async function addPurchase(db, input: { provider: 'klarna'; merchant; amountCents; plan; categoryId; firstDue }): Promise<number>; // increases current_balance; spend recognised at purchase (a `transactions` row with source 'manual', category from input) — §24.3 reconciliation
  export async function setBalance(db, liabilityId, cents, instalmentCents, dueDay): Promise<void>;
  ```

- [ ] **Step 1: Write the failing tests** (`makeTestDb()` seeded with the Phase 1 rules and an empty liabilities table):

```ts
test('first Klarna debit creates the liability, asks for the balance, records the payment', async () => {
  const db = await makeTestDb(); const id = await insertTx(db, { displayName: 'Klarna', merchantKey: 'klarna', amountCents: -10300, bookingDate: '2026-09-05' });
  const r = await updateLiabilitiesFromInstalments(db, [id], new Date('2026-09-13T12:00:00+02:00'));
  expect(r).toEqual({ created: 1, payments: 1 });
  const l = (await listLiabilities(db))[0]; expect(l.provider).toBe('klarna'); expect(l.currentBalanceCents).toBe(0); expect(await getSetting(db, `liability.${l.id}.needsBalance`)).toBe(1);
});
test('a second instalment reduces a set balance and is idempotent', async () => {
  const db = await makeTestDb(); /* liability with balance 41200, instalment 10300 */
  const id = await insertTx(db, { displayName: 'Klarna', merchantKey: 'klarna', amountCents: -10300, bookingDate: '2026-10-05' });
  await updateLiabilitiesFromInstalments(db, [id], now); await updateLiabilitiesFromInstalments(db, [id], now);
  expect((await listLiabilities(db))[0].currentBalanceCents).toBe(30900);
});
test('nextInstalment rolls to next month after the due day', () => {
  expect(nextInstalment({ instalmentCents: 10300, dueDay: 5 }, new Date('2026-09-13T12:00:00+02:00'))).toEqual({ amountCents: 10300, date: '2026-10-05' });
});
```

- [ ] **Step 2: Run** → FAIL. **Step 3: Implement**; wire `PlanLiabilities` to `useLiabilities()` (header composer `outstandingAt(n providers, nextDate)`, `LiabilityCard` with the path chips `bank ✓ · e-mail –` from `{ bank: true, mail: mailConnected, psd2: false }`, purchases list, `Saldo aanpassen` → `LiabilityEdit` → `setBalance`, `Aankoop toevoegen` → `PurchaseAdd` → `addPurchase`); `useToday().liabilitiesCents = Σ current_balance_cents` and the Openstaand `kv` row hides when 0. Mail-sourced purchases and the "Klarna (aankoop onbekend)" upgrade arrive in Phase 6c; here unknown purchases are the bank rows without a matching purchase, listed with the `?` chip.

- [ ] **Step 4: Run tests, visual test `plan-liabilities`, `today`; commit**

```powershell
git add src/app/liabilities src/data src/screens src/components/sheets src/hooks
git commit -m "Phase 4: liabilities from Klarna instalments, manual balance and purchases"
```

---

### Task 10: Auto-backup after sync and the Today banner

**Files:**
- Modify: `src/app/backup/BackupService.ts` (+ `maybeBackup`, `shouldBackup`, `prune`), `src/app/sync/SyncOrchestrator.ts` (last step), `src/hooks/useToday.ts` + `src/hooks/useBackupStatus.ts` (banner), `src/screens/SettingsBackup.tsx` (D3: shows "laatste: vandaag 14:02" from settings, list of last backups from the folder)
- Create: `src/app/backup/__tests__/maybeBackup.test.ts`

**Interfaces:**
- Produces:
  ```ts
  export function shouldBackup(lastBackupAt: string | null, now: Date, configured: boolean): boolean;   // configured && (never || > 24 h)
  export function prune(files: { name: string }[], keep = 14): string[];                                // names to delete: kompas-backup-*.enc sorted by name, all but the newest `keep`
  export async function maybeBackup(db: Db, now: Date): Promise<'skipped' | 'done' | 'failed'>;         // reads settings backup.dirUri, backup.includeImages, backup.lastAt; passphrase key from SecureStore (Phase 1); calls exportNow; prunes; writes backup.lastAt; failures log + return 'failed' (never throw into runSync)
  export function backupBanner(s: { configured: boolean; firstRunAt: string }, now: Date): null | { tone: 'brand' | 'tight' };  // null when configured; 'tight' after 7 days (UI spec §5.1 item 6)
  ```

- [ ] **Step 1: Write the failing tests**

```ts
import { shouldBackup, prune, backupBanner } from '../BackupService';
const now = new Date('2026-09-13T14:02:00+02:00');
test('shouldBackup', () => {
  expect(shouldBackup(null, now, true)).toBe(true);
  expect(shouldBackup('2026-09-12T13:00:00.000Z', now, true)).toBe(false);
  expect(shouldBackup('2026-09-12T11:00:00.000Z', now, true)).toBe(true);
  expect(shouldBackup(null, now, false)).toBe(false);
});
test('prune keeps the newest 14', () => {
  const files = Array.from({ length: 16 }, (_, i) => ({ name: `kompas-backup-202609${String(i + 1).padStart(2, '0')}-1400.enc` }));
  expect(prune(files)).toEqual(['kompas-backup-20260901-1400.enc', 'kompas-backup-20260902-1400.enc']);
});
test('banner turns tight after 7 days without a backup destination', () => {
  expect(backupBanner({ configured: false, firstRunAt: '2026-09-10' }, now)).toEqual({ tone: 'brand' });
  expect(backupBanner({ configured: false, firstRunAt: '2026-09-01' }, now)).toEqual({ tone: 'tight' });
  expect(backupBanner({ configured: true, firstRunAt: '2026-09-01' }, now)).toBeNull();
});
```

- [ ] **Step 2: Run** → FAIL. **Step 3: Implement**; add the banner to `TodayModel.banners` (`t('stel-een-back-up-in')` → `/settings/backup`) — outside demo mode only, so the references stay unchanged; add `maybeBackup` as the last `runSync` step; Settings → Backup shows `backup.lastAt` via the composer `lastBackup(relativeDay, time)`.

- [ ] **Step 4: Run tests, commit**

```powershell
git add src/app/backup src/app/sync src/hooks src/screens/SettingsBackup.tsx
git commit -m "Phase 4: automatic backup after sync with the Today banner"
```

---

### Task 11: Eval fixtures and `tools/llm-eval.ts --task receipt|items`

**Files:**
- Modify: `tools/llm-eval.ts` (Phase 1 created it with `--task categorise`)
- Use: `tests/fixtures/receipts/*/image.jpg` + `expected.json`, `tests/fixtures/llm/items.json`

- [ ] **Step 1: Add the two tasks** — `receipt`: for each fixture call `parseReceiptImages` against the configured provider (live), then `validateReceipt`; print per receipt `total ok / item count ±1 / status` and a summary "N of 10 totals match, M auto-linkable"; `items`: send the 10 names with the real prompt and compare `subcategory` and canonical product to `items.json` (exact or Levenshtein ≤ 2); print accuracy. `--task all` runs the three.

- [ ] **Step 2: Run against the owner's provider** — `npx tsx tools/llm-eval.ts --task receipt` → paste the summary into `docs/DECISIONS.md` under "Phase 4 eval". If fewer than 8 of 10 totals match, add the greyscale/contrast preprocessing (`expo-image-manipulator` cannot; evaluate `react-native-image-filter-kit` or send the 2000 px variant) before accepting the phase.

- [ ] **Step 3: Commit**

```powershell
git add tools/llm-eval.ts docs/DECISIONS.md
git commit -m "Phase 4: receipt and item eval tasks"
```

---

## Phase exit checklist (phone spec §17 Phase 4)

- 10 real receipts (Lidl, AH, Jumbo, one other) parse with totals matching (`tools/llm-eval.ts --task receipt`: ≥ 8 of 10 `parsed`, the rest `needs_review` with the right line flagged).
- ≥ 8 of those 10 auto-link to their bank transaction (matcher confidence 1.0 or 0.6) after `runSync`.
- A Klarna instalment debit updates the Klarna liability balance; the first one asks for the opening balance in Plan → Openstaand.
- After a sync with a backup folder and passphrase set, a `kompas-backup-yyyyMMdd-HHmm.enc` file appears in the chosen folder; at most 14 remain.
- Insights → Boodschappen → Fruit → Banaan shows real ranked subcategories, products and patterns; coverage shows the receiptless share.
- `npm test`, `npm run typecheck`, `npm run drift` green; the visual test passes for all 61 screens in EN/NL/AR.
- Data minimisation verified by reading the recorded request bodies in `tests/fixtures/llm/`: images and item names only.
