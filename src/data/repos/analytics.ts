import { CATEGORY_KEY } from '@/lib/categoryKeys';
import { and, desc, eq, gte, inArray, lt, sql } from 'drizzle-orm';
import type { Db } from '../db';
import { leakInputs } from './leaks';
import { categories, products, receiptItems, receipts, subcategories, transactions } from '../schema';
import { cycleContaining, type Cycle } from '@/engine/cycle';
import type { ResolvedPeriod } from '@/engine/period';
import { MATCH_WINDOW_DAYS } from '@/match/receipt';
import { checkKindOf, paidCents } from '@/match/receiptValidate';
import { paidSql } from './paid';
import { dataStart, median, movers, patterns, ranked, spendTree, subKey, totalsBy, UNSORTED, type AnalyticsInput, type Ranked } from '@/engine/itemAnalytics';
import { addDays, amsterdamDay } from '@/lib/dateMath';
import { sourceCents } from '@/lib/money';
import { sourceNumber } from '@/lib/format';
import { slugify } from '@/lib/slug';
import { getSetting } from './settings';
import type { LeakInput } from '@/engine/leaks';
import { demoAnalytics } from '../demo/analytics';
import { RECEIPT_COUNT } from '../demo/insights';
import { basketCompare, basketSince, staples } from '@/engine/basket';
import { listStapleLines, storeLabel } from './products';
import { listHealth, type StoredHealth } from './health';
import { listClosedCycles } from './cycles';
import { listGoals } from './goals';
import { categoryActuals, listSalaryDates, loadCycleInputs, savingsMoved } from './engineInputs';
import { categorySpendMany, loadCycleInputsMany } from './cycleBatch';
import { cycleQuantities } from '@/engine/budget';
import { closeCycle } from '@/engine/cycleClose';
import { healthOfSummary, healthTrend, type HealthRow } from '@/engine/health';

// Demo mode returns a slice of the demo analytics module (the prototype's exact figures, which the visual gate checks)
// regardless of `db`; outside demo every function reads real rows (A1, DECISIONS: two paths, each tested). EMPTY_ANALYTICS
// is the zero slice for the figures a real install has no data for yet: it must never show the demo figures as its own.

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
  // A palette, not user data — kept so a real leak list still gets colours.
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

// ---- the item analytics engine on real rows (demo mode keeps the demo module above) ----

export const CHART_CYCLES = 12; // the Trend card and a category's bars
const WINDOW = 13; // the current cycle and twelve before it: sparklines, medians and "vorig jaar"
const SPEND_KINDS = ['variable', 'fixed'] as const;
// Instalments repay a purchase that already counted as spend when it was bought (§24.3).
const NOT_SPEND = CATEGORY_KEY.outstanding;

/** `n` consecutive payday cycles ending with `cycle`, oldest first. */
function cyclesBack(pd: number | null | undefined, cycle: Cycle, n: number, salaryDates: string[]): Cycle[] {
  const list = [cycle];
  while (list.length < n) list.unshift(cycleContaining(pd ?? null, addDays(list[0].start, -1), salaryDates));
  return list;
}

/** The payday cycles back from `cycle`, snapped to the salary's real dates (read here when the caller has none). */
async function historyCycles(db: Db, cycle: Cycle, n: number, salaryDates?: string[]): Promise<Cycle[]> {
  const pd = await getSetting<number>(db, 'payday');
  return cyclesBack(pd, cycle, n, salaryDates ?? (pd == null ? [] : await listSalaryDates(db)));
}

/** The engine's input over the 13 payday cycles ending with `cycle` (loadAnalyticsInputFor). */
export async function loadAnalyticsInput(db: Db, cycle: Cycle, payday?: number | null, salaryDates?: string[]): Promise<AnalyticsInput> {
  const pd = payday === undefined ? await getSetting<number>(db, 'payday') : payday;
  // The history snaps to the salary's real dates, as the current cycle does (Q2).
  return loadAnalyticsInputFor(db, cyclesBack(pd, cycle, WINDOW, salaryDates ?? (pd == null ? [] : await listSalaryDates(db))));
}

/** The input for the Money period picker: a payday period reads its 13-period history, a custom range reads itself and the range before it. */
export function analyticsInputForPeriod(db: Db, p: ResolvedPeriod, env: { payday: number | null; salaryDates?: string[] }): Promise<AnalyticsInput> {
  return p.sel.kind === 'cycle' ? loadAnalyticsInput(db, p.cycle, env.payday, env.salaryDates) : loadAnalyticsInputFor(db, [p.prevCycle, p.cycle]);
}

/** The engine's input for consecutive periods, oldest first: every spend transaction in them and every receipt line, each
 *  tagged with its period. A linked line belongs to its debit's period, and has that debit's category if it is spend,
 *  else its subcategory's; a line with neither, or whose debit is outside these periods, is left out. One query per
 *  table, mapped here (the items' query brings each receipt's debit with it).
 *  Performance A: raw SQL read as value rows (drizzle's joined-row mapping cost more than the queries), receipts by a
 *  range on purchased_at (receipts_purchased_at_idx) instead of substr(), and each row's cycle by binary search. */
export async function loadAnalyticsInputFor(db: Db, list: Cycle[]): Promise<AnalyticsInput> {
  const cycles = list.map((c, idx) => ({ idx, start: c.start, end: c.end }));
  // The cycles are consecutive and ascending: the last one starting on or before `d` holds it (if it ends after it).
  const idxOf = (d: string) => {
    let lo = 0, hi = cycles.length - 1, at = -1;
    while (lo <= hi) {
      const mid = (lo + hi) >> 1;
      if (cycles[mid].start <= d) { at = mid; lo = mid + 1; } else hi = mid - 1;
    }
    return at >= 0 && d <= cycles[at].end ? at : -1;
  };
  const from = cycles[0].start;
  const to = cycles[cycles.length - 1].end;

  // The taxonomy and the products are small tables: read once and looked up here, so the two big reads below join
  // nothing (four index lookups per receipt line were most of their cost).
  const cats = new Map(((await db.values<[number, string, string]>(sql`select id, key, kind from categories`)) as unknown as [number, string, string][]).map(([id, key, kind]) => [id, { key, kind }]));
  const subs = new Map(((await db.values<[number, string, number, number]>(sql`select id, name, discretionary, category_id from subcategories`)) as unknown as [number, string, number, number][])
    .map(([id, name, disc, categoryId]) => [id, { name, discretionary: disc === 1, categoryKey: cats.get(categoryId)?.key }]));
  const productNames = new Map(((await db.values<[number, string, string | null, string | null]>(sql`select id, canonical_name, name_en, name_ar from products`)) as unknown as [number, string, string | null, string | null][]).map(([id, c, en, ar]) => [id, { c, en, ar }]));

  type TxV = [string, number, number | null, number, number | null];
  const txRows = (await db.values<TxV>(sql`select booking_date, amount_cents, receipt_id, category_id, subcategory_id from transactions
    where booking_date >= ${from} and booking_date <= ${to} and category_id is not null`)) as unknown as TxV[];
  type ItemV = [string, string, number | null, number, number | null, number | null, number, number | null, string | null, string | null, number | null, string, number];
  // purchased_at is a timestamp ('2026-09-12T17:41:00.000Z'). A receipt is matched to a debit up to MATCH_WINDOW_DAYS
  // before or after it, so the receipts read reach that far outside the periods; the debit's date decides below.
  const itemRows = (await db.values<ItemV>(sql`select substr(r.purchased_at, 1, 10), r.merchant, r.transaction_id, ri.receipt_id, ri.subcategory_id, ri.product_id, ri.line_total_cents, ri.quantity_norm, ri.unit_norm, t.booking_date, t.category_id, r.source, ri.discount_cents
    from receipts r join receipt_items ri on ri.receipt_id = r.id left join transactions t on t.id = r.transaction_id
    where r.purchased_at >= ${addDays(from, -MATCH_WINDOW_DAYS)} and r.purchased_at < ${addDays(to, MATCH_WINDOW_DAYS + 1)}`)) as unknown as ItemV[];

  const spend = (c: { key: string; kind: string } | undefined) => !!c && (SPEND_KINDS as readonly string[]).includes(c.kind) && c.key !== NOT_SPEND;
  const transactions: AnalyticsInput['transactions'] = [];
  for (const [date, amountCents, receiptId, categoryId, subcategoryId] of txRows) {
    const c = cats.get(categoryId);
    if (!spend(c)) continue;
    const sub = subcategoryId != null ? subs.get(subcategoryId) : undefined;
    transactions.push({ cycleIdx: idxOf(date), date, categoryKey: c!.key, subcategoryId, subcategoryName: sub?.name, discretionary: sub ? sub.discretionary : undefined, amountCents, receiptId });
  }
  const items: AnalyticsInput['items'] = [];
  for (const [date, store, transactionId, receiptId, subcategoryId, productId, lineTotalCents, quantityNorm, unitNorm, bookedOn, debitCategoryId, source, discountCents] of itemRows) {
    // A linked receipt's lines belong to its debit's period (Q4); outside the periods, like an unlinked receipt from
    // the margin, they are not counted.
    const cycleIdx = idxOf(bookedOn ?? date);
    if (cycleIdx < 0) continue;
    const sub = subcategoryId != null ? subs.get(subcategoryId) : undefined;
    // The line takes its linked debit's category (a bol.com order paid under Kleding is Kleding), else its subcategory's.
    const debit = debitCategoryId != null ? cats.get(debitCategoryId) : undefined;
    const categoryKey = spend(debit) ? debit!.key : sub?.categoryKey;
    if (!categoryKey) continue; // unlinked and unclassified: nothing says where it belongs
    items.push({
      cycleIdx, date, store: store || null, categoryKey, subcategoryId: subcategoryId ?? 0, subcategoryName: sub?.name ?? UNSORTED, discretionary: sub?.discretionary ?? false,
      productId, productName: productId != null ? productNames.get(productId)?.c ?? null : null, productNameEn: productId != null ? productNames.get(productId)?.en ?? null : null, productNameAr: productId != null ? productNames.get(productId)?.ar ?? null : null, lineTotalCents: paidCents(checkKindOf(source), lineTotalCents, discountCents), quantityNorm, unitNorm: (unitNorm as 'kg' | 'l' | 'pc' | null) ?? null, receiptId, transactionId,
    });
  }
  return { cycles, current: cycles.length - 1, transactions, items };
}

// English-source strings in the source notation (the screens translate them): "+ € 6,10", "− € 4,20", "± 0", or "new" for a first buy.
const delta = (cents: number) => (cents === 0 ? '± 0' : sourceCents(cents, { sign: 'plus' }));
const TREND = { rising: 'up', falling: 'down', stable: 'flat' } as const;
const WEEKDAY = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
const STORE_COLORS = [CATEGORY_KEY.groceries, 'vers', CATEGORY_KEY.transport, CATEGORY_KEY.clothing, CATEGORY_KEY.eatingOut];
const isNew = (i: AnalyticsInput, r: Ranked) => r.prevTotalCents === 0 && r.firstSeen >= i.cycles[i.current].start;
const deltaOf = (i: AnalyticsInput, r: Ranked | undefined) => (!r ? '± 0' : isNew(i, r) ? 'new' : delta(r.deltaPrevCents));
const receiptsIn = (i: AnalyticsInput, match: (l: AnalyticsInput['items'][number]) => boolean) => new Set(i.items.filter((l) => l.cycleIdx === i.current && match(l)).map((l) => l.receiptId)).size;

export async function getGroceriesTree(db: Db, cycle: Cycle, demo: boolean, input?: AnalyticsInput): Promise<typeof demoAnalytics.subcats> {
  if (demo) return analyticsFor(demo).subcats;
  return groceriesTreeOf(input ?? await loadAnalyticsInput(db, cycle));
}

/** Insights → Boodschappen: the tree and the "zonder bon" remainder from one load of the analytics input. */
export async function getGroceries(db: Db, cycle: Cycle, demo: boolean, input?: AnalyticsInput): Promise<{ subcats: typeof demoAnalytics.subcats; withoutReceipt: { cents: number; pct: number } }> {
  if (demo) return { subcats: analyticsFor(demo).subcats, withoutReceipt: analyticsFor(demo).withoutReceipt };
  const i = input ?? await loadAnalyticsInput(db, cycle);
  return { subcats: groceriesTreeOf(i), withoutReceipt: withoutReceiptOf(i) };
}

function groceriesTreeOf(i: AnalyticsInput): typeof demoAnalytics.subcats {
  const g = spendTree(i).find((n) => n.key === CATEGORY_KEY.groceries);
  const r = ranked(i, 'subcategory', CATEGORY_KEY.groceries, i.current);
  return (g?.children ?? []).filter((c) => !c.noReceipt).map((c) => {
    const row = r.find((x) => x.key === c.key);
    return { name: c.label, cents: c.totalCents, pct: Math.round(c.shareOfParent * 100), delta: deltaOf(i, row), trend: TREND[row?.trend ?? 'stable'], discretionary: !!c.discretionary };
  });
}

/** The groceries level-2 remainder ("Zonder bon"): bank spend no linked receipt explains. */
/** Phase 9 (F27) Insights → Boodschappen "Mandje vergelijken": the staples basket per chain over 12 months. */
export async function getBasket(db: Db, now: Date, demo: boolean): Promise<{ staples: number; rows: typeof demoAnalytics.basket }> {
  if (demo) return { staples: DEMO_STAPLES, rows: analyticsFor(demo).basket };
  // Performance A: the staples' lines of the last twelve months (basketCompare looks no further back), counted in SQL;
  // it read every priced line of 400 days.
  const lines = await listStapleLines(db, basketSince(now));
  return { staples: staples(lines, now).length, rows: basketCompare(lines, now).map((r) => ({ store: storeLabel(r.store), coverage: Math.round(r.coverage * 100), cents: r.totalCents })) };
}
// The prototype's own basket is the 30 staples of its intro.
const DEMO_STAPLES = 30;

function withoutReceiptOf(i: AnalyticsInput): { cents: number; pct: number } {
  const g = spendTree(i).find((n) => n.key === CATEGORY_KEY.groceries);
  const rest = g?.children?.find((c) => c.noReceipt);
  return rest ? { cents: rest.totalCents, pct: Math.round(rest.shareOfParent * 100) } : { cents: 0, pct: 0 };
}

/** The Products screen's subcategory pages are groceries only: the engine's key for that one category. */
const inGroceries = (subSlug: string) => `${subSlug}:${CATEGORY_KEY.groceries}`;

/** InsightsSubcategory's headline extras: receipts with this subcategory this cycle, and the median of the
 *  earlier cycles (null before there is any). */
export async function getSubcategoryExtras(db: Db, cycle: Cycle, subSlug: string, demo: boolean, input?: AnalyticsInput): Promise<{ visits: number; medianCents: number | null } | undefined> {
  if (demo) {
    const name = analyticsFor(demo).subcats.find((s) => slugify(s.name) === subSlug)?.name;
    return name ? analyticsFor(demo).subcategoryExtras[name] : undefined;
  }
  const i = input ?? await loadAnalyticsInput(db, cycle);
  const row = ranked(i, 'subcategory', CATEGORY_KEY.groceries, i.current).find((r) => r.key === subSlug);
  return { visits: receiptsIn(i, (l) => l.categoryKey === CATEGORY_KEY.groceries && subKey(l.subcategoryName) === subSlug), medianCents: row && i.current > dataStart(i) ? row.median6Cents : null };
}

export async function getProducts(db: Db, sub: string, demo: boolean, cycle?: Cycle, input?: AnalyticsInput): Promise<(typeof demoAnalytics.products[number] & { nameEn?: string | null; nameAr?: string | null })[]> {
  if (demo || !cycle) return analyticsFor(demo).products;
  const i = input ?? await loadAnalyticsInput(db, cycle);
  return ranked(i, 'product', inGroceries(sub), i.current).map((r) => ({ name: r.label, nameEn: r.nameEn ?? null, nameAr: r.nameAr ?? null, buys: r.count, cents: r.totalCents, delta: deltaOf(i, r), trend: TREND[r.trend] }));
}

export type ProductDetail = typeof demoAnalytics.product & { nameEn?: string | null; nameAr?: string | null; latestItem?: { id: number; receiptId: number; name: string; priceCents: number; product: string } | null };

const PRICE_LABEL: Record<string, [string, string]> = { kg: ['Price per kg now', 'Price per kg 6 periods ago'], l: ['Price per litre now', 'Price per litre 6 periods ago'], pc: ['Price per piece now', 'Price per piece 6 periods ago'] };
// A quantity to two decimals at most, in the source notation ("1,5"): the screen shows it in the language's own.
const qtyNl = (q: number) => {
  const r = Math.round(q * 100) / 100;
  return sourceNumber(r, (String(r).split('.')[1] ?? '').length);
};
const pctNl = (p: number) => (Math.round(p) === 0 ? '± 0 %' : `${p > 0 ? '+' : '−'} ${Math.abs(Math.round(p))} %`);

export async function getProduct(db: Db, sub: string, productName: string, demo: boolean, cycle?: Cycle, input?: AnalyticsInput): Promise<ProductDetail> {
  if (demo || !cycle) return analyticsFor(demo).product;
  const i = input ?? await loadAnalyticsInput(db, cycle);
  // A product not bought this cycle still has its page (from the previous cycle's ranking).
  const parent = inGroceries(sub);
  const r = ranked(i, 'product', parent, i.current).find((x) => slugify(x.key) === slugify(productName))
    ?? ranked(i, 'product', parent, i.current - 1).find((x) => slugify(x.key) === slugify(productName));
  if (!r) return { ...EMPTY_ANALYTICS.product, latestItem: null };
  const key = r.key;
  const now = ranked(i, 'product', parent, i.current).find((x) => x.key === key);
  const p = patterns(i, 'product', key, i.current, parent);
  const unit = p.perBuy.unit ?? r.unit ?? 'pc';
  const [nowLabel, agoLabel] = PRICE_LABEL[unit] ?? PRICE_LABEL.pc;
  const maxStore = Math.max(0, ...p.storeSplit.map((s) => s.totalCents));
  const buys = now?.count ?? 0;
  const lines = i.items.filter((l) => l.productName === key && l.categoryKey === CATEGORY_KEY.groceries && subKey(l.subcategoryName) === sub);
  const line = lines[0];
  // The line as printed, not what it cost: the edit sheet this opens saves the price back as the line total.
  const [latest] = await db
    .select({ id: receiptItems.id, receiptId: receiptItems.receiptId, name: receiptItems.name, priceCents: receiptItems.lineTotalCents })
    .from(receiptItems)
    .innerJoin(receipts, eq(receipts.id, receiptItems.receiptId))
    .where(and(eq(receiptItems.productId, line?.productId ?? -1), inArray(receiptItems.receiptId, lines.map((l) => l.receiptId))))
    .orderBy(desc(receipts.purchasedAt), desc(receiptItems.id))
    .limit(1);
  return {
    name: key,
    nameEn: line?.productNameEn ?? null, nameAr: line?.productNameAr ?? null,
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

/** A mover line; a product also carries its stored English and Arabic names (undefined for a subcategory). */
export type MoverRow = (typeof demoAnalytics.moversUp)[number] & { nameEn?: string | null; nameAr?: string | null };
export async function getMovers(db: Db, cycle: Cycle, demo: boolean, input?: AnalyticsInput): Promise<{ up: MoverRow[]; down: MoverRow[] }> {
  const a = analyticsFor(demo);
  if (demo) return { up: a.moversUp, down: a.moversDown };
  const i = input ?? await loadAnalyticsInput(db, cycle);
  const names = new Map((await db.select({ key: categories.key, name: categories.name }).from(categories)).map((c) => [c.key, c.name]));
  const row = (r: Ranked) => {
    const cat = r.categoryKey ?? CATEGORY_KEY.other;
    return { name: r.label, nameEn: r.nameEn, nameAr: r.nameAr, category: names.get(cat) ?? cat, deltaCents: r.deltaPrevCents, colorKey: cat };
  };
  const m = movers(i, i.current);
  return { up: m.up.map(row), down: m.down.map(row) };
}

/** Spend per category in the cycle to compare with: the previous one, the same one a year ago, or the
 *  median of the earlier cycles that have data (at most six). */
export async function getComparison(db: Db, cycle: Cycle, mode: 'previous' | 'year' | 'median', demo: boolean, input?: AnalyticsInput): Promise<Record<string, number>> {
  if (demo) return analyticsFor(demo).prev;
  const i = input ?? await loadAnalyticsInput(db, cycle);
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

export async function getLeaks(db: Db, cycle: Cycle, demo: boolean, salaryDates?: string[]): Promise<LeakInput[]> {
  if (demo) return analyticsFor(demo).leaks;
  const payday = (await getSetting<number>(db, 'payday')) ?? null;
  return leakInputs(db, payday, cycle, salaryDates ?? (payday == null ? [] : await listSalaryDates(db)));
}

/** The four Health cards (source-notation text; the screens translate it) from a stored row per closed cycle. The labels,
 *  meanings and colours are the demo cards' own (prototype insights-health). */
const HEALTH_METRICS: { pick: (r: StoredHealth) => number | null; format: (v: number) => string; lowerIsBetter: boolean }[] = [
  { pick: (r) => r.savingsRateBps, format: (v) => `${Math.round(v)} %`, lowerIsBetter: false },
  { pick: (r) => r.bufferMonthsX100, format: (v) => `${sourceNumber(v, 1)} mo`, lowerIsBetter: false },
  { pick: (r) => r.fixedRatioBps, format: (v) => `${Math.round(v)} %`, lowerIsBetter: true },
  { pick: (r) => r.discretionaryRatioBps, format: (v) => `${Math.round(v)} %`, lowerIsBetter: true },
];
const FLIP = { up: 'down', down: 'up', flat: 'flat' } as const;
export function healthCardsOf(rows: StoredHealth[]): typeof demoAnalytics.health {
  if (!rows.length) return [];
  return HEALTH_METRICS.map((m, i) => {
    // A null point (the buffer of a backfilled period) is left out: fewer points rather than invented ones.
    const series = rows.flatMap((r) => { const v = m.pick(r); return v == null ? [] : [v / 100]; });
    const glyph = healthTrend(series);
    const d = demoAnalytics.health[i];
    return { value: m.format(series[series.length - 1]), label: d.label, meaning: d.meaning, tone: m.lowerIsBetter ? FLIP[glyph] : glyph, glyph, series, colorKey: d.colorKey };
  });
}

/** Insights/Health outside demo: the stored health of the last eleven closed cycles (written at close, or backfilled from
 *  the history once a payday is set: services/sync/healthBackfill.ts) plus the open one, computed from the same §11.8
 *  inputs a close would use, so one point shows at once. No cards without a payday (no pay cycles) or without a single
 *  booking: `healthEmptyReason` says which, and the screens explain it. */
export async function getHealthSeries(db: Db, demo: boolean, cycle?: Cycle): Promise<typeof demoAnalytics.health> {
  if (demo || !cycle) return analyticsFor(demo).health;
  if (cycle.source !== 'payday') return [];
  const closed = await listHealth(db, 11);
  if (!closed.length && !(await db.values(sql`select 1 from transactions limit 1`)).length) return [];
  const [q, actuals, moved, goals, lastSix] = await Promise.all([
    loadCycleInputs(db, cycle).then(cycleQuantities),
    categoryActuals(db, cycle),
    savingsMoved(db, cycle),
    listGoals(db),
    listClosedCycles(db, 6),
  ]);
  const buffer = goals.find((g) => g.isBuffer);
  const current = healthOfSummary(buffer ? buffer.savedCents : goals.reduce((a, g) => a + g.savedCents, 0), lastSix.flatMap((c) => (c.summary ? [c.summary.variable.spentCents] : [])), closeCycle(q, cycle, actuals, moved));
  return healthCardsOf([...closed, current]);
}

/** Why the Health cards are missing: no payday (no cycles to measure) or a payday and no booking yet. */
export const healthEmptyReason = (cards: unknown[], cycle?: Cycle): 'payday' | 'data' | null => (cards.length ? null : cycle?.source === 'payday' ? 'data' : 'payday');

// Insights → Boodschappen's donut: the cycle's receipt lines by kind, grouped into the screen's six slices (the prototype's
// KINDKEY): the key is the slice's dictionary key, the colour its category colour.
const DONUT_SLICES: { key: string; colorKey: string; kinds: (string | null)[] }[] = [
  { key: 'staple', colorKey: CATEGORY_KEY.groceries, kinds: ['staple'] },
  { key: 'vers', colorKey: 'vers', kinds: ['fresh'] },
  { key: 'snack', colorKey: CATEGORY_KEY.eatingOut, kinds: ['snack'] },
  { key: 'drank', colorKey: CATEGORY_KEY.transport, kinds: ['drink', 'alcohol'] },
  { key: 'kant-en-klaar', colorKey: CATEGORY_KEY.clothing, kinds: ['ready_meal'] },
  { key: CATEGORY_KEY.household, colorKey: CATEGORY_KEY.household, kinds: ['household', 'personal_care', 'nonfood', 'other', null] },
];

export async function getDonut(db: Db, cycle: Cycle, demo: boolean): Promise<typeof demoAnalytics.donut> {
  if (demo) return analyticsFor(demo).donut;
  const rows = (await db.values<[string | null, number]>(sql`select ri.item_kind, sum(${paidSql(sql`r.source`, sql`ri.line_total_cents`, sql`ri.discount_cents`)}) from receipt_items ri join receipts r on r.id = ri.receipt_id
    where r.purchased_at >= ${cycle.start} and r.purchased_at < ${addDays(cycle.end, 1)} group by ri.item_kind`)) as unknown as [string | null, number][];
  const byKind = new Map(rows.map(([k, c]) => [k, Number(c)]));
  return DONUT_SLICES.map((s) => ({ key: s.key, label: s.key, colorKey: s.colorKey, cents: s.kinds.reduce((a, k) => a + (byKind.get(k) ?? 0), 0) })).filter((s) => s.cents > 0);
}

/** A category's spend in each of the last 12 cycles, in euros, oldest first; empty while no cycle before this one has any
 *  (a new install keeps the empty state). */
export async function getCategorySeries(db: Db, key: string, demo: boolean, cycle?: Cycle, salaryDates?: string[]): Promise<number[]> {
  if (demo || !cycle) {
    const a = analyticsFor(demo);
    return key === CATEGORY_KEY.groceries ? a.groceries12 : a.fixedSeries;
  }
  const cents = await categorySpendMany(db, await historyCycles(db, cycle, CHART_CYCLES, salaryDates), key);
  return cents.slice(0, -1).some((c) => c > 0) ? cents.map((c) => Math.round(c / 100)) : [];
}

/** Insights' Trend card: the variable spend of the last 12 cycles in euros with its median and a chart maximum (rounded up
 *  to 50). Empty while no earlier cycle has any. */
export async function getVariableTrend(db: Db, cycle: Cycle, demo: boolean, salaryDates?: string[]): Promise<{ variable12: number[]; variableMedian: number; variableMax: number }> {
  if (demo) { const a = analyticsFor(true); return { variable12: a.variable12, variableMedian: a.variableMedian, variableMax: a.variableMax }; }
  const inputs = await loadCycleInputsMany(db, await historyCycles(db, cycle, CHART_CYCLES, salaryDates));
  const cents = inputs.map((i) => cycleQuantities(i).variableSpentCents);
  if (!cents.slice(0, -1).some((c) => c > 0)) return { variable12: [], variableMedian: 0, variableMax: 0 };
  const euros = cents.map((c) => Math.round(c / 100));
  return { variable12: euros, variableMedian: median(euros), variableMax: Math.ceil(Math.max(...euros) / 50) * 50 };
}

/** Today's balance sparkline: the in-budget accounts' balance at the end of each of the 7 days up to yesterday, the
 *  current balance wound back through the debits and credits since. Empty without a balance.
 *  `current`: that balance, when the caller has read the accounts already (Today), so it is not summed twice.
 *  ponytail: the balance is taken as of now; a bank that reports it with a lag shifts the line by that lag. */
export async function getBalance7(db: Db, now: Date, demo: boolean, current?: number | null): Promise<number[]> {
  if (demo) return analyticsFor(true).balance7;
  const balance = current !== undefined ? current : ((await db.values<[number | null]>(sql`select sum(balance_cents) from accounts where in_budget = 1 and balance_cents is not null`)) as unknown as [number | null][])[0][0];
  if (balance == null) return [];
  const today = amsterdamDay(now);
  const days = Array.from({ length: 7 }, (_, n) => addDays(today, n - 7)); // yesterday - 6 .. yesterday
  const moves = (await db.values<[string, number]>(sql`select t.booking_date, sum(t.amount_cents) from transactions t join accounts a on a.id = t.account_id
    where a.in_budget = 1 and a.balance_cents is not null and t.booking_date > ${days[0]} group by t.booking_date`)) as unknown as [string, number][];
  return days.map((d) => Number(balance) - moves.filter(([day]) => day > d).reduce((a, [, c]) => a + Number(c), 0));
}

// InsightsCategory's donut center ("7 bonnen") — task-5-fix1.md ruling R5. Demo mode reproduces the
// prototype's own literal; non-demo mode counts real receipts booked within the cycle (no per-category
// link on `receipts` yet, so this isn't scoped to groceries specifically, same ponytail as the rest of
// this file's Phase-4 placeholders).
export async function getReceiptCount(db: Db, cycle: Cycle, demo: boolean): Promise<number> {
  if (demo) return RECEIPT_COUNT;
  // purchasedAt is a full timestamp (fixture.ts: "2026-09-12T17:41:00.000Z"); compare only its date part
  // against the cycle's date-only bounds — a plain lte would wrongly exclude the cycle's own end day.
  // Performance A: as a range on the column itself (receipts_purchased_at_idx) — [start, the day after the end).
  const [row] = await db
    .select({ n: sql<number>`count(*)`.mapWith(Number) })
    .from(receipts)
    .where(and(gte(receipts.purchasedAt, cycle.start), lt(receipts.purchasedAt, addDays(cycle.end, 1))));
  return row?.n ?? 0;
}
