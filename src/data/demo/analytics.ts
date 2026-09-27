import type { LeakInput } from '@/engine/leaks';

/**
 * The spend-tree (subcategory/product) tables of kompas-phone-spec.md §26 don't exist before Phase 4;
 * this module is the demo stand-in the analytics repository (src/data/repos/analytics.ts) returns in
 * demo mode. Every value below comes from the prototype: `prototype/parts/7-js.html` (renderInsights,
 * LEAKS, HEALTH) and `prototype/parts/7b-extra-js.html` (SUBCATS, PRODUCTS, MOVERS_*, PREV, sparks), plus
 * the level-2/3 markup in `prototype/parts/4c-extra-screens.html`. Phase 4 replaces the repo bodies with
 * real queries over the subcategory/product tables and keeps this module's shape as the interface.
 */

// prototype/parts/7b-extra-js.html KINDKEY groups receipt item kinds into these six donut slices
// (renderInsights()'s `kinds` array); colorKey values are `category.*` token keys.
export const donut = [
  { key: 'staple', label: 'staple', cents: 12800, colorKey: 'boodschappen' },
  { key: 'vers', label: 'vers', cents: 7400, colorKey: 'vers' },
  { key: 'snack', label: 'snack', cents: 4100, colorKey: 'uiteten' },
  { key: 'drank', label: 'drank', cents: 3000, colorKey: 'vervoer' },
  { key: 'kant-en-klaar', label: 'kant-en-klaar', cents: 2200, colorKey: 'kleding' },
  { key: 'huishouden', label: 'huishouden', cents: 1700, colorKey: 'huishouden' },
];

// Redesign (24 Sep 2026, prototype/parts/7-js.html): Today's DayBars, the Saldo sparkline and Insights'
// Trend card. `daily` is the prototype's DAILY in cents — it sums to the € 642,70 variable spent of §11.2
// (the demo seed's own transactions don't spread that total over the cycle's days). `balance7` is the
// balance on the seven days up to yesterday; `variable12` / `variableMedian` the last 12 cycles' variable
// spend in euros with its median line (Trend card), `variableMax` its chart maximum.
export const daily = [3120, 1850, 0, 4410, 1290, 940, 5830, 2390, 3560, 0, 1420, 5200, 2640, 890, 4170, 1930, 0, 3090, 10300, 6450, 4790];
export const balance7 = [221000, 218400, 215100, 209800, 207000, 206100, 205255];
export const variable12 = [530, 562, 608, 577, 522, 641, 598, 575, 655, 612, 590, 642];
export const variableMedian = 594;
export const variableMax = 700;

// prototype/parts/7-js.html renderInsights() `vals`/`mx` (InsightsCategory's 12-cycle bars).
// Chat's second demo answer (prototype chat.html): snacks & drink on receipts this period, per store.
export const snacks = { cents: 7100, stores: [{ label: 'Lidl', cents: 3800 }, { label: 'Albert Heijn', cents: 2200 }, { label: 'Jumbo', cents: 1100 }] };

export const groceries12 = [452, 489, 510, 533, 498, 571, 544, 520, 602, 556, 538, 312];
export const groceriesMax = 620;

// InsightsCategory's "Winkels deze periode" list.
export const stores = [
  { name: 'Albert Heijn', visits: 5, cents: 16820 },
  { name: 'Lidl', visits: 4, cents: 11245 },
  { name: 'Jumbo', visits: 1, cents: 3135 },
];

// 7b-extra-js.html SUBCATS: [name, euros, pct, delta, trend]. discretionary matches the three names the
// prototype itself flags with a "discretionair" chip.
const DISCRETIONARY_SUBCATS = new Set(['Snacks & zoet', 'Dranken', 'Kant-en-klaar']);
const SUBCATS_RAW: [string, number, number, string, 'up' | 'down' | 'flat'][] = [
  ['Fruit', 41.8, 13, '+ € 6,10', 'up'],
  ['Zuivel & eieren', 38.2, 12, '+ € 1,40', 'flat'],
  ['Snacks & zoet', 41.0, 13, '+ € 12,00', 'up'],
  ['Vlees & vis', 36.5, 12, '− € 4,20', 'down'],
  ['Brood', 22.1, 7, '± 0', 'flat'],
  ['Groente', 27.4, 9, '− € 2,10', 'flat'],
  ['Dranken', 30.0, 10, '+ € 3,50', 'up'],
  ['Kant-en-klaar', 22.0, 7, '+ € 5,00', 'up'],
  ['Huishouden', 17.0, 5, '− € 1,00', 'flat'],
];
export const subcats = SUBCATS_RAW.map(([name, euros, pct, delta, trend]) => ({
  name,
  cents: Math.round(euros * 100),
  pct,
  delta,
  trend,
  discretionary: DISCRETIONARY_SUBCATS.has(name),
}));

// The groceries level-2 remainder row ("Zonder bon", 22 % / € 69).
export const withoutReceipt = { cents: 6900, pct: 22 };

// InsightsSubcategory's own headline extras (visits, 6-period median) — a field the prototype needs
// (4c-extra-screens.html:24 "9 bezoeken", :25 "mediaan 6 periodes € 37") that isn't in SUBCATS_RAW above.
// The prototype only ever designs this detail screen for Fruit (Screen/InsightsSubcategory is static
// markup, not per-subcategory templated JS — same limitation getProducts's own stub already has, see
// src/data/repos/analytics.ts), so only Fruit has an entry; the other eight subcategories fall back to
// 0 visits / no median chip (useSubcategory.ts) until Phase 4 adds a real per-subcategory query.
export const subcategoryExtras: Record<string, { visits: number; medianCents: number | null }> = {
  Fruit: { visits: 9, medianCents: 3700 },
};

// 7b-extra-js.html PRODUCTS (Fruit's subcategory): [name, buys, euros, delta, trend].
const PRODUCTS_RAW: [string, number, number, string, 'up' | 'down' | 'flat'][] = [
  ['Banaan', 6, 14.2, '+ € 3,10', 'up'],
  ['Appel', 4, 9.6, '+ € 1,20', 'flat'],
  ['Druiven', 3, 8.4, '+ € 2,90', 'up'],
  ['Mandarijnen', 2, 5.2, '− € 1,10', 'down'],
  ['Aardbeien', 1, 4.4, 'nieuw', 'flat'],
];
export const products = PRODUCTS_RAW.map(([name, buys, euros, delta, trend]) => ({ name, buys, cents: Math.round(euros * 100), delta, trend }));

// InsightsProduct's Banaan detail (patterns card + per-store barpairs), 4c-extra-screens.html:38-58.
export const product = {
  name: 'Banaan',
  sub: 'Fruit',
  cents: 1420,
  delta: '+ € 3,10 vs vorige periode · stijgend',
  // #product-spark, 7b-extra-js.html:40 — 12 periods.
  series: [9.8, 10.4, 11.4, 10.9, 12.1, 11.6, 12.8, 12.2, 13.4, 11.1, 13.9, 14.2],
  // "Kiloprijs nu" (pattern[2]) is the one row the prototype renders with `.t-amount`, not `.t-meta`
  // like the other four (4c-extra-screens.html:47) — useProduct.ts's builder renders it via MoneyText
  // using this cents field instead of pattern[2][1]'s plain string.
  kiloprijsNuCents: 215,
  pattern: [
    ['Gekocht', '6× deze periode · meestal zaterdag'],
    ['Per keer', '1,1 kg · € 2,37'],
    ['Kiloprijs nu', '€ 2,15'],
    ['Kiloprijs 6 periodes geleden', '€ 1,89 · + 14 %'],
    ['Vorig jaar deze maand', '€ 11,40'],
  ] as [string, string][],
  // colorKey literally matches the prototype's own --c: var(--cat-*) per bar (Albert Heijn uses the
  // "vervoer" category colour, not a produce colour — reproduced as-is, ruling 0).
  stores: [
    { name: 'Lidl', fraction: 1, perKg: '€ 1,99', colorKey: 'boodschappen' },
    { name: 'Jumbo', fraction: 0.92, perKg: '€ 2,19', colorKey: 'vers' },
    { name: 'Albert Heijn', fraction: 0.85, perKg: '€ 2,35', colorKey: 'vervoer' },
  ],
};

// 7b-extra-js.html MOVERS_UP/MOVERS_DOWN: [name, category, euros, colorVar].
export const moversUp = [
  { name: 'Kleding · bol.com', category: 'Kleding', deltaCents: 6000, colorKey: 'kleding' },
  { name: 'Uit eten · Restaurant', category: 'Uit eten', deltaCents: 4100, colorKey: 'uiteten' },
  { name: 'Snacks & zoet', category: 'Boodschappen', deltaCents: 1200, colorKey: 'boodschappen' },
  { name: 'Fruit', category: 'Boodschappen', deltaCents: 610, colorKey: 'boodschappen' },
];
export const moversDown = [
  { name: 'Vervoer · OV', category: 'Vervoer', deltaCents: -3800, colorKey: 'vervoer' },
  { name: 'Vlees & vis', category: 'Boodschappen', deltaCents: -420, colorKey: 'boodschappen' },
  { name: 'Bezorgd', category: 'Bezorgd', deltaCents: -900, colorKey: 'bezorgd' },
];

// 7b-extra-js.html PREV (previous period's per-budget spend, euros).
export const prev: Record<string, number> = {
  boodschappen: 30800,
  uiteten: 5500,
  bezorgd: 5300,
  koffie: 2900,
  vervoer: 7900,
  kleding: 3600,
  overig: 2200,
};

// The Insights overview headline ("Variabel deze periode € 642", "+ € 120") and the Compare screen's own
// totals row ("€ 642" / "€ 522" / "+ € 120") are both literal, hand-authored text in the prototype
// (prototype/parts/4-insights-settings.html:6, 7b-extra-js.html:52) — not computed from BUDGETS.spent or
// PREV. Neither reconciles with summing the per-row figures (BUDGETS.spent sums to € 642,70, not € 642;
// PREV sums to € 582, not € 522): a known prototype inconsistency, the same pattern already documented at
// length in fixture.ts (the groceries rounding, ruling K). Reproduced here as literal cents, per ruling 0.
export const variableHeadlineCents = 64200;
export const variablePrevHeadlineCents = 52200;

// 7-js.html LEAKS: [name, meta, totalEuros, series]. Kept in the prototype's own (unranked) order —
// useLeaks passes rankLeaks() only when not demo (docs/superpowers plan, task-4-brief.md note). Each
// row's meta line is a literal (task-5-fix1.md ruling R4): the unit word differs per row ("bezoeken" /
// "bestellingen" / "bonnen · % van boodschappen" / "×"), so metaNl is the prototype's own Dutch text,
// tr()'d as a whole by useLeaks rather than recomposed from visits/medianCents.
export const leaks: LeakInput[] = [
  { key: 'coffee-company', name: 'Coffee Company', visits: 9, medianCents: 420, totalCents: 3800, series: [3, 5, 4, 6, 7, 9], metaNl: '9 bezoeken · mediaan € 4,20' },
  { key: 'thuisbezorgd', name: 'Thuisbezorgd', visits: 3, medianCents: 1450, totalCents: 4400, series: [2, 1, 3, 2, 4, 3], metaNl: '3 bestellingen · mediaan € 14,50' },
  { key: 'snacks-drank-op-bonnen', name: 'Snacks & drank op bonnen', visits: 12, medianCents: Math.round(7100 / 12), totalCents: 7100, series: [50, 55, 48, 62, 66, 71], metaNl: '12 bonnen · 23 % van boodschappen' },
  { key: 'bakkerij-van-dijk', name: 'Bakkerij Van Dijk', visits: 6, medianCents: 420, totalCents: 2500, series: [2, 3, 3, 4, 5, 6], metaNl: '6 bezoeken · mediaan € 4,20' },
  { key: 'parkeren', name: 'Parkeren', visits: 8, medianCents: 450, totalCents: 3600, series: [4, 3, 5, 6, 7, 8], metaNl: '8× · mediaan € 4,50' },
];
export const leaksColors = ['koffie', 'bezorgd', 'uiteten', 'kleding', 'vervoer'];

// 7-js.html HEALTH: [value, title, meaning, series, arrow]. The prototype's own markup shows two
// independent things per card — a CSS tone class (`arrow up/down/flat`, the colour) and a glyph
// (↑/↓/→, the character) — and they disagree for Discretionair: class="arrow up" (green/positive) but
// glyph "↓" (a falling discretionary share is good news, task-5-fix1.md ruling R4). `tone` drives colour,
// `glyph` drives the printed character; every other card has tone === glyph.
export const health: { value: string; label: string; meaning: string; tone: 'up' | 'down' | 'flat'; glyph: 'up' | 'down' | 'flat'; series: number[]; colorKey: string }[] = [
  { value: '6 %', label: 'Spaarquote', meaning: 'deel van je inkomen dat naar sparen ging', tone: 'up', glyph: 'up', series: [2, 3, 3, 4, 5, 4, 5, 6, 5, 6, 6, 6], colorKey: 'inkomen' },
  { value: '0,4 mnd', label: 'Buffer', meaning: 'maanden vaste lasten die je buffer dekt', tone: 'up', glyph: 'up', series: [0, 0, 0.1, 0.1, 0.2, 0.2, 0.25, 0.3, 0.3, 0.35, 0.4, 0.4], colorKey: 'sparen' },
  { value: '75 %', label: 'Vaste lasten', meaning: 'deel van je inkomen dat vastligt', tone: 'flat', glyph: 'flat', series: [72, 72, 73, 74, 74, 75, 75, 75, 76, 75, 75, 75], colorKey: 'wonen' },
  { value: '18 %', label: 'Discretionair', meaning: 'deel van je inkomen dat vrij besteed werd', tone: 'up', glyph: 'down', series: [24, 22, 23, 21, 22, 20, 21, 19, 20, 19, 18, 18], colorKey: 'uiteten' },
];

// InsightsGroceries "Mandje vergelijken" (BasketCompare).
export const basket = [
  { store: 'Lidl', coverage: 83, cents: 5840 },
  { store: 'Jumbo', coverage: 70, cents: 6195 },
  { store: 'Albert Heijn', coverage: 90, cents: 6620 },
];

// Insights overview "Online aankopen" (OnlineShare).
export const online = { cents: 20900, pct: 33, breakdown: 'bol.com € 103 · Thuisbezorgd € 62 · Coolblue € 44' };

// PlanFixedDetail's #fixed-spark and InsightsProduct's #product-spark, 12-point series (7b-extra-js.html:39-40).
export const fixedSeries = [1100, 1100, 1100, 1100, 1100, 1100, 1100, 1150, 1150, 1150, 1150, 1150];
export const productSeries = [9.8, 10.4, 11.4, 10.9, 12.1, 11.6, 12.8, 12.2, 13.4, 11.1, 13.9, 14.2];

export const demoAnalytics = {
  donut,
  groceries12,
  snacks,
  groceriesMax,
  stores,
  subcats,
  withoutReceipt,
  subcategoryExtras,
  products,
  product,
  moversUp,
  moversDown,
  prev,
  variableHeadlineCents,
  variablePrevHeadlineCents,
  leaks,
  leaksColors,
  health,
  basket,
  online,
  fixedSeries,
  productSeries,
  daily,
  balance7,
  variable12,
  variableMedian,
  variableMax,
};
