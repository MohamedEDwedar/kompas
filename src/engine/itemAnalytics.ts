// Item-level analytics (build spec §26.3, pure): the spend tree category → subcategory → product, ranked
// lists with history, movers, buying patterns and receipt coverage. All outputs are cents and counts; the
// LLM only narrates. Category-level cycle totals stay in ./analytics.
import { trend } from './analytics';
import { slugify } from '@/lib/slug';

export interface ItemLine { cycleIdx: number; date: string; store: string | null; categoryKey: string; subcategoryId: number; subcategoryName: string; discretionary: boolean; productId: number | null; productName: string | null; lineTotalCents: number; quantityNorm: number | null; unitNorm: 'kg' | 'l' | 'pc' | null; receiptId: number; transactionId: number | null }
// `subcategoryName`/`discretionary` are set when the transaction's merchant rule names a subcategory.
export interface TxLine { cycleIdx: number; date: string; categoryKey: string; subcategoryId: number | null; subcategoryName?: string; discretionary?: boolean; amountCents: number; receiptId: number | null }
export interface AnalyticsInput { cycles: { idx: number; start: string; end: string }[]; current: number; items: ItemLine[]; transactions: TxLine[] }
export interface TreeNode { key: string; label: string; totalCents: number; shareOfParent: number; count: number; discretionary?: boolean; children?: TreeNode[]; noReceipt?: boolean }
export interface Ranked { key: string; label: string; totalCents: number; count: number; avgUnitPriceCents: number | null; unit: string | null; prevTotalCents: number; median6Cents: number; deltaPrevCents: number; deltaMedianPct: number | null; trend: 'rising' | 'stable' | 'falling'; firstSeen: string; lastSeen: string; sparkline: number[]; discretionary?: boolean }
type Level = 'category' | 'subcategory' | 'product';

export const trendOf = trend;
export function median(xs: number[]): number {
  if (!xs.length) return 0;
  const s = [...xs].sort((a, b) => a - b);
  const m = s.length >> 1;
  return s.length % 2 ? s[m] : Math.round((s[m - 1] + s[m]) / 2);
}

/** A subcategory's key: its name as the route slug ("Snacks & zoet" → "snacks-zoet"). */
export const subKey = slugify;

/** The first cycle with any data: earlier cycles are not history (a new install has no zero-spend past). */
export function dataStart(i: AnalyticsInput): number {
  const all = [...i.items.map((l) => l.cycleIdx), ...i.transactions.map((t) => t.cycleIdx)];
  return all.length ? Math.min(...all) : i.current;
}

// One spend row per level: a transaction (category, or its own subcategory) or a receipt line.
interface Row { cycleIdx: number; date: string; key: string; label: string; cents: number; qty: number | null; unit: string | null; store: string | null; receiptId: number | null; discretionary: boolean }

function rowsOf(i: AnalyticsInput, level: Level, parentKey: string | null): Row[] {
  if (level === 'category') {
    return i.transactions.map((t) => ({ cycleIdx: t.cycleIdx, date: t.date, key: t.categoryKey, label: t.categoryKey, cents: -t.amountCents, qty: null, unit: null, store: null, receiptId: t.receiptId, discretionary: false }));
  }
  const items = i.items.filter((l) => (level === 'subcategory' ? parentKey == null || l.categoryKey === parentKey : (parentKey == null || subKey(l.subcategoryName) === parentKey) && l.productName != null));
  const fromItems: Row[] = items.map((l) => ({
    cycleIdx: l.cycleIdx, date: l.date, key: level === 'subcategory' ? subKey(l.subcategoryName) : l.productName!, label: level === 'subcategory' ? l.subcategoryName : l.productName!,
    cents: l.lineTotalCents, qty: l.quantityNorm, unit: l.unitNorm, store: l.store, receiptId: l.receiptId, discretionary: l.discretionary,
  }));
  if (level !== 'subcategory') return fromItems;
  // Receiptless transactions whose merchant rule names a subcategory (§26.2 step 6).
  const fromTx: Row[] = i.transactions
    .filter((t) => t.receiptId == null && t.subcategoryName && (parentKey == null || t.categoryKey === parentKey))
    .map((t) => ({ cycleIdx: t.cycleIdx, date: t.date, key: subKey(t.subcategoryName!), label: t.subcategoryName!, cents: -t.amountCents, qty: null, unit: null, store: null, receiptId: null, discretionary: !!t.discretionary }));
  return [...fromItems, ...fromTx];
}

const totalIn = (rows: Row[], key: string, cycleIdx: number) => rows.reduce((a, r) => (r.key === key && r.cycleIdx === cycleIdx ? a + r.cents : a), 0);
function unitPrice(rows: Row[]): { cents: number | null; unit: string | null } {
  const q = rows.filter((r) => r.qty != null && r.qty > 0 && r.unit);
  if (!q.length) return { cents: null, unit: null };
  const qty = q.reduce((a, r) => a + r.qty!, 0);
  return { cents: Math.round(q.reduce((a, r) => a + r.cents, 0) / qty), unit: q[0].unit };
}

function stats(rows: Row[], key: string, cycleIdx: number, start: number): Ranked {
  const mine = rows.filter((r) => r.key === key);
  const now = mine.filter((r) => r.cycleIdx === cycleIdx);
  const totalCents = totalIn(mine, key, cycleIdx);
  const prevTotalCents = totalIn(mine, key, cycleIdx - 1);
  const median6Cents = median(Array.from({ length: 6 }, (_, n) => cycleIdx - 1 - n).filter((c) => c >= start).map((c) => totalIn(mine, key, c)));
  const sparkline = Array.from({ length: 12 }, (_, n) => totalIn(mine, key, cycleIdx - 11 + n));
  const history = sparkline.slice(Math.max(0, 12 - (cycleIdx - start + 1)));
  const dates = mine.map((r) => r.date).sort();
  const price = unitPrice(now);
  return {
    key, label: mine[0]?.label ?? key, totalCents, count: now.length, avgUnitPriceCents: price.cents, unit: price.unit,
    prevTotalCents, median6Cents, deltaPrevCents: totalCents - prevTotalCents, deltaMedianPct: median6Cents ? Math.round(((totalCents - median6Cents) / median6Cents) * 1000) / 10 : null,
    trend: trendOf(history), firstSeen: dates[0] ?? '', lastSeen: dates[dates.length - 1] ?? '', sparkline,
    ...(mine.some((r) => r.discretionary) && { discretionary: true }),
  };
}

export function ranked(i: AnalyticsInput, level: Level, parentKey: string | null, cycleIdx: number, limit?: number): Ranked[] {
  const rows = rowsOf(i, level, parentKey);
  const keys = [...new Set(rows.filter((r) => r.cycleIdx === cycleIdx).map((r) => r.key))];
  const out = keys.map((k) => stats(rows, k, cycleIdx, dataStart(i))).filter((r) => r.totalCents > 0).sort((a, b) => b.totalCents - a.totalCents || a.label.localeCompare(b.label));
  return limit == null ? out : out.slice(0, limit);
}

/** Spend per key in one cycle (only keys with spend). */
export function totalsBy(i: AnalyticsInput, level: Level, parentKey: string | null, cycleIdx: number): Record<string, number> {
  const out: Record<string, number> = {};
  for (const r of rowsOf(i, level, parentKey)) if (r.cycleIdx === cycleIdx) out[r.key] = (out[r.key] ?? 0) + r.cents;
  for (const k of Object.keys(out)) if (!out[k]) delete out[k];
  return out;
}

export function compare(i: AnalyticsInput, a: number, b: number, level: Level, parentKey: string | null): { key: string; label: string; aCents: number; bCents: number; deltaCents: number }[] {
  const rows = rowsOf(i, level, parentKey);
  const keys = [...new Set(rows.filter((r) => r.cycleIdx === a || r.cycleIdx === b).map((r) => r.key))].sort();
  return keys.map((key) => {
    const aCents = totalIn(rows, key, a);
    const bCents = totalIn(rows, key, b);
    return { key, label: rows.find((r) => r.key === key)!.label, aCents, bCents, deltaCents: aCents - bCents };
  });
}

/** The ten biggest rises and falls against the previous cycle, subcategories and products together. */
export function movers(i: AnalyticsInput, cycleIdx: number): { up: Ranked[]; down: Ranked[] } {
  const all = (['subcategory', 'product'] as const).flatMap((level) => {
    const rows = rowsOf(i, level, null);
    const keys = [...new Set(rows.filter((r) => r.cycleIdx === cycleIdx || r.cycleIdx === cycleIdx - 1).map((r) => r.key))];
    return keys.map((k) => stats(rows, k, cycleIdx, dataStart(i)));
  });
  return {
    up: all.filter((r) => r.deltaPrevCents > 0).sort((a, b) => b.deltaPrevCents - a.deltaPrevCents).slice(0, 10),
    down: all.filter((r) => r.deltaPrevCents < 0).sort((a, b) => a.deltaPrevCents - b.deltaPrevCents).slice(0, 10),
  };
}

// Spend per category from the bank; below it the receipt lines of LINKED receipts (so the tree always sums
// to the bank total), receiptless transactions with their own subcategory, and "zonder bon" for the rest.
export function spendTree(i: AnalyticsInput, cycleIdx: number = i.current): TreeNode[] {
  const tx = i.transactions.filter((t) => t.cycleIdx === cycleIdx);
  const lines = i.items.filter((l) => l.cycleIdx === cycleIdx && l.transactionId != null);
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
    const rest = total - children.reduce((a, c) => a + c.totalCents, 0);
    if (rest > 0) children.push({ key: 'no_receipt', label: 'no_receipt', totalCents: rest, shareOfParent: 0, count: mine.filter((t) => t.receiptId == null && !t.subcategoryName).length, noReceipt: true });
    for (const c of children) {
      c.shareOfParent = share(c.totalCents, total);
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
export function patterns(i: AnalyticsInput, level: 'product' | 'subcategory', key: string, cycleIdx: number) {
  const rows = rowsOf(i, level, null).filter((r) => r.key === key);
  const window = rows.filter((r) => r.cycleIdx <= cycleIdx && r.cycleIdx > cycleIdx - 6);
  const cyclesInWindow = i.cycles.filter((c) => c.idx <= cycleIdx && c.idx > cycleIdx - 6).length || 1;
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
    sameMonthLastYearCents: i.cycles.some((c) => c.idx === cycleIdx - 12) ? totalIn(rows, key, cycleIdx - 12) : null,
  };
}

export function discretionarySplit(i: AnalyticsInput, cycleIdx: number): Record<'boodschappen' | 'uiteten', { discretionaryCents: number; stapleCents: number }> {
  const split = (cat: 'boodschappen' | 'uiteten') => {
    const rows = rowsOf(i, 'subcategory', cat).filter((r) => r.cycleIdx === cycleIdx);
    const d = rows.filter((r) => r.discretionary).reduce((a, r) => a + r.cents, 0);
    return { discretionaryCents: d, stapleCents: rows.reduce((a, r) => a + r.cents, 0) - d };
  };
  return { boodschappen: split('boodschappen'), uiteten: split('uiteten') };
}

export function receiptCoverage(i: AnalyticsInput, cycleIdx: number, categoryKey: string): { coveredCents: number; totalCents: number; share: number } {
  const tx = i.transactions.filter((t) => t.cycleIdx === cycleIdx && t.categoryKey === categoryKey);
  const totalCents = tx.reduce((a, t) => a - t.amountCents, 0);
  const coveredCents = tx.filter((t) => t.receiptId != null).reduce((a, t) => a - t.amountCents, 0);
  return { coveredCents, totalCents, share: totalCents ? coveredCents / totalCents : 0 };
}
// ponytail: everything is recomputed per call over the whole input; memoise per cycle in the hook if Insights
// feels slow past ~50k lines.
