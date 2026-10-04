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
import { EMPTY_ANALYTICS } from '@/data/repos/analytics';
import { DEMO_NOW } from '@/lib/clock';
import { cycleFor } from '@/engine/cycle';
import { fixtureViews } from './views';
import { arText } from '@/test-utils/arabic';

const views = fixtureViews(fixture);
const cycle = cycleFor(views.payday, DEMO_NOW);
const input = { ...views, analytics: demoAnalytics, now: DEMO_NOW, lang: 'nl' as const, demo: true, receiptsN: 7, cycle };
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
  expect(ar.donut.centerBottom).toBe('٧ إيصالات');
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
  const previousCycle = cycleFor(views.payday, new Date(DEMO_NOW.getFullYear(), DEMO_NOW.getMonth() - 1, DEMO_NOW.getDate()));
  const m = buildCompare({ ...input, previousCycle }, 'previous');
  expect(m.currentRangeLabel).toBe('24 aug – 23 sep');
  expect(m.previousRangeLabel).toBe('24 jul – 23 aug');
  expect(m.rows.find((r) => r.label === 'Kleding')!.delta).toEqual({ text: '+ € 60', tone: 'tight' });
  expect(m.totals).toEqual({ a: '€ 642', b: '€ 522', delta: { text: '+ € 120', tone: 'tight' } });
  // R3 fix #2.
  const en = buildCompare({ ...input, previousCycle, lang: 'en' }, 'previous');
  expect(en.rows.find((r) => r.label === 'Clothing')!.delta).toEqual({ text: '+€60', tone: 'tight' });
  // task-5-fix3.md item 1.
  const ar = buildCompare({ ...input, previousCycle, lang: 'ar' }, 'previous');
  expect(ar.rows.find((r) => r.label === 'الملابس')!.delta).toEqual({ text: arText('+٦٠ يورو'), tone: 'tight' });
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
  // R3 fix #2.
  const en = buildLeaks({ now: DEMO_NOW, lang: 'en', leaks: demoAnalytics.leaks, colors: demoAnalytics.leaksColors, demo: true });
  expect(en.rows.map((r) => r.meta)).toEqual([
    '9 visits · median €4.20',
    '3 orders · median €14.50',
    '12 receipts · 23 % of groceries',
    '6 visits · median €4.20',
    '8× · median €4.50',
  ]);
  // task-5-fix3.md item 1.
  const ar = buildLeaks({ now: DEMO_NOW, lang: 'ar', leaks: demoAnalytics.leaks, colors: demoAnalytics.leaksColors, demo: true });
  expect(ar.rows.map((r) => r.meta)).toEqual([
    arText('٩ زيارات · الوسيط ⁦٤٫٢٠ يورو⁩'),
    arText('٣ طلبات · الوسيط ⁦١٤٫٥٠ يورو⁩'),
    '١٢ إيصالات · ٢٣ % من البقالة',
    arText('٦ زيارات · الوسيط ⁦٤٫٢٠ يورو⁩'),
    arText('٨× · الوسيط ⁦٤٫٥٠ يورو⁩'),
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
  expect(en.products.map((p) => p.name)).toEqual(['Banana', 'Apple', 'Grapes', 'Mandarins', 'Strawberries']);
  expect(en.products[4].delta).toBe('new');
  // task-5-fix3.md item 1.
  const ar = buildSubcategory(subcategoryInput('ar'), 'Fruit');
  expect(ar.products.map((p) => p.name)).toEqual(['موز', 'تفاح', 'عنب', 'يوسفي', 'فراولة']);
  expect(ar.products[4].delta).toBe('جديد');
  expect(en.metaLabel).toBe('13 % of groceries · 9 visits');
  expect(en.deltaChip).toBe('+€6.10 vs last period');
});
test('subcategory product avatar initials stay Latin in Arabic (sliced from the Dutch source name, not the translated one)', () => {
  // Prototype: PRODUCTS.map(p=>p[0].slice(0,2).toUpperCase()) (7b-extra-js.html:46), computed from the
  // Dutch name in every language — design/reference/ar/insights-subcategory.png shows BA/AP/DR/MA/AA.
  const ar = buildSubcategory(subcategoryInput('ar'), 'Fruit');
  expect(ar.products.map((p) => p.initials)).toEqual(['BA', 'AP', 'DR', 'MA', 'AA']);
});
test('product detail (Banaan)', () => {
  const m = buildProduct({ now: DEMO_NOW, lang: 'nl', product: demoAnalytics.product }, 'Fruit', 'Banaan');
  expect(m.name).toBe('Banaan');
  expect(m.delta).toBe('+ € 3,10 vs vorige periode · stijgend');
  expect(m.pattern[0]).toEqual(['Gekocht', '6× deze periode · meestal zaterdag']);
  expect(m.kiloprijsNuCents).toBe(215);
  expect(m.stores.map((s) => s.name)).toEqual(['Lidl', 'Jumbo', 'Albert Heijn']);
  // R3 fix #2.
  const en = buildProduct({ now: DEMO_NOW, lang: 'en', product: demoAnalytics.product }, 'Fruit', 'Banaan');
  expect(en.delta).toBe('+€3.10 vs last period · rising');
  // task-5-fix3.md item 1.
  const ar = buildProduct({ now: DEMO_NOW, lang: 'ar', product: demoAnalytics.product }, 'Fruit', 'Banaan');
  expect(ar.delta).toBe(arText('⁦+٣٫١٠ يورو⁩ مقارنة بالفترة السابقة · صاعد'));
});
test('movers up/down, in the prototype order', () => {
  const m = buildMovers({ now: DEMO_NOW, lang: 'nl', cycle, up: demoAnalytics.moversUp, down: demoAnalytics.moversDown });
  expect(m.rangeLabel).toBe('24 aug – 23 sep tegenover de vorige periode');
  expect(m.up.map((r) => r.name)).toEqual(['Kleding · bol.com', 'Uit eten · Restaurant', 'Snacks & zoet', 'Fruit']);
  expect(m.down.map((r) => r.name)).toEqual(['Vervoer · OV', 'Vlees & vis', 'Bezorgd']);
  // R3 fix #2.
  const en = buildMovers({ now: DEMO_NOW, lang: 'en', cycle, up: demoAnalytics.moversUp, down: demoAnalytics.moversDown });
  expect(en.up.map((r) => r.name)).toEqual(['Clothing · bol.com', 'Eating out · Restaurant', 'Snacks & sweets', 'Fruit']);
  expect(en.down.map((r) => r.name)).toEqual(['Transport · Public transport', 'Meat & fish', 'Delivery']);
  // task-5-fix3.md item 1.
  const ar = buildMovers({ now: DEMO_NOW, lang: 'ar', cycle, up: demoAnalytics.moversUp, down: demoAnalytics.moversDown });
  expect(ar.up.map((r) => r.name)).toEqual(['الملابس · bol.com', 'الأكل خارج المنزل · مطعم', 'وجبات خفيفة وحلويات', 'الفاكهة']);
  expect(ar.down.map((r) => r.name)).toEqual(['المواصلات · النقل العام', 'اللحوم والأسماك', 'التوصيل']);
});
test('category detail (Boodschappen) carries the 12-cycle series and store list', () => {
  const m = buildCategory({ now: DEMO_NOW, lang: 'nl', cycle: { elapsed: 21, days: 31, end: '2026-09-23' }, budgets: input.budgets, analytics: demoAnalytics }, 'boodschappen');
  expect(m).toEqual(expect.objectContaining({ label: 'Boodschappen', limitCents: 48000, medianCents: 54000, referenceCents: 42000, seriesMax: 620, axisStart: "Oct '25", axisEnd: "Sep '26" }));
  expect(m!.cycle).toEqual({ elapsed: 21, days: 31 });
  expect(m!.series).toHaveLength(12);
  expect(m!.stores.map((s) => s.name)).toEqual(['Albert Heijn', 'Lidl', 'Jumbo']);
  // R3 fix #2.
  const en = buildCategory({ now: DEMO_NOW, lang: 'en', cycle: { elapsed: 21, days: 31, end: '2026-09-23' }, budgets: input.budgets, analytics: demoAnalytics }, 'boodschappen');
  expect(en!.label).toBe('Groceries');
  // task-5-fix3.md item 1.
  const ar = buildCategory({ now: DEMO_NOW, lang: 'ar', cycle: { elapsed: 21, days: 31, end: '2026-09-23' }, budgets: input.budgets, analytics: demoAnalytics }, 'boodschappen');
  expect(ar!.label).toBe('البقالة');
});
test('category chart axis labels come from the current cycle, not the demo literals', () => {
  const at = (end: string) => buildCategory({ now: DEMO_NOW, lang: 'nl', cycle: { elapsed: 3, days: 28, end }, budgets: input.budgets, analytics: EMPTY_ANALYTICS }, 'boodschappen')!;
  expect([at('2027-03-23').axisStart, at('2027-03-23').axisEnd]).toEqual(["Apr '26", "Mar '27"]);
  expect([at('2027-01-05').axisStart, at('2027-01-05').axisEnd]).toEqual(["Feb '26", "Jan '27"]);
});

// Redesign (prototype insights.html, 24 Sep 2026): the Trend card's twelve cycles of variable spend.
test('overview trend: twelve cycles, the median line and the month axis; none without history', () => {
  const m = buildInsights(input);
  expect(m.trend).toEqual({ values: [530, 562, 608, 577, 522, 641, 598, 575, 655, 612, 590, 642], max: 700, median: 594, axisStart: "Oct '25", axisEnd: "Sep '26" });
  expect(buildInsights({ ...input, demo: false, analytics: { ...demoAnalytics, variable12: [] } }).trend).toBeNull();
});

test('a product mover shows the app-language name; a subcategory keeps the word list (A3)', () => {
  const row = (name: string, nameEn?: string | null, nameAr?: string | null) => ({ name, nameEn, nameAr, category: 'Boodschappen', deltaCents: 100, colorKey: 'boodschappen' });
  const up = [row('melk', 'Milk', 'حليب'), row('kaas', null, null), row('Fruit')];
  const name = (lang: 'en' | 'nl' | 'ar') => buildMovers({ now: DEMO_NOW, lang, cycle, up, down: [] }).up.map((r) => r.name);
  expect(name('en')[0]).toBe('Milk');
  expect(name('ar')[0]).toBe('حليب');
  expect(name('nl')[0]).toBe('Melk');
  expect(name('en')[2]).toBe('Fruit');
});
