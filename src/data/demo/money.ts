import type { CategoryRow, ExplainFigures, MoneyFigures, MoneyPart, MoneyTotals } from '../repos/money';
import type { ReceiptListRow } from '../repos/receipts';
import { RECEIPT_KINDS_LEAK } from '../repos/leaks';
import { RECEIPT_KINDS_ID, type LeakInput } from '@/engine/leaks';
import type { PeriodEnv } from '@/engine/period';
import { trStored } from '@/i18n';
import { CATEGORY_KEY } from '@/lib/categoryKeys';
import { amsterdamDay } from '@/lib/dateMath';
import type { Lang } from '@/state/session';

// Money's demo figures, those of the prototype's frames (money, sh-explain-money): In 3.300,00, Out 2.472,70, Kept 827,30.
export const demoFigures: MoneyFigures = { inCents: 330000, outFixedCents: 183000, outVariableCents: 64270, outCents: 247270, keptCents: 82730, savedCents: 25000 };

const part = (key: string, label: string, fixed: boolean, cents: number): MoneyPart => ({ key, label, fixed, cents });
/** Biggest first, as the reader gives them. `label` is the stored category name. */
export const demoParts: MoneyPart[] = [
  part(CATEGORY_KEY.housing, 'Wonen', true, 143667),
  part(CATEGORY_KEY.groceries, 'Boodschappen', false, 31200),
  part(CATEGORY_KEY.insurance, 'Verzekeringen', true, 25334),
  part(CATEGORY_KEY.subscriptions, 'Abonnementen', true, 13999),
  part(CATEGORY_KEY.clothing, 'Kleding', false, 9600),
  part(CATEGORY_KEY.eatingOut, 'Uit eten', false, 9600),
  part(CATEGORY_KEY.delivery, 'Bezorgd', false, 4400),
  part(CATEGORY_KEY.transport, 'Vervoer', false, 4100),
  part(CATEGORY_KEY.coffee, 'Koffie & snacks', false, 3100),
  part(CATEGORY_KEY.other, 'Overig', false, 2270),
];

/** The explanation of the household's Money: Out is your share, and € 620,66 of what you paid is Sara's. */
export const demoExplain: ExplainFigures = { figures: demoFigures, parts: demoParts, shares: true, forOthersCents: 62066 };

// The frames' Money pages (prototype/parts/7b-extra-js.html: MONEY_*). One period, 24 Aug – 23 Sep; the picker goes back
// eleven more. The demo household is what shows the Mine / Shared / All chips.
export const DEMO_HOUSEHOLD = true;
export const demoPeriodEnv = (now: Date): PeriodEnv => ({ payday: 24, today: amsterdamDay(now), salaryDates: [], firstBooking: '2025-09-24' });

// Each category's change against the compare window; they add up to Out's + € 40.
const CATEGORY_DELTA: Record<string, number> = {
  [CATEGORY_KEY.subscriptions]: -2000, [CATEGORY_KEY.groceries]: 400, [CATEGORY_KEY.eatingOut]: 4100, [CATEGORY_KEY.delivery]: -900,
  [CATEGORY_KEY.coffee]: 200, [CATEGORY_KEY.transport]: -3800, [CATEGORY_KEY.clothing]: 6000,
};
export const demoCategories: CategoryRow[] = demoParts.map((p) => {
  const deltaCents = CATEGORY_DELTA[p.key] ?? 0;
  return { key: p.key, label: p.label, kind: p.fixed ? 'fixed' : 'variable', cents: p.cents, beforeCents: p.cents - deltaCents, deltaCents };
});
const before = (fixed: boolean) => demoCategories.reduce((a, c) => a + ((c.kind === 'fixed') === fixed ? c.beforeCents : 0), 0);
export const demoTotals: MoneyTotals = {
  now: demoFigures,
  // In + € 120, Out + € 40, so Kept + € 80.
  before: { inCents: 318000, outFixedCents: before(true), outVariableCents: before(false), outCents: before(true) + before(false), keptCents: 318000 - before(true) - before(false), savedCents: 25000 },
};

const shop = (key: string, name: string, categoryKey: string, cents: number, deltaCents = 0) => ({ key, name, categoryKey, cents, beforeCents: cents - deltaCents, deltaCents });
/** Biggest first. The keys are those of the demo Shops screen (data/demo/stores.ts). */
export const demoShops = [
  shop('albert heijn', 'Albert Heijn', CATEGORY_KEY.groceries, 16820, 2200),
  shop('lidl', 'Lidl', CATEGORY_KEY.groceries, 11245, -1300),
  shop('bol.com', 'bol.com', CATEGORY_KEY.clothing, 10300, 6000),
  shop('lunchroom de markt', 'Lunchroom De Markt', CATEGORY_KEY.eatingOut, 4900, 1800),
  shop('jumbo', 'Jumbo', CATEGORY_KEY.groceries, 3135),
  shop('thuisbezorgd', 'Thuisbezorgd', CATEGORY_KEY.delivery, 3095, -900),
  shop('coffee company', 'Coffee Company', CATEGORY_KEY.coffee, 2520, 200),
  shop('kruidvat', 'Kruidvat', CATEGORY_KEY.other, 1847, 320),
  shop('netflix', 'Netflix', CATEGORY_KEY.subscriptions, 1200),
  shop('bakkerij van dijk', 'Bakkerij Van Dijk', CATEGORY_KEY.coffee, 420),
];

// [English name, category, times bought, cents, change]. "Other" rows have no count and open their category.
const PRODUCTS: [string, string, number, number, number][] = [
  ['T-shirt', CATEGORY_KEY.clothing, 1, 5000, 5000], ['Phone case', CATEGORY_KEY.other, 1, 1900, 1900], ['Coffee beans', CATEGORY_KEY.groceries, 2, 1798, 0],
  ['Banana', CATEGORY_KEY.groceries, 6, 1420, 310], ['Socks 3-pack', CATEGORY_KEY.clothing, 1, 1305, 1305], ['Other', CATEGORY_KEY.groceries, 0, 1140, 600],
  ['Apple', CATEGORY_KEY.groceries, 4, 960, 120], ['Detergent', CATEGORY_KEY.groceries, 1, 799, 0], ['Other', CATEGORY_KEY.clothing, 0, 750, 550],
  ['Milk', CATEGORY_KEY.groceries, 4, 746, 40], ['Detergent', CATEGORY_KEY.other, 1, 349, -50],
];
const SHARED_NAMES = new Set(['Other', 'Detergent']);
export interface DemoProduct { key: string; label: string; nameEn: string; nameAr: string; categoryKey: string; totalCents: number; count: number; deltaPrevCents: number; opensCategory: boolean }
/** The names in every language, as a product row holds them: `label` is the Dutch (canonical) name, and the key. */
export const demoProducts = (): DemoProduct[] => PRODUCTS.map(([name, categoryKey, count, totalCents, deltaPrevCents]) => {
  const label = trStored(name, 'nl');
  return { key: SHARED_NAMES.has(name) ? `${label}:${categoryKey}` : label, label, nameEn: trStored(name, 'en'), nameAr: trStored(name, 'ar'), categoryKey, totalCents, count, deltaPrevCents, opensCategory: name === 'Other' };
});

const euros = (xs: number[]) => xs.map((x) => x * 100);
export type DemoLeak = LeakInput & { colorKey: string };
export const demoLeaks: DemoLeak[] = [
  { key: RECEIPT_KINDS_ID, kind: 'receipt-kinds', name: RECEIPT_KINDS_LEAK, visits: 3, medianCents: 2367, totalCents: 7100, series: euros([50, 55, 48, 62, 66, 71]), colorKey: CATEGORY_KEY.groceries },
  { key: 'lunchroom de markt', name: 'Lunchroom De Markt', visits: 4, medianCents: 1250, totalCents: 4900, series: euros([20, 26, 24, 38, 31, 49]), colorKey: CATEGORY_KEY.eatingOut },
  { key: 'coffee company', name: 'Coffee Company', visits: 6, medianCents: 420, totalCents: 2520, series: [800, 1300, 1300, 1700, 2100, 2520], colorKey: CATEGORY_KEY.coffee },
];

const receipt = (id: number, source: string, merchant: string, day: string, totalCents: number, o: { linked?: boolean; manual?: boolean; refunded?: boolean } = {}): ReceiptListRow =>
  ({ id, source, merchant, manual: o.manual ?? false, purchasedAt: day, totalCents, linked: o.linked ?? false, refunded: o.refunded ?? false, itemCount: 0 });
/** Newest first. The ids of those the demo database holds are its own (data/demo/fixture.ts). */
export const demoReceiptRows: ReceiptListRow[] = [
  receipt(1, 'lidl', 'Lidl', '2026-09-12', 3418, { linked: true }),
  receipt(6, 'mail', 'bol.com', '2026-09-11', 6150),
  receipt(8, 'mail', 'Thuisbezorgd', '2026-09-11', 3095, { linked: true }),
  receipt(2, 'ah', 'Albert Heijn', '2026-09-10', 6742, { linked: true }),
  receipt(3, 'photo', 'Jumbo', '2026-09-08', 2390, { linked: true }),
  receipt(9, 'photo', 'Bakkerij Van Dijk', '2026-09-03', 420, { manual: true }),
  receipt(10, 'mail', 'Coolblue', '2026-08-29', 4400, { linked: true, refunded: true }),
];

/** Milk's prices per shop: the latest with its day, the first with its month, and the line between. */
export const demoPrices = [
  { key: 'albert heijn', name: 'Albert Heijn', unit: 'l' as const, latestUnitCents: 86, latestDate: '2026-09-10', fromDate: '2026-04-01', fromCents: 79, points: [79, 79, 82, 82, 85, 86] },
  { key: 'lidl', name: 'Lidl', unit: 'l' as const, latestUnitCents: 115, latestDate: '2026-09-12', fromDate: '2026-04-01', fromCents: 105, points: [105, 105, 109, 109, 112, 115] },
  { key: 'jumbo', name: 'Jumbo', unit: 'pc' as const, latestUnitCents: 159, latestDate: '2026-09-08', fromDate: '2026-07-01', fromCents: 149, points: [149, 155, 159] },
];
export const demoProduct = { name: 'Milk', categoryKey: CATEGORY_KEY.groceries as string, buysPerCycle: 4 };
