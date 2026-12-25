// The demo's prices for the week list (prototype/parts/areas/shopping-screens.html Screen/ListDetail-Checking, -Prices and its states, -Offline, -Plan,
// and Sheet/ItemPrices with its states, Plan). The quotes are chosen so the real engine (crossCheck, priceFor, the guesses, the totals, the plans)
// lands on the frames' figures: the whole list € 40,70 at Jumbo with the bread guessed, € 41,95 at Albert Heijn, € 34,46 at Lidl without the apple
// juice; two shops € 34,93, the cheapest shop per item € 34,63, and Tahin without a price.
import type { Offer, Quote } from '@/engine/priceTypes';
import type { CheckStatus } from '@/data/repos/shopping';
import type { Judged } from '@/services/shopping/equivalence';
import { buildPriceModel, type PriceModel } from '@/services/shopping/prices';

type Store = 'ah' | 'lidl' | 'jumbo';
type Q = [store: Store, kind: Quote['kind'], cents: number, o?: { offer?: Offer; title?: string; size?: number; /** The classifier's "perhaps", or a product nobody judged. */ open?: 'perhaps' | 'unjudged'; /** What the frame's owner said of it. */ said?: boolean }];
const offer = (o: Partial<Offer> & Pick<Offer, 'kind' | 'text'>): Offer => ({ validFrom: null, validUntil: '2026-09-20', ...o });
const PERCENT = offer({ kind: 'percent', percent: 25, text: '25% korting' });
const TWO_FOR = offer({ kind: 'x_for_y', x: 2, yCents: 300, text: '2 voor € 3' });
const HALF = offer({ kind: 'nth_half', text: '2e halve prijs' });

// item id (the demo list's order) -> its name, what is in a pack, how many the list asks for, and its quotes
const ITEMS: Record<number, { name: string; size: [number, Quote['unit']]; qty?: number; quotes: Q[] }> = {
  1: { name: 'Halfvolle melk 2 L', size: [2, 'l'], quotes: [['ah', 'app', 189], ['lidl', 'receipt', 169], ['jumbo', 'file', 189]] },
  2: { name: 'Bananen 1 kg', size: [1, 'kg'], quotes: [['ah', 'app', 179], ['lidl', 'receipt', 149], ['jumbo', 'file', 169]] },
  3: { name: 'Volkoren brood', size: [1, 'pc'], quotes: [['ah', 'app', 159], ['lidl', 'receipt', 135]] },
  4: { name: 'Kipfilet 600 g', size: [0.6, 'kg'], quotes: [['ah', 'app', 649, { offer: PERCENT }], ['ah', 'file', 649], ['lidl', 'receipt', 599], ['jumbo', 'file', 629], ['lidl', 'app', 529, { open: 'perhaps', title: 'Kipfilet 500 g', size: 0.5 }]] },
  5: { name: 'Eieren 10 stuks', size: [10, 'pc'], quotes: [['ah', 'app', 289], ['ah', 'file', 285], ['lidl', 'receipt', 249], ['jumbo', 'file', 279]] },
  6: { name: 'Penne 500 g', size: [0.5, 'kg'], qty: 2, quotes: [['ah', 'app', 124], ['lidl', 'receipt', 99], ['jumbo', 'file', 115]] },
  7: { name: 'Tomaten 500 g', size: [0.5, 'kg'], qty: 2, quotes: [['ah', 'app', 200], ['lidl', 'app', 169, { offer: TWO_FOR }], ['jumbo', 'file', 175]] },
  8: { name: 'Koffiebonen 1 kg', size: [1, 'kg'], quotes: [['ah', 'app', 1297], ['lidl', 'app', 1049, { offer: HALF }], ['jumbo', 'file', 1235]] },
  9: { name: 'Appelsap 1 L', size: [1, 'l'], quotes: [['ah', 'app', 159], ['ah', 'file', 159], ['jumbo', 'file', 129]] },
  10: { name: 'Wc-papier 8 rollen', size: [8, 'pc'], quotes: [['ah', 'app', 499], ['lidl', 'receipt', 379], ['jumbo', 'file', 459]] },
  11: { name: 'Pindakaas 350 g', size: [0.35, 'kg'], quotes: [['ah', 'app', 289], ['lidl', 'receipt', 219], ['jumbo', 'file', 249]] },
  12: { name: 'Tahin 250 g', size: [0.25, 'kg'], quotes: [] },
};
/** What a state's frame has in place of that. */
const INSTEAD: Record<string, Record<number, Q[]>> = {
  // Lidl perhaps has the apple juice, for less
  'prices-unsure': { 9: [['ah', 'app', 159], ['jumbo', 'file', 129], ['lidl', 'app', 99, { open: 'perhaps', title: 'Troebel appelsap 1 L' }]] },
  // Sheet/ItemPrices-Answered: two answers about the apple juice
  'prices-answered': { 9: [['ah', 'app', 159], ['jumbo', 'file', 129], ['lidl', 'app', 99, { open: 'perhaps', title: 'Troebel appelsap 1 L', said: true }], ['ah', 'app', 89, { open: 'perhaps', title: 'Appeldrank 1 L', said: false }]] },
  // without a key only the receipts count here: what Albert Heijn's app found goes under other names
  'prices-nokey': {
    ...Object.fromEntries([1, 2, 3, 5, 6, 10, 11].map((id) => [id, ITEMS[id].quotes.filter(([, kind]) => kind === 'receipt')])),
    ...Object.fromEntries([4, 7, 8, 9].map((id) => [id, [['ah', 'app', ITEMS[id].quotes[0][2], { open: 'unjudged', title: `AH ${ITEMS[id].name}` }]] as Q[]])),
  },
};

/** The page's phase in each of the demo's price states (`?state=`). */
const PHASES = {
  checking: 'checking', prices: 'prices', 'prices-unsure': 'prices', 'prices-noanswer': 'prices', 'prices-changed': 'prices', 'prices-nokey': 'prices', 'prices-answered': 'prices', offline: 'offline', plan: 'plan', 'plan-old': 'plan',
} as const;
type Frame = keyof typeof PHASES;
export const isPriceFrame = (state: string | null | undefined): state is Frame => !!state && Object.hasOwn(PHASES, state);
export const demoPhase = (state: string | null | undefined): (typeof PHASES)[Frame] | null => (isPriceFrame(state) ? PHASES[state] : null);

/** Today 11:42 (the demo's day is 13 Sep); offline, the day before at 18:20. The price file is of yesterday, Lidl's receipts are of 3 Sep. */
const TODAY = '2026-09-13T09:42:00.000Z';
const FILE_DAY = '2026-09-12T10:00:00.000Z';
const YESTERDAY = '2026-09-12T16:20:00.000Z';
const PAID = '2026-09-03';

const answerKey = (itemId: number, q: Pick<Quote, 'store' | 'title'>) => `${itemId}|${q.store}|${q.title}`;
/** What was tapped in the demo ("This is it", "Not this"): as in the app it holds until it is taken back, but only until the app starts again. */
const answers = new Map<string, boolean | null>();
export function demoAnswer(itemId: number, quote: Quote, yes: boolean): () => void {
  answers.set(answerKey(itemId, quote), yes);
  return () => { answers.delete(answerKey(itemId, quote)); };
}
/** "Change": it is a question again. */
export function demoWithdraw(itemId: number, quote: Quote): void { answers.set(answerKey(itemId, quote), null); }

function demoJudged(state: Frame, ids: number[]): Map<number, Judged[]> {
  return new Map(ids.map((id): [number, Judged[]] => [id, (INSTEAD[state]?.[id] ?? ITEMS[id].quotes).map(([store, kind, priceCents, o]): Judged => {
    const [size, unit] = ITEMS[id].size;
    const quote: Quote = {
      store, title: o?.title ?? ITEMS[id].name, sizeNorm: o?.size ?? size, unit, priceCents, unitPriceCents: null, kind, sourceId: kind === 'app' ? store : kind === 'file' ? 'checkjebon' : 'receipts',
      fetchedAt: kind === 'receipt' ? PAID : state === 'offline' ? YESTERDAY : kind === 'app' ? TODAY : FILE_DAY, ...(o?.offer ? { offer: o.offer } : {}),
    };
    const key = answerKey(id, quote), said = !o?.open ? null : answers.has(key) ? answers.get(key) : o.said;
    if (said != null) return { quote, verdict: said ? 'use' : 'drop', yes: null, owner: true };
    return { quote, verdict: o?.open ? 'alternative' : 'use', yes: null, ...(o?.open === 'unjudged' ? { unjudged: true as const } : {}) };
  })]));
}

/** What the last check of the demo's list came to: whether it still stands, and the shops that gave no answer. */
export function demoOutcome(state: string | null): { status: CheckStatus; complete: boolean; failed: string[]; next: null; askedOn: string } | null {
  if (!isPriceFrame(state) || state === 'checking') return null;
  return { status: state === 'prices-changed' ? 'changed' : 'stands', complete: state !== 'prices-noanswer', failed: state === 'prices-noanswer' ? ['jumbo'] : [], next: null, askedOn: '2026-09-13' };
}

/** The frames' prices: `checking` has the first seven items priced, the others all eleven; `prices-changed` has a product more that nobody was asked about. */
export function demoPriceModel(state: string | null): PriceModel | null {
  if (!isPriceFrame(state)) return null;
  const ids = Object.keys(ITEMS).map(Number), outcome = demoOutcome(state);
  const items = [...ids.map((id) => ({ id, qty: ITEMS[id].qty ?? 1 })), ...(state === 'prices-changed' ? [{ id: 13, qty: 1 }] : [])];
  const model = buildPriceModel(items, demoJudged(state, state === 'checking' ? ids.slice(0, 7) : ids), 'albert heijn', '2026-09-19', undefined, {
    complete: outcome?.status === 'stands' && !outcome.failed.length,
    // Lidl's apple juice was last bought too long ago: such a price is not guessed again (S-24). And nothing is guessed that Jumbo was not heard about.
    blocked: new Map<number, Set<string>>([[9, new Set(['lidl'])], ...(state === 'prices-noanswer' ? [[3, new Set(['jumbo'])] as const] : [])]),
  });
  return PHASES[state] === 'prices' ? { ...model, pricedAt: TODAY } : model;
}

/** What the last check said, per frame. */
export function demoCheck(state: string | null) {
  const app = (store: Store) => ({ store, sourceId: store, kind: 'app' as const });
  if (state === 'offline') return { failed: (['ah', 'lidl', 'jumbo'] as const).map(app), skipped: 0, at: YESTERDAY, offline: true };
  return demoPhase(state) === 'prices' ? { failed: state === 'prices-noanswer' ? [app('jumbo')] : [], skipped: 0, at: TODAY, offline: false } : null;
}

/** The sheets of one item over Today: Kipfilet (the counted offer), Eieren (the sources disagree), Volkoren brood (a guess) and Appelsap (perhaps the one, and after two answers), each with the frame its prices come from. */
export const DEMO_PRICE_ITEMS = {
  prices: { itemId: 4, frame: 'prices' }, differ: { itemId: 5, frame: 'prices-noanswer' }, estimated: { itemId: 3, frame: 'prices' }, alternative: { itemId: 9, frame: 'prices-unsure' }, answered: { itemId: 9, frame: 'prices-answered' },
} as const satisfies Record<string, { itemId: number; frame: Frame }>;
