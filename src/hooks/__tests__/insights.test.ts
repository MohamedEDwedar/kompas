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

const input = { ...fixtureViews(fixture), analytics: demoAnalytics, now: DEMO_NOW, lang: 'nl' as const, demo: true, cycle: { start: '2026-08-24', end: '2026-09-23' }, receiptsN: 7 };
test('overview headline and bar pairs', () => {
  const m = buildInsights(input);
  expect(m.variableCents).toBe(64200);
  expect(m.deltaCents).toBe(12000);
  expect(m.cycle).toEqual({ start: '2026-08-24', end: '2026-09-23' });
  expect(m.barPairs[1]).toEqual(expect.objectContaining({ label: 'Uit eten', over: true }));
  expect(m.donut.centerTop).toBe('€ 312');
  expect(m.leaks).toHaveLength(3);
  // R3 fix #2.
  const en = buildInsights({ ...input, lang: 'en' });
  expect(en.barPairs[1].label).toBe('Eating out');
  expect(en.donut.centerBottom).toBe('7 receipts');
  // task-5-fix3.md item 1.
  const ar = buildInsights({ ...input, lang: 'ar' });
  expect(ar.barPairs[1].label).toBe('الأكل خارج المنزل');
  expect(ar.donut.centerBottom).toBe('7 إيصالات');
  // Reused from buildLeaks (task-10): same names/order as the full Leaks screen, just the first 3.
  expect(m.leaks.map((l) => l.name)).toEqual(['Coffee Company', 'Thuisbezorgd', 'Snacks & drank op bonnen']);
  expect(m.leaks.map((l) => l.colorKey)).toEqual(['koffie', 'bezorgd', 'uiteten']);
  // Reused from buildHealth (task-10): tone/glyph still disagree for Discretionair.
  expect(m.health.map((h) => [h.label, h.tone, h.glyph])).toEqual([
    ['Spaarquote', 'up', 'up'],
    ['Buffer', 'up', 'up'],
    ['Vaste lasten', 'flat', 'flat'],
    ['Discretionair', 'up', 'down'],
  ]);
  expect(m.online).toEqual({ cents: 20900, pct: 33, breakdown: 'bol.com € 103 · Thuisbezorgd € 62 · Coolblue € 44' });
});
test('compare table against previous period', () => {
  const m = buildCompare(input, 'previous');
  expect(m.rows.find((r) => r.label === 'Kleding')!.delta).toEqual({ text: '+ € 60', tone: 'tight' });
  expect(m.totals).toEqual({ a: '€ 642', b: '€ 522', delta: { text: '+ € 120', tone: 'tight' } });
  // R3 fix #2.
  const en = buildCompare({ ...input, lang: 'en' }, 'previous');
  expect(en.rows.find((r) => r.label === 'Clothing')!.delta).toEqual({ text: '+ € 60', tone: 'tight' });
  // task-5-fix3.md item 1.
  const ar = buildCompare({ ...input, lang: 'ar' }, 'previous');
  expect(ar.rows.find((r) => r.label === 'الملابس')!.delta).toEqual({ text: '+ € 60', tone: 'tight' });
});
test('groceries level 2, all nine subcategories in the prototype SUBCATS order, plus the without-receipt row', () => {
  const m = buildGroceries(input);
  expect(m.rows.map((r) => r.name)).toEqual(['Fruit', 'Zuivel & eieren', 'Snacks & zoet', 'Vlees & vis', 'Brood', 'Groente', 'Dranken', 'Kant-en-klaar', 'Huishouden']);
  expect(m.withoutReceipt.pct).toBe(22);
  expect(m.coveragePct).toBe(78);
  // R3 fix #2.
  const en = buildGroceries({ ...input, lang: 'en' });
  expect(en.rows.map((r) => r.name)).toEqual(['Fruit', 'Dairy & eggs', 'Snacks & sweets', 'Meat & fish', 'Bread', 'Vegetables', 'Drinks', 'Ready-made', 'Household']);
  // task-5-fix3.md item 1.
  const ar = buildGroceries({ ...input, lang: 'ar' });
  expect(ar.rows.map((r) => r.name)).toEqual(['الفاكهة', 'الألبان والبيض', 'وجبات خفيفة وحلويات', 'اللحوم والأسماك', 'الخبز', 'الخضار', 'المشروبات', 'جاهز', 'منزلي']);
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
  // task-5-fix3.md item 1.
  const ar = buildLeaks({ now: DEMO_NOW, lang: 'ar', leaks: demoAnalytics.leaks, colors: demoAnalytics.leaksColors, demo: true });
  expect(ar.rows.map((r) => r.meta)).toEqual([
    '9 زيارات · الوسيط € 4,20',
    '3 طلبات · الوسيط € 14,50',
    '12 إيصالات · 23 % من البقالة',
    '6 زيارات · الوسيط € 4,20',
    '8× · الوسيط € 4,50',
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
  // task-5-fix3.md item 1.
  const ar = buildHealth({ now: DEMO_NOW, lang: 'ar', cards: demoAnalytics.health });
  expect(ar.map((c) => c.label)).toEqual(['معدل الادخار', 'الاحتياطي', 'التكاليف الثابتة', 'الإنفاق الحر']);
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
  // task-5-fix3.md item 1.
  const ar = buildSubcategory({ now: DEMO_NOW, lang: 'ar', products: demoAnalytics.products }, 'Fruit');
  expect(ar.products.map((p) => p.name)).toEqual(['موز', 'تفاح', 'عنب', 'يوسفي', 'فراولة']);
  expect(ar.products[4].delta).toBe('جديد');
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
  // task-5-fix3.md item 1.
  const ar = buildProduct({ now: DEMO_NOW, lang: 'ar', product: demoAnalytics.product }, 'Fruit', 'Banaan');
  expect(ar.delta).toBe('+ € 3,10 مقارنة بالفترة السابقة · صاعد');
});
test('movers up/down, in the prototype order', () => {
  const m = buildMovers({ now: DEMO_NOW, lang: 'nl', up: demoAnalytics.moversUp, down: demoAnalytics.moversDown });
  expect(m.up.map((r) => r.name)).toEqual(['Kleding · bol.com', 'Uit eten · Restaurant', 'Snacks & zoet', 'Fruit']);
  expect(m.down.map((r) => r.name)).toEqual(['Vervoer · OV', 'Vlees & vis', 'Bezorgd']);
  // R3 fix #2.
  const en = buildMovers({ now: DEMO_NOW, lang: 'en', up: demoAnalytics.moversUp, down: demoAnalytics.moversDown });
  expect(en.up.map((r) => r.name)).toEqual(['Clothing · bol.com', 'Eating out · Restaurant', 'Snacks & sweets', 'Fruit']);
  expect(en.down.map((r) => r.name)).toEqual(['Transport · Public transport', 'Meat & fish', 'Delivery']);
  // task-5-fix3.md item 1.
  const ar = buildMovers({ now: DEMO_NOW, lang: 'ar', up: demoAnalytics.moversUp, down: demoAnalytics.moversDown });
  expect(ar.up.map((r) => r.name)).toEqual(['الملابس · bol.com', 'الأكل خارج المنزل · مطعم', 'وجبات خفيفة وحلويات', 'الفاكهة']);
  expect(ar.down.map((r) => r.name)).toEqual(['المواصلات · النقل العام', 'اللحوم والأسماك', 'التوصيل']);
});
test('category detail (Boodschappen) carries the 12-cycle series and store list', () => {
  const m = buildCategory({ now: DEMO_NOW, lang: 'nl', cycle: { elapsed: 21, days: 31 }, budgets: input.budgets, analytics: demoAnalytics }, 'boodschappen');
  expect(m).toEqual(expect.objectContaining({ label: 'Boodschappen', limitCents: 48000, medianCents: 54000, referenceCents: 42000, seriesMax: 620, axisStartNl: "okt '25", axisEndNl: "sep '26" }));
  expect(m!.cycle).toEqual({ elapsed: 21, days: 31 });
  expect(m!.series).toHaveLength(12);
  expect(m!.stores.map((s) => s.name)).toEqual(['Albert Heijn', 'Lidl', 'Jumbo']);
  // R3 fix #2.
  const en = buildCategory({ now: DEMO_NOW, lang: 'en', cycle: { elapsed: 21, days: 31 }, budgets: input.budgets, analytics: demoAnalytics }, 'boodschappen');
  expect(en!.label).toBe('Groceries');
  // task-5-fix3.md item 1.
  const ar = buildCategory({ now: DEMO_NOW, lang: 'ar', cycle: { elapsed: 21, days: 31 }, budgets: input.budgets, analytics: demoAnalytics }, 'boodschappen');
  expect(ar!.label).toBe('البقالة');
});
