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
import { fixtureViews } from './views';

const input = { ...fixtureViews(fixture), analytics: demoAnalytics, now: DEMO_NOW, lang: 'nl' as const, receiptsN: 7 };
test('overview headline and bar pairs', () => {
  const m = buildInsights(input);
  expect(m.variableCents).toBe(64200);
  expect(m.deltaCents).toBe(12000);
  expect(m.barPairs[1]).toEqual(expect.objectContaining({ label: 'Uit eten', over: true }));
  expect(m.donut.centerTop).toBe('€ 312');
  expect(m.leaks).toHaveLength(3);
  // R3 fix #2.
  const en = buildInsights({ ...input, lang: 'en' });
  expect(en.barPairs[1].label).toBe('Eating out');
  expect(en.donut.centerBottom).toBe('7 receipts');
});
test('compare table against previous period', () => {
  const m = buildCompare(input, 'previous');
  expect(m.rows.find((r) => r.label === 'Kleding')!.delta).toEqual({ text: '+ € 60', tone: 'tight' });
  expect(m.totals).toEqual({ a: '€ 642', b: '€ 522', delta: { text: '+ € 120', tone: 'tight' } });
  // R3 fix #2.
  const en = buildCompare({ ...input, lang: 'en' }, 'previous');
  expect(en.rows.find((r) => r.label === 'Clothing')!.delta).toEqual({ text: '+ € 60', tone: 'tight' });
});
test('groceries level 2, all nine subcategories in the prototype SUBCATS order, plus the without-receipt row', () => {
  const m = buildGroceries(input);
  expect(m.rows.map((r) => r.name)).toEqual(['Fruit', 'Zuivel & eieren', 'Snacks & zoet', 'Vlees & vis', 'Brood', 'Groente', 'Dranken', 'Kant-en-klaar', 'Huishouden']);
  expect(m.withoutReceipt.pct).toBe(22);
  expect(m.coveragePct).toBe(78);
  // R3 fix #2.
  const en = buildGroceries({ ...input, lang: 'en' });
  expect(en.rows.map((r) => r.name)).toEqual(['Fruit', 'Dairy & eggs', 'Snacks & sweets', 'Meat & fish', 'Bread', 'Vegetables', 'Drinks', 'Ready-made', 'Household']);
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
  // R3 fix #2.
  const en = buildLeaks({ now: DEMO_NOW, lang: 'en', leaks: demoAnalytics.leaks, colors: demoAnalytics.leaksColors, demo: true });
  expect(en.rows.map((r) => r.meta)).toEqual([
    '9 visits · median € 4,20',
    '3 orders · median € 14,50',
    '12 receipts · 23 % of groceries',
    '6 visits · median € 4,20',
    '8× · median € 4,50',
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
  // R3 fix #2.
  const en = buildHealth({ now: DEMO_NOW, lang: 'en', cards: demoAnalytics.health });
  expect(en.map((c) => c.label)).toEqual(['Savings rate', 'Buffer', 'Fixed costs', 'Discretionary']);
});
test('subcategory (Fruit) products, in the prototype order', () => {
  const m = buildSubcategory({ now: DEMO_NOW, lang: 'nl', products: demoAnalytics.products }, 'Fruit');
  expect(m.sub).toBe('Fruit');
  expect(m.products.map((p) => p.name)).toEqual(['Banaan', 'Appel', 'Druiven', 'Mandarijnen', 'Aardbeien']);
  expect(m.products[4].delta).toBe('nieuw');
  // Aardbeien's "nieuw" (no prior-period data) is the one non-amount delta and must translate for en/ar
  // (task-5-fix1.md ruling R7) — every other row's delta is a formatted amount, which never mirrors.
  const en = buildSubcategory({ now: DEMO_NOW, lang: 'en', products: demoAnalytics.products }, 'Fruit');
  expect(en.products.map((p) => p.name)).toEqual(['Banana', 'Apple', 'Grapes', 'Mandarins', 'Strawberries']);
  expect(en.products[4].delta).toBe('new');
});
test('product detail (Banaan)', () => {
  const m = buildProduct({ now: DEMO_NOW, lang: 'nl', product: demoAnalytics.product }, 'Fruit', 'Banaan');
  expect(m.name).toBe('Banaan');
  expect(m.delta).toBe('+ € 3,10 vs vorige periode · stijgend');
  expect(m.pattern[0]).toEqual(['Gekocht', '6× deze periode · meestal zaterdag']);
  expect(m.stores.map((s) => s.name)).toEqual(['Lidl', 'Jumbo', 'Albert Heijn']);
  // R3 fix #2.
  const en = buildProduct({ now: DEMO_NOW, lang: 'en', product: demoAnalytics.product }, 'Fruit', 'Banaan');
  expect(en.delta).toBe('+ € 3,10 vs last period · rising');
});
test('movers up/down, in the prototype order', () => {
  const m = buildMovers({ now: DEMO_NOW, lang: 'nl', up: demoAnalytics.moversUp, down: demoAnalytics.moversDown });
  expect(m.up.map((r) => r.name)).toEqual(['Kleding · bol.com', 'Uit eten · Restaurant', 'Snacks & zoet', 'Fruit']);
  expect(m.down.map((r) => r.name)).toEqual(['Vervoer · OV', 'Vlees & vis', 'Bezorgd']);
  // R3 fix #2.
  const en = buildMovers({ now: DEMO_NOW, lang: 'en', up: demoAnalytics.moversUp, down: demoAnalytics.moversDown });
  expect(en.up.map((r) => r.name)).toEqual(['Clothing · bol.com', 'Eating out · Restaurant', 'Snacks & sweets', 'Fruit']);
  expect(en.down.map((r) => r.name)).toEqual(['Transport · Public transport', 'Meat & fish', 'Delivery']);
});
test('category detail (Boodschappen) carries the 12-cycle series and store list', () => {
  const m = buildCategory({ now: DEMO_NOW, lang: 'nl', budgets: input.budgets, analytics: demoAnalytics }, 'boodschappen');
  expect(m).toEqual(expect.objectContaining({ label: 'Boodschappen', limitCents: 48000, medianCents: 54000, referenceCents: 42000, seriesMax: 620 }));
  expect(m!.series).toHaveLength(12);
  expect(m!.stores.map((s) => s.name)).toEqual(['Albert Heijn', 'Lidl', 'Jumbo']);
  // R3 fix #2.
  const en = buildCategory({ now: DEMO_NOW, lang: 'en', budgets: input.budgets, analytics: demoAnalytics }, 'boodschappen');
  expect(en!.label).toBe('Groceries');
});
