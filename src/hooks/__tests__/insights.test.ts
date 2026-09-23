import { buildInsights } from '../useInsights';
import { buildCompare } from '../useCompare';
import { buildGroceries } from '../useGroceries';
import { buildLeaks } from '../useLeaks';
import { buildHealth } from '../useHealth';
import { buildSubcategory } from '../useSubcategory';
import { buildProduct } from '../useProduct';
import { buildMovers } from '../useMovers';
import { buildCategory } from '../useCategory';
import { fixture } from '@/data/demo/fixture';
import { demoAnalytics } from '@/data/demo/analytics';
import { DEMO_NOW } from '@/lib/clock';
import { cycleFor } from '@/engine/cycle';
import { fixtureViews } from './views';

const views = fixtureViews(fixture);
const cycle = cycleFor(views.payday, DEMO_NOW);
const input = { ...views, analytics: demoAnalytics, now: DEMO_NOW, lang: 'nl' as const, receiptsN: 7, cycle };
test('overview headline and bar pairs', () => {
  const m = buildInsights(input);
  expect(m.variableCents).toBe(64200);
  expect(m.deltaCents).toBe(12000);
  expect(m.barPairs[1]).toEqual(expect.objectContaining({ label: 'Uit eten', over: true }));
  expect(m.donut.centerTop).toBe('€ 312');
  expect(m.leaks).toHaveLength(3);
});
test('compare table against previous period', () => {
  const previousCycle = cycleFor(views.payday, new Date(DEMO_NOW.getFullYear(), DEMO_NOW.getMonth() - 1, DEMO_NOW.getDate()));
  const m = buildCompare({ ...input, previousCycle }, 'previous');
  expect(m.currentRangeLabel).toBe('24 aug – 23 sep');
  expect(m.previousRangeLabel).toBe('24 jul – 23 aug');
  expect(m.rows.find((r) => r.label === 'Kleding')!.delta).toEqual({ text: '+ € 60', tone: 'tight' });
  expect(m.totals).toEqual({ a: '€ 642', b: '€ 522', delta: { text: '+ € 120', tone: 'tight' } });
});
test('groceries level 2 has nine subcategories plus the without-receipt row', () => {
  const m = buildGroceries(input);
  expect(m.rows).toHaveLength(9);
  expect(m.withoutReceipt.pct).toBe(22);
  expect(m.coveragePct).toBe(78);
  expect(m.title).toBe('Boodschappen');
  expect(m.rangeLabel).toBe('24 aug – 23 sep');
  expect(m.spentCents).toBe(31200);
  expect(m.limitCents).toBe(48000);
  expect(m.status).toBe('fine');
});
// R6 (task-5-fix2.md): full-order assertion for all 9 Groceries subcategories, plus their slugs and
// translated deltas (buildGroceries previously left `delta` untranslated — a T11 fix, not T5's).
test('groceries subcategories render in the prototype order (7b-extra-js.html SUBCATS), with slugs and translated deltas', () => {
  const m = buildGroceries(input);
  expect(m.rows.map((r) => r.name)).toEqual([
    'Fruit', 'Zuivel & eieren', 'Snacks & zoet', 'Vlees & vis', 'Brood', 'Groente', 'Dranken', 'Kant-en-klaar', 'Huishouden',
  ]);
  expect(m.rows.map((r) => r.slug)).toEqual([
    'fruit', 'zuivel-eieren', 'snacks-zoet', 'vlees-vis', 'brood', 'groente', 'dranken', 'kant-en-klaar', 'huishouden',
  ]);
  expect(m.rows[0].delta).toBe('+ € 6,10');
  expect(buildGroceries({ ...input, lang: 'en' }).rows[0].name).toBe('Fruit');
});
test('leaks, in the prototype hand-authored order, with each row\'s own meta shape (7-js.html LEAKS)', () => {
  const m = buildLeaks({ now: DEMO_NOW, lang: 'nl', leaks: demoAnalytics.leaks, colors: demoAnalytics.leaksColors, demo: true });
  expect(m.rows.map((r) => r.name)).toEqual(['Coffee Company', 'Thuisbezorgd', 'Snacks & drank op bonnen', 'Bakkerij Van Dijk', 'Parkeren']);
  expect(m.rows.map((r) => r.meta)).toEqual([
    '9 bezoeken · mediaan € 4,20',
    '3 bestellingen · mediaan € 14,50',
    '12 bonnen · 23 % van boodschappen',
    '6 bezoeken · mediaan € 4,20',
    '8× · mediaan € 4,50',
  ]);
});
test('health cards: tone and glyph can disagree (Discretionair, 7-js.html HEALTH)', () => {
  const m = buildHealth({ now: DEMO_NOW, lang: 'nl', cards: demoAnalytics.health });
  expect(m.map((c) => [c.label, c.value, c.tone, c.glyph])).toEqual([
    ['Spaarquote', '6 %', 'up', 'up'],
    ['Buffer', '0,4 mnd', 'up', 'up'],
    ['Vaste lasten', '75 %', 'flat', 'flat'],
    ['Discretionair', '18 %', 'up', 'down'],
  ]);
});
function subcategoryInput(lang: 'nl' | 'en' | 'ar') {
  return { now: DEMO_NOW, lang, cycle, products: demoAnalytics.products, subcatRow: demoAnalytics.subcats.find((s) => s.name === 'Fruit'), extra: demoAnalytics.subcategoryExtras.Fruit };
}
test('subcategory (Fruit) products, in the prototype order, with its own headline meta/chips', () => {
  const m = buildSubcategory(subcategoryInput('nl'), 'Fruit');
  expect(m.sub).toBe('Fruit');
  expect(m.rangeLabel).toBe('24 aug – 23 sep');
  expect(m.amountCents).toBe(4180);
  expect(m.metaLabel).toBe('13 % van boodschappen · 9 bezoeken');
  expect(m.deltaChip).toBe('+ € 6,10 vs vorige periode');
  expect(m.medianChip).toBe('mediaan 6 periodes € 37');
  expect(m.products.map((p) => p.name)).toEqual(['Banaan', 'Appel', 'Druiven', 'Mandarijnen', 'Aardbeien']);
  expect(m.products[4].delta).toBe('nieuw');
  // Aardbeien's "nieuw" (no prior-period data) is the one non-amount delta and must translate for en/ar
  // (task-5-fix1.md ruling R7) — every other row's delta is a formatted amount, which never mirrors.
  const en = buildSubcategory(subcategoryInput('en'), 'Fruit');
  expect(en.products[4].delta).toBe('new');
  expect(en.metaLabel).toBe('13 % of groceries · 9 visits');
  expect(en.deltaChip).toBe('+ € 6,10 vs last period');
});
test('product detail (Banaan)', () => {
  const m = buildProduct({ now: DEMO_NOW, lang: 'nl', product: demoAnalytics.product }, 'Fruit', 'Banaan');
  expect(m.name).toBe('Banaan');
  expect(m.delta).toBe('+ € 3,10 vs vorige periode · stijgend');
  expect(m.pattern[0]).toEqual(['Gekocht', '6× deze periode · meestal zaterdag']);
  expect(m.kiloprijsNuCents).toBe(215);
  expect(m.stores.map((s) => s.name)).toEqual(['Lidl', 'Jumbo', 'Albert Heijn']);
});
test('movers up/down, in the prototype order', () => {
  const m = buildMovers({ now: DEMO_NOW, lang: 'nl', cycle, up: demoAnalytics.moversUp, down: demoAnalytics.moversDown });
  expect(m.rangeLabel).toBe('24 aug – 23 sep tegenover de vorige periode');
  expect(m.up.map((r) => r.name)).toEqual(['Kleding · bol.com', 'Uit eten · Restaurant', 'Snacks & zoet', 'Fruit']);
  expect(m.down.map((r) => r.name)).toEqual(['Vervoer · OV', 'Vlees & vis', 'Bezorgd']);
});
test('category detail (Boodschappen) carries the 12-cycle series and store list', () => {
  const m = buildCategory({ now: DEMO_NOW, lang: 'nl', budgets: input.budgets, analytics: demoAnalytics }, 'boodschappen');
  expect(m).toEqual(expect.objectContaining({ label: 'Boodschappen', limitCents: 48000, medianCents: 54000, referenceCents: 42000, seriesMax: 620 }));
  expect(m!.series).toHaveLength(12);
  expect(m!.stores.map((s) => s.name)).toEqual(['Albert Heijn', 'Lidl', 'Jumbo']);
});
