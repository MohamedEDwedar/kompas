import type { StoreRow } from '@/services/stores/queries';

// Winkels (stores spec §3.4): the demo's eight made-up stores, one per kind of source — Albert Heijn with app and photo
// receipts and card payments, Lidl with Lidl Plus, bol.com with a mail order and a Klarna plan, Jumbo with an online
// order, Thuisbezorgd by mail, Kruidvat and Netflix on the bank only, and a photo receipt at a bakery — as the
// prototype's STORES (prototype/parts/7b-extra-js.html). Keys are the demo fixture's merchant keys, so a demo
// transaction's store name opens its store. Demo day: Sun 13 Sep 2026, period 24 Aug – 23 Sep.

const row = (key: string, name: string, categoryKey: string, cycleCents: number, yearCents: number, count: number, lastDate: string, sources: StoreRow['sources']): StoreRow =>
  ({ key, name, categoryKey, cycleCents, yearCents, count, lastDate, sources });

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
