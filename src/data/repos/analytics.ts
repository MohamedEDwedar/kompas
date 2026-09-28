import { and, desc, eq, gte, inArray, lte, ne, sql } from 'drizzle-orm';
import type { Db } from '../db';
import { leakInputs } from './leaks';
import { categories, products, receiptItems, receipts, subcategories, transactions } from '../schema';
import { cycleContaining, type Cycle } from '@/engine/cycle';
import { dataStart, median, movers, patterns, ranked, spendTree, subKey, totalsBy, type AnalyticsInput, type Ranked } from '@/engine/itemAnalytics';
import { addDays } from '@/lib/dateMath';
import { sourceCents } from '@/lib/money';
import { sourceNumber } from '@/lib/format';
import { slugify } from '@/lib/slug';
import { getSetting } from './settings';
import type { LeakInput } from '@/engine/leaks';
import { demoAnalytics } from '../demo/analytics';
import { RECEIPT_COUNT } from '../demo/insights';
import { basketCompare, staples } from '@/engine/basket';
import { listPricedLines, storeLabel } from './products';

// ponytail: the spend-tree (subcategory/product) tables of kompas-phone-spec.md §26 don't exist before
// Phase 4 — in demo mode every function here returns a slice of the demo analytics module regardless of
// its `db`/cycle arguments. Outside demo (ruling W4, final review I2) it returns EMPTY_ANALYTICS' zero/
// empty slice instead: a real install has no analytics yet and must never see the demo figures as its
// own. The prototype has no Insights empty state, so the screens render these empty models as they are.
// Phase 4 replaces each body with a real query over the new tables and keeps this signature.

export const EMPTY_ANALYTICS: typeof demoAnalytics = {
  donut: [],
  groceries12: [],
  snacks: { cents: 0, stores: [] },
  groceriesMax: 0,
  stores: [],
  subcats: [],
  withoutReceipt: { cents: 0, pct: 0 },
  subcategoryExtras: {},
  products: [],
  product: { name: '', sub: '', cents: 0, delta: '', series: [], kiloprijsNuCents: 0, pattern: [], stores: [] },
  moversUp: [],
  moversDown: [],
  prev: {},
  variableHeadlineCents: 0,
  variablePrevHeadlineCents: 0,
  leaks: [],
  // A palette, not user data — kept so a real leak list (Phase 3) still gets colours.
  leaksColors: demoAnalytics.leaksColors,
  health: [],
  basket: [],
  online: { cents: 0, pct: 0, breakdown: '' },
  fixedSeries: [],
  productSeries: [],
  // Outside demo Today's DayBars come from the cycle's transactions (engine/daily.ts); there is no
  // balance history or per-cycle variable history yet, so the sparkline and Trend card stay hidden.
  daily: [],
  balance7: [],
  variable12: [],
  variableMedian: 0,
  variableMax: 0,
};

export function analyticsFor(demo: boolean): typeof demoAnalytics {
  return demo ? demoAnalytics : EMPTY_ANALYTICS;
}

// ---- Phase 4: the item analytics engine on real rows (demo mode keeps the demo module above) ----

const WINDOW = 13; // the current cycle and twelve before it: sparklines, medians and "vorig jaar"
const SPEND_KINDS = ['variable', 'fixed'] as const;
// Instalments repay a purchase that already counted as spend when it was bought (§24.3).
const NOT_SPEND = 'openstaand';

/** The engine's input: 13 payday cycles back from `cycle`, every receipt line with a subcategory and every
 *  spend transaction in them, each tagged with its cycle. One query per table, mapped here. */
export async function loadAnalyticsInput(db: Db, cycle: Cycle): Promise<AnalyticsInput> {
  const payday = await getSetting<number>(db, 'payday');
  const list = [{ start: cycle.start, end: cycle.end }];
  while (list.length < WINDOW) {
    const prev = cycleContaining(payday, addDays(list[0].start, -1));
    list.unshift({ start: prev.start, end: prev.end });
  }
  const cycles = list.map((c, idx) => ({ idx, ...c }));
  const idxOf = (d: string) => cycles.find((c) => d >= c.start && d <= c.end)?.idx ?? -1;
  const from = cycles[0].start;
  const to = cycles[cycles.length - 1].end;
  const day = sql<string>`substr(${receipts.purchasedAt}, 1, 10)`;

  const txRows = await db
    .select({ date: transactions.bookingDate, amountCents: transactions.amountCents, receiptId: transactions.receiptId, categoryKey: categories.key, subcategoryId: transactions.subcategoryId, subName: subcategories.name, subDisc: subcategories.discretionary })
    .from(transactions)
    .innerJoin(categories, eq(categories.id, transactions.categoryId))
    .leftJoin(subcategories, eq(subcategories.id, transactions.subcategoryId))
    .where(and(gte(transactions.bookingDate, from), lte(transactions.bookingDate, to), inArray(categories.kind, [...SPEND_KINDS]), ne(categories.key, NOT_SPEND)));
  const itemRows = await db
    .select({ date: day, store: receipts.merchant, transactionId: receipts.transactionId, receiptId: receiptItems.receiptId, categoryKey: categories.key, subcategoryId: receiptItems.subcategoryId, subName: subcategories.name, subDisc: subcategories.discretionary, productId: receiptItems.productId, productName: products.canonicalName, lineTotalCents: receiptItems.lineTotalCents, quantityNorm: receiptItems.quantityNorm, unitNorm: receiptItems.unitNorm })
    .from(receiptItems)
    .innerJoin(receipts, eq(receipts.id, receiptItems.receiptId))
    .innerJoin(subcategories, eq(subcategories.id, receiptItems.subcategoryId))
    .innerJoin(categories, eq(categories.id, subcategories.categoryId))
    .leftJoin(products, eq(products.id, receiptItems.productId))
    .where(and(gte(day, from), lte(day, to)));

  return {
    cycles,
    current: cycles.length - 1,
    transactions: txRows.map((t) => ({ cycleIdx: idxOf(t.date), date: t.date, categoryKey: t.categoryKey, subcategoryId: t.subcategoryId, ...(t.subName != null && { subcategoryName: t.subName, discretionary: t.subDisc === 1 }), amountCents: t.amountCents, receiptId: t.receiptId })),
    items: itemRows.map((l) => ({
      cycleIdx: idxOf(l.date), date: l.date, store: l.store || null, categoryKey: l.categoryKey, subcategoryId: l.subcategoryId!, subcategoryName: l.subName, discretionary: l.subDisc === 1,
      productId: l.productId, productName: l.productName, lineTotalCents: l.lineTotalCents, quantityNorm: l.quantityNorm, unitNorm: (l.unitNorm as 'kg' | 'l' | 'pc' | null) ?? null, receiptId: l.receiptId, transactionId: l.transactionId,
    })),
  };
}

// English-source strings in the source notation (the screens translate them): "+ € 6,10", "− € 4,20", "± 0", or "new" for a first buy.
const delta = (cents: number) => (cents === 0 ? '± 0' : sourceCents(cents, { sign: 'plus' }));
const TREND = { rising: 'up', falling: 'down', stable: 'flat' } as const;
const WEEKDAY = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
const STORE_COLORS = ['boodschappen', 'vers', 'vervoer', 'kleding', 'uiteten'];
const isNew = (i: AnalyticsInput, r: Ranked) => r.prevTotalCents === 0 && r.firstSeen >= i.cycles[i.current].start;
const deltaOf = (i: AnalyticsInput, r: Ranked | undefined) => (!r ? '± 0' : isNew(i, r) ? 'new' : delta(r.deltaPrevCents));
const receiptsIn = (i: AnalyticsInput, match: (l: AnalyticsInput['items'][number]) => boolean) => new Set(i.items.filter((l) => l.cycleIdx === i.current && match(l)).map((l) => l.receiptId)).size;

export async function getGroceriesTree(db: Db, cycle: Cycle, demo: boolean): Promise<typeof demoAnalytics.subcats> {
  if (demo) return analyticsFor(demo).subcats;
  return groceriesTreeOf(await loadAnalyticsInput(db, cycle));
}

/** Insights → Boodschappen: the tree and the "zonder bon" remainder from one load of the analytics input. */
export async function getGroceries(db: Db, cycle: Cycle, demo: boolean): Promise<{ subcats: typeof demoAnalytics.subcats; withoutReceipt: { cents: number; pct: number } }> {
  if (demo) return { subcats: analyticsFor(demo).subcats, withoutReceipt: analyticsFor(demo).withoutReceipt };
  const i = await loadAnalyticsInput(db, cycle);
  return { subcats: groceriesTreeOf(i), withoutReceipt: withoutReceiptOf(i) };
}

function groceriesTreeOf(i: AnalyticsInput): typeof demoAnalytics.subcats {
  const g = spendTree(i).find((n) => n.key === 'boodschappen');
  const r = ranked(i, 'subcategory', 'boodschappen', i.current);
  return (g?.children ?? []).filter((c) => !c.noReceipt).map((c) => {
    const row = r.find((x) => x.key === c.key);
    return { name: c.label, cents: c.totalCents, pct: Math.round(c.shareOfParent * 100), delta: deltaOf(i, row), trend: TREND[row?.trend ?? 'stable'], discretionary: !!c.discretionary };
  });
}

/** The groceries level-2 remainder ("Zonder bon"): bank spend no linked receipt explains. */
/** Phase 9 (F27) Insights → Boodschappen "Mandje vergelijken": the staples basket per chain over 12 months. */
export async function getBasket(db: Db, now: Date, demo: boolean): Promise<{ staples: number; rows: typeof demoAnalytics.basket }> {
  if (demo) return { staples: DEMO_STAPLES, rows: analyticsFor(demo).basket };
  const lines = await listPricedLines(db, addDays(now.toISOString().slice(0, 10), -400));
  return { staples: staples(lines, now).length, rows: basketCompare(lines, now).map((r) => ({ store: storeLabel(r.store), coverage: Math.round(r.coverage * 100), cents: r.totalCents })) };
}
// The prototype's own basket is the 30 staples of its intro.
const DEMO_STAPLES = 30;

export async function getWithoutReceipt(db: Db, cycle: Cycle, demo: boolean): Promise<{ cents: number; pct: number }> {
  if (demo) return analyticsFor(demo).withoutReceipt;
  return withoutReceiptOf(await loadAnalyticsInput(db, cycle));
}

function withoutReceiptOf(i: AnalyticsInput): { cents: number; pct: number } {
  const g = spendTree(i).find((n) => n.key === 'boodschappen');
  const rest = g?.children?.find((c) => c.noReceipt);
  return rest ? { cents: rest.totalCents, pct: Math.round(rest.shareOfParent * 100) } : { cents: 0, pct: 0 };
}

/** InsightsSubcategory's headline extras: receipts with this subcategory this cycle, and the median of the
 *  earlier cycles (null before there is any). */
export async function getSubcategoryExtras(db: Db, cycle: Cycle, subSlug: string, demo: boolean): Promise<{ visits: number; medianCents: number | null } | undefined> {
  if (demo) {
    const name = analyticsFor(demo).subcats.find((s) => slugify(s.name) === subSlug)?.name;
    return name ? analyticsFor(demo).subcategoryExtras[name] : undefined;
  }
  const i = await loadAnalyticsInput(db, cycle);
  const row = ranked(i, 'subcategory', 'boodschappen', i.current).find((r) => r.key === subSlug);
  return { visits: receiptsIn(i, (l) => subKey(l.subcategoryName) === subSlug), medianCents: row && i.current > dataStart(i) ? row.median6Cents : null };
}

export async function getProducts(db: Db, sub: string, demo: boolean, cycle?: Cycle): Promise<typeof demoAnalytics.products> {
  if (demo || !cycle) return analyticsFor(demo).products;
  const i = await loadAnalyticsInput(db, cycle);
  return ranked(i, 'product', sub, i.current).map((r) => ({ name: r.label, buys: r.count, cents: r.totalCents, delta: deltaOf(i, r), trend: TREND[r.trend] }));
}

export type ProductDetail = typeof demoAnalytics.product & { latestItem?: { id: number; receiptId: number; name: string; priceCents: number; product: string } | null };

const PRICE_LABEL: Record<string, [string, string]> = { kg: ['Price per kg now', 'Price per kg 6 periods ago'], l: ['Price per litre now', 'Price per litre 6 periods ago'], pc: ['Price per piece now', 'Price per piece 6 periods ago'] };
// A quantity to two decimals at most, in the source notation ("1,5"): the screen shows it in the language's own.
const qtyNl = (q: number) => {
  const r = Math.round(q * 100) / 100;
  return sourceNumber(r, (String(r).split('.')[1] ?? '').length);
};
const pctNl = (p: number) => (Math.round(p) === 0 ? '± 0 %' : `${p > 0 ? '+' : '−'} ${Math.abs(Math.round(p))} %`);

export async function getProduct(db: Db, sub: string, productName: string, demo: boolean, cycle?: Cycle): Promise<ProductDetail> {
  if (demo || !cycle) return analyticsFor(demo).product;
  const i = await loadAnalyticsInput(db, cycle);
  // A product not bought this cycle still has its page (from the previous cycle's ranking).
  const r = ranked(i, 'product', sub, i.current).find((x) => slugify(x.key) === slugify(productName))
    ?? ranked(i, 'product', sub, i.current - 1).find((x) => slugify(x.key) === slugify(productName));
  if (!r) return { ...EMPTY_ANALYTICS.product, latestItem: null };
  const key = r.key;
  const now = ranked(i, 'product', sub, i.current).find((x) => x.key === key);
  const p = patterns(i, 'product', key, i.current);
  const unit = p.perBuy.unit ?? r.unit ?? 'pc';
  const [nowLabel, agoLabel] = PRICE_LABEL[unit] ?? PRICE_LABEL.pc;
  const maxStore = Math.max(0, ...p.storeSplit.map((s) => s.totalCents));
  const buys = now?.count ?? 0;
  const line = i.items.find((l) => l.productName === key);
  const [latest] = await db
    .select({ id: receiptItems.id, receiptId: receiptItems.receiptId, name: receiptItems.name, priceCents: receiptItems.lineTotalCents })
    .from(receiptItems)
    .innerJoin(receipts, eq(receipts.id, receiptItems.receiptId))
    .where(eq(receiptItems.productId, line?.productId ?? -1))
    .orderBy(desc(receipts.purchasedAt), desc(receiptItems.id))
    .limit(1);
  return {
    name: key,
    sub: line?.subcategoryName ?? '',
    cents: now?.totalCents ?? 0,
    delta: `${delta(now?.deltaPrevCents ?? -r.totalCents)} vs last period · ${now?.trend ?? 'falling'}`,
    series: (now ?? r).sparkline.map((c) => c / 100),
    kiloprijsNuCents: p.unitPriceNowCents ?? 0,
    pattern: [
      ['Bought', `${buys}× this period${p.typicalWeekday != null ? ` · usually ${WEEKDAY[p.typicalWeekday]}` : ''}`],
      ['Per buy', p.perBuy.quantity != null ? `${qtyNl(p.perBuy.quantity)} ${unit === 'pc' ? 'st' : unit} · ${sourceCents(p.perBuy.cents)}` : sourceCents(p.perBuy.cents)],
      [nowLabel, p.unitPriceNowCents != null ? sourceCents(p.unitPriceNowCents) : '—'],
      [agoLabel, p.unitPrice6AgoCents != null ? `${sourceCents(p.unitPrice6AgoCents)}${p.priceDriftPct != null ? ` · ${pctNl(p.priceDriftPct)}` : ''}` : '—'],
      ['Same month last year', p.sameMonthLastYearCents ? sourceCents(p.sameMonthLastYearCents) : '—'],
    ],
    stores: p.storeSplit.map((s, n) => ({ name: s.store, fraction: maxStore ? Math.round((s.totalCents / maxStore) * 10000) / 10000 : 0, perKg: s.unitPriceCents != null ? sourceCents(s.unitPriceCents) : '—', colorKey: STORE_COLORS[n % STORE_COLORS.length] })),
    latestItem: latest ? { ...latest, product: key } : null,
  };
}

export async function getMovers(db: Db, cycle: Cycle, demo: boolean): Promise<{ up: typeof demoAnalytics.moversUp; down: typeof demoAnalytics.moversDown }> {
  const a = analyticsFor(demo);
  if (demo) return { up: a.moversUp, down: a.moversDown };
  const i = await loadAnalyticsInput(db, cycle);
  const names = new Map((await db.select({ key: categories.key, name: categories.name }).from(categories)).map((c) => [c.key, c.name]));
  const catOf = new Map<string, string>();
  for (const l of i.items) {
    catOf.set(subKey(l.subcategoryName), l.categoryKey);
    if (l.productName) catOf.set(l.productName, l.categoryKey);
  }
  for (const t of i.transactions) if (t.subcategoryName) catOf.set(subKey(t.subcategoryName), t.categoryKey);
  const row = (r: Ranked) => {
    const cat = catOf.get(r.key) ?? 'overig';
    return { name: r.label, category: names.get(cat) ?? cat, deltaCents: r.deltaPrevCents, colorKey: cat };
  };
  const m = movers(i, i.current);
  return { up: m.up.map(row), down: m.down.map(row) };
}

/** Spend per category in the cycle to compare with: the previous one, the same one a year ago, or the
 *  median of the earlier cycles that have data (at most six). */
export async function getComparison(db: Db, cycle: Cycle, mode: 'previous' | 'year' | 'median', demo: boolean): Promise<Record<string, number>> {
  if (demo) return analyticsFor(demo).prev;
  const i = await loadAnalyticsInput(db, cycle);
  const start = dataStart(i);
  if (mode === 'previous') return i.current - 1 >= start ? totalsBy(i, 'category', null, i.current - 1) : {};
  if (mode === 'year') return i.current - 12 >= start ? totalsBy(i, 'category', null, i.current - 12) : {};
  const earlier = Array.from({ length: 6 }, (_, n) => i.current - 1 - n).filter((c) => c >= start).map((c) => totalsBy(i, 'category', null, c));
  const out: Record<string, number> = {};
  for (const key of new Set(earlier.flatMap((t) => Object.keys(t)))) {
    const m = median(earlier.map((t) => t[key] ?? 0));
    if (m) out[key] = m;
  }
  return out;
}

export async function getLeaks(db: Db, cycle: Cycle, demo: boolean): Promise<LeakInput[]> {
  if (demo) return analyticsFor(demo).leaks;
  return leakInputs(db, (await getSetting<number>(db, 'payday')) ?? null, cycle);
}

export async function getHealthSeries(_db: Db, demo: boolean): Promise<typeof demoAnalytics.health> {
  return analyticsFor(demo).health;
}

export async function getDonut(_db: Db, _cycle: Cycle, demo: boolean): Promise<typeof demoAnalytics.donut> {
  return analyticsFor(demo).donut;
}

export async function getCategorySeries(_db: Db, key: string, demo: boolean): Promise<number[]> {
  const a = analyticsFor(demo);
  return key === 'boodschappen' ? a.groceries12 : a.fixedSeries;
}

// InsightsCategory's donut center ("7 bonnen") — task-5-fix1.md ruling R5. Demo mode reproduces the
// prototype's own literal; non-demo mode counts real receipts booked within the cycle (no per-category
// link on `receipts` yet, so this isn't scoped to groceries specifically, same ponytail as the rest of
// this file's Phase-4 placeholders).
export async function getReceiptCount(db: Db, cycle: Cycle, demo: boolean): Promise<number> {
  if (demo) return RECEIPT_COUNT;
  // purchasedAt is a full timestamp (fixture.ts: "2026-09-12T17:41:00.000Z"); compare only its date part
  // against the cycle's date-only bounds — a plain lte would wrongly exclude the cycle's own end day.
  const purchasedDate = sql<string>`substr(${receipts.purchasedAt}, 1, 10)`;
  const [row] = await db
    .select({ n: sql<number>`count(*)`.mapWith(Number) })
    .from(receipts)
    .where(and(gte(purchasedDate, cycle.start), lte(purchasedDate, cycle.end)));
  return row?.n ?? 0;
}
