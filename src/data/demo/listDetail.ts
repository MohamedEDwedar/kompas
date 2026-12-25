// One list's demo (prototype/parts/4d-shopping-sharing-screens.html Screen/ListDetail, -Empty, -Shopped, -Closed): the week
// list "Weekly 14–20 Sep" with its twelve items. The `?state=` of the route picks the frame: empty (no items, three
// products due again), shopped (a plan chosen and two receipts paid for eleven items), closed (the finished week before).
import type { ListDetail, ItemView } from '@/services/shopping/detail';
import type { Due } from '@/services/shopping/lists';
import type { CandidateView } from '@/services/shopping/candidates';
import type { Marker } from '@/sharing/markers';

type Row = [name: string, category: string, lastBought: string, store: string, o?: { always?: boolean; qty?: number; planned?: number; paid?: number; at?: 'Lidl' | 'Albert Heijn' }];
const ROWS: Row[] = [
  ['Halfvolle melk 2 L', 'bezorgd', '2026-09-09', 'AH', { always: true, planned: 169, paid: 169, at: 'Lidl' }],
  ['Bananen 1 kg', 'vers', '2026-09-09', 'AH', { planned: 149, paid: 159, at: 'Lidl' }],
  ['Volkoren brood', 'koffie', '2026-09-12', 'AH', { planned: 135, paid: 135, at: 'Lidl' }],
  ['Kipfilet 600 g', 'kleding', '2026-09-05', 'AH', { planned: 487, paid: 487, at: 'Albert Heijn' }],
  ['Eieren 10 stuks', 'bezorgd', '2026-09-09', 'Lidl', { planned: 249, paid: 229, at: 'Lidl' }],
  ['Penne 500 g', 'abonnementen', '2026-08-28', 'Lidl', { qty: 2, planned: 198, paid: 198, at: 'Lidl' }],
  ['Tomaten 500 g', 'vers', '2026-09-09', 'Lidl', { qty: 2, planned: 300, paid: 300, at: 'Lidl' }],
  ['Koffiebonen 1 kg', 'vervoer', '2026-08-22', 'AH', { planned: 1049, paid: 1049, at: 'Lidl' }],
  ['Appelsap 1 L', 'vervoer', '2026-09-09', 'Jumbo', { planned: 159, paid: 159, at: 'Albert Heijn' }],
  ['Wc-papier 8 rollen', 'huishouden', '2026-08-29', 'Lidl', { planned: 379, paid: 379, at: 'Lidl' }],
  ['Pindakaas 350 g', 'abonnementen', '2026-09-02', 'AH', { planned: 219, paid: 219, at: 'Lidl' }],
  ['Tahin 250 g', 'abonnementen', '2026-08-14', 'Jumbo'],
];

/** A chosen plan keeps the source and the day of each price: Lidl's are from the receipt of 3 Sep, but for the two offers of its app; the rest is of the day the shops were asked. */
const plannedFrom = (n: number, o: Row[4], asked: string): Pick<ItemView, 'plannedSource' | 'plannedDay'> =>
  (o?.planned == null ? {} : o.at === 'Lidl' && n !== 6 && n !== 7 ? { plannedSource: 'receipts', plannedDay: '2026-09-03' } : { plannedSource: o.at === 'Lidl' ? 'lidl' : 'ah', plannedDay: asked });
const item = (r: Row, i: number, mode: 'open' | 'plan' | 'shopped' | 'closed', asked = '2026-09-13'): ItemView => {
  const [name, categoryKey, lastBought, lastStore, o = {}] = r;
  const paid = (mode === 'shopped' || mode === 'closed') && o.paid != null;
  return {
    id: i + 1, text: name, productId: i + 1, canonicalName: name, nameEn: name, nameAr: name, categoryKey,
    qty: o.qty ?? 1, unit: null, always: !!o.always, checked: paid,
    plannedStore: mode !== 'open' ? o.at ?? null : null, plannedCents: mode !== 'open' ? o.planned ?? null : null, ...(mode !== 'open' ? plannedFrom(i, o, asked) : {}), paidCents: paid ? o.paid! : null,
    lastBought, lastStore,
  };
};

const due = (productId: number, name: string, categoryKey: string, daysSince: number, intervalDays: number): Due =>
  ({ productId, canonicalName: name, nameEn: name, nameAr: name, categoryKey, daysSince, intervalDays });
const DEMO_DUE: Due[] = [
  due(101, 'Koffiebonen 1 kg', 'abonnementen', 24, 18), due(102, 'Wc-papier 8 rollen', 'huishouden', 31, 28), due(103, 'Pindakaas 350 g', 'abonnementen', 27, 25),
];

const WEEK = { id: 1, name: 'Weekly 14–20 Sep', rhythm: 'week' as const, startsOn: '2026-09-14', endsOn: '2026-09-20', status: 'open' as const, stores: '["albert heijn","lidl","jumbo"]', storeKeys: ['albert heijn', 'lidl', 'jumbo'], chosenPlan: null, shoppingDay: '2026-09-19', createdAt: '2026-09-14T08:00:00.000Z', closedAt: null, shareId: null, private: 0, updatedAt: '2026-09-14T08:00:00.000Z' };

// Screen/ListDetail-Shared: Sara added melk and kipfilet, ticked the brood; Mohamed changed the tahin; the pindakaas is private.
const mark = (kind: NonNullable<Marker['kind']>, author: string, hue: string, at: string): Marker => ({ shared: true, private: false, kind, author, hue, at, first: null, last: null });
const SHARED: Record<number, Partial<ItemView>> = {
  1: { marker: mark('added', 'Sara', 'vers', '2026-09-13T08:24:00.000Z') },
  3: { checked: true, marker: mark('ticked', 'Sara', 'vers', '2026-09-13T06:15:00.000Z') },
  4: { marker: mark('added', 'Sara', 'vers', '2026-09-13T08:26:00.000Z') },
  11: { priv: true },
  12: { marker: mark('changed', 'Mohamed', 'brand', '2026-09-13T09:02:00.000Z') },
};

export function demoListDetail(state: string | null): ListDetail {
  if (state === 'shared') return { list: WEEK, items: ROWS.map((r, i) => ({ ...item(r, i, 'open'), ...SHARED[i + 1] })), receipts: [], shared: { others: ['Sara'] } };
  if (state === 'empty') return { list: WEEK, items: [], receipts: [] };
  if (state === 'plan' || state === 'plan-old') return { list: { ...WEEK, chosenPlan: 'two_stores' }, items: ROWS.map((r, i) => item(r, i, 'plan', state === 'plan' ? undefined : '2026-09-06')), receipts: [] };
  if (state === 'prices-changed') return { list: { ...WEEK, stores: '["albert heijn","lidl","jumbo","aldi"]', storeKeys: [...WEEK.storeKeys, 'aldi'] }, items: [...ROWS, ['Roomboter 250 g', 'abonnementen', '2026-08-14', 'Jumbo'] as Row].map((r, i) => item(r, i, 'open')), receipts: [] };
  if (state === 'shopped') {
    return { list: { ...WEEK, chosenPlan: 'two_stores' }, items: ROWS.map((r, i) => item(r, i, 'shopped')), receipts: [{ store: 'Lidl', day: '2026-09-15' }, { store: 'Albert Heijn', day: '2026-09-15' }] };
  }
  if (state === 'closed') {
    return { list: { ...WEEK, id: 2, name: 'Weekly 7–13 Sep', startsOn: '2026-09-07', endsOn: '2026-09-13', status: 'done', closedAt: '2026-09-14T08:00:00.000Z' }, items: ROWS.map((r, i) => item(r, i, 'closed')), receipts: [] };
  }
  return { list: WEEK, items: ROWS.map((r, i) => item(r, i, 'open')), receipts: [] };
}

// The sheets opened over Today in the demo have no list behind them: they show the frames' own words.
const cand = (productId: number, name: string, categoryKey: string, lastBought: string, lastStore: string, count: number): CandidateView =>
  ({ productId, canonicalName: name, nameEn: name, nameAr: name, unit: null, lastBought, lastStore, count, categoryKey });
/** Sheet/AddItem typed "melk". */
export const DEMO_ADD = {
  typed: 'melk',
  candidates: [
    { ...cand(201, 'Halfvolle melk 2 L', 'bezorgd', '2026-09-09', 'AH', 12), icon: 'drop' as const },
    { ...cand(202, 'Lactosevrije melk 1 L', 'bezorgd', '2026-08-28', 'Jumbo', 0), icon: 'drop' as const },
    { ...cand(203, 'Karnemelk 1 L', 'bezorgd', '2026-08-02', 'Lidl', 0), icon: 'drop' as const },
  ],
};
/** Sheet/PickProduct for "pasta" (the first is chosen). */
export const DEMO_PICK = {
  typed: 'pasta',
  options: [
    { ...cand(211, 'Penne 500 g', 'abonnementen', '', 'Lidl', 6), icon: 'cart' as const },
    { ...cand(212, 'Spaghetti 500 g', 'abonnementen', '', 'AH', 4), icon: 'cart' as const },
    { ...cand(213, 'Verse tagliatelle 250 g', 'vers', '', 'AH', 1), icon: 'heart' as const },
  ],
};
/** Sheet/ListSettings and Sheet/ListStores. */
export const DEMO_SETTINGS = { always: ['Halfvolle melk 2 L', 'Yoghurt naturel 1 L'] };
export const DEMO_STORE_CHOICES = [
  { key: 'albert heijn', usual: true, on: true }, { key: 'lidl', usual: false, on: true }, { key: 'jumbo', usual: false, on: true }, { key: 'aldi', usual: false, on: false },
];
/** Sheet/ListItem over Today: the frame's first item (a real one is looked up by its id). */
export const demoItem = (id?: number): ItemView => demoListDetail(null).items.find((i) => i.id === id) ?? demoListDetail(null).items[0];

/** The due-again rows of a frame: the empty and the open ones. */
export const demoSuggestions = (state: string | null): Due[] => (state === 'empty' || state === 'shared' || state === null ? DEMO_DUE : []);
