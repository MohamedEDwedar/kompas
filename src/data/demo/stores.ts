import { amsterdamDay } from '@/lib/dateMath';
import type { StoreDetail, StoreRow } from '@/services/stores/queries';
import type { PurchaseSource, StorePurchase } from '@/services/stores/purchases';
import type { StoreVariant } from '@/data/repos/stores';

// Winkels (stores spec §3.4): the demo's eight made-up stores, one per kind of source — Albert Heijn with app and photo
// receipts and card payments, Lidl with Lidl Plus, bol.com with a mail order and a Klarna plan, Jumbo with an online
// order, Thuisbezorgd by mail, Kruidvat and Netflix on the bank only, and a photo receipt at a bakery — as the
// prototype's STORES (prototype/parts/7b-extra-js.html). Keys are the demo fixture's merchant keys, so a demo
// transaction's store name opens its store. Demo day: Sun 13 Sep 2026, period 24 Aug – 23 Sep.

const row = (key: string, name: string, categoryKey: string, cycleCents: number, yearCents: number, count: number, lastDate: string, sources: StoreRow['sources']): StoreRow =>
  ({ key, name, categoryKey, cycleCents, yearCents, allCents: yearCents, allCount: count, count, lastDate, sources });

export const DEMO_STORES: StoreRow[] = [
  row('albert heijn', 'Albert Heijn', 'boodschappen', 16820, 180920, 48, '2026-09-12', ['bank', 'app', 'photo']),
  row('lidl', 'Lidl', 'boodschappen', 11245, 121380, 36, '2026-09-12', ['bank', 'app']),
  row('bol.com', 'bol.com', 'kleding', 10300, 26240, 4, '2026-09-11', ['bank', 'mail', 'bnpl']),
  row('jumbo', 'Jumbo', 'boodschappen', 3135, 28890, 9, '2026-09-08', ['bank', 'app']),
  row('thuisbezorgd', 'Thuisbezorgd', 'bezorgd', 3095, 38210, 14, '2026-09-11', ['bank', 'mail']),
  row('kruidvat', 'Kruidvat', 'overig', 1847, 9120, 6, '2026-09-02', ['bank']),
  row('netflix', 'Netflix', 'abonnementen', 1200, 14400, 12, '2026-09-06', ['bank']),
  row('bakkerij van dijk', 'Bakkerij Van Dijk', 'koffie', 420, 2520, 6, '2026-09-03', ['bank', 'photo']),
];

/** Every spelling each demo store was seen under (the search looks through them, as listStores does). */
export const DEMO_SPELLINGS: Record<string, string[]> = {
  'albert heijn': ['ALBERT HEIJN 1403', 'Albert Heijn', 'AH to go', 'AH Online'],
  'lidl': ['LIDL 0512 VEGHEL', 'Lidl'],
  'bol.com': ['bol.com', 'BOL.COM B.V.'],
  'jumbo': ['JUMBO VEGHEL', 'Jumbo'],
  'thuisbezorgd': ['Thuisbezorgd.nl', 'TAKEAWAY.COM'],
  'kruidvat': ['KRUIDVAT 7788'],
  'netflix': ['NETFLIX.COM'],
  'bakkerij van dijk': ['Bakkerij Van Dijk'],
};

/** The demo store a key or a name opens (a transaction's key, a receipt's printed name), or null. */
export function demoStoreKey(keyOrName: string): string | null {
  const k = keyOrName.trim().toLowerCase();
  return DEMO_STORES.find((s) => s.key === k || s.name.toLowerCase() === k)?.key ?? null;
}

// ---------- one store (stores spec §3.2): the prototype's Screen/StoreDetail for Albert Heijn ----------

export interface DemoStore {
  detail: StoreDetail;
  variants: StoreVariant[];
  suggestions: { otherKey: string; otherName: string; confidence: number }[];
  /** The insight line's dictionary id (the model's sentence, in the demo). */
  insightId: string | null;
}

const MONTHS = ['2025-10', '2025-11', '2025-12', '2026-01', '2026-02', '2026-03', '2026-04', '2026-05', '2026-06', '2026-07', '2026-08', '2026-09'];
const APP_SOURCE: Record<string, string> = { 'albert heijn': 'ah', lidl: 'lidl', jumbo: 'jumbo' };
/** The receipts behind an entry's sources, for their labels (receiptSourceLabel): the shop's app, a scan, an order e-mail. */
const receiptsFor = (storeKey: string, merchant: string, sources: readonly PurchaseSource[]): NonNullable<StorePurchase['receipts']> => [
  ...(sources.includes('app') ? [{ source: APP_SOURCE[storeKey] ?? 'ah', merchant, manual: false }] : []),
  ...(sources.includes('photo') ? [{ source: 'photo', merchant, manual: false }] : []),
  ...(sources.includes('mail') ? [{ source: 'mail', merchant, manual: false }] : []),
];
const tx = (storeKey: string, merchant: string, id: number, date: string, cents: number, sources: PurchaseSource[], lineCount: number): StorePurchase =>
  ({ id: `tx:${id}`, date, cents, sources, lineCount, status: cents < 0 ? 'refunded' : 'charged', open: { kind: 'transaction', id }, receipts: receiptsFor(storeKey, merchant, sources) });
const variant = (aliasKey: string, rawName: string, source: StoreVariant['source'], firstSeen: string, seenCount: number, lastSeen: string): StoreVariant =>
  ({ aliasKey, rawName, source, firstSeen, lastSeen, seenCount });

const AH: DemoStore = {
  detail: {
    key: 'albert heijn', name: 'Albert Heijn', nameSource: 'ai', categoryKey: 'boodschappen',
    aliases: [{ key: 'name:ALBERT HEIJN', source: 'link', confidence: null }, { key: 'name:AH TO GO', source: 'ai', confidence: 0.92 }, { key: 'name:AH ONLINE', source: 'manual', confidence: null }],
    cycleCents: 16820, periodCents: 0, yearCents: 180920, avgCents: 3769,
    months: MONTHS.map((month, i) => ({ month, cents: [14200, 15100, 16900, 17500, 13800, 14400, 13100, 15600, 13900, 15000, 14600, 16820][i] })),
    open: [],
    purchases: [
      tx('albert heijn', 'Albert Heijn', 102, '2026-09-12', 6742, ['bank', 'app'], 14),
      { id: 'receipt:2', date: '2026-09-10', cents: 2318, sources: ['photo'], lineCount: 6, status: 'pending', open: { kind: 'receipt', id: 2 }, receipts: [{ source: 'photo', merchant: 'Albert Heijn', manual: false }] },
      tx('albert heijn', 'Albert Heijn', 904, '2026-09-07', -249, ['bank'], 0),
      tx('albert heijn', 'Albert Heijn', 905, '2026-09-05', 4160, ['bank', 'app'], 11),
      tx('albert heijn', 'Albert Heijn', 906, '2026-09-01', 3849, ['bank', 'app'], 9),
      tx('albert heijn', 'Albert Heijn', 907, '2026-08-22', 5410, ['bank', 'app'], 15),
      tx('albert heijn', 'Albert Heijn', 908, '2026-08-18', 3680, ['bank', 'app'], 10),
      tx('albert heijn', 'Albert Heijn', 909, '2026-08-11', 2735, ['bank'], 0),
      tx('albert heijn', 'Albert Heijn', 910, '2026-08-04', 2775, ['bank', 'app'], 7),
    ],
    topItems: [
      { name: 'Semi-skimmed milk 2L', count: 12, cents: 2748 }, { name: 'Bananas 1kg', count: 10, cents: 1790 }, { name: 'Wholemeal bread', count: 9, cents: 1971 },
      { name: 'Crisps paprika', count: 8, cents: 1192 }, { name: 'Chicken fillet 600g', count: 6, cents: 4194 },
    ],
  },
  variants: [
    variant('albert heijn', 'ALBERT HEIJN 1403', 'bank', '2025-03-03', 124, '2026-09-12'),
    variant('name:ALBERT HEIJN', 'Albert Heijn', 'app', '2026-01-14', 48, '2026-09-12'),
    variant('name:AH TO GO', 'AH to go', 'bank', '2026-02-02', 9, '2026-08-11'),
    variant('name:AH ONLINE', 'AH Online', 'mail', '2026-05-05', 2, '2026-07-19'),
    variant('name:ALBERT HEIJN', 'Albert Heijn', 'photo', '2026-09-10', 1, '2026-09-10'),
  ],
  suggestions: [{ otherKey: 'name:AH XL VEGHEL', otherName: 'AH XL Veghel', confidence: 0.72 }],
  insightId: 'you-spent-eur-17-more-at-albert-heijn-this-perio',
};

// bol.com: a mail order on Klarna's pay-in-3 (Outstanding), not on the bank yet, and earlier orders that were.
const BOL: DemoStore = {
  detail: {
    key: 'bol.com', name: 'bol.com', nameSource: 'llm', categoryKey: 'kleding', aliases: [{ key: 'name:BOL.COM B.V.', source: 'link', confidence: null }],
    cycleCents: 10300, periodCents: 0, yearCents: 26240, avgCents: 6560,
    months: MONTHS.map((month, i) => ({ month, cents: [0, 4990, 0, 0, 0, 3450, 0, 0, 7500, 0, 0, 10300][i] })),
    open: [{ label: 'Klarna', cents: 6866, dueDate: '2026-10-05' }],
    purchases: [
      { id: 'purchase:1', date: '2026-09-11', cents: 10300, sources: ['mail', 'bnpl'], lineCount: 2, status: 'pending', open: { kind: 'purchase', id: 203 }, receipts: [{ source: 'mail', merchant: 'bol.com', manual: false }] },
      tx('bol.com', 'bol.com', 911, '2026-06-20', 7500, ['bank', 'mail'], 1), tx('bol.com', 'bol.com', 912, '2026-03-02', 3450, ['bank', 'mail'], 2), tx('bol.com', 'bol.com', 913, '2025-11-24', 4990, ['bank'], 0),
    ],
    topItems: [{ name: 'Sneakers size 43', count: 1, cents: 8995 }, { name: 'Socks 3-pack', count: 1, cents: 1305 }],
  },
  variants: [variant('bol.com', 'bol.com', 'mail', '2025-11-24', 4, '2026-09-11'), variant('name:BOL.COM B.V.', 'BOL.COM B.V.', 'bank', '2025-11-24', 3, '2026-06-20')],
  suggestions: [],
  insightId: null,
};

// The other demo stores: their row's figures, one purchase a month back from the last (enough to open them).
function fromRow(r: StoreRow): DemoStore {
  const each = Math.round(r.yearCents / r.count);
  const last = Date.UTC(2026, 8, Number(r.lastDate.slice(8, 10)));
  const purchases: StorePurchase[] = Array.from({ length: Math.min(r.count, 12) }, (_, i) => ({
    id: `demo:${r.key}:${i}`, date: amsterdamDay(new Date(last - i * 30 * 86_400_000)), cents: i === 0 ? r.cycleCents : each,
    sources: r.sources, lineCount: 0, status: 'charged', open: { kind: 'transaction', id: 101 }, receipts: receiptsFor(r.key, r.name, r.sources),
  }));
  return {
    detail: {
      key: r.key, name: r.name, nameSource: 'llm', categoryKey: r.categoryKey, aliases: [], cycleCents: r.cycleCents, periodCents: 0, yearCents: r.yearCents, avgCents: each,
      months: MONTHS.map((month) => ({ month, cents: purchases.filter((p) => p.date.startsWith(month)).reduce((a, p) => a + p.cents, 0) })),
      open: [], purchases, topItems: [],
    },
    variants: (DEMO_SPELLINGS[r.key] ?? [r.name]).map((n) => variant(r.key, n, r.sources.includes('app') ? 'app' : 'bank', '2025-10-01', r.count, r.lastDate)),
    suggestions: [],
    insightId: null,
  };
}

/** The demo's store behind a key (Albert Heijn and bol.com as the prototype draws them; the others from their row). */
export function demoStore(key: string): DemoStore | null {
  const k = demoStoreKey(key);
  if (k === 'albert heijn') return AH;
  if (k === 'bol.com') return BOL;
  const row = DEMO_STORES.find((s) => s.key === k);
  return row ? fromRow(row) : null;
}
