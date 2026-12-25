// Item-level analytics (build spec §26.3, pure): the spend tree category → subcategory → product, ranked
// lists with history, movers, buying patterns and receipt coverage. All outputs are cents and counts; the
// LLM only narrates. Category-level cycle totals stay in ./analytics.
import { trend } from './analytics';
import { slugify } from '@/lib/slug';
import { median } from '@/lib/stats';

export interface ItemLine { cycleIdx: number; date: string; store: string | null; categoryKey: string; subcategoryId: number; subcategoryName: string; discretionary: boolean; productId: number | null; productName: string | null; productNameEn?: string | null; productNameAr?: string | null; lineTotalCents: number; /** The line before its discount; left out when there was none. */ fullCents?: number; /** Kompas is not sure of it (data/repos/paid.ts `sureLine`): history, and no price of now. */ doubted?: boolean; quantityNorm: number | null; unitNorm: 'kg' | 'l' | 'pc' | null; receiptId: number; transactionId: number | null }
// An item's `lineTotalCents` is what the line cost, discounts off (match/receiptValidate `paidCents`).
// `subcategoryName`/`discretionary` are set when the transaction's merchant rule names a subcategory.
export interface TxLine { cycleIdx: number; date: string; categoryKey: string; subcategoryId: number | null; subcategoryName?: string; discretionary?: boolean; amountCents: number; receiptId: number | null }
export interface AnalyticsInput { cycles: { idx: number; start: string; end: string }[]; current: number; items: ItemLine[]; transactions: TxLine[] }
export interface TreeNode { key: string; label: string; totalCents: number; shareOfParent: number; count: number; discretionary?: boolean; children?: TreeNode[]; noReceipt?: boolean }
export interface Ranked { key: string; label: string; categoryKey?: string; nameEn?: string | null; nameAr?: string | null; totalCents: number; count: number; avgUnitPriceCents: number | null; unit: string | null; prevTotalCents: number; median6Cents: number; deltaPrevCents: number; deltaMedianPct: number | null; trend: 'rising' | 'stable' | 'falling'; firstSeen: string; lastSeen: string; sparkline: number[]; discretionary?: boolean }
type Level = 'category' | 'subcategory' | 'product';
type Unit = NonNullable<ItemLine['unitNorm']>;

export const trendOf = trend;
export { median };

/** A subcategory's key: its name as the route slug ("Snacks & zoet" → "snacks-zoet"). Performance A: every receipt
 *  line asks for it, so the slug of each name is made once. */
const slugs = new Map<string, string>();
export function subKey(name: string): string {
  let k = slugs.get(name);
  if (k === undefined) {
    if (slugs.size > 5000) slugs.clear();
    k = slugify(name);
    slugs.set(name, k);
  }
  return k;
}

/** The name of a receipt line with no subcategory (`subcategoryId` 0); shown through the dictionary like any stored name. */
export const UNSORTED = 'Other';
const UNSORTED_KEY = subKey(UNSORTED);

// A line takes its debit's category, so one subcategory name ("Other" above all) can stand under several categories.
const sharedCache = new WeakMap<AnalyticsInput, Set<string>>();
function sharedNames(i: AnalyticsInput): Set<string> {
  let shared = sharedCache.get(i);
  if (!shared) {
    const first = new Map<string, string>();
    sharedCache.set(i, (shared = new Set()));
    for (const x of [...i.items, ...i.transactions]) {
      if (!x.subcategoryName) continue;
      const k = subKey(x.subcategoryName);
      if (!first.has(k)) first.set(k, x.categoryKey);
      else if (first.get(k) !== x.categoryKey) shared.add(k);
    }
  }
  return shared;
}

/** The key that groups and matches subcategories: its name's slug. Across categories (`mixed`), a name that stands
 *  under more than one carries its category ("other:kleding"), so two such rows stay two. */
function groupKey(i: AnalyticsInput, name: string, categoryKey: string, mixed: boolean): string {
  const k = subKey(name);
  return mixed && sharedNames(i).has(k) ? `${k}:${categoryKey}` : k;
}

/** Whether `key` names a row: the bare name matches it under every category, "name:category" under that one only. */
const names = (key: string, bare: string, categoryKey: string) => key === bare || key === `${bare}:${categoryKey}`;

/** A product bought under two categories is one row per category on a list that holds both, as "Other" is. */
function splitByCategory(rows: Row[]): Row[] {
  const first = new Map<string, string>();
  const shared = new Set<string>();
  for (const r of rows) {
    const c = first.get(r.key);
    if (c === undefined) first.set(r.key, r.categoryKey);
    else if (c !== r.categoryKey) shared.add(r.key);
  }
  return shared.size ? rows.map((r) => (shared.has(r.key) ? { ...r, key: `${r.key}:${r.categoryKey}` } : r)) : rows;
}

/** The first cycle with any data: earlier cycles are not history (a new install has no zero-spend past). */
export function dataStart(i: AnalyticsInput): number {
  let min = Infinity;
  for (const l of i.items) if (l.cycleIdx < min) min = l.cycleIdx;
  for (const t of i.transactions) if (t.cycleIdx < min) min = t.cycleIdx;
  return min === Infinity ? i.current : min;
}

// One spend row per level: a transaction (category, or its own subcategory) or a receipt line.
interface Row { cycleIdx: number; date: string; key: string; label: string; categoryKey: string; unsorted?: boolean; nameEn?: string | null; nameAr?: string | null; cents: number; /** Before the discount (receipt lines only). */ full?: number; doubted?: boolean; qty: number | null; unit: string | null; store: string | null; receiptId: number | null; discretionary: boolean }

// Performance A: one input serves many calls (a screen ranks, compares and reads patterns from the same load), so the
// rows of each level are made once per input.
const rowCache = new WeakMap<AnalyticsInput, Map<string, Row[]>>();
function rowsOf(i: AnalyticsInput, level: Level, parentKey: string | null): Row[] {
  let byInput = rowCache.get(i);
  if (!byInput) rowCache.set(i, (byInput = new Map()));
  const key = `${level}\u0000${parentKey ?? ''}`;
  let rows = byInput.get(key);
  if (!rows) byInput.set(key, (rows = buildRows(i, level, parentKey)));
  return rows;
}

function buildRows(i: AnalyticsInput, level: Level, parentKey: string | null): Row[] {
  if (level === 'category') {
    return i.transactions.map((t) => ({ cycleIdx: t.cycleIdx, date: t.date, key: t.categoryKey, label: t.categoryKey, categoryKey: t.categoryKey, cents: -t.amountCents, qty: null, unit: null, store: null, receiptId: t.receiptId, discretionary: false }));
  }
  const mixed = parentKey == null;
  const items = i.items.filter((l) => (level === 'subcategory' ? mixed || l.categoryKey === parentKey : (mixed || names(parentKey!, subKey(l.subcategoryName), l.categoryKey)) && l.productName != null));
  const fromItems: Row[] = items.map((l) => ({
    cycleIdx: l.cycleIdx, date: l.date, categoryKey: l.categoryKey, ...(l.subcategoryId === 0 && { unsorted: true }), key: level === 'subcategory' ? groupKey(i, l.subcategoryName, l.categoryKey, mixed) : l.productName!, label: level === 'subcategory' ? l.subcategoryName : l.productName!, ...(level !== 'subcategory' && { nameEn: l.productNameEn, nameAr: l.productNameAr }),
    cents: l.lineTotalCents, full: Math.max(l.fullCents ?? 0, l.lineTotalCents), doubted: l.doubted, qty: l.quantityNorm, unit: l.unitNorm, store: l.store, receiptId: l.receiptId, discretionary: l.discretionary,
  }));
  if (level !== 'subcategory') return splitByCategory(fromItems);
  // Receiptless transactions whose merchant rule names a subcategory (§26.2 step 6).
  const fromTx: Row[] = i.transactions
    .filter((t) => t.receiptId == null && t.subcategoryName && (parentKey == null || t.categoryKey === parentKey))
    .map((t) => ({ cycleIdx: t.cycleIdx, date: t.date, key: groupKey(i, t.subcategoryName!, t.categoryKey, mixed), label: t.subcategoryName!, categoryKey: t.categoryKey, cents: -t.amountCents, qty: null, unit: null, store: null, receiptId: null, discretionary: !!t.discretionary }));
  return shownRows([...fromItems, ...fromTx]);
}

/** Discount lines net into their category's "Other"; a period where that leaves 0 or less has no "Other" row. */
function shownRows(rows: Row[]): Row[] {
  const net = new Map<string, number>();
  const at = (r: Row) => `${r.key}\u0000${r.cycleIdx}`;
  for (const r of rows) if (r.unsorted) net.set(at(r), (net.get(at(r)) ?? 0) + r.cents);
  return rows.filter((r) => !r.unsorted || net.get(at(r))! > 0);
}

const totalIn = (rows: Row[], key: string, cycleIdx: number) => rows.reduce((a, r) => (r.key === key && r.cycleIdx === cycleIdx ? a + r.cents : a), 0);
function unitPrice(rows: Row[]): { cents: number | null; unit: string | null } {
  const q = rows.filter((r) => r.cents > 0 && r.qty != null && r.qty > 0 && r.unit); // a free or returned line is no price
  if (!q.length) return { cents: null, unit: null };
  const qty = q.reduce((a, r) => a + r.qty!, 0);
  return { cents: Math.round(q.reduce((a, r) => a + r.cents, 0) / qty), unit: q[0].unit };
}

// Performance A: the rows grouped by key once (with each key's total per cycle), instead of filtering every row
// again for every key — ranked() over 240 products read the 3 600 lines 240 times, each a dozen times over.
interface Group { rows: Row[]; byCycle: Map<number, number> }
function groupRows(rows: Row[]): Map<string, Group> {
  const out = new Map<string, Group>();
  for (const r of rows) {
    let g = out.get(r.key);
    if (!g) out.set(r.key, (g = { rows: [], byCycle: new Map() }));
    g.rows.push(r);
    g.byCycle.set(r.cycleIdx, (g.byCycle.get(r.cycleIdx) ?? 0) + r.cents);
  }
  return out;
}
const groupCache = new WeakMap<Row[], Map<string, Group>>();
function groupsOf(rows: Row[]): Map<string, Group> {
  let g = groupCache.get(rows);
  if (!g) groupCache.set(rows, (g = groupRows(rows)));
  return g;
}

function stats(g: Group, key: string, cycleIdx: number, start: number): Ranked {
  const mine = g.rows;
  const at = (c: number) => g.byCycle.get(c) ?? 0;
  const now = mine.filter((r) => r.cycleIdx === cycleIdx);
  const totalCents = at(cycleIdx);
  const prevTotalCents = at(cycleIdx - 1);
  const median6Cents = median(Array.from({ length: 6 }, (_, n) => cycleIdx - 1 - n).filter((c) => c >= start).map(at));
  const sparkline = Array.from({ length: 12 }, (_, n) => at(cycleIdx - 11 + n));
  const history = sparkline.slice(Math.max(0, 12 - (cycleIdx - start + 1)));
  const dates = mine.map((r) => r.date).sort();
  const price = unitPrice(now);
  return {
    key, label: mine[0]?.label ?? key, categoryKey: mine[mine.length - 1]?.categoryKey, nameEn: mine[0]?.nameEn, nameAr: mine[0]?.nameAr, totalCents, count: now.length, avgUnitPriceCents: price.cents, unit: price.unit,
    prevTotalCents, median6Cents, deltaPrevCents: totalCents - prevTotalCents, deltaMedianPct: median6Cents ? Math.round(((totalCents - median6Cents) / median6Cents) * 1000) / 10 : null,
    trend: trendOf(history), firstSeen: dates[0] ?? '', lastSeen: dates[dates.length - 1] ?? '', sparkline,
    ...(mine.some((r) => r.discretionary) && { discretionary: true }),
  };
}

/** The keys with spend in one cycle, biggest first. */
function rankRows(i: AnalyticsInput, rows: Row[], cycleIdx: number, limit?: number): Ranked[] {
  const groups = groupsOf(rows);
  const start = dataStart(i);
  const keys = [...new Set(rows.filter((r) => r.cycleIdx === cycleIdx).map((r) => r.key))];
  const out = keys.map((k) => stats(groups.get(k)!, k, cycleIdx, start)).filter((r) => r.totalCents > 0).sort((a, b) => b.totalCents - a.totalCents || a.label.localeCompare(b.label));
  return limit == null ? out : out.slice(0, limit);
}

export function ranked(i: AnalyticsInput, level: Level, parentKey: string | null, cycleIdx: number, limit?: number): Ranked[] {
  return rankRows(i, rowsOf(i, level, parentKey), cycleIdx, limit);
}

/** Spend per key in one cycle (only keys with spend). */
export function totalsBy(i: AnalyticsInput, level: Level, parentKey: string | null, cycleIdx: number): Record<string, number> {
  const out: Record<string, number> = {};
  for (const r of rowsOf(i, level, parentKey)) if (r.cycleIdx === cycleIdx) out[r.key] = (out[r.key] ?? 0) + r.cents;
  for (const k of Object.keys(out)) if (!out[k]) delete out[k];
  return out;
}

export function compare(i: AnalyticsInput, a: number, b: number, level: Level, parentKey: string | null): { key: string; label: string; categoryKey?: string; aCents: number; bCents: number; deltaCents: number }[] {
  const rows = rowsOf(i, level, parentKey);
  const keys = [...new Set(rows.filter((r) => r.cycleIdx === a || r.cycleIdx === b).map((r) => r.key))].sort();
  return keys.map((key) => {
    const aCents = totalIn(rows, key, a);
    const bCents = totalIn(rows, key, b);
    const first = rows.find((r) => r.key === key)!;
    return { key, label: first.label, ...(level !== 'category' && (parentKey == null || first.key.endsWith(`:${first.categoryKey}`)) && { categoryKey: first.categoryKey }), aCents, bCents, deltaCents: aCents - bCents };
  });
}

/** The ten biggest rises and falls against the previous cycle, subcategories and products together. */
export function movers(i: AnalyticsInput, cycleIdx: number): { up: Ranked[]; down: Ranked[] } {
  const start = dataStart(i);
  // Performance A: the change against the previous cycle comes from the groups' per-cycle totals; the full stats (a
  // sparkline, a median, first and last seen) are worked out for the twenty keys shown, not for every key.
  const all = (['subcategory', 'product'] as const).flatMap((level) => {
    const rows = rowsOf(i, level, null);
    const groups = groupsOf(rows);
    const keys = [...new Set(rows.filter((r) => r.cycleIdx === cycleIdx || r.cycleIdx === cycleIdx - 1).map((r) => r.key))];
    return keys.map((key) => {
      const g = groups.get(key)!;
      return { key, g, delta: (g.byCycle.get(cycleIdx) ?? 0) - (g.byCycle.get(cycleIdx - 1) ?? 0) };
    });
  });
  // Array.sort is stable: equal changes keep the order the full list had.
  const pick = (xs: typeof all) => xs.slice(0, 10).map((x) => stats(x.g, x.key, cycleIdx, start));
  return {
    up: pick(all.filter((r) => r.delta > 0).sort((a, b) => b.delta - a.delta)),
    down: pick(all.filter((r) => r.delta < 0).sort((a, b) => a.delta - b.delta)),
  };
}

// Spend per category from the bank; below it the receipt lines of LINKED receipts (so the tree always sums
// to the bank total), receiptless transactions with their own subcategory, and "zonder bon" for the rest.
export function spendTree(i: AnalyticsInput, cycleIdx: number = i.current): TreeNode[] {
  const tx = i.transactions.filter((t) => t.cycleIdx === cycleIdx);
  const lines = i.items.filter((l) => l.cycleIdx === cycleIdx && l.transactionId != null && l.lineTotalCents !== 0); // a free line is no row
  const share = (part: number, whole: number) => (whole ? part / whole : 0);
  const cats = [...new Set(tx.map((t) => t.categoryKey))];
  const grand = tx.reduce((a, t) => a - t.amountCents, 0);
  const nodes = cats.map((cat): TreeNode => {
    const mine = tx.filter((t) => t.categoryKey === cat);
    const total = mine.reduce((a, t) => a - t.amountCents, 0);
    const subs = new Map<string, TreeNode>();
    const add = (key: string, label: string, cents: number, discretionary: boolean, product: string | null) => {
      const n = subs.get(key) ?? { key, label, totalCents: 0, shareOfParent: 0, count: 0, children: [], ...(discretionary && { discretionary: true }) };
      n.totalCents += cents;
      n.count++;
      if (product) {
        const p = n.children!.find((c) => c.key === product) ?? n.children![n.children!.push({ key: product, label: product, totalCents: 0, shareOfParent: 0, count: 0 }) - 1];
        p.totalCents += cents;
        p.count++;
      }
      subs.set(key, n);
    };
    for (const l of lines.filter((l) => l.categoryKey === cat)) add(subKey(l.subcategoryName), l.subcategoryName, l.lineTotalCents, l.discretionary, l.productName);
    for (const t of mine.filter((t) => t.receiptId == null && t.subcategoryName)) add(subKey(t.subcategoryName!), t.subcategoryName!, -t.amountCents, !!t.discretionary, null);
    const children = [...subs.values()];
    // A discount that outweighs the unsorted lines is not shown, but stays counted: "no receipt" does not absorb it.
    const rest = Math.min(total, total - children.reduce((a, c) => a + c.totalCents, 0));
    const hidden = children.findIndex((c) => c.key === UNSORTED_KEY && c.totalCents <= 0);
    if (hidden >= 0) children.splice(hidden, 1);
    if (rest > 0) children.push({ key: 'no_receipt', label: 'no_receipt', totalCents: rest, shareOfParent: 0, count: mine.filter((t) => t.receiptId == null && !t.subcategoryName).length, noReceipt: true });
    for (const c of children) {
      c.shareOfParent = Math.min(1, share(c.totalCents, total)); // lines can exceed a debit (a receipt over its debit): never above 100 %
      if (c.children?.length) {
        c.children.sort((a, b) => b.totalCents - a.totalCents);
        for (const p of c.children) p.shareOfParent = share(p.totalCents, c.totalCents);
      } else delete c.children;
    }
    children.sort((a, b) => Number(!!a.noReceipt) - Number(!!b.noReceipt) || b.totalCents - a.totalCents);
    return { key: cat, label: cat, totalCents: total, shareOfParent: share(total, grand), count: mine.length, children };
  });
  return nodes.sort((a, b) => b.totalCents - a.totalCents);
}

const weekday = (iso: string) => new Date(`${iso}T12:00:00Z`).getUTCDay();
function mode(xs: number[]): number | null {
  if (!xs.length) return null;
  const c = new Map<number, number>();
  for (const x of xs) c.set(x, (c.get(x) ?? 0) + 1);
  return [...c].sort((a, b) => b[1] - a[1] || a[0] - b[0])[0][0];
}

/** How one product or subcategory is bought: over the last six cycles up to `cycleIdx`. */
export function patterns(i: AnalyticsInput, level: 'product' | 'subcategory', key: string, cycleIdx: number, parentKey: string | null = null) {
  const rows = rowsOf(i, level, parentKey).filter((r) => names(key, level === 'subcategory' ? subKey(r.label) : r.label, r.categoryKey));
  const window = rows.filter((r) => r.cycleIdx <= cycleIdx && r.cycleIdx > cycleIdx - 6);
  const first = dataStart(i); // cycles before the first data are not history (as in ranked)
  const cyclesInWindow = i.cycles.filter((c) => c.idx <= cycleIdx && c.idx > cycleIdx - 6 && c.idx >= first).length || 1;
  const now = unitPrice(rows.filter((r) => r.cycleIdx === cycleIdx)).cents;
  const ago = unitPrice(rows.filter((r) => r.cycleIdx === cycleIdx - 6)).cents;
  const stores = new Map<string, Row[]>();
  for (const r of window) if (r.store) stores.set(r.store, [...(stores.get(r.store) ?? []), r]);
  const qtys = window.filter((r) => r.qty != null).map((r) => r.qty!);
  return {
    buysPerCycle: Math.round((new Set(window.map((r) => r.receiptId)).size / cyclesInWindow) * 10) / 10,
    typicalWeekday: mode(window.map((r) => weekday(r.date))),
    perBuy: { quantity: qtys.length ? median(qtys.map((q) => q * 1000)) / 1000 : null, unit: window.find((r) => r.unit)?.unit ?? null, cents: median(window.map((r) => r.cents)) },
    unitPriceNowCents: now,
    unitPrice6AgoCents: ago,
    priceDriftPct: now != null && ago ? Math.round((now / ago - 1) * 1000) / 10 : null,
    storeSplit: [...stores].map(([store, rs]) => ({ store, totalCents: rs.reduce((a, r) => a + r.cents, 0), unitPriceCents: unitPrice(rs).cents })).sort((a, b) => b.totalCents - a.totalCents),
    sameMonthLastYearCents: i.cycles.some((c) => c.idx === cycleIdx - 12) ? rows.reduce((a, r) => (r.cycleIdx === cycleIdx - 12 ? a + r.cents : a), 0) : null,
  };
}

export function receiptCoverage(i: AnalyticsInput, cycleIdx: number, categoryKey: string): { coveredCents: number; totalCents: number; share: number } {
  const tx = i.transactions.filter((t) => t.cycleIdx === cycleIdx && t.categoryKey === categoryKey);
  const totalCents = tx.reduce((a, t) => a - t.amountCents, 0);
  const coveredCents = tx.filter((t) => t.receiptId != null).reduce((a, t) => a - t.amountCents, 0);
  return { coveredCents, totalCents, share: totalCents ? coveredCents / totalCents : 0 };
}

export interface ShopPrice { store: string; unit: Unit | null; latestUnitCents: number | null; latestDate: string; /** Only doubted lines are left for this shop: its price is compared with none. */ doubted?: boolean; buys: number; series: { cycleIdx: number; unitCents: number }[] }
export interface ProductPrices { unit: Unit | null; shops: ShopPrice[]; cheapest: string | null; buysPerCycle: number; nameEn: string | null; nameAr: string | null }

/** The unit a line can be priced by: none without a quantity above 0. */
const measure = (r: Row) => (r.qty != null && r.qty > 0 ? (r.unit as Unit | null) : null);

/** The unit most buys have, then the one bought most recently; null when no line has one. */
function mainUnit(rows: Row[]): Unit | null {
  const seen = new Map<Unit, { buys: Set<number | null>; last: string }>();
  for (const r of rows) {
    const u = measure(r);
    if (!u) continue;
    let x = seen.get(u);
    if (!x) seen.set(u, (x = { buys: new Set(), last: '' }));
    x.buys.add(r.receiptId);
    if (r.date > x.last) x.last = r.date;
  }
  return [...seen].sort(([a, x], [b, y]) => y.buys.size - x.buys.size || y.last.localeCompare(x.last) || a.localeCompare(b))[0]?.[0] ?? null;
}

/**
 * One product's price in each shop it was bought in; `productKey` is a bare name (every category) or "name:category".
 * A price is per kilo, litre or piece when the lines say so, else what one line costs, and only lines above 0 count (a
 * return or a free line is no price). `latestUnitCents`, and so `cheapest`, is the price before the discount, as on a shopping list: a
 * bonus of last month is no price of now. `series` is what was paid. A shop is priced in the product's main unit if it sells by it,
 * else in its own.
 * `cheapest` is among the shops priced in the main unit whose `latestDate` is on or after `oldest` (yyyy-MM-dd): an older price is
 * shown, and is no price of now. So is a doubted line: `series` has it, a shop's price is its last sure one, and a shop with doubted
 * lines only (`doubted`) shows the last of those and is compared with none. `store` is the receipt's merchant text as written.
 */
export function productPrices(i: AnalyticsInput, productKey: string, oldest = ''): ProductPrices {
  const rows = rowsOf(i, 'product', null).filter((r) => names(productKey, r.label, r.categoryKey));
  const paid = rows.filter((r) => r.cents > 0 && r.store);
  const sure = (rs: Row[]) => { const s = rs.filter((r) => !r.doubted); return s.length ? s : rs; };
  const unit = mainUnit(sure(paid));
  const byStore = new Map<string, Row[]>();
  for (const r of paid) {
    const mine = byStore.get(r.store!);
    if (mine) mine.push(r);
    else byStore.set(r.store!, [r]);
  }
  const shops = [...byStore].map(([store, mine]): ShopPrice => {
    const own = unit && sure(mine).some((r) => measure(r) === unit) ? unit : mainUnit(sure(mine));
    const price = (rs: Row[]) => (own ? unitPrice(rs).cents! : Math.round(rs.reduce((a, r) => a + r.cents, 0) / rs.length));
    const cycles = new Map<number, Row[]>();
    for (const r of mine) {
      if (measure(r) !== own) continue;
      const c = cycles.get(r.cycleIdx);
      if (c) c.push(r);
      else cycles.set(r.cycleIdx, [r]);
    }
    // A line the discount made free was paid nothing for, and still says what the shop asks.
    const asked = sure(rows.filter((r) => r.store === store && r.full! > 0 && measure(r) === own)).map((r) => ({ ...r, cents: r.full! }));
    const latestDate = asked.reduce((a, r) => (r.date > a ? r.date : a), '');
    const last = asked.filter((r) => r.date === latestDate);
    return { store, unit: own, latestUnitCents: price(last), latestDate, doubted: last.some((r) => r.doubted), buys: new Set(mine.map((r) => r.receiptId)).size, series: [...cycles].sort(([a], [b]) => a - b).map(([cycleIdx, rs]) => ({ cycleIdx, unitCents: price(rs) })) };
  }).sort((a, b) => b.buys - a.buys || a.store.localeCompare(b.store));
  let cheapest: ShopPrice | null = null;
  for (const s of shops) if (s.unit === unit && !s.doubted && s.latestDate >= oldest && (!cheapest || s.latestUnitCents! < cheapest.latestUnitCents!)) cheapest = s;
  return {
    unit, shops, cheapest: cheapest?.store ?? null, buysPerCycle: patterns(i, 'product', productKey, i.current).buysPerCycle,
    nameEn: rows.find((r) => r.nameEn)?.nameEn ?? null, nameAr: rows.find((r) => r.nameAr)?.nameAr ?? null,
  };
}

export interface Riser { key: string; label: string; categoryKey: string; nameEn?: string | null; nameAr?: string | null; cents: number; prevCents: number; deltaCents: number }

/**
 * Every row with spend in the period, the biggest increase against the previous one first; `prevUntil` (the last day of
 * the previous period counted) cuts that period to the days the current one has had. Rows that fell or stayed level
 * are returned too: a caller showing what rose filters on `deltaCents > 0`.
 */
export function risers(i: AnalyticsInput, level: 'subcategory' | 'product', cycleIdx: number, prevUntil: string | null, limit = 10): Riser[] {
  // shownRows again: the cut can leave the previous period's "Other" with only its discounts.
  const rows = shownRows(rowsOf(i, level, null).filter((r) => r.cycleIdx === cycleIdx || (r.cycleIdx === cycleIdx - 1 && (prevUntil == null || r.date <= prevUntil))));
  const by = new Map<string, Riser>();
  for (const r of rows) {
    let x = by.get(r.key);
    if (!x) by.set(r.key, (x = { key: r.key, label: r.label, categoryKey: r.categoryKey, nameEn: r.nameEn, nameAr: r.nameAr, cents: 0, prevCents: 0, deltaCents: 0 }));
    if (r.cycleIdx === cycleIdx) x.cents += r.cents;
    else x.prevCents += r.cents;
  }
  return [...by.values()].filter((x) => x.cents > 0).map((x) => ({ ...x, deltaCents: x.cents - x.prevCents })).sort((a, b) => b.deltaCents - a.deltaCents || a.label.localeCompare(b.label)).slice(0, limit);
}

// Performance A: the rows per level and their groups are memoised per input (rowsOf, groupsOf); the input itself is one
// cached query shared by the Insights screens (src/hooks/analyticsInput.ts).
