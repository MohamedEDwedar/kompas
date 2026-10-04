// The demo's prices for the week list (prototype/parts/4d-shopping-sharing-screens.html Screen/ListDetail-Checking, -Prices,
// -Offline, -Plan and Sheet/ItemPrices, -Differ, Plan). The quotes are chosen so the real engine (crossCheck, priceFor, plans)
// lands on the frames' figures: two stores € 34,93 (saves € 7,02 against Albert Heijn), cheapest per item € 34,63, Jumbo alone
// € 40,73, and Tahin without a price.
import type { Offer, Quote } from '@/engine/priceTypes';
import type { Judged } from '@/services/shopping/equivalence';
import { buildPriceModel, type PriceModel } from '@/services/shopping/prices';

type Store = 'ah' | 'lidl' | 'jumbo';
type Q = [store: Store, kind: 'app' | 'file', cents: number, o?: { offer?: Offer; title?: string; alt?: boolean }];
const offer = (o: Partial<Offer> & Pick<Offer, 'kind' | 'text'>): Offer => ({ validFrom: null, validUntil: '2026-09-20', ...o });
const PERCENT = offer({ kind: 'percent', percent: 25, text: '25% korting' });
const TWO_FOR = offer({ kind: 'x_for_y', x: 2, yCents: 300, text: '2 voor € 3' });
const HALF = offer({ kind: 'nth_half', text: '2e halve prijs' });

// item id (the demo list's order) -> its quotes
const QUOTES: Record<number, Q[]> = {
  1: [['ah', 'file', 189], ['lidl', 'file', 169], ['jumbo', 'file', 189]],
  2: [['ah', 'file', 179], ['lidl', 'file', 149], ['jumbo', 'file', 169]],
  3: [['ah', 'file', 159], ['lidl', 'file', 135], ['jumbo', 'file', 155]],
  4: [['ah', 'app', 649, { offer: PERCENT }], ['ah', 'file', 649], ['lidl', 'file', 599], ['jumbo', 'file', 629], ['lidl', 'file', 529, { alt: true, title: 'Kipfilet 500 g' }]],
  5: [['ah', 'app', 289], ['ah', 'file', 285], ['lidl', 'file', 249], ['jumbo', 'file', 279]],
  6: [['ah', 'file', 124], ['lidl', 'file', 99], ['jumbo', 'file', 115]],
  7: [['ah', 'file', 200], ['lidl', 'file', 169, { offer: TWO_FOR }], ['jumbo', 'file', 175]],
  8: [['ah', 'file', 1297], ['lidl', 'file', 1049, { offer: HALF }], ['jumbo', 'file', 1235]],
  9: [['ah', 'app', 159], ['ah', 'file', 159], ['jumbo', 'file', 129], ['lidl', 'file', 99, { alt: true, title: 'Appelsap 1,5 L' }]],
  10: [['ah', 'file', 499], ['lidl', 'file', 379], ['jumbo', 'file', 459]],
  11: [['ah', 'file', 289], ['lidl', 'file', 219], ['jumbo', 'file', 249]],
};
export const DEMO_QTY: Record<number, number> = { 6: 2, 7: 2 };
const NAMES: Record<number, string> = { 1: 'Halfvolle melk 2 L', 2: 'Bananen 1 kg', 3: 'Volkoren brood', 4: 'Kipfilet 600 g', 5: 'Eieren 10 stuks', 6: 'Penne 500 g', 7: 'Tomaten 500 g', 8: 'Koffiebonen 1 kg', 9: 'Appelsap 1 L', 10: 'Wc-papier 8 rollen', 11: 'Pindakaas 350 g' };

/** Today 11:42 (the demo's day is 13 Sep); offline, the day before at 18:20. */
const TODAY = '2026-09-13T09:42:00.000Z';
const FILE_DAY = '2026-09-12T10:00:00.000Z';
const YESTERDAY = '2026-09-12T16:20:00.000Z';

function demoJudged(state: string | null, only?: number[]): Map<number, Judged[]> {
  const out = new Map<number, Judged[]>();
  for (const [id, qs] of Object.entries(QUOTES)) {
    if (only && !only.includes(Number(id))) continue;
    out.set(Number(id), qs.map(([store, kind, priceCents, o], n) => {
      const quote: Quote = {
        store, title: o?.title ?? NAMES[Number(id)], sizeNorm: null, unit: null, priceCents, unitPriceCents: null, kind, sourceId: kind === 'app' ? `${store}-app` : 'checkjebon',
        fetchedAt: state === 'offline' ? YESTERDAY : kind === 'app' ? TODAY : FILE_DAY, ...(o?.offer ? { offer: o.offer } : {}),
      };
      void n;
      return { quote, verdict: o?.alt ? 'alternative' : 'use', yes: null } as Judged;
    }));
  }
  return out;
}

/** The frames' prices: `checking` has the first seven items priced; `prices`, `offline` and `plan` all eleven. */
export function demoPriceModel(state: string | null): PriceModel | null {
  if (state !== 'checking' && state !== 'prices' && state !== 'offline' && state !== 'plan') return null;
  const ids = Object.keys(NAMES).map(Number);
  const judged = demoJudged(state, state === 'checking' ? [1, 2, 3, 4, 5, 6, 7] : undefined);
  const model = buildPriceModel([...ids, 12].map((id) => ({ id, qty: DEMO_QTY[id] ?? 1 })), judged, 'albert heijn', '2026-09-19');
  // the jumbo app is down in the Prices frame: its app quote is not in the model, and the sheet says so
  return state === 'prices' ? { ...model, pricedAt: TODAY } : model;
}

/** What the last check said, per frame. */
export function demoCheck(state: string | null) {
  if (state === 'prices') return { failed: [{ store: 'jumbo', sourceId: 'jumbo-app', kind: 'app' as const }], skipped: 0, at: TODAY, offline: false };
  if (state === 'offline') return { failed: [{ store: 'ah', sourceId: 'ah-app', kind: 'app' as const }, { store: 'lidl', sourceId: 'checkjebon', kind: 'file' as const }, { store: 'jumbo', sourceId: 'jumbo-app', kind: 'app' as const }], skipped: 0, at: YESTERDAY, offline: true };
  return null;
}

/** Sheet/ItemPrices and -Differ over Today: Kipfilet (the counted offer) and Eieren (the sources disagree). */
export const DEMO_PRICE_ITEMS = { prices: 4, differ: 5 } as const;
export const demoItemName = (id: number) => NAMES[id] ?? NAMES[4];
