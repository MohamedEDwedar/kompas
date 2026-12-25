import { buildGroceries } from '../useGroceries';
import { buildHealth } from '../useHealth';
import { buildSubcategory } from '../useSubcategory';
import { buildProduct } from '../useProduct';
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
const input = { ...views, analytics: demoAnalytics, now: DEMO_NOW, lang: 'nl' as const, demo: true, cycle };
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
test('health cards: tone and glyph can disagree (Discretionair, 7-js.html HEALTH)', () => {
  const m = buildHealth({ now: DEMO_NOW, lang: 'nl', cards: demoAnalytics.health });
  expect(m.map((c) => [c.label, c.value, c.tone, c.glyph])).toEqual([
    ['Spaarquote', '8 %', 'up', 'up'],
    ['Buffer', '0,4 mnd', 'up', 'up'],
    ['Vaste lasten', '55 %', 'up', 'down'],
    ['Discretionair', '9 %', 'up', 'down'],
  ]);
  // Clarity C6: this period's own figures, those of sh-explain-health; the last point is that figure.
  expect(m.map((c) => c.series.at(-1))).toEqual([8, 0.4, 55, 9]);
  expect(m[1].meaning).toBe('maanden gewone kosten die je buffer dekt');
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

test('a category without a budget: what was spent, no limit line', () => {
  const plain = { key: 'wonen', label: 'Wonen', spentCents: 143667 };
  const m = buildCategory({ now: DEMO_NOW, lang: 'en', cycle: { elapsed: 21, days: 31, end: '2026-09-23' }, budgets: input.budgets, plain, analytics: demoAnalytics }, 'wonen')!;
  expect(m).toMatchObject({ label: 'Housing', spentCents: 143667, limitCents: null, medianCents: null, referenceCents: null });
  // A key that is no category still has no page.
  expect(buildCategory({ now: DEMO_NOW, lang: 'en', cycle: { elapsed: 21, days: 31, end: '2026-09-23' }, budgets: input.budgets, analytics: demoAnalytics }, 'niets')).toBeNull();
});
