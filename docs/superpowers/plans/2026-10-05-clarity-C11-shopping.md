# Clarity C11: Shopping Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** The shopping prices answer "where is my whole basket cheapest?": a total per shop with the best shop first and what splitting over two shops saves, prices from Checkjebon's open data found by exact-then-fuzzy matching, a missing price estimated and labelled "estimated", and prices for shops that have no open data (Lidl above all) taken from the owner's own receipts and said plainly. A product's cheapest shop feeds the list and "Can I afford it?".

**Architecture:** What exists stays: the price module `src/integrations/prices/` (interface, registry, `config/prices.json`, adapters, boundary test), the price check `src/services/shopping/priceCheck.ts`, the equivalence verdicts, the price model `buildPriceModel` and the three plans in `src/engine/plans.ts`. C11 adds (1) a fuzzy tier to the Checkjebon adapter, (2) a `receipts` price adapter that reads the owner's receipt lines, (3) pure engine pieces `estimate.ts` and `basketTotals.ts` and an `estimated` mark on plans, wired into `buildPriceModel`, (4) one shared lookup `cheapestShopFor`, (5) a persisted best-shop figure per list for the Shopping area root, and (6) the UI: a best-shop card, "estimated" and "from your receipts" labels, "best at" on the list cards, "cheapest now" on an item, and the data attribution in Settings → About.

**Tech Stack:** Expo SDK 57 / React Native 0.86, expo-router, drizzle-orm + expo-sqlite, TanStack Query, zod 4, Jest + better-sqlite3.

**Spec:** `docs/superpowers/specs/2026-10-05-clarity-design.md` section 10 (Shopping), section 1 (the Shopping area: lists with best price and best shop, Products, Shops), section 6 (the cheaper shop in "Can I afford it?"). Built on `docs/superpowers/plans/2026-10-04-shopping-list.md` (merged, #37-#51); its `docs/stores.md` "Prices" section is the adapter record this plan extends.

## What already exists (do not rebuild)

- Whole-basket plans: `engine/plans.ts` computes the best single store (`one_store`), the best two stores (`two_stores`) and the cheapest per item (`per_item`), each with its total and what it saves against the usual store; the plan sheet and the plan teaser show them. C11 adds the per-shop totals list, the split saving against the best single shop, and the estimates.
- Checkjebon: `providers/checkjebon/` downloads the public file (about 10 MB, Wi-Fi only, 24 h TTL), keeps a compact copy and answers by whole-word match. C11 adds the fuzzy tier and records the licence.
- Lidl: `providers/lidl/` reads the public lidl.nl search (deals; no grocery assortment) and the owner's Lidl Plus coupons. C11 adds the owner's receipt prices as the grocery price.

## Rulings (the spec is silent or ambiguous; each is cheap to reverse)

- Ruling: matching follows Checkjebon's own documented algorithm (README "Product selection algorithm", read 5 Oct 2026): an exact match by name first; only when that finds nothing, a fuzzy match on the letters of the query appearing in order in the product name, shortest spread first, then price. Two bounds the original lacks, because it matches too widely on a phone: the query needs at least 4 letters, and the matched letters may spread over at most `2 × query length + 6` characters. Fuzzy hits go through the existing equivalence step before they count — cost if wrong: two constants in `fuzzy.ts`.
- Ruling: licence and format (checked 5 Oct 2026, `supermarkt/checkjebon`): the repository is MIT-licensed (`LICENSE`, "Copyright (c) 2022 supermarkt"); the README says the price data "may be reused in other projects" and states no attribution rule for the data; MIT asks that the notice stay with copies of the software. Kompas downloads the data at run time and keeps a reduced copy on the phone, so it keeps the notice text in `docs/licences/checkjebon-MIT.txt` and names the source in Settings → About. The file is `[{ n, c?, u?, i?, d: [{ n, l, p, s }] }]` (chain id, label, product url base, logo, products: name, link, euros, size text) and holds AH, ALDI, Coop, DekaMarkt, Dirk, Hoogvliet, Jan Linders, Jumbo, Picnic, Plus, SPAR and Vomar. **Lidl is not in it** (README: "LIDL - No online assortment"), which is why the owner's own Lidl receipts are the price there — cost if wrong: none.
- Ruling: an estimate is the average of the item's real prices at the other shops times the shop's price level (the median of its price against the others over the items both have, clamped to 0.6-1.4; level 1 with fewer than 3 comparable items). A shop is estimated only when it has real prices for at least 3 items and at least 40 % of the priced items (a shop that lacks most of the list never wins on guesses), and never for an item where it has an "alternative" product (a similar item of another size: the owner is shown that instead). Checkjebon's plain average among the other shops is the base; the level factor stops a discount shop that lacks many products from looking dear — cost if wrong: four constants in `estimate.ts`.
- Ruling: an estimate is never an item's "best" price, never "confirmed", and never wins a tie against a real price; every place that shows it says "estimated" — cost if wrong: none (labels only).
- Ruling: the owner's receipt price is a fallback per item: it counts only for a shop that has no store-app and no price-file quote for that item (so a stale receipt never makes "prices differ" noise next to a current price); it is the price of one pack as paid before any discount (the line total divided by its quantity), from the newest receipt line of that product at that shop within 365 days, shown with its date as "from your receipts" — cost if wrong: one filter in `buildPriceModel`.
- Ruling: the best shop is the one covering the most items (real or estimated), then the lowest total; shops missing items follow, with "N items missing"; "split over 2 shops saves X" is the best single shop's total minus the best two-shop plan's, shown from 50 cents up — cost if wrong: one constant (`SPLIT_MIN_CENTS`).
- Ruling: the Shopping area root shows each open list's "best at" from a figure saved on the list when a price check finishes (`shopping_lists.best_json`), shown only while its item count still matches the list; the root never recomputes prices — cost if wrong: drop the guard.
- Ruling: `cheapestShopFor` (the one lookup for "a product's cheapest shop") reads the cached quotes with their verdicts and the owner's receipts, never the network; C5's product pages and C7's cheaper shop use it — cost if wrong: none.
- Ruling: the data attribution lives in Settings → About as a "Price data" row (`Checkjebon.nl`, open data under the MIT licence, and the owner's own receipts) — C3 owns the About screen's other rows — cost if wrong: one row.

## Preconditions (landed before this plan runs)

- C3: the Shopping tab with the lists as its root (`Lists`), list pages (`ListDetail`), the item sheet (`list-item`), the plan sheet (`plan`) and the item price sheet (`item-prices`), under whatever route names C3 chose; this plan edits screens and sheets by component name and prototype frame id, never by path. Prototype files follow C2's split (`prototype/parts/areas/shopping-screens.html`, `shopping-sheets.html`, `settings-screens.html`); the Shopping root frame is `shopping`, routes `/shopping` and `/shopping/lists/[id]`; code file names (`Lists.tsx`) keep their names (C3 R12). If a frame is not where Task 6 says, `grep -rln "id=\"s-shopping\"" prototype/parts` finds it.
- C7 (optional): `src/services/afford/cheaper.ts`. Task 4 step 5 re-points it when it exists.

## Global Constraints

- Prototype first: edit `prototype/parts/*.html`, `python prototype/build.py`, `node tools/design-sync/extract.mjs && node tools/design-sync/gen-theme.mjs && node tools/design-sync/gen-strings.mjs`, update `tools/design-sync/tests/routes.json`, build the screen, capture references, `node tools/design-sync/check-drift.mjs`.
- Never hand-edit `theme/`, `i18n/` or `design/`. No hex or rgb outside `theme/`. No inline user-facing text; composed sentences through `src/i18n/compose.ts` with their rule in the prototype's `RULES` and `AR_RULES`.
- One name per idea (spec section 2): **Shop**, **Product**, **Receipt**, **Shopping**. No "store", "merchant", "item" or "quote" on a screen where "shop", "product", "receipt" or "price" is meant; "estimated" is the one label for a guessed price.
- Provider-neutral price module (AGENTS.md 6): only `src/integrations/prices/providers/*` may name a shop host or id literal (`prices/__tests__/boundary.test.ts`); engine and services read ids from data and config.
- Drizzle migrations: `npx drizzle-kit generate --name <name>`, hand-edit the data part, add to `src/data/migrations/migrations.js`, `npx jest --clearCache`, verify with `npx drizzle-kit generate --name verify_noop` (no new file).
- Performance (AGENTS.md 7): a price check runs off the render path; the fuzzy scan is bounded (4 letters, span cap) and runs only when the exact tier is empty; the Shopping root reads one saved figure per list, no price work in render; lists stay virtualised.
- Security and privacy: never log a query word, a receipt line, a price file row or a URL (log shop ids and counts only). Receipt text never leaves the phone: the receipts adapter reads the database and makes no request. Storage keys for secrets are untouched.
- Commits end with `Co-Authored-By: Claude Sonnet 5.5 <noreply@anthropic.com>`.

## Review Focus

1. **An estimate that looks real.** Labelled wherever it shows (item sheet, per-shop totals, plan cards); never an item's cheapest price, never "confirmed", never beating a real price on a tie, never shown for a shop that lacks most of the list. Pinned in Tasks 3 and 7.
2. **Receipt prices gone wrong.** A refund or deposit line (negative or zero total), a zero quantity, a receipt older than 365 days, and a shop that also has a current price must not produce a receipt price or a "prices differ" chip. Pinned in Tasks 2 and 3.
3. **Fuzzy junk and cost.** "ei" finds nothing fuzzy; "melk" does not match across unrelated words; the exact tier answering means the fuzzy scan never runs; 120 000 rows scan within the budget. Pinned in Task 1.
4. **A stale "best at".** After the owner adds or removes an item, the Shopping root must not show the old best shop and total. Pinned in Task 5.
5. **Two shops, no saving.** When the best two shops cost the same as the best single shop, no "split saves" line shows; with a saving under 50 cents, none either. Pinned in Task 3.

## File Structure

| File | Responsibility |
|---|---|
| `docs/licences/checkjebon-MIT.txt` (create), `docs/stores.md` (modify) | the licence notice and the format and matching record |
| `src/integrations/prices/providers/common.ts` (modify) | `squash` |
| `src/integrations/prices/providers/checkjebon/fuzzy.ts` (create), `parse.ts`, `index.ts` (modify) | the fuzzy tier |
| `src/integrations/prices/providers/receipts/index.ts` (create), `providers/index.ts`, `types.ts`, `config/prices.json` (modify) | the receipts adapter; `PriceKind`, `searchAll` |
| `src/engine/priceTypes.ts`, `crossCheck.ts`, `plans.ts` (modify); `estimate.ts`, `basketTotals.ts` (create) | engine |
| `src/services/shopping/prices.ts` (modify), `priceCheck.ts` (modify), `cheapest.ts`, `listBest.ts` (create) | model, lookup, saved best |
| `src/data/schema.ts`, `src/data/migrations/00NN_shopping_lists_best.sql`, `repos/shopping.ts`, `src/hooks/useLists.ts`, `useListDetail`/`usePriceCheck.ts` (modify) | persisted best shop |
| `src/components/ShopTotals.tsx` (create); `ListDetail.tsx`, `Lists.tsx`, `ListCard.tsx`, `ListItemRow.tsx`, `PlanCards.tsx`, `sheets/ItemPrices.tsx`, `sheets/PlanChooser.tsx`, `sheets/ListItem.tsx`, `settings/About.tsx` (modify) | UI |
| `src/data/demo/listPrices.ts`, `lists.ts` (modify) | the frames' figures |
| `prototype/parts/*`, `tools/design-sync/tests/routes.json` | frames (Task 6) |

---

### Task 1: Checkjebon: exact first, then fuzzy; the licence record

**Files:**
- Modify: `src/integrations/prices/providers/common.ts` (add `squash`)
- Create: `src/integrations/prices/providers/checkjebon/fuzzy.ts`
- Modify: `src/integrations/prices/providers/checkjebon/parse.ts` (`Row.squashed`, `Chain.rows`), `index.ts` (the fuzzy tier)
- Create: `docs/licences/checkjebon-MIT.txt`; modify `docs/stores.md`
- Test: `src/integrations/prices/providers/__tests__/common.test.ts` (extend), `src/integrations/prices/providers/checkjebon/__tests__/fuzzy.test.ts`, `src/integrations/prices/providers/checkjebon/__tests__/checkjebon.test.ts` (extend)

**Interfaces:**
- Consumes: `words`, `Row`, `Chain` (existing).
- Produces: `squash(text: string): string` (`common.ts`); `FUZZY_MIN_LETTERS = 4`, `FUZZY_SLACK = 6`, `spanOf(hay: string, needle: string): number | null`, `fuzzyRows(rows: Row[], text: string, max: number): Row[]` (`fuzzy.ts`); `Row.squashed: string`, `Chain.rows: Row[]`.

- [ ] **Step 1: Write the failing tests**

Append to `src/integrations/prices/providers/__tests__/common.test.ts`:

```ts
import { squash } from '../common';

test('squash keeps the letters and digits in order, lower case, accents and spaces gone', () => {
  expect(squash('Crème fraîche 200 g')).toBe('cremefraiche200g');
  expect(squash('Halfvolle melk — 1 L')).toBe('halfvollemelk1l');
  expect(squash('')).toBe('');
});
```

`src/integrations/prices/providers/checkjebon/__tests__/fuzzy.test.ts`:

```ts
import { fuzzyRows, spanOf } from '../fuzzy';
import { squash } from '../../common';
import type { Row } from '../parse';

const row = (name: string, cents = 100): Row => ({ name, cents, size: null, unit: null, link: 'x', words: [], squashed: squash(name) });

test('spanOf is the shortest stretch holding the letters in order', () => {
  expect(spanOf('chocolademelk', 'chocmelk')).toBe(13);
  expect(spanOf('skimmilk', 'milk')).toBe(4);
  expect(spanOf('mangoeenhoornlekkerkaas', 'melk')).toBe(16);
  expect(spanOf('abc', 'abd')).toBeNull();
  expect(spanOf('xaxxbxxab', 'ab')).toBe(2); // the later, tighter start wins
});

test('a typo-free partial name is found, the nearest first, then the cheapest', () => {
  const rows = [row('Chocolademelk 1 l', 150), row('Choco melk bio 1 l', 190), row('Chocolade reep', 99), row('Volle melk', 120)];
  expect(fuzzyRows(rows, 'choc melk', 5).map((r) => r.name)).toEqual(['Choco melk bio 1 l', 'Chocolademelk 1 l']);
});

test('letters spread over unrelated words do not match (the span cap)', () => {
  expect(fuzzyRows([row('Mango eenhoorn lekker kaas')], 'melk', 5)).toEqual([]);
});

test('a query under 4 letters finds nothing fuzzy', () => {
  expect(fuzzyRows([row('Eieren 10 stuks'), row('Ei')], 'ei', 5)).toEqual([]);
});

test('the result is capped', () => {
  const rows = Array.from({ length: 30 }, (_, i) => row(`Komkommers ${i}`, 100 + i));
  expect(fuzzyRows(rows, 'komkommer', 10)).toHaveLength(10);
});

test('120 000 rows scan inside the budget', () => {
  const rows = Array.from({ length: 120_000 }, (_, i) => row(`Product ${i} wit brood ${i % 7}`));
  rows.push(row('Volkorenbrood heel'));
  const start = Date.now();
  const r = fuzzyRows(rows, 'volkorenbrood', 10);
  expect(r[0].name).toBe('Volkorenbrood heel');
  expect(Date.now() - start).toBeLessThan(1500 * Number(process.env.KOMPAS_PERF_SCALE ?? 1));
});
```

Extend `src/integrations/prices/providers/checkjebon/__tests__/checkjebon.test.ts` (it already builds `SLICE`, `fakes`, `src`, `deps`):

```ts
import { compactOf, buildIndex, indexOf } from '../parse';

const FILE = JSON.stringify([{ n: 'ah', c: 'Albert Heijn', u: 'https://x/', d: [
  { n: 'Chocolademelk', l: 'a', p: 1.69, s: '1 l' }, { n: 'Volle melk', l: 'b', p: 1.25, s: '1 l' }, { n: 'Komkommers', l: 'c', p: 0.99, s: 'per stuk' },
] }]);

function over(text: string) {
  const f = fakes({ file: JSON.stringify(compactOf(text)), fetchedAt: '2026-10-04T05:00:00Z', wifi: true });
  return { f, source: src(f) };
}

test('an exact word match answers alone: the fuzzy tier is not consulted', async () => {
  const { f, source } = over(FILE);
  const q = await source.search({ text: 'volle melk' }, 'ah', deps(f));
  expect(q.map((x) => x.title)).toEqual(['Volle melk']);
});

test('with no exact match the fuzzy tier finds a partial name', async () => {
  const { f, source } = over(FILE);
  expect((await source.search({ text: 'choc melk' }, 'ah', deps(f))).map((x) => x.title)).toEqual(['Chocolademelk']);
  expect((await source.search({ text: 'komkommer' }, 'ah', deps(f))).map((x) => x.title)).toEqual(['Komkommers']);
});

test('a query too short for fuzzy, or matching nothing, gives no quotes', async () => {
  const { f, source } = over(FILE);
  expect(await source.search({ text: 'ko' }, 'ah', deps(f))).toEqual([]);
  expect(await source.search({ text: 'zzzzzz' }, 'ah', deps(f))).toEqual([]);
});
```

- [ ] **Step 2: Run to verify they fail**

Run: `npx jest src/integrations/prices/providers`
Expected: FAIL (`squash` and `fuzzy` do not exist; `Row` has no `squashed`).

- [ ] **Step 3: Implement**

`src/integrations/prices/providers/common.ts`, after `words`:

```ts
/** A name as one run of lower-case letters and digits, accents removed ("Crème fraîche 200 g" -> cremefraiche200g): the haystack of the fuzzy match. */
export const squash = (text: string): string => text.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/[^a-z0-9]/g, '');
```

`src/integrations/prices/providers/checkjebon/parse.ts`: add `squashed: string;` to `Row`, `rows: Row[];` to `Chain`; import `squash` with `words`; in `indexOf` build `const chain: Chain = { url: c.url, words: new Map(), rows: [] }`, create the row with `squashed: squash(name)` and `chain.rows.push(row)` next to the word-list pushes.

`src/integrations/prices/providers/checkjebon/fuzzy.ts`:

```ts
import { squash } from '../common';
import type { Row } from './parse';

// Checkjebon's own approach (its README, "Product selection algorithm"): when no product has every word, find the products that
// hold the letters of the query in order, not necessarily next to each other, the tightest first. Two bounds the original lacks,
// because on a phone it matches too widely: at least 4 letters, and a spread of at most 2 x the query plus FUZZY_SLACK characters.
export const FUZZY_MIN_LETTERS = 4;
export const FUZZY_SLACK = 6;

/** The shortest stretch of `hay` that holds `needle`'s letters in order, or null. */
export function spanOf(hay: string, needle: string): number | null {
  let best: number | null = null;
  for (let i = hay.indexOf(needle[0]); i !== -1; i = hay.indexOf(needle[0], i + 1)) {
    let at = i;
    let ok = true;
    for (let k = 1; k < needle.length; k++) {
      at = hay.indexOf(needle[k], at + 1);
      if (at === -1) { ok = false; break; }
    }
    if (!ok) break; // fewer letters remain after any later start
    const span = at - i + 1;
    if (best === null || span < best) best = span;
  }
  return best;
}

/** The rows a fuzzy match finds, tightest first, then the cheaper, then the shorter name; at most `max`. */
export function fuzzyRows(rows: Row[], text: string, max: number): Row[] {
  const needle = squash(text);
  if (needle.length < FUZZY_MIN_LETTERS) return [];
  const limit = needle.length * 2 + FUZZY_SLACK;
  const hits: { r: Row; span: number }[] = [];
  for (const r of rows) {
    const span = spanOf(r.squashed, needle);
    if (span !== null && span <= limit) hits.push({ r, span });
  }
  return hits.sort((a, b) => a.span - b.span || a.r.cents - b.r.cents || a.r.name.length - b.r.name.length).slice(0, max).map((h) => h.r);
}
```

`src/integrations/prices/providers/checkjebon/index.ts`: refactor `search` so both tiers produce the quote the same way:

```ts
    async search(q: PriceQuery, store: string, d: PriceDeps): Promise<Quote[]> {
      const { index, fetchedAt } = await (pending ??= load(d).finally(() => { pending = null; }));
      const chain = index.get(store);
      const tokens = words(q.text);
      if (!chain || !tokens.length) return [];
      const want = q.product?.unit ?? null;
      const rank = (r: Row) => (want && r.unit === want ? 0 : 1);
      const toQuote = (r: Row): Quote => ({
        store, title: r.name, sizeNorm: r.size, unit: r.unit, priceCents: r.cents,
        unitPriceCents: r.size ? Math.round(r.cents / r.size) : null,
        kind: 'file' as const, sourceId: 'checkjebon', fetchedAt, url: chain.url + r.link,
      });
      // Tier 1, as before: every query word is a word of the product.
      const lists = tokens.map((t) => chain.words.get(t));
      if (!lists.some((l) => !l)) {
        const smallest = (lists as Row[][]).reduce((a, b) => (b.length < a.length ? b : a));
        const exact = smallest
          .filter((r) => tokens.every((t) => r.words.includes(t)))
          .sort((a, b) => rank(a) - rank(b) || a.words.length - b.words.length || a.cents - b.cents)
          .slice(0, MAX_QUOTES);
        if (exact.length) return exact.map(toQuote);
      }
      // Tier 2: only when nothing matched exactly.
      return fuzzyRows(chain.rows, q.text, MAX_QUOTES).map(toQuote);
    },
```
(add `import { fuzzyRows } from './fuzzy';`).

`docs/licences/checkjebon-MIT.txt`: write the MIT text exactly as in the project's `LICENSE` (`MIT License`, `Copyright (c) 2022 supermarkt`, then the standard permission, condition and warranty paragraphs), preceded by the lines `Checkjebon.nl price data (https://github.com/supermarkt/checkjebon), used by Kompas under this licence. Checked 2026-10-05.` and a blank line. Fetch it rather than retyping: `curl -sL https://raw.githubusercontent.com/supermarkt/checkjebon/main/LICENSE -o /tmp/lic && { printf 'Checkjebon.nl price data (https://github.com/supermarkt/checkjebon), used by Kompas under this licence. Checked 2026-10-05.\n\n'; cat /tmp/lic; } > docs/licences/checkjebon-MIT.txt`.

`docs/stores.md`, in the Checkjebon section: replace the line "Search is whole-word, accent-insensitive, every query word must match." by: "Search is two tiers: whole-word (every query word is a product word), and only when that finds nothing a fuzzy tier (the query's letters in order, at least 4 letters, spread over at most 2 x the query + 6 characters, tightest first then cheapest). Licence: MIT, notice in `docs/licences/checkjebon-MIT.txt`, source named in Settings → About; checked 5 Oct 2026. The file has no Lidl rows (README: no online assortment); Lidl prices come from the owner's receipts (the `receipts` adapter)."

- [ ] **Step 4: Run to verify they pass**

Run: `npx jest src/integrations/prices && node tools/run-tests.mjs --help >/dev/null 2>&1; npx jest --runInBand --testPathIgnorePatterns=/node_modules/ src/integrations/prices/providers/checkjebon/__tests__/checkjebon.perf.test.ts`
Expected: PASS, including the boundary test (no shop id literal added outside providers) and the existing Checkjebon perf test (index build time is unchanged within its budget: `squash` adds one string per row).

- [ ] **Step 5: Commit**

```bash
git add src/integrations/prices docs/licences docs/stores.md
git commit -m "feat(prices): Checkjebon exact-then-fuzzy matching; licence notice and format record" -m "Co-Authored-By: Claude Sonnet 5.5 <noreply@anthropic.com>"
```

---

### Task 2: The receipts price adapter

**Files:**
- Modify: `src/engine/priceTypes.ts` (`PriceKind`), `src/integrations/prices/types.ts` (`searchAll?`), `src/engine/crossCheck.ts` (rank), `src/data/schema.ts` (`priceQuotes.kind` enum), `config/prices.json`, `src/integrations/prices/providers/index.ts`, `src/services/shopping/priceCheck.ts` (budget), `src/hooks/usePriceCheck.ts` (`kindOf`, `FailedSource.kind`)
- Create: `src/integrations/prices/providers/receipts/index.ts`
- Test: `src/integrations/prices/providers/receipts/__tests__/receipts.test.ts`, `src/engine/__tests__/crossCheck.test.ts` (extend), `src/services/shopping/__tests__/priceCheck.test.ts` (extend)

**Interfaces:**
- Consumes: `priceStoreIds`, `priceStoreOf` (`../../chains`), `nameNorm` (`@/normalise/item`), `receiptItems`, `receipts`, `products` tables, `getDb`.
- Produces: `PriceKind = 'app' | 'file' | 'receipt'`; `PriceSource.searchAll?(q: PriceQuery, deps: PriceDeps): Promise<Quote[]>`; `createReceiptPriceSource(deps?: { db: () => Db }): PriceSource` with id `receipts`, kind `receipt`, `stores` every price store id, and `config.limits.receiptMaxAgeDays = 365`; a `receipt` source never spends a request of the check's budget.

- [ ] **Step 1: Write the failing tests**

`src/integrations/prices/providers/receipts/__tests__/receipts.test.ts`:

```ts
import { makeTestDb } from '@/data/__tests__/testDb';
import { seedTaxonomy } from '@/data/seed';
import { categories, products, receiptItems, receipts, subcategories } from '@/data/schema';
import { nameNorm } from '@/normalise/item';
import { createReceiptPriceSource } from '../index';

const NOW = new Date('2026-10-05T10:00:00Z');
const deps = { fetch: (() => { throw new Error('no network'); }) as unknown as typeof fetch, now: NOW };

async function seed() {
  const { db } = makeTestDb();
  await seedTaxonomy(db);
  const [sub] = await db.select().from(subcategories).limit(1);
  const [p] = await db.insert(products).values({ subcategoryId: sub.id, canonicalName: 'halfvolle melk', unit: 'l', createdAt: 'x' }).returning({ id: products.id });
  const receipt = async (merchant: string, at: string) => (await db.insert(receipts).values({ source: 'photo', merchant, store: merchant, purchasedAt: at, totalCents: 0, status: 'confirmed', createdAt: at }).returning({ id: receipts.id }))[0].id;
  const line = (receiptId: number, o: Partial<typeof receiptItems.$inferInsert> = {}) => db.insert(receiptItems).values({ receiptId, name: 'Halfvolle melk 2 L', nameNorm: nameNorm('Halfvolle melk 2 L'), productId: p.id, qty: 1, lineTotalCents: 169, quantityNorm: 2, unitNorm: 'l', ...o });
  return { db, receipt, line };
}

test('the newest receipt line of the product at a shop is its price, with its date, as one pack before any discount', async () => {
  const { db, receipt, line } = await seed();
  await line(await receipt('Lidl Utrecht', '2026-08-10T12:00:00.000Z'), { lineTotalCents: 159 });
  await line(await receipt('Lidl Utrecht', '2026-09-20T12:00:00.000Z'), { qty: 2, lineTotalCents: 338, discountCents: 40 });
  const s = createReceiptPriceSource({ db: () => db });
  const q = await s.search({ text: 'halfvolle melk', product: { name: 'halfvolle melk', unit: 'l', sizeNorm: null } }, 'lidl', deps);
  expect(q).toEqual([expect.objectContaining({ store: 'lidl', priceCents: 169, sizeNorm: 2, unit: 'l', kind: 'receipt', sourceId: 'receipts', fetchedAt: '2026-09-20T12:00:00.000Z', title: 'Halfvolle melk 2 L' })]);
  expect(q[0].unitPriceCents).toBe(Math.round(169 / 2));
});

test('searchAll answers every shop the owner has bought it at in one read; search keeps to one shop', async () => {
  const { db, receipt, line } = await seed();
  await line(await receipt('Lidl Utrecht', '2026-09-20T12:00:00.000Z'));
  await line(await receipt('Albert Heijn 1234', '2026-09-22T12:00:00.000Z'), { lineTotalCents: 189 });
  const s = createReceiptPriceSource({ db: () => db });
  const q = { text: 'halfvolle melk', product: { name: 'halfvolle melk', unit: 'l' as const, sizeNorm: null } };
  expect((await s.searchAll!(q, deps)).map((x) => [x.store, x.priceCents]).sort()).toEqual([['ah', 189], ['lidl', 169]]);
  expect((await s.search(q, 'ah', deps)).map((x) => x.store)).toEqual(['ah']);
});

test('refunds, deposits, a zero quantity and receipts older than 365 days give no price', async () => {
  const { db, receipt, line } = await seed();
  await line(await receipt('Lidl Utrecht', '2026-09-20T12:00:00.000Z'), { lineTotalCents: -169 });
  await line(await receipt('Lidl Utrecht', '2026-09-21T12:00:00.000Z'), { qty: 0, lineTotalCents: 169 });
  await line(await receipt('Lidl Utrecht', '2025-01-01T12:00:00.000Z'), { lineTotalCents: 99 });
  const s = createReceiptPriceSource({ db: () => db });
  expect(await s.search({ text: 'halfvolle melk', product: { name: 'halfvolle melk', unit: 'l', sizeNorm: null } }, 'lidl', deps)).toEqual([]);
});

test('without a known product the receipt line is found by its normalised name', async () => {
  const { db, receipt, line } = await seed();
  await line(await receipt('Lidl Utrecht', '2026-09-20T12:00:00.000Z'), { productId: null });
  const s = createReceiptPriceSource({ db: () => db });
  expect((await s.search({ text: 'Halfvolle melk 2 L' }, 'lidl', deps)).map((x) => x.priceCents)).toEqual([169]);
});

test('a merchant that is no known shop gives nothing, and the adapter makes no request', async () => {
  const { db, receipt, line } = await seed();
  await line(await receipt('Marktkraam Jan', '2026-09-20T12:00:00.000Z'));
  const s = createReceiptPriceSource({ db: () => db });
  expect(await s.searchAll!({ text: 'halfvolle melk', product: { name: 'halfvolle melk', unit: 'l', sizeNorm: null } }, deps)).toEqual([]);
});
```

Extend `src/engine/__tests__/crossCheck.test.ts`:

```ts
const q = (kind: 'app' | 'file' | 'receipt', sourceId: string, priceCents: number, fetchedAt = '2026-10-01T00:00:00.000Z') => ({ store: 's1', title: 't', sizeNorm: null, unit: null, priceCents, unitPriceCents: null, kind, sourceId, fetchedAt });

test('a store app outranks a price file, which outranks a receipt', () => {
  expect(crossCheck([q('receipt', 'receipts', 100), q('file', 'f', 120), q('app', 'a', 140)])!.chosen.kind).toBe('app');
  expect(crossCheck([q('receipt', 'receipts', 100), q('file', 'f', 120)])!.chosen.kind).toBe('file');
  expect(crossCheck([q('receipt', 'receipts', 100)])).toMatchObject({ state: 'single' });
});
```
(the file's existing `crossCheck` import and its own helper stay.)

Extend `src/services/shopping/__tests__/priceCheck.test.ts` with a case that a `kind: 'receipt'` source answers without spending the request budget (read the file's fake-source helpers first: `sed -n 1,50p src/services/shopping/__tests__/priceCheck.test.ts`):

```ts
test('a receipt source spends none of the request budget', async () => {
  // maxRequestsPerCheck is 60; 70 items would exhaust it if every lookup counted
  const { db, listId } = await listOf(70); // the file's helper that makes a list of N items; copy its use from the neighbouring tests
  const source = { id: 'receipts-fake', kind: 'receipt' as const, stores: ['lidl'], search: async () => [] };
  const r = await runPriceCheck(db, listId, { fetch: jest.fn() as never, now: NOW, sources: [source] });
  expect(r.skipped).toBe(0);
  expect(r.requests).toBe(0);
});
```
(Name the helper the file already uses for building a list with items; if it is `makeList`, use that.)

- [ ] **Step 2: Run to verify they fail**

Run: `npx jest src/integrations/prices/providers/receipts src/engine/__tests__/crossCheck.test.ts src/services/shopping/__tests__/priceCheck.test.ts`
Expected: FAIL (`PriceKind` has no `receipt`; no adapter; the budget counts every non-file source).

- [ ] **Step 3: Implement**

`src/engine/priceTypes.ts`: `export type PriceKind = 'app' | 'file' | 'receipt';`.

`src/integrations/prices/types.ts`: in `PriceSource` add `searchAll?(q: PriceQuery, deps: PriceDeps): Promise<Quote[]>;` with the comment `// a source that answers for every shop at once (the owner's receipts): one read instead of one per shop`.

`src/data/schema.ts`: in `priceQuotes` change the kind enum to `['app', 'file', 'receipt']` (a TypeScript-only change: SQLite stores text, no migration).

`src/engine/crossCheck.ts`: replace the `rank` line by:

```ts
// app, then file, then the owner's own receipt; the newest fetch within a kind
const ORDER = { app: 0, file: 1, receipt: 2 } as const;
const rank = (a: Quote, b: Quote) => ORDER[a.kind] - ORDER[b.kind] || (a.fetchedAt < b.fetchedAt ? 1 : a.fetchedAt > b.fetchedAt ? -1 : 0);
```

`config/prices.json`: in `limits` add `"receiptMaxAgeDays": 365`; in `sources` add `{ "id": "receipts" }` after `checkjebon`.

`src/integrations/prices/providers/index.ts`: add `import { source as receipts } from './receipts';` and `export const adapters: PriceSource[] = [ah, lidl, jumbo, checkjebon, receipts];`.

`src/services/shopping/priceCheck.ts`: change `if (source.kind !== 'file') { // a file source makes no request: it spends nothing` to `if (source.kind === 'app') { // only a store app makes a request; a price file and the owner's receipts read local data: they spend nothing`.

`src/hooks/usePriceCheck.ts`: change `kind: 'app' | 'file' | null` in `FailedSource` and the `kindOf` return type to `PriceKind | null` (`import type { PriceKind } from '@/engine/priceTypes';`).

`src/integrations/prices/providers/receipts/index.ts`:

```ts
import { and, desc, eq, gte } from 'drizzle-orm';
import { getDb, type Db } from '@/data/db';
import { products, receiptItems, receipts } from '@/data/schema';
import { nameNorm } from '@/normalise/item';
import { priceStoreIds, priceStoreOf } from '../../chains';
import type { PriceDeps, PriceQuery, PriceSource, Quote } from '../../types';
import config from '../../../../../config/prices.json';

// The owner's own receipts as a price source (spec 2026-10-05 §10: "Lidl prices come from the owner's own Lidl Plus receipts, said
// plainly"). The newest receipt line of the product at each shop within receiptMaxAgeDays is that shop's price: one pack as paid
// before any discount (line total / quantity), dated by the receipt. It reads the database and makes no request; the model counts
// it only where the shop has no store-app or price-file price (buildPriceModel), so an old receipt never disagrees with a current price.
export interface ReceiptPriceDeps { db: () => Db }

export function createReceiptPriceSource(deps: Partial<ReceiptPriceDeps> = {}): PriceSource {
  const db = deps.db ?? getDb;

  async function all(q: PriceQuery, d: PriceDeps): Promise<Quote[]> {
    const since = new Date(d.now.getTime() - config.limits.receiptMaxAgeDays * 86_400_000).toISOString();
    const [p] = q.product ? await db().select({ id: products.id }).from(products).where(eq(products.canonicalName, q.product.name)).limit(1) : [];
    const norm = nameNorm(q.text);
    if (!p && !norm) return [];
    const rows = await db()
      .select({ name: receiptItems.name, qty: receiptItems.qty, total: receiptItems.lineTotalCents, qn: receiptItems.quantityNorm, un: receiptItems.unitNorm, merchant: receipts.merchant, at: receipts.purchasedAt })
      .from(receiptItems).innerJoin(receipts, eq(receipts.id, receiptItems.receiptId))
      .where(and(p ? eq(receiptItems.productId, p.id) : eq(receiptItems.nameNorm, norm), gte(receipts.purchasedAt, since)))
      .orderBy(desc(receipts.purchasedAt));
    const newest = new Map<string, (typeof rows)[number]>();
    for (const r of rows) {
      const store = priceStoreOf(r.merchant);
      if (store && !newest.has(store) && r.qty > 0 && r.total > 0) newest.set(store, r); // a refund, a deposit or an empty quantity is no price
    }
    return [...newest].map(([store, r]): Quote => {
      const priceCents = Math.round(r.total / r.qty);
      const sizeNorm = r.qn && r.un ? r.qn / r.qty : null;
      return {
        store, title: r.name, sizeNorm, unit: (r.un as Quote['unit']) ?? null, priceCents, unitPriceCents: sizeNorm ? Math.round(priceCents / sizeNorm) : null,
        kind: 'receipt', sourceId: 'receipts', fetchedAt: r.at,
      };
    });
  }

  return {
    id: 'receipts',
    kind: 'receipt',
    get stores() { return priceStoreIds(); },
    searchAll: all,
    async search(q, store, d) { return (await all(q, d)).filter((x) => x.store === store); },
  };
}

export const source = createReceiptPriceSource();
```

(`receipt_items.name_norm` is `nameNorm(name)` of the printed name, filled on insert; `receipts.purchasedAt` is an ISO text, so the `gte` on ISO strings is chronological.)

- [ ] **Step 4: Run to verify they pass**

Run: `npx jest src/integrations/prices src/engine src/services/shopping src/hooks/__tests__/queryKeys.test.ts && npx tsc --noEmit`
Expected: PASS, including `prices/__tests__/registry.test.ts` (config and adapters agree: `receipts` has an adapter) and the boundary test (the adapter folder is under `providers/`).

- [ ] **Step 5: Commit**

```bash
git add src config
git commit -m "feat(prices): the owner's receipts as a price source (the grocery price for a shop with no open data)" -m "Co-Authored-By: Claude Sonnet 5.5 <noreply@anthropic.com>"
```

---

### Task 3: Estimates, per-shop totals and the plans' estimated mark

**Files:**
- Create: `src/engine/estimate.ts`, `src/engine/basketTotals.ts`
- Modify: `src/engine/plans.ts`, `src/services/shopping/prices.ts` (`buildPriceModel`, `StoreLine`, `ItemPrice`, `PriceModel`)
- Test: `src/engine/__tests__/estimate.test.ts`, `src/engine/__tests__/basketTotals.test.ts`, `src/engine/__tests__/plans.test.ts` (extend and fix), `src/services/shopping/__tests__/prices.test.ts` (extend)

**Interfaces:**
- Consumes: `PlanItem`, `plans` (extended), `Quote`, `Judged`, `pickPerSource`, `crossCheck`, `priceFor`.
- Produces:
  - `estimate.ts`: `MIN_REAL_ITEMS = 3`, `MIN_COVERAGE = 0.4`, `MIN_COMPARABLE = 3`, `LEVEL_MIN = 0.6`, `LEVEL_MAX = 1.4`; `interface EstimateItem { itemId: number; real: ReadonlyMap<string, number>; blocked?: ReadonlySet<string> }`; `estimateMissing(items: EstimateItem[], stores: readonly string[]): Map<number, Map<string, number>>`
  - `plans.ts`: `PlanItem.estimated?: ReadonlySet<string>`; `Plan.estimatedItems: number`; a real price wins a tie against an estimated one
  - `basketTotals.ts`: `SPLIT_MIN_CENTS = 50`; `interface ShopTotal { store: string; totalCents: number; priced: number; estimated: number; missing: number }`; `shopTotals(items: PlanItem[]): ShopTotal[]`; `splitSaving(p: Record<PlanKind, Plan>): number | null`
  - `prices.ts`: `StoreLine.estimated?: boolean`; `PriceModel.totals: ShopTotal[]`, `PriceModel.splitSavingCents: number | null`; `ItemPrice.best` is the cheapest **real** line

- [ ] **Step 1: Write the failing engine tests**

`src/engine/__tests__/estimate.test.ts`:

```ts
import { estimateMissing, type EstimateItem } from '../estimate';

const item = (itemId: number, real: Record<string, number>, blocked: string[] = []): EstimateItem => ({ itemId, real: new Map(Object.entries(real)), blocked: new Set(blocked) });
const stores = ['s1', 's2', 's3'];

test('a missing price is the average of the others times the shop\'s price level', () => {
  // s3 is always 3/7 cheaper than the others' average; D has no s3 price: (400 + 440) / 2 x 6/7 = 360
  const items = [item(1, { s1: 100, s2: 110, s3: 90 }), item(2, { s1: 200, s2: 220, s3: 180 }), item(3, { s1: 300, s2: 330, s3: 270 }), item(4, { s1: 400, s2: 440 })];
  expect(estimateMissing(items, stores)).toEqual(new Map([[4, new Map([['s3', 360]])]]));
});

test('the demo list: the expected single estimate, and no estimate where the shop has an alternative product', () => {
  const items = [
    item(1, { ah: 189, lidl: 169, jumbo: 189 }), item(2, { ah: 179, lidl: 149, jumbo: 169 }), item(3, { ah: 159, lidl: 135 }), item(4, { ah: 487, lidl: 599, jumbo: 629 }),
    item(5, { ah: 289, lidl: 249, jumbo: 279 }), item(6, { ah: 248, lidl: 198, jumbo: 230 }), item(7, { ah: 400, lidl: 300, jumbo: 350 }), item(8, { ah: 1297, lidl: 1049, jumbo: 1235 }),
    item(9, { ah: 159, jumbo: 129 }, ['lidl']), item(10, { ah: 499, lidl: 379, jumbo: 459 }), item(11, { ah: 289, lidl: 219, jumbo: 249 }), item(12, {}),
  ];
  expect(estimateMissing(items, ['ah', 'jumbo', 'lidl'])).toEqual(new Map([[3, new Map([['jumbo', 152]])]]));
});

test('a shop with fewer than 3 real items, or under 40 % of the priced ones, is never estimated', () => {
  const few = [item(1, { s1: 100, s2: 110 }), item(2, { s1: 200, s2: 220, s3: 180 }), item(3, { s1: 300, s2: 330, s3: 270 })];
  expect(estimateMissing(few, stores).has(1)).toBe(false); // s3 has 2 real items
  const sparse = Array.from({ length: 10 }, (_, i) => item(i + 1, i < 3 ? { s1: 100, s2: 100, s3: 100 } : { s1: 100, s2: 100 }));
  expect(estimateMissing(sparse, stores).size).toBe(0); // s3 covers 3 of 10 = 30 %
});

test('a lone price is estimated from the one other shop at level 1 (fewer than 3 comparable items); the level is clamped to 1.4', () => {
  const lone = [item(1, { s1: 100 }), item(2, { s1: 100, s2: 100 }), item(3, { s1: 100, s2: 100 }), item(4, { s1: 100, s2: 100 }), item(5, { s2: 500 })];
  expect(estimateMissing(lone, ['s1', 's2']).get(1)?.get('s2')).toBe(100);
  const clamp = [item(1, { s1: 100, s2: 300 }), item(2, { s1: 100, s2: 300 }), item(3, { s1: 100, s2: 300 }), item(4, { s1: 100 })];
  expect(estimateMissing(clamp, ['s1', 's2']).get(4)?.get('s2')).toBe(140); // 100 x 3 would be 300; the level is clamped to 1.4
});
```

`src/engine/__tests__/basketTotals.test.ts`:

```ts
import { shopTotals, splitSaving } from '../basketTotals';
import { plans, type PlanItem } from '../plans';

const pi = (itemId: number, per: Record<string, number>, est: string[] = []): PlanItem => ({ itemId, perStore: new Map(Object.entries(per)), estimated: new Set(est) });

// the demo list after estimates (see the Task 3 figures): jumbo 40,70 with one estimate, ah 41,95, lidl 34,46 missing one
const demo = [
  pi(1, { ah: 189, lidl: 169, jumbo: 189 }), pi(2, { ah: 179, lidl: 149, jumbo: 169 }), pi(3, { ah: 159, lidl: 135, jumbo: 152 }, ['jumbo']), pi(4, { ah: 487, lidl: 599, jumbo: 629 }),
  pi(5, { ah: 289, lidl: 249, jumbo: 279 }), pi(6, { ah: 248, lidl: 198, jumbo: 230 }), pi(7, { ah: 400, lidl: 300, jumbo: 350 }), pi(8, { ah: 1297, lidl: 1049, jumbo: 1235 }),
  pi(9, { ah: 159, jumbo: 129 }), pi(10, { ah: 499, lidl: 379, jumbo: 459 }), pi(11, { ah: 289, lidl: 219, jumbo: 249 }), pi(12, {}),
];

test('shops with the whole list first, cheapest first; then the ones missing items', () => {
  expect(shopTotals(demo)).toEqual([
    { store: 'jumbo', totalCents: 4070, priced: 10, estimated: 1, missing: 0 },
    { store: 'ah', totalCents: 4195, priced: 11, estimated: 0, missing: 0 },
    { store: 'lidl', totalCents: 3446, priced: 10, estimated: 0, missing: 1 },
  ]);
});

test('the plans carry the estimated count, and the split saving is the best single shop minus the best two shops', () => {
  const p = plans(demo, 'ah');
  expect(p.one_store).toMatchObject({ totalCents: 4070, estimatedItems: 1 });
  expect(p.two_stores).toMatchObject({ totalCents: 3493, estimatedItems: 0 });
  expect(p.per_item).toMatchObject({ totalCents: 3463, estimatedItems: 0 });
  expect(splitSaving(p)).toBe(577);
});

test('no split saving when two shops cost the same as one, or save under 50 cents', () => {
  const one = [pi(1, { s1: 100, s2: 120 }), pi(2, { s1: 100, s2: 120 }), pi(3, { s1: 100, s2: 120 })];
  expect(splitSaving(plans(one, null))).toBeNull();
  const small = [pi(1, { s1: 100, s2: 130 }), pi(2, { s1: 100, s2: 130 }), pi(3, { s1: 130, s2: 100 })];
  expect(splitSaving(plans(small, null))).toBeNull(); // saves 30
});

test('an estimated price never beats a real one at the same price', () => {
  const tie = [pi(1, { s1: 100, s2: 100 }, ['s1']), pi(2, { s1: 100, s2: 100 }, ['s1']), pi(3, { s1: 100, s2: 100 }, ['s1'])]; // the estimated shop sorts first
  const p = plans(tie, null);
  expect(p.per_item.estimatedItems).toBe(0);
  expect(p.one_store.estimatedItems).toBe(0);
});
```

- [ ] **Step 2: Run to verify they fail**

Run: `npx jest src/engine/__tests__/estimate.test.ts src/engine/__tests__/basketTotals.test.ts`
Expected: FAIL (`Cannot find module '../estimate'`).

- [ ] **Step 3: Implement the engine**

`src/engine/estimate.ts`:

```ts
// A missing price is estimated (spec 2026-10-05 §10; Checkjebon does the same: "a price estimate is used based on the average price
// for that product among other supermarkets"). Pure, integer cents. The average is scaled by the shop's own price level, so a discount
// shop that lacks many products is not guessed dear, and the guesses are bounded so a shop that lacks most of the list never wins on them.
export const MIN_REAL_ITEMS = 3; // a shop needs real prices for at least this many items ...
export const MIN_COVERAGE = 0.4; // ... and for this share of the priced items
export const MIN_COMPARABLE = 3; // items both a shop and the others price, to trust its level
export const LEVEL_MIN = 0.6;
export const LEVEL_MAX = 1.4;

export interface EstimateItem {
  itemId: number;
  /** shop -> counted price in cents for the item's quantity */
  real: ReadonlyMap<string, number>;
  /** shops that have an "alternative" product for the item: shown to the owner, never estimated over */
  blocked?: ReadonlySet<string>;
}

const mean = (xs: number[]) => xs.reduce((a, b) => a + b, 0) / xs.length;
const median = (xs: number[]) => {
  const s = [...xs].sort((a, b) => a - b);
  return s.length % 2 ? s[(s.length - 1) / 2] : (s[s.length / 2 - 1] + s[s.length / 2]) / 2;
};

export function estimateMissing(items: EstimateItem[], stores: readonly string[]): Map<number, Map<string, number>> {
  const priced = items.filter((i) => i.real.size > 0);
  const out = new Map<number, Map<string, number>>();
  for (const store of stores) {
    const mine = priced.filter((i) => i.real.has(store));
    if (mine.length < MIN_REAL_ITEMS || mine.length / priced.length < MIN_COVERAGE) continue;
    const others = (i: EstimateItem) => [...i.real].filter(([s]) => s !== store).map(([, c]) => c);
    const ratios = mine.flatMap((i) => (others(i).length ? [i.real.get(store)! / mean(others(i))] : []));
    const level = ratios.length >= MIN_COMPARABLE ? Math.min(LEVEL_MAX, Math.max(LEVEL_MIN, median(ratios))) : 1;
    for (const i of priced) {
      if (i.real.has(store) || i.blocked?.has(store) || !others(i).length) continue;
      const m = out.get(i.itemId) ?? new Map<string, number>();
      m.set(store, Math.round(mean(others(i)) * level));
      out.set(i.itemId, m);
    }
  }
  return out;
}
```

`src/engine/plans.ts`: change the types and `build`:

```ts
export interface PlanItem { itemId: number; perStore: ReadonlyMap<string, number>; /** shops whose price for this item is an estimate */ estimated?: ReadonlySet<string> }
export type PlanKind = 'per_item' | 'one_store' | 'two_stores';
export interface Plan { totalCents: number; priced: number; unpriced: number; savingCents: number | null; byStore: Record<string, number[]>; notHere: number[]; /** items whose chosen price is an estimate */ estimatedItems: number }
```
In `best()` add the estimated count to the sort: `.sort((a, b) => a.p.totalCents - b.p.totalCents || a.p.estimatedItems - b.p.estimatedItems || used(a.p) - used(b.p) || (a.key < b.key ? -1 : a.key > b.key ? 1 : 0))`, so equal totals prefer the plan that guesses less. In `build`: add `let estimatedItems = 0;`, a helper `const est = (it: PlanItem, s: string) => it.estimated?.has(s) === true;`, change the pick condition to

```ts
      if (c !== undefined && (pick === null || c < it.perStore.get(pick)! || (c === it.perStore.get(pick)! && est(it, pick) && !est(it, s)))) pick = s;
```
and after `total += it.perStore.get(pick)!;` add `if (est(it, pick)) estimatedItems++;`; return `{ …, notHere, estimatedItems }`. In `plans()` the `zero` plan comes from `build`, so it carries `estimatedItems: 0`.

`src/engine/basketTotals.ts`:

```ts
import type { Plan, PlanItem, PlanKind } from './plans';

// The whole basket per shop (spec 2026-10-05 §10): the total at each shop, the shop covering the whole list for least first, and what
// splitting over two shops saves against the best single shop. Pure, integer cents.
/** A saving under this is not worth a second stop and is not shown. */
export const SPLIT_MIN_CENTS = 50;

export interface ShopTotal { store: string; totalCents: number; priced: number; estimated: number; missing: number }

/** Per shop: the total of the items it prices (real or estimated), how many of each, how many items it lacks. Most items covered first, then the lowest total. */
export function shopTotals(items: PlanItem[]): ShopTotal[] {
  const pricedItems = items.filter((i) => i.perStore.size > 0);
  const stores = [...new Set(pricedItems.flatMap((i) => [...i.perStore.keys()]))];
  return stores
    .map((store) => {
      let totalCents = 0, priced = 0, estimated = 0;
      for (const i of pricedItems) {
        const c = i.perStore.get(store);
        if (c === undefined) continue;
        totalCents += c;
        if (i.estimated?.has(store)) estimated++; else priced++;
      }
      return { store, totalCents, priced, estimated, missing: pricedItems.length - priced - estimated };
    })
    .sort((a, b) => a.missing - b.missing || a.totalCents - b.totalCents || (a.store < b.store ? -1 : 1));
}

/** The best single shop's total minus the best two-shop plan's, when both buy the same items and it is at least SPLIT_MIN_CENTS. */
export function splitSaving(p: Record<PlanKind, Plan>): number | null {
  const one = p.one_store, two = p.two_stores;
  if (one.notHere.length !== two.notHere.length) return null;
  const saving = one.totalCents - two.totalCents;
  return saving >= SPLIT_MIN_CENTS ? saving : null;
}
```

- [ ] **Step 4: Run to verify the engine tests pass; fix the existing plan tests**

Run: `npx jest src/engine`
Expected: PASS for the new tests. The existing `src/engine/__tests__/plans.test.ts` asserts whole `Plan` objects with `toEqual`: it now fails on the new key. Run `grep -n "toEqual({ totalCents" src/engine/__tests__/plans.test.ts` and add `estimatedItems: 0` to each expected plan object, then re-run: Expected PASS.

- [ ] **Step 5: Write the failing model test**

Append to `src/services/shopping/__tests__/prices.test.ts` (read its helpers first: `sed -n 1,40p src/services/shopping/__tests__/prices.test.ts`; use its `quote()` helper for a `Quote`; the neutral store ids `s1`, `s2`, `s3` are fine in a test):

```ts
describe('estimates in the model', () => {
  const q = (store: string, priceCents: number, kind: 'file' | 'app' | 'receipt' = 'file') => ({ store, title: 'x', sizeNorm: null, unit: null, priceCents, unitPriceCents: null, kind, sourceId: kind === 'receipt' ? 'receipts' : 'f', fetchedAt: '2026-10-04T00:00:00.000Z' });
  const use = (quote: ReturnType<typeof q>) => ({ quote, verdict: 'use' as const, yes: null });
  const judged = new Map([
    [1, [use(q('s1', 100)), use(q('s2', 110)), use(q('s3', 90))]],
    [2, [use(q('s1', 200)), use(q('s2', 220)), use(q('s3', 180))]],
    [3, [use(q('s1', 300)), use(q('s2', 330)), use(q('s3', 270))]],
    [4, [use(q('s1', 400)), use(q('s2', 440))]],
  ]);
  const items = [1, 2, 3, 4].map((id) => ({ id, qty: 1 }));

  test('a store missing an item gets an estimated line; the item\'s best stays a real price', () => {
    const m = buildPriceModel(items, judged, null, '2026-10-05');
    const four = m.items.get(4)!;
    expect(four.lines.find((l) => l.store === 's3')).toMatchObject({ cents: 360, estimated: true, state: 'single', quotes: [] });
    expect(four.best).toMatchObject({ store: 's1', cents: 400 });
    expect(four.best!.estimated).toBeUndefined();
  });

  test('per-shop totals, the plans\' estimated count and no split saving when one shop buys it all', () => {
    const m = buildPriceModel(items, judged, null, '2026-10-05');
    expect(m.totals[0]).toEqual({ store: 's3', totalCents: 900, priced: 3, estimated: 1, missing: 0 });
    expect(m.plans.one_store).toMatchObject({ totalCents: 900, estimatedItems: 1 });
    expect(m.splitSavingCents).toBeNull();
  });

  test('an alternative product at a store blocks its estimate', () => {
    const blocked = new Map(judged);
    blocked.set(4, [...judged.get(4)!, { quote: q('s3', 380), verdict: 'alternative' as const, yes: null }]);
    expect(buildPriceModel(items, blocked, null, '2026-10-05').items.get(4)!.lines.some((l) => l.store === 's3')).toBe(false);
  });

  test('a receipt price counts only where the store has no store-app or price-file price', () => {
    const j = new Map(judged);
    j.set(1, [...judged.get(1)!, use(q('s1', 95, 'receipt'))]); // s1 also has a file price: the receipt is ignored
    j.set(4, [...judged.get(4)!, use(q('s3', 350, 'receipt'))]); // s3 has nothing for item 4: the receipt is its price
    const m = buildPriceModel(items, j, null, '2026-10-05');
    expect(m.items.get(1)!.lines.find((l) => l.store === 's1')).toMatchObject({ cents: 100, state: 'single' });
    expect(m.items.get(4)!.lines.find((l) => l.store === 's3')).toMatchObject({ cents: 350, state: 'single' });
    expect(m.items.get(4)!.lines.find((l) => l.store === 's3')!.estimated).toBeUndefined();
  });
});
```

- [ ] **Step 6: Run to verify it fails**

Run: `npx jest src/services/shopping/__tests__/prices.test.ts -t "estimates in the model"`
Expected: FAIL (no `estimated` line, no `totals`).

- [ ] **Step 7: Implement `buildPriceModel`**

In `src/services/shopping/prices.ts` add the imports `import { estimateMissing } from '@/engine/estimate';` and `import { shopTotals, splitSaving, type ShopTotal } from '@/engine/basketTotals';`; change the types and the function:

```ts
export interface StoreLine { store: string; cents: number; chosen: Quote; state: CheckState; offerApplied: boolean; quotes: Quote[]; /** a guess from the other shops' prices: never an item's best, never confirmed */ estimated?: boolean }
export interface ItemPrice { itemId: number; lines: StoreLine[]; best: StoreLine | null; alternatives: Quote[] }
export interface PriceModel { items: Map<number, ItemPrice>; plans: Record<PlanKind, Plan>; usual: string | null; pricedAt: string | null; totals: ShopTotal[]; splitSavingCents: number | null }
```

and replace `buildPriceModel` with:

```ts
export function buildPriceModel(items: { id: number; qty: number; unit?: Quote['unit'] }[], judged: Map<number, Judged[]>, usualKey: string | null, shoppingDay: string, wanted?: Map<number, Wanted>): PriceModel {
  const usual = usualKey != null ? priceStoreOf(usualKey) ?? usualKey : null;
  const drafts: { id: number; lines: StoreLine[]; notPicked: Quote[]; verdicts: Judged[] }[] = [];
  for (const { id, qty, unit } of items) {
    const verdicts = judged.get(id) ?? [];
    const byStore = new Map<string, Quote[]>();
    for (const j of verdicts) if (j.verdict === 'use') byStore.set(j.quote.store, [...(byStore.get(j.quote.store) ?? []), j.quote]);
    const lines: StoreLine[] = [];
    const notPicked: Quote[] = []; // counted products of a store that are not its pick: shown as alternatives
    for (const [store, counted] of byStore) {
      // The owner's receipt price is the fallback for a store with no store-app or price-file price for the item: next to a current
      // price an old receipt would only make "prices differ" noise.
      const live = counted.filter((x) => x.kind !== 'receipt');
      const all = live.length ? live : counted;
      const quotes = pickPerSource(all, wanted?.get(id));
      notPicked.push(...counted.filter((x) => !quotes.includes(x)));
      const c = crossCheck(quotes)!;
      const priced = priceFor(c.chosen, qty, shoppingDay, unit);
      lines.push({ store, cents: priced.cents, chosen: c.chosen, state: c.state, offerApplied: priced.offerApplied, quotes });
    }
    drafts.push({ id, lines, notPicked, verdicts });
  }

  // A price a store lacks is estimated (never for a store with an alternative product for the item), labelled, and kept apart from the real ones.
  const stores = [...new Set(drafts.flatMap((d) => d.lines.map((l) => l.store)))].sort();
  const estimates = estimateMissing(
    drafts.map((d) => ({ itemId: d.id, real: new Map(d.lines.map((l) => [l.store, l.cents])), blocked: new Set(d.verdicts.filter((j) => j.verdict === 'alternative').map((j) => j.quote.store)) })),
    stores,
  );
  const out = new Map<number, ItemPrice>();
  const planItems: PlanItem[] = [];
  let pricedAt: string | null = null;
  for (const d of drafts) {
    d.lines.sort((a, b) => a.cents - b.cents || (a.store < b.store ? -1 : 1));
    const best = d.lines[0] ?? null; // real lines only so far
    if (best && (pricedAt === null || best.chosen.fetchedAt > pricedAt)) pricedAt = best.chosen.fetchedAt;
    const guessed = estimates.get(d.id) ?? new Map<string, number>();
    const guesses: StoreLine[] = [...guessed].map(([store, cents]) => ({
      store, cents, estimated: true, state: 'single', offerApplied: false, quotes: [],
      chosen: { store, title: wanted?.get(d.id)?.name ?? '', sizeNorm: null, unit: null, priceCents: cents, unitPriceCents: null, kind: 'file', sourceId: 'estimate', fetchedAt: best?.chosen.fetchedAt ?? '' },
    }));
    const lines = [...d.lines, ...guesses].sort((a, b) => a.cents - b.cents || (a.store < b.store ? -1 : 1));
    out.set(d.id, { itemId: d.id, lines, best, alternatives: [...d.verdicts.filter((j) => j.verdict === 'alternative').map((j) => j.quote), ...d.notPicked] });
    planItems.push({ itemId: d.id, perStore: new Map(lines.map((l) => [l.store, l.cents])), estimated: new Set(guesses.map((g) => g.store)) });
  }
  const p = plans(planItems, usual);
  return { items: out, plans: p, usual, pricedAt, totals: shopTotals(planItems), splitSavingCents: splitSaving(p) };
}
```

(`PlanItem` is already imported from `@/engine/plans`. `choosePlan` writes `line.chosen.sourceId` as the planned source, so an estimated planned price is stored with source `estimate`.)

- [ ] **Step 8: Run to verify it passes; the callers**

Run: `npx tsc --noEmit && npx jest src/services/shopping src/engine src/components/sheets src/screens/__tests__/ListDetail.test.tsx`
Expected: PASS. `tsc` flags every place that builds a `PriceModel` or a `Plan` by hand (the demo in `src/data/demo/listPrices.ts` goes through `buildPriceModel`, so it is untouched); a hand-built `Plan` in a test needs `estimatedItems: 0`.

- [ ] **Step 9: Commit**

```bash
git add src/engine src/services/shopping
git commit -m "feat(shopping): estimated prices, per-shop totals and the split saving in the price model" -m "Co-Authored-By: Claude Sonnet 5.5 <noreply@anthropic.com>"
```

---

### Task 4: One lookup: a product's cheapest shop

**Files:**
- Create: `src/services/shopping/cheapest.ts`
- Modify (if C7 landed): `src/services/afford/cheaper.ts`
- Test: `src/services/shopping/__tests__/cheapest.test.ts`

**Interfaces:**
- Consumes: `cachedQuotesFor`, `toQuote`, `readVerdicts`, `buildPriceModel`, `priceSources`, `itemNorm`, `config.limits.quoteTtlHours`.
- Produces: `interface ShopPrice { store: string; priceCents: number; kind: PriceKind; seenAt: string }`; `pricesForProduct(db: Db, p: { name: string; unit?: 'kg' | 'l' | 'pc' | null }, now: Date, o?: { sources?: PriceSource[] }): Promise<ShopPrice[]>` (cheapest first, one per shop; `sources` is for tests, default the registry's); `cheapestShopFor(db: Db, p: { name: string; unit?: 'kg' | 'l' | 'pc' | null }, now: Date, o?: { sources?: PriceSource[] }): Promise<ShopPrice | null>`.

- [ ] **Step 1: Write the failing test**

`src/services/shopping/__tests__/cheapest.test.ts`:

```ts
import { makeTestDb } from '@/data/__tests__/testDb';
import { seedTaxonomy } from '@/data/seed';
import { products, receiptItems, receipts, subcategories } from '@/data/schema';
import { saveQuotes } from '@/data/repos/shopping';
import { itemNorm, nameNorm } from '@/normalise/item';
import { createReceiptPriceSource } from '@/integrations/prices/providers/receipts';
import { cheapestShopFor, pricesForProduct } from '../cheapest';

const NONE = { sources: [] }; // no source: the receipts adapter reads the app's own database, which a test replaces explicitly
const NOW = new Date('2026-10-05T10:00:00Z');
const quote = (store: string, priceCents: number, over: object = {}) => ({
  queryNorm: itemNorm('Halfvolle melk 2 L'), storeKey: store, sourceId: 'checkjebon', kind: 'file' as const, title: 'Halfvolle melk 2 L', sizeNorm: null, unit: null,
  priceCents, unitPriceCents: null, offerJson: null, url: null, fetchedAt: NOW.toISOString(), cachedAt: NOW.toISOString(), ...over,
});

test('the cached prices of the exact product, one per shop, the cheapest first', async () => {
  const { db } = makeTestDb();
  await saveQuotes(db, [quote('s1', 189), quote('s2', 169), quote('s2', 199, { sourceId: 'other' })]);
  const r = await pricesForProduct(db, { name: 'Halfvolle melk 2 L' }, NOW, NONE);
  expect(r.map((x) => [x.store, x.priceCents, x.kind])).toEqual([['s2', 169, 'file'], ['s1', 189, 'file']]);
  expect((await cheapestShopFor(db, { name: 'Halfvolle melk 2 L' }, NOW, NONE))!.store).toBe('s2');
});

test('another product found at a shop is not that product\'s price', async () => {
  const { db } = makeTestDb();
  await saveQuotes(db, [quote('s1', 189), quote('s2', 99, { title: 'Chocolademelk 2 L' })]);
  expect((await pricesForProduct(db, { name: 'Halfvolle melk 2 L' }, NOW, NONE)).map((x) => x.store)).toEqual(['s1']);
});

test('the owner\'s receipts fill a shop that has no cached price, and never replace one that has', async () => {
  const { db } = makeTestDb();
  await seedTaxonomy(db);
  const [sub] = await db.select().from(subcategories).limit(1);
  const [p] = await db.insert(products).values({ subcategoryId: sub.id, canonicalName: 'Halfvolle melk 2 L', unit: 'l', createdAt: 'x' }).returning({ id: products.id });
  const [r] = await db.insert(receipts).values({ source: 'photo', merchant: 'Lidl Utrecht', store: 'Lidl Utrecht', purchasedAt: '2026-09-20T12:00:00.000Z', totalCents: 0, status: 'confirmed', createdAt: 'x' }).returning({ id: receipts.id });
  await db.insert(receiptItems).values({ receiptId: r.id, name: 'Halfvolle melk 2 L', nameNorm: nameNorm('Halfvolle melk 2 L'), productId: p.id, qty: 1, lineTotalCents: 149 });
  await saveQuotes(db, [quote('s1', 189)]);
  const out = await pricesForProduct(db, { name: 'Halfvolle melk 2 L', unit: 'l' }, NOW, { sources: [createReceiptPriceSource({ db: () => db })] });
  expect(out.map((x) => [x.store, x.priceCents, x.kind])).toEqual([['lidl', 149, 'receipt'], ['s1', 189, 'file']]);
});

test('nothing known: no prices and no cheapest shop; quotes past the time to live are not used', async () => {
  const { db } = makeTestDb();
  await saveQuotes(db, [quote('s1', 189, { cachedAt: '2026-09-01T00:00:00.000Z', fetchedAt: '2026-09-01T00:00:00.000Z' })]);
  expect(await pricesForProduct(db, { name: 'Halfvolle melk 2 L' }, NOW, NONE)).toEqual([]);
  expect(await cheapestShopFor(db, { name: 'Halfvolle melk 2 L' }, NOW, NONE)).toBeNull();
});
```

- [ ] **Step 2: Run to verify it fails**

Run: `npx jest src/services/shopping/__tests__/cheapest.test.ts`
Expected: FAIL, `Cannot find module '../cheapest'`.

- [ ] **Step 3: Implement**

`src/services/shopping/cheapest.ts`:

```ts
import type { Db } from '@/data/db';
import { cachedQuotesFor } from '@/data/repos/shopping';
import type { PriceKind, Quote } from '@/engine/priceTypes';
import { priceSources } from '@/integrations/prices';
import type { PriceSource } from '@/integrations/prices/types';
import { itemNorm } from '@/normalise/item';
import config from '../../../config/prices.json';
import { readVerdicts } from './equivalence';
import { toQuote } from './priceCheck';
import { buildPriceModel } from './prices';

// "Product -> its cheapest shop feeds the list and Can I afford it?" (spec 2026-10-05 §10): the one lookup. It reads what a price check
// cached (with the verdicts that say a found product is the wanted one) and the owner's own receipts; it never asks the network, so a
// tap never waits. A cached price (store app or price file) wins over a receipt at the same shop, as in the list's own model.
export interface ShopPrice { store: string; priceCents: number; kind: PriceKind; seenAt: string }
type Product = { name: string; unit?: 'kg' | 'l' | 'pc' | null };

export async function pricesForProduct(db: Db, p: Product, now: Date, o: { sources?: PriceSource[] } = {}): Promise<ShopPrice[]> {
  const norm = itemNorm(p.name);
  if (!norm) return [];
  const since = new Date(now.getTime() - config.limits.quoteTtlHours * 3_600_000).toISOString();
  const cached: Quote[] = (await cachedQuotesFor(db, [norm], since)).map(toQuote);
  const receipts: Quote[] = [];
  for (const s of o.sources ?? priceSources()) {
    if (s.kind === 'receipt' && s.searchAll) receipts.push(...(await s.searchAll({ text: p.name, product: { name: p.name, unit: p.unit ?? null, sizeNorm: null } }, { fetch: globalThis.fetch, now })));
  }
  const wanted = new Map([[0, { name: p.name, unit: p.unit ?? null, sizeNorm: null }]]);
  const found = new Map([[0, [...cached, ...receipts]]]);
  const judged = await readVerdicts(db, wanted, found);
  // a receipt is an exact product by construction (found by the product or its own name): it counts
  const verdicts = (judged.get(0) ?? []).map((j) => (j.quote.kind === 'receipt' ? { ...j, verdict: 'use' as const } : j));
  const model = buildPriceModel([{ id: 0, qty: 1, unit: p.unit ?? null }], new Map([[0, verdicts]]), null, now.toISOString().slice(0, 10), wanted);
  return (model.items.get(0)?.lines ?? [])
    .filter((l) => !l.estimated)
    .map((l) => ({ store: l.store, priceCents: l.cents, kind: l.chosen.kind, seenAt: l.chosen.fetchedAt }))
    .sort((a, b) => a.priceCents - b.priceCents || (a.store < b.store ? -1 : 1));
}

export async function cheapestShopFor(db: Db, p: Product, now: Date, o: { sources?: PriceSource[] } = {}): Promise<ShopPrice | null> {
  return (await pricesForProduct(db, p, now, o))[0] ?? null;
}
```

- [ ] **Step 4: Run to verify it passes**

Run: `npx jest src/services/shopping/__tests__/cheapest.test.ts src/integrations/prices/__tests__/boundary.test.ts`
Expected: PASS (the service reads sources through the registry only; no adapter import, no shop id literal; `receipt` is a kind, not an id).

- [ ] **Step 5: Re-point "Can I afford it?"'s cheaper shop (only when C7 has landed)**

Run: `ls src/services/afford/cheaper.ts`
Expected when C7 landed: the file exists. Replace the body of `cheaperShop` in it by:

```ts
import { cheapestShopFor } from '@/services/shopping/cheapest';
import { priceStoreOf } from '@/integrations/prices';

const CHEAPER_BY = 0.97; // at least 3 % below the typed price

export async function cheaperShop(db: Db, text: string, amountCents: number, now: Date, o?: { sources?: PriceSource[] }): Promise<{ store: string; cents: number } | null> {
  if (!text.trim() || amountCents <= 0) return null;
  const best = await cheapestShopFor(db, { name: text }, now, o);
  return best && best.priceCents < amountCents * CHEAPER_BY ? { store: priceStoreOf(best.store) ?? best.store, cents: best.priceCents } : null;
}
```
(drop the now-unused imports) (add `import type { PriceSource } from '@/integrations/prices/types';`), change C7's three cheaper tests to pass `{ sources: [] }` as the fifth argument (they have no receipts database), and run `npx jest src/services/afford`: Expected PASS (the tests use exact titles, so the verdicts count them). If `src/services/afford` does not exist, skip this step.

- [ ] **Step 6: Commit**

```bash
git add src/services
git commit -m "feat(shopping): cheapestShopFor, the one lookup for a product's cheapest shop" -m "Co-Authored-By: Claude Sonnet 5.5 <noreply@anthropic.com>"
```

---

### Task 5: The best shop saved on each list, for the Shopping root

**Files:**
- Modify: `src/data/schema.ts` (`shoppingLists.bestJson`)
- Create: `src/data/migrations/00NN_shopping_lists_best.sql` (generated), meta; modify `src/data/migrations/migrations.js`
- Modify: `src/data/repos/shopping.ts` (`setListBest`), `src/hooks/useLists.ts` (`ListCard.best`)
- Create: `src/services/shopping/listBest.ts`
- Modify: `src/hooks/usePriceCheck.ts` (write after a check)
- Test: `src/data/repos/__tests__/shoppingBest.test.ts`, `src/services/shopping/__tests__/listBest.test.ts`, `src/hooks/__tests__/useListsBest.test.ts`

**Interfaces:**
- Consumes: `buildPriceModel`, `cachedListQuotes`, `readVerdicts`, `usualStore` (Task 3 and existing).
- Produces: `shopping_lists.best_json` (text, nullable); `interface ListBest { store: string; cents: number; estimated: boolean; splitSavingCents: number | null; items: number; at: string }`; `setListBest(db: Db, id: number, best: ListBest | null, now: Date): Promise<void>`; `parseBest(json: string | null): ListBest | null`; `refreshListBest(db: Db, listId: number, now: Date): Promise<ListBest | null>`; `ListCard.best: { store: string; cents: number; estimated: boolean } | null` (set only while `best.items === total`).

- [ ] **Step 1: Write the failing tests**

`src/data/repos/__tests__/shoppingBest.test.ts`:

```ts
import { makeTestDb } from '@/data/__tests__/testDb';
import { createList, getList, setListBest, parseBest } from '../shopping';

const NOW = new Date('2026-10-05T10:00:00Z');
const BEST = { store: 's1', cents: 4070, estimated: true, splitSavingCents: 577, items: 11, at: NOW.toISOString() };

test('the best shop is saved on the list and read back; null clears it', async () => {
  const { db } = makeTestDb();
  const id = await createList(db, { name: 'Weekly', rhythm: 'week', startsOn: '2026-10-05', endsOn: '2026-10-11', stores: [] }, NOW);
  await setListBest(db, id, BEST, NOW);
  expect(parseBest((await getList(db, id))!.bestJson)).toEqual(BEST);
  await setListBest(db, id, null, NOW);
  expect(parseBest((await getList(db, id))!.bestJson)).toBeNull();
});

test('a malformed saved figure reads as none', () => {
  expect(parseBest('{')).toBeNull();
  expect(parseBest('{"store":1}')).toBeNull();
  expect(parseBest(null)).toBeNull();
});
```

`src/services/shopping/__tests__/listBest.test.ts`:

```ts
import { makeTestDb } from '@/data/__tests__/testDb';
import { addItem, createList, getList, parseBest, saveQuotes } from '@/data/repos/shopping';
import { priceStoreIds } from '@/integrations/prices';
import { itemNorm } from '@/normalise/item';
import { refreshListBest } from '../listBest';

const NOW = new Date('2026-10-05T10:00:00Z');
const [a, b] = priceStoreIds(); // two real price stores: a list's quotes only count for stores it compares in
const quote = (text: string, store: string, priceCents: number) => ({
  queryNorm: itemNorm(text), storeKey: store, sourceId: 'checkjebon', kind: 'file' as const, title: text, sizeNorm: null, unit: null, priceCents, unitPriceCents: null,
  offerJson: null, url: null, fetchedAt: NOW.toISOString(), cachedAt: NOW.toISOString(),
});

test('after a check, the list keeps its best shop, its total and the item count', async () => {
  const { db } = makeTestDb();
  const id = await createList(db, { name: 'Weekly', rhythm: 'week', startsOn: '2026-10-05', endsOn: '2026-10-11', stores: [a, b] }, NOW);
  for (const t of ['melk', 'brood']) await addItem(db, { listId: id, text: t, productId: null, origin: 'typed' }, NOW);
  await saveQuotes(db, [quote('melk', a, 100), quote('melk', b, 120), quote('brood', a, 200), quote('brood', b, 180)]);
  const best = await refreshListBest(db, id, NOW);
  expect(best).toMatchObject({ store: a, cents: 300, estimated: false, items: 2 });
  expect(parseBest((await getList(db, id))!.bestJson)).toEqual(best);
});

test('no cached prices clears it', async () => {
  const { db } = makeTestDb();
  const id = await createList(db, { name: 'Weekly', rhythm: 'week', startsOn: '2026-10-05', endsOn: '2026-10-11', stores: [a] }, NOW);
  await addItem(db, { listId: id, text: 'melk', productId: null, origin: 'typed' }, NOW);
  expect(await refreshListBest(db, id, NOW)).toBeNull();
});
```

(The equivalence step keeps a found product only when its title equals the wanted name with the same unit and size: the titles equal the typed text, so every quote is `use`. `a` and `b` are two chain ids from the registry, so the test names no shop.)

`src/hooks/__tests__/useListsBest.test.ts`:

```ts
import { loadOpenLists } from '../useLists';
import { makeTestDb } from '@/data/__tests__/testDb';
import { addItem, createList, setListBest } from '@/data/repos/shopping';

const NOW = new Date('2026-10-05T10:00:00Z');
const best = (items: number) => ({ store: 's1', cents: 4070, estimated: true, splitSavingCents: null, items, at: NOW.toISOString() });

test('a list card shows its best shop only while its item count still matches', async () => {
  const { db } = makeTestDb();
  const id = await createList(db, { name: 'Weekly', rhythm: 'week', startsOn: '2026-10-05', endsOn: '2026-10-11', stores: [] }, NOW);
  for (const t of ['a', 'b']) await addItem(db, { listId: id, text: t, productId: null, origin: 'typed' }, NOW);
  await setListBest(db, id, best(2), NOW);
  expect((await loadOpenLists(db))[0].best).toEqual({ store: 's1', cents: 4070, estimated: true });
  await addItem(db, { listId: id, text: 'c', productId: null, origin: 'typed' }, NOW);
  expect((await loadOpenLists(db))[0].best).toBeNull();
});
```

- [ ] **Step 2: Run to verify they fail**

Run: `npx jest src/data/repos/__tests__/shoppingBest.test.ts src/services/shopping/__tests__/listBest.test.ts src/hooks/__tests__/useListsBest.test.ts`
Expected: FAIL (no `bestJson`, no functions).

- [ ] **Step 3: Implement**

`src/data/schema.ts`, in `shoppingLists` after `updatedAt`:

```ts
  bestJson: text('best_json'), // the cheapest shop for the whole list as the last price check found it (ListBest); local only, never shared
```
Run `npx drizzle-kit generate --name shopping_lists_best` (one `ALTER TABLE shopping_lists ADD best_json text` statement), and add the file to `migrations.js` as the previous one is.

`src/data/repos/shopping.ts`, append:

```ts
export interface ListBest { store: string; cents: number; estimated: boolean; splitSavingCents: number | null; items: number; at: string }

/** The saved best shop of a list, or null when it is missing or not the shape this app writes. */
export function parseBest(json: string | null): ListBest | null {
  if (!json) return null;
  try {
    const b = JSON.parse(json) as Partial<ListBest>;
    return typeof b.store === 'string' && typeof b.cents === 'number' && typeof b.estimated === 'boolean' && typeof b.items === 'number' && typeof b.at === 'string'
      ? { store: b.store, cents: b.cents, estimated: b.estimated, splitSavingCents: typeof b.splitSavingCents === 'number' ? b.splitSavingCents : null, items: b.items, at: b.at } : null;
  } catch { return null; }
}

/** Saved after a price check (null clears it). Local only: it touches neither updated_at nor the sharing log. */
export async function setListBest(db: Db, id: number, best: ListBest | null, _now: Date): Promise<void> {
  await db.update(shoppingLists).set({ bestJson: best ? JSON.stringify(best) : null }).where(eq(shoppingLists.id, id));
}
```
(`ListRow` is the table's inferred row, so `bestJson` appears on `List` automatically.)

`src/services/shopping/listBest.ts`:

```ts
import type { Db } from '@/data/db';
import { setListBest, type ListBest } from '@/data/repos/shopping';
import { readVerdicts } from './equivalence';
import { buildPriceModel, cachedListQuotes } from './prices';
import { usualStore } from './usualStore';
import { amsterdamDay } from '@/lib/dates';

/**
 * After a price check: the cheapest shop for the whole list, saved on the list for the Shopping root (which never recomputes prices).
 * Null (and cleared) when nothing is priced. Reads only the cache and the verdicts the check just kept.
 */
export async function refreshListBest(db: Db, listId: number, now: Date): Promise<ListBest | null> {
  const { items, wanted, found } = await cachedListQuotes(db, listId, now);
  let best: ListBest | null = null;
  if (found.size) {
    const judged = await readVerdicts(db, wanted, found);
    const today = amsterdamDay(now);
    const model = buildPriceModel(items.map((i) => ({ id: i.id, qty: i.qty, unit: i.unit })), judged, await usualStore(db, today), today, wanted);
    const top = model.totals[0];
    if (top) best = { store: top.store, cents: top.totalCents, estimated: top.estimated > 0, splitSavingCents: model.splitSavingCents, items: items.length, at: now.toISOString() };
  }
  await setListBest(db, listId, best, now);
  return best;
}
```

`src/hooks/usePriceCheck.ts`: in the mutation, right after `await judgeEquivalence(db, wanted, r.quotes, { fetch: globalThis.fetch });` add `await refreshListBest(db, id, now);` with `import { refreshListBest } from '@/services/shopping/listBest';`; also invalidate `listEdit` readers of the lists root: change `onSettled` to `invalidate(client, 'listPrices')` plus `void invalidate(client, 'listEdit')` (the lists root reads `lists`).

`src/hooks/useLists.ts`: extend `ListCard` with `best: { store: string; cents: number; estimated: boolean } | null`, and in `cards()` add

```ts
    const b = parseBest(l.bestJson);
    return { …existing…, best: b && b.items === (p?.total ?? 0) ? { store: b.store, cents: b.cents, estimated: b.estimated } : null };
```
(import `parseBest` with the other shopping repo imports.) The demo (`DEMO_LISTS`) is edited in Task 7.

- [ ] **Step 4: Run to verify they pass; the perf budget**

Run: `npx jest --clearCache && npx jest src/data/repos/__tests__/shoppingBest.test.ts src/services/shopping src/hooks/__tests__/useListsBest.test.ts src/sharing && npx drizzle-kit generate --name verify_noop`
Expected: PASS (the sharing tests confirm `best_json` is not in the `list` allowlist: it never leaves the phone); the last command creates no file. Then `npx jest --runInBand --testPathIgnorePatterns=/node_modules/ src/hooks/__tests__/hooks.perf.test.ts`: `useLists` unchanged in statements (the column rides on the lists select).

- [ ] **Step 5: Commit**

```bash
git add src
git commit -m "feat(shopping): a list keeps its best shop from the last price check" -m "Co-Authored-By: Claude Sonnet 5.5 <noreply@anthropic.com>"
```

---

### Task 6: Prototype frames, strings and references

**Files:**
- Modify: `prototype/parts/areas/shopping-screens.html` (`s-shopping`, renamed from `s-lists` by C2, `s-list-detail-prices`), `prototype/parts/areas/shopping-sheets.html` (`sh-plan`, `sh-list-stores`, `sh-list-item`, new `sh-item-prices-estimated`), `prototype/parts/areas/settings-screens.html` (`s-settings-about`)
- Modify: `prototype/parts/10-extra-i18n.html`
- Modify: `tools/design-sync/tests/routes.json`, `tools/design-sync/capture.mjs` only if its sheet list is hand-written (`grep -n "sh-item-prices" tools/design-sync/capture.mjs`)
- Regenerated, never hand-edited: `design/`, `theme/`, `i18n/`

**Interfaces:**
- Produces: the frame figures the app must show (Task 7): the demo list's per-shop totals (Jumbo € 40,70 with 1 estimated, Albert Heijn € 41,95, Lidl € 34,46 with 1 item missing), the split saving € 5,77, the single-store plan € 40,70 saving € 1,25 with 1 estimated, the bread's three lines, "best at Albert Heijn € 72,40" on the monthly list; sheet id `sh-item-prices-estimated`; string ids (slugs): `best-shop-for-the-whole-list`, `best`, `estimated`, `from-your-receipts`, `your-receipts`, `based-on-the-other-shops`, `best-at`, `cheapest-now`, `price-data`, `open-data-mit-licence`, `your-own-receipts`, `lidl-plus-offers-prices-from-your-own-receipts`.

- [ ] **Step 1: Which strings exist**

Run: `for k in "Best" "Estimated" "Price data" "price file" "Best plan" "Cheapest now" "Lidl Plus offers · prices from the price file"; do printf "%s: " "$k"; grep -c "'$k':" prototype/parts/10-extra-i18n.html; done`
Expected: a count per key; keys with 1 or more are not repeated in Step 5.

- [ ] **Step 2: The best-shop card (list-detail-prices)**

In `s-list-detail-prices`, directly after the `plan-teaser` button (the line starting `<button class="card plan-teaser"`), insert:

```html
<div class="card" style="margin-top:12px;padding:14px 16px" data-component="ShopTotals">
  <div class="t-section">Best shop for the whole list</div>
  <div class="list" style="margin-top:8px">
    <div class="row two" data-component="ShopTotalRow"><span class="avatar store" style="--c:var(--cat-vers)">J</span><div class="main"><div class="l1"><span class="name" translate="no">Jumbo</span><span class="chip sm cat" style="--c:var(--color-brand)">Best</span></div><div class="l2"><span class="chip sm">1 estimated</span></div></div><span class="t-amount">€ 40,70</span></div>
    <div class="row two" data-component="ShopTotalRow"><span class="avatar store" style="--c:var(--cat-bezorgd)">A</span><div class="main"><div class="l1"><span class="name" translate="no">Albert Heijn</span></div></div><span class="t-amount">€ 41,95</span></div>
    <div class="row two" data-component="ShopTotalRow"><span class="avatar store" style="--c:var(--cat-koffie)">L</span><div class="main"><div class="l1"><span class="name" translate="no">Lidl</span></div><div class="l2"><span class="chip sm">1 item missing</span></div></div><span class="t-amount">€ 34,46</span></div>
  </div>
  <div class="t-meta ink-2" style="margin-top:8px">Split over 2 shops saves € 5,77</div>
</div>
```

- [ ] **Step 3: The plan sheet, the stores sheet, the item sheet, the new estimated sheet**

`sh-plan`: in the `plan-one` card change `€ 40,73` to `€ 40,70`, `<span class="money">€ 1,22</span>` to `<span class="money">€ 1,25</span>`, and after `<span>11 of 12 items priced</span>` add ` <span class="chip sm">1 estimated</span>`.

`sh-list-stores`: wherever the Lidl hint reads `Lidl Plus offers · prices from the price file`, change it to `Lidl Plus offers · prices from your own receipts` (`grep -n "prices from the price file" prototype/parts/areas/shopping-sheets.html`).

`sh-list-item` (the Halfvolle melk item): after the `last bought` meta line add

```html
            <div class="t-meta ink-2" style="margin-top:2px"><span>cheapest now</span> <span translate="no">Lidl</span> <span class="money">€ 1,69</span></div>
```

New sheet, after `sh-item-prices-differ`:

```html
        <!-- An item with an estimated price and a price from the owner's receipts: the estimate says so and why, the receipt says it is theirs. -->
        <div class="sheet" id="sh-item-prices-estimated" hidden data-component="Sheet/ItemPrices-Estimated">
          <div class="handle"></div>
          <div class="sheet-body">
            <div class="t-title" translate="no" dir="auto">Volkoren brood</div>
            <div class="t-meta ink-2" style="margin-top:4px">Cheapest now: <span translate="no">Lidl</span></div>
            <div class="list" style="margin-top:12px" data-component="ItemPrices">
              <div class="row two" data-component="PriceLine"><span class="avatar store" style="--c:var(--cat-koffie)">L</span><div class="main"><div class="l1"><span class="name" translate="no">Lidl</span></div><div class="l2"><span class="src-icons"><svg class="i" role="img" aria-label="Your receipts"><use href="#i-receipt"/></svg></span></div><div class="l3"><span translate="no" dir="auto">Volkoren brood</span> · <span>from your receipts</span> <span>3 Sep</span></div></div><span class="t-amount"><span>€ 1,35</span></span></div>
              <div class="row two" data-component="PriceLine"><span class="avatar store" style="--c:var(--cat-vers)">J</span><div class="main"><div class="l1"><span class="name" translate="no">Jumbo</span><span class="chip sm">Estimated</span></div><div class="l3"><span>based on the other shops</span></div></div><span class="t-amount"><span>€ 1,52</span></span></div>
              <div class="row two" data-component="PriceLine"><span class="avatar store" style="--c:var(--cat-bezorgd)">A</span><div class="main"><div class="l1"><span class="name" translate="no">Albert Heijn</span></div><div class="l2"><span class="src-icons"><svg class="i" role="img" aria-label="Price file"><use href="#i-file"/></svg></span></div><div class="l3"><span translate="no" dir="auto">Volkoren brood</span> · <span>price file</span> <span>12 Sep</span></div></div><span class="t-amount"><span>€ 1,59</span></span></div>
            </div>
            <p class="t-meta ink-2" style="margin:12px 4px 0">An estimate is never counted as a real price.</p>
          </div>
          <div class="sticky"><button class="btn secondary" onclick="closeSheet()">Close</button></div>
        </div>
```
(Add `An estimate is never counted as a real price.` to the strings below.)

- [ ] **Step 4: The Shopping root card and the About row**

`s-shopping` (C2 renamed `s-lists`), in the `Monthly Sep` card replace `<div class="t-amount">–</div><div class="t-small ink-2">planned</div>` with `<div class="t-amount">€ 72,40</div><div class="t-small ink-2"><span>best at</span> <span translate="no">Albert Heijn</span></div>`.

`s-settings-about` (`prototype/parts/areas/settings-screens.html`): after its last list row add

```html
<div class="row two" data-component="ListRow"><div class="main"><div class="l1"><span class="name">Price data</span></div><div class="l2"><span translate="no">Checkjebon.nl</span> · <span>open data, MIT licence</span> · <span>your own receipts</span></div></div></div>
```
(inside the same `.list` as the other rows: copy the surrounding row's wrapper markup.)

- [ ] **Step 5: Strings, routes, build, capture**

Above `/* NL anchor … */` (skip keys Step 1 found):

```js
  'Best shop for the whole list':'Beste winkel voor de hele lijst','Best':'Beste','Estimated':'Geschat','1 estimated':'1 geschat','1 item missing':'1 product ontbreekt',
  'Split over 2 shops saves € 5,77':'Verdelen over 2 winkels bespaart € 5,77','from your receipts':'van je bonnen','Your receipts':'Je bonnen',
  'based on the other shops':'op basis van de andere winkels','An estimate is never counted as a real price.':'Een schatting telt nooit als echte prijs.',
  'best at':'beste bij','cheapest now':'nu het goedkoopst','Price data':'Prijsgegevens','open data, MIT licence':'open data, MIT-licentie','your own receipts':'je eigen bonnen',
  'Lidl Plus offers · prices from your own receipts':'Lidl Plus-aanbiedingen · prijzen van je eigen bonnen',
```
Above `/* AR anchor … */`:

```js
  'Best shop for the whole list':'أفضل متجر للقائمة كاملة','Best':'الأفضل','Estimated':'تقديري','1 estimated':'1 تقديري','1 item missing':'منتج واحد ناقص',
  'Split over 2 shops saves € 5,77':'التوزيع على متجرين يوفر € 5,77','from your receipts':'من إيصالاتك','Your receipts':'إيصالاتك',
  'based on the other shops':'بناءً على المتاجر الأخرى','An estimate is never counted as a real price.':'التقدير لا يُحتسب أبدًا كسعر حقيقي.',
  'best at':'الأفضل في','cheapest now':'الأرخص الآن','Price data':'بيانات الأسعار','open data, MIT licence':'بيانات مفتوحة، رخصة MIT','your own receipts':'إيصالاتك الخاصة',
  'Lidl Plus offers · prices from your own receipts':'عروض Lidl Plus · أسعار من إيصالاتك الخاصة',
```

The composed sentences (a Dutch rule above `/* RULES anchor … */`, its Arabic partner at the same index above `/* AR_RULES anchor … */`):

```js
  [/^(\d+) estimated$/, '$1 geschat'],
  [/^(\d+) items missing$/, '$1 producten ontbreken'],
  [/^Split over 2 shops saves (€ [\d.,]+)$/, 'Verdelen over 2 winkels bespaart $1'],
  [/^Cheapest now: VALUE for (€ [\d.,]+)$/, 'Nu het goedkoopst: VALUE voor $1'],
```
```js
  [/^(\d+) estimated$/, '$1 تقديري'],
  [/^(\d+) items missing$/, '$1 منتجات ناقصة'],
  [/^Split over 2 shops saves (€ [\d.,]+)$/, 'التوزيع على متجرين يوفر $1'],
  [/^Cheapest now: VALUE for (€ [\d.,]+)$/, 'الأرخص الآن: VALUE بسعر $1'],
```
(the three literal frame strings `1 estimated`, `1 item missing` and `Split over 2 shops saves € 5,77` stay as dictionary entries because the frames use them verbatim; the rules serve the app's composed forms.)

`tools/design-sync/tests/routes.json`: add to `sheets` `"sh-item-prices-estimated": { "route": "/?sheet=sh-item-prices-estimated", "status": "planned", "label": "ItemPrices (estimated)" }` and, if `capture.mjs` lists sheets by hand, add the id there.

Run:
```
python prototype/build.py
node tools/design-sync/extract.mjs && node tools/design-sync/gen-theme.mjs && node tools/design-sync/gen-strings.mjs
node tools/design-sync/capture-run.mjs
node tools/design-sync/check-drift.mjs
```
Expected: no build error; `gen-strings.mjs --check` clean (every key has Dutch and Arabic; rules paired); drift 0 problems; new and changed references exist for `shopping`, `list-detail-prices`, `sh-plan`, `sh-list-item`, `sh-list-stores`, `sh-item-prices-estimated` and `settings-about` in en, nl and ar (sheets en only). Open `design/reference/ar/list-detail-prices.png`: the card's amounts do not mirror; the rows do.

- [ ] **Step 6: Commit**

```bash
git add prototype tools/design-sync design theme i18n
git commit -m "feat(shopping): prototype frames for the best-shop card, estimated and receipt prices, best at, cheapest now, price data" -m "Co-Authored-By: Claude Sonnet 5.5 <noreply@anthropic.com>"
```

---

### Task 7: The screens and sheets

**Files:**
- Create: `src/components/ShopTotals.tsx`
- Modify: `src/screens/ListDetail.tsx` (insert the card under the plan teaser, line 349), `src/components/PlanCards.tsx` / `src/components/sheets/PlanChooser.tsx` (estimated), `src/components/sheets/ItemPrices.tsx` (estimated and receipt rows), `src/components/ListItemRow.tsx` (`SubPart` sources kind), `src/services/shopping/priceText.ts` (`sourceIcons`, `estimatedChip`), `src/components/ListCard.tsx` + `src/screens/Lists.tsx` (best at), `src/components/sheets/ListItem.tsx` (cheapest now), `src/screens/settings/About.tsx` (price data row), `src/data/demo/listPrices.ts`, `src/data/demo/lists.ts`
- Modify: `src/i18n/compose.ts` (composers), `tools/design-sync/tests/routes.json` (statuses)
- Test: `src/components/__tests__/ShopTotals.test.tsx`, `src/services/shopping/__tests__/demoPrices.test.ts`, `src/screens/__tests__/ListDetail.test.tsx`, `src/screens/__tests__/Lists.test.tsx`, `src/components/sheets/__tests__/PriceSheets.test.tsx`, `src/screens/settings/__tests__/About.test.tsx` (extend each)

**Interfaces:**
- Consumes: `PriceModel.totals`, `splitSavingCents`, `StoreLine.estimated` (Task 3), `ListCard.best` (Task 5), `cheapestShopFor` (Task 4), `storeLabel`.
- Produces: composers `estimatedCount(n: number, lang?)`, `itemsMissing(n: number, lang?)`, `splitSaves(cents: number, lang?)`, `cheapestNow(store: string, cents: number, lang?)`; `ShopTotals({ rows: ShopTotalView[]; title: string; split?: string })` with `ShopTotalView { store: string; label: string; cents: number; best: boolean; chips: string[] }`; `estimatedChip(lang): Chip`.

- [ ] **Step 1: The demo reproduces the frames; write the failing figure test**

`src/services/shopping/__tests__/demoPrices.test.ts`:

```ts
import { demoPriceModel } from '@/data/demo/listPrices';

test('the demo list lands on the frames: per-shop totals, the split saving, the plans and the one estimate', () => {
  const m = demoPriceModel('prices')!;
  expect(m.totals.map((t) => [t.store, t.totalCents, t.estimated, t.missing])).toEqual([['jumbo', 4070, 1, 0], ['ah', 4195, 0, 0], ['lidl', 3446, 0, 1]]);
  expect(m.splitSavingCents).toBe(577);
  expect([m.plans.two_stores.totalCents, m.plans.two_stores.savingCents]).toEqual([3493, 702]);
  expect(m.plans.per_item.totalCents).toBe(3463);
  expect([m.plans.one_store.totalCents, m.plans.one_store.savingCents, m.plans.one_store.estimatedItems]).toEqual([4070, 125, 1]);
  expect(m.items.get(3)!.lines.find((l) => l.store === 'jumbo')).toMatchObject({ cents: 152, estimated: true });
  expect(m.items.get(3)!.best).toMatchObject({ store: 'lidl', cents: 135 });
});
```

Run: `npx jest src/services/shopping/__tests__/demoPrices.test.ts`
Expected: FAIL (the demo still gives Jumbo a bread price: totals differ).

- [ ] **Step 2: Make the demo data match**

`src/data/demo/listPrices.ts`: delete Jumbo's quote for item 3: `3: [['ah', 'file', 159], ['lidl', 'file', 135]],`. Update the file's header comment: `Jumbo alone € 40,70 (one estimated price: the bread), saves € 1,25 against Albert Heijn`. Re-run the test: Expected PASS (the demo's other figures are unchanged: two stores € 34,93 saves € 7,02, per item € 34,63).

For the lists root, in `src/data/demo/lists.ts` give the `Monthly Sep` demo card `best: { store: 'ah', cents: 7240, estimated: false }` and `plannedCents: null`, and every other demo card `best: null` (the `ListCard` interface of `useLists` now requires the field).

- [ ] **Step 3: Write the failing component and composer tests**

`src/components/__tests__/ShopTotals.test.tsx`:

```tsx
import { render, screen } from '@testing-library/react-native';
import { ShopTotals } from '../ShopTotals';
import { withSafeArea } from '@/test-utils/safeArea';

test('the card lists each shop with its total and chips, marks the best, and says what splitting saves', () => {
  render(withSafeArea(<ShopTotals title="Best shop for the whole list" split="Split over 2 shops saves €5.77" rows={[
    { store: 'jumbo', label: 'Jumbo', cents: 4070, best: true, chips: ['1 estimated'] },
    { store: 'ah', label: 'Albert Heijn', cents: 4195, best: false, chips: [] },
    { store: 'lidl', label: 'Lidl', cents: 3446, best: false, chips: ['1 item missing'] },
  ]} />));
  expect(screen.getByText('Best shop for the whole list')).toBeTruthy();
  expect(screen.getByText('Jumbo')).toBeTruthy();
  expect(screen.getByText('€40.70')).toBeTruthy();
  expect(screen.getByText('1 estimated')).toBeTruthy();
  expect(screen.getByText('1 item missing')).toBeTruthy();
  expect(screen.getByText('Split over 2 shops saves €5.77')).toBeTruthy();
  expect(screen.getAllByText('Best')).toHaveLength(1);
});

test('no split line when there is none', () => {
  render(withSafeArea(<ShopTotals title="t" rows={[{ store: 'ah', label: 'Albert Heijn', cents: 100, best: true, chips: [] }]} />));
  expect(screen.queryByText(/Split over/)).toBeNull();
});
```

Add to `src/i18n/__tests__/affordCompose.test.ts` style (create `src/i18n/__tests__/shoppingCompose.test.ts`):

```ts
import { cheapestNow, estimatedCount, itemsMissing, splitSaves } from '../compose';

test('the shopping sentences in three languages', () => {
  expect(estimatedCount(2, 'en')).toBe('2 estimated');
  expect(estimatedCount(2, 'nl')).toBe('2 geschat');
  expect(itemsMissing(1, 'en')).toBe('1 item missing');
  expect(itemsMissing(3, 'nl')).toBe('3 producten ontbreken');
  expect(splitSaves(577, 'en')).toBe('Split over 2 shops saves €5.77');
  expect(splitSaves(577, 'nl')).toBe('Verdelen over 2 winkels bespaart € 5,77');
  expect(cheapestNow('Lidl', 169, 'nl')).toBe('Nu het goedkoopst: Lidl voor € 1,69');
});
```

Run: `npx jest src/components/__tests__/ShopTotals.test.tsx src/i18n/__tests__/shoppingCompose.test.ts`
Expected: FAIL (`ShopTotals` and the composers do not exist). (As in C7: where a spacing detail in a currency string differs, read the received string and keep the structure.)

- [ ] **Step 4: Implement the composers and the card**

Append to `src/i18n/compose.ts`:

```ts
// Shopping prices (spec 2026-10-05 §10).
export const estimatedCount = (n: number, lang?: Lang) => tr(`${n} estimated`, lang);
export const itemsMissing = (n: number, lang?: Lang) => tr(n === 1 ? '1 item missing' : `${n} items missing`, lang);
export const splitSaves = (cents: number, lang?: Lang) => tr(`Split over 2 shops saves ${formatCents(cents, { lang: L(lang) })}`, lang);
export const cheapestNow = (store: string, cents: number, lang?: Lang) => verbatim(`Cheapest now: VALUE for ${formatCents(cents, { lang: L(lang) })}`, store, L(lang));
```

`src/components/ShopTotals.tsx`:

```tsx
import { View } from 'react-native';
import { Card } from './Card';
import { Chip } from './Chip';
import { MoneyText } from './MoneyText';
import { StoreAvatarStack } from './StoreMarks';
import { Txt } from './primitives/Txt';
import { DataText } from './primitives/DataText';
import { useTheme } from '@/lib/theme';
import { useSession } from '@/state/session';
import { t } from '@/i18n';

// prototype `[data-component=ShopTotals]` (Screen/ListDetail-Prices): the whole list at each shop. The shop covering all of it for
// least comes first and is marked Best; a shop missing items or carrying estimated prices says so in its own chips. The words come
// made by the screen.
export interface ShopTotalView { store: string; label: string; cents: number; best: boolean; chips: string[] }

export function ShopTotals({ title, rows, split }: { title: string; rows: ShopTotalView[]; split?: string }) {
  const { color } = useTheme();
  const lang = useSession((s) => s.lang);
  return (
    <Card testID="shop-totals" padded={false} style={{ marginTop: 12, paddingVertical: 14, paddingHorizontal: 16 }}>
      <Txt style="section">{title}</Txt>
      <View style={{ marginTop: 8 }}>
        {rows.map((r) => (
          <View key={r.store} style={{ flexDirection: 'row', alignItems: 'center', gap: 12, minHeight: 56, paddingVertical: 4 }}>
            <StoreAvatarStack names={[r.store]} />
            <View style={{ flex: 1, minWidth: 0 }}>
              <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
                <DataText weight="500">{r.label}</DataText>
                {r.best ? <Chip sm brand label={t('best', lang)} /> : null}
              </View>
              {r.chips.length ? <View style={{ flexDirection: 'row', gap: 8, marginTop: 2, flexWrap: 'wrap' }}>{r.chips.map((c) => <Chip key={c} sm label={c} />)}</View> : null}
            </View>
            <MoneyText cents={r.cents} size="m" />
          </View>
        ))}
      </View>
      {split ? <Txt style="meta" color={color['ink-2']} textStyle={{ marginTop: 8 }}>{split}</Txt> : null}
    </Card>
  );
}
```

(`StoreAvatarStack` takes the shop's display names as the plan card uses it: pass the shop label where the app's store naming is by name: in `ListDetail`'s wiring below it receives `storeLabel(...)`. If `DataText` has no `weight` prop, use `<DataText style="body">` as `PriceLine` does: `grep -n "DataText" src/components/PriceLine.tsx`.)

- [ ] **Step 5: Run to verify they pass**

Run: `npx jest src/components/__tests__/ShopTotals.test.tsx src/i18n/__tests__/shoppingCompose.test.ts src/i18n`
Expected: PASS (the audit finds the four composers' English in `patterns.json`).

- [ ] **Step 6: Write the failing screen and sheet tests**

Extend `src/screens/__tests__/ListDetail.test.tsx` (use its demo-render helper for the `prices` state):

```tsx
test('the prices state shows the best-shop card with its estimated and missing chips and the split saving', async () => {
  renderDetail({ demo: true, state: 'prices' });
  expect(await screen.findByText('Best shop for the whole list')).toBeTruthy();
  expect(screen.getByText('1 estimated')).toBeTruthy();
  expect(screen.getByText('1 item missing')).toBeTruthy();
  expect(screen.getByText('Split over 2 shops saves €5.77')).toBeTruthy();
});
```

Extend `src/screens/__tests__/Lists.test.tsx`:

```tsx
test('a list with a saved best shop says where, and without one still says planned or a dash', async () => {
  renderLists({ demo: true });
  expect(await screen.findByText('best at Albert Heijn')).toBeTruthy();
  expect(screen.getByText('€72.40')).toBeTruthy();
});
```

Extend `src/components/sheets/__tests__/PriceSheets.test.tsx`:

```tsx
test('an estimated price is labelled, never confirmed, and says why; a receipt price names its source and date', async () => {
  renderSheet(<ItemPrices itemId={3} />, { demo: true, state: 'prices' });
  expect(await screen.findByText('Estimated')).toBeTruthy();
  expect(screen.getByText('based on the other shops')).toBeTruthy();
  expect(screen.queryByText('confirmed')).toBeNull();
});

test('the plan card for the single shop says one estimated price', async () => {
  renderSheet(<PlanChooser listId={1} />, { demo: true, state: 'prices' });
  expect(await screen.findByText(/1 estimated/)).toBeTruthy();
});
```

Extend `src/screens/settings/__tests__/About.test.tsx`: `expect(screen.getByText('Price data')).toBeTruthy(); expect(screen.getByText(/Checkjebon\.nl/)).toBeTruthy();`.

(The helpers `renderDetail`, `renderLists` and `renderSheet` are the ones each test file already defines: read their first lines before extending.)

Run: `npx jest src/screens/__tests__/ListDetail.test.tsx src/screens/__tests__/Lists.test.tsx src/components/sheets/__tests__/PriceSheets.test.tsx src/screens/settings/__tests__/About.test.tsx`
Expected: FAIL on the new cases.

- [ ] **Step 7: Implement the UI**

`src/services/shopping/priceText.ts`: replace `sourceIcons` and add the estimated chip:

```ts
/** The distinct sources behind a line, the store app first, the owner's receipts last. An estimate has none. */
export function sourceIcons(line: StoreLine, lang: Lang): Extract<SubPart, { sources: unknown }> {
  const label = { app: 'Store app', file: 'Price file', receipt: 'Your receipts' } as const;
  const kinds = (['app', 'file', 'receipt'] as const).filter((k) => line.quotes.some((q) => q.kind === k));
  return { sources: kinds.map((kind) => ({ kind, label: tr(label[kind], lang) })) };
}

/** The label a guessed price carries everywhere it shows. */
export const estimatedChip = (lang: Lang): Chip => ({ chip: tr('Estimated', lang), tone: 'plain' });
```
`src/components/ListItemRow.tsx`: widen the `sources` part's kind to `'app' | 'file' | 'receipt'` and its icon to `x.kind === 'app' ? 'store' : x.kind === 'receipt' ? 'receipt' : 'file'`.

`src/components/sheets/ItemPrices.tsx`: where a line's `view` is built (line 98), set `chips` to include `estimatedChip(lang)` and `note`/`l3` to `tr('based on the other shops', lang)` when `line.estimated`; for a line whose counted quote is a receipt, `l3Of(line)` must read `<title> · from your receipts <day>`: extend `l3Of`'s kind switch with `receipt: 'from your receipts'` (it reads `kinds[0] === 'file' ? 'price file' : 'app'` today: change to a map `{ app: 'app', file: 'price file', receipt: 'from your receipts' }`). An estimated line has no `agreementChip`.

`src/components/sheets/PlanChooser.tsx`: where a card's `priced` text is made, append the estimated count: `priced={plan.estimatedItems ? `${priced} · ${estimatedCount(plan.estimatedItems, lang)}` : priced}`.

`src/screens/ListDetail.tsx`: after the `PlanTeaser` line (349) add

```tsx
          {model && model.totals.length > 0 && (
            <ShopTotals
              title={t('best-shop-for-the-whole-list', lang)}
              split={model.splitSavingCents ? splitSaves(model.splitSavingCents, lang) : undefined}
              rows={model.totals.map((x, n) => ({
                store: x.store, label: storeLabel(x.store, m.storeNames), cents: x.totalCents, best: n === 0 && x.missing === 0,
                chips: [...(x.estimated ? [estimatedCount(x.estimated, lang)] : []), ...(x.missing ? [itemsMissing(x.missing, lang)] : [])],
              }))}
            />
          )}
```
(import `ShopTotals`, `splitSaves`, `estimatedCount`, `itemsMissing`; `model`, `m` and `storeLabel` are the names the neighbouring `PlanTeaser` line already uses.)

`src/components/ListCard.tsx`: add `best?: { label: string; cents: number } | null; bestAt: string` to `ListCardView` and render, in place of the `planned` caption and the dash when `plannedCents == null && best`: `<MoneyText cents={best.cents} size="m" />` over `<Txt style="small" color={ink-2}>{`${v.bestAt} ${best.label}`}</Txt>`. `src/screens/Lists.tsx` `cardView`: `best: l.best ? { label: storeLabel(l.best.store, undefined), cents: l.best.cents } : null, bestAt: t('best-at', lang)`.

`src/components/sheets/ListItem.tsx`: below the last-bought meta, `const cheapest = useCheapestNow(item)`; render `{cheapest ? <Txt style="meta" color={ink-2}>{cheapestNow(storeLabel(cheapest.store), cheapest.priceCents, lang)}</Txt> : null}`. Add the hook to `src/hooks/useListDetail.ts` (or `usePriceCheck.ts`):

```ts
/** "Cheapest now" for a list item with a known product or name: the shared lookup, cached prices and receipts only. */
export function useCheapestNow(name: string | null, unit: 'kg' | 'l' | 'pc' | null): ShopPrice | null {
  const demo = useSession((s) => s.demo);
  const now = useClock();
  const q = useQuery({ queryKey: [qk.listPrices, 'cheapest', name, unit], enabled: !!name && !demo, queryFn: () => cheapestShopFor(getDb(), { name: name!, unit }, now) });
  if (demo) return name ? { store: 'lidl', priceCents: 169, kind: 'file', seenAt: '' } : null;
  return q.data ?? null;
}
```
(`qk.listPrices` is the existing prices root; a price check invalidates it, so the line refreshes after a check.)

`src/screens/settings/About.tsx`: add the row after the existing ones: `<ListRow two title={t('price-data', lang)} sub={`Checkjebon.nl · ${t('open-data-mit-licence', lang)} · ${t('your-own-receipts', lang)}`} />` (the shop name stays as written).

- [ ] **Step 8: Run to verify they pass; the types**

Run: `npx tsc --noEmit && npx jest src/screens src/components src/services/shopping src/hooks`
Expected: PASS.

- [ ] **Step 9: Visual check and routes**

Run: `npm run visual:static` (one terminal), `KOMPAS_APP_URL=http://localhost:8090 npx playwright test -c tools/design-sync/playwright.config.ts -g "shopping|list-detail|sh-plan|sh-list|sh-item-prices|settings-about"` (another).
Expected: PASS in en, nl and ar (sheets en). Map the new sheet id to the estimated variant in the sheet glue the way the other `sh-item-prices*` ids are mapped (`grep -rn "sh-item-prices-differ" src app | head`): `sh-item-prices-estimated` opens `ItemPrices` with `{ itemId: 3 }` in demo state `prices`. Set `sh-item-prices-estimated` to `done` in `routes.json`.

- [ ] **Step 10: Commit**

```bash
git add -A src tools/design-sync/tests/routes.json
git commit -m "feat(shopping): best-shop card, estimated and receipt labels, best at, cheapest now, price data" -m "Co-Authored-By: Claude Sonnet 5.5 <noreply@anthropic.com>"
```

---

### Task 8: Gates

**Files:** none new.

- [ ] **Step 1: Types, drift, strings, routes**

Run: `npx tsc --noEmit && node tools/design-sync/check-drift.mjs && node tools/design-sync/gen-strings.mjs --check`
Expected: no type errors; drift 0 problems; strings clean. Every changed or new entry in `routes.json` is `done`.

- [ ] **Step 2: Unit and perf tests**

Run: `npx jest --clearCache && npm test -- --ci`
Expected: PASS, including the boundary test, the Checkjebon perf test (the index build with `squashed` stays within its budget) and the serial hook perf suites (`useLists`, `useListPrices` unchanged in statements).

- [ ] **Step 3: Visual suite on a static export**

Run: `npm run visual:static` and, in another terminal, `KOMPAS_APP_URL=http://localhost:8090 npx playwright test -c tools/design-sync/playwright.config.ts`
Expected: PASS for every screen and sheet in en, nl and ar, and the back-nav spec.

- [ ] **Step 4: Emulator pass on the AVD kompas-p8**

Check by hand on a phone with real receipts and a Wi-Fi connection: (1) Settings → About shows "Price data" naming Checkjebon.nl, open data under the MIT licence, and your own receipts; (2) a list with ten products: Check prices; the Checkjebon download happens once on Wi-Fi (`adb logcat | grep -i checkjebon` shows no URL, no query word); (3) a product named loosely ("choc melk") finds a price through the fuzzy tier, and a three-letter word finds nothing fuzzy; (4) a product you bought at Lidl and that Checkjebon cannot know shows a Lidl price "from your receipts" with the receipt's date, and the stores sheet says Lidl's prices come from your own receipts; (5) a shop missing one product shows its estimate with "Estimated" in the item sheet and "1 estimated" in the best-shop card and the plan card, never "confirmed"; (6) the best-shop card ranks the whole-list shops first, a shop missing items last with "1 item missing", and "Split over 2 shops saves" appears only when the saving is at least 50 cents; (7) the Shopping root shows "best at <shop>" and the total on a checked list, and the line disappears when you add an item; (8) the item sheet shows "Cheapest now" for a product with a known price; (9) in Arabic the card's rows mirror and the amounts stay left to right; (10) with the phone offline, Check prices says so and the saved best shop stays.

- [ ] **Step 5: Hand-off note**

In the PR description record: the licence finding and where the notice lives; that `PriceKind` gained `receipt` and `PriceSource.searchAll` (C9 and C5 read prices through `cheapestShopFor`); the migration number; the fuzzy constants (4 letters, span `2n + 6`) and the estimate constants (3 items, 40 %, level 0.6-1.4) as the knobs to tune after the owner's first real week; and that C7's cheaper shop now delegates to `cheapestShopFor` when C7 has landed.

---

## Self-review

**Spec coverage (section 10):** best shop for the whole basket with the total per shop plus "split over 2 shops saves X": Tasks 3 (`shopTotals`, `splitSaving`), 7 (the card). Checkjebon MIT data and matching approach, exact then fuzzy: Task 1 (adapter tiers; the original algorithm quoted in the Ruling), licence and format checked and recorded: Task 1 (`docs/licences/checkjebon-MIT.txt`, `docs/stores.md`) and the Rulings. Missing price estimated and labelled "estimated": Tasks 3 (engine and model), 7 (item sheet, totals, plan cards). Lidl prices from the owner's own receipts, said plainly: Task 2 (adapter), Task 6/7 (the stores hint, "from your receipts", the About row). Product to its cheapest shop feeds the list and "Can I afford it?": Task 4 (`cheapestShopFor`, the C7 hook-up), Task 7 ("cheapest now" on the list item). The Shopping area's "each list with best price and best shop": Tasks 5 and 7 (the saved best and the "best at" card).

**Placeholder scan:** no TBD. Steps that depend on a neighbouring test file's helper name say which file to read and what to call it (`listOf`/`makeList`, `renderDetail`, `renderLists`, `renderSheet`); the one HTML edit that depends on existing markup (the About row wrapper, the Lidl hint line) says how to find the line. The "lone" estimate test is corrected inside its own step to the form the engine produces.

**Type consistency:** `PriceKind` (Task 2) is used by `cheapest.ts` (Task 4) and the UI kinds (Task 7). `PlanItem.estimated`, `Plan.estimatedItems`, `ShopTotal`, `splitSaving` (Task 3) are what `listBest.ts` (Task 5) and the card (Task 7) consume. `ListBest` and `parseBest` (Task 5) are the shapes `useLists` reads. The demo figures asserted in Task 3 (`basketTotals.test.ts`, `estimate.test.ts`) and Task 7 (`demoPrices.test.ts`) are the same numbers the frames of Task 6 show (Jumbo 4070, Albert Heijn 4195, Lidl 3446, split 577, one-store 4070 saving 125, two stores 3493, per item 3463, the bread estimate 152); they were computed from the demo quotes with the rules in the Rulings.

**Review Focus coverage:** estimate that looks real: Task 3 (the model keeps `best` real, ties favour real, totals mark estimated), Task 7 (labels, no "confirmed"). Receipt prices gone wrong: Task 2 (refund, zero quantity, 365 days), Task 3 (a receipt ignored next to a current price). Fuzzy junk and cost: Task 1 (`ei`, span cap, exact tier answering alone, 120 000-row budget). A stale "best at": Task 5 (`useListsBest.test.ts`). Two shops, no saving: Task 3 (`basketTotals.test.ts`).
