import { inArray } from 'drizzle-orm';
import type { Db } from '@/data/db';
import { cachedQuotesFor, clearPlanned, getList, listItems, pastProductsFor, setPlanned, setPlannedDays, standingCheck, updateList, usualSizes, type CheckStatus, type ItemRow, type List, type ListCheck, type Outcome } from '@/data/repos/shopping';
import { products } from '@/data/schema';
import { savingOnShop, shopTotals, SPLIT_MIN_CENTS, sureSaving, surelyCheapest, type ShopTotal } from '@/engine/basketTotals';
import { crossCheck, type CheckState } from '@/engine/crossCheck';
import { estimateMissing, type Guess, type Limits, type RealPrice } from '@/engine/estimate';
import { buyingDay, priceFor } from '@/engine/offers';
import { plans, savingOn, type Plan, type PlanItem, type PlanKind } from '@/engine/plans';
import type { PriceKind, Quote } from '@/engine/priceTypes';
import { priceStoreOf } from '@/integrations/prices';
import config from '../../../config/prices.json';
import { readVerdicts, type Judged } from './equivalence';
import { basisOf, ownPack, pickPerSource, sameSize, type Pack, type Wanted } from './packs';
import { listPriceStores, toQuote } from './priceCheck';
import { addDays, amsterdamDay } from '@/lib/dateMath';
import { itemNorm } from '@/normalise/item';

// What a list's prices are, as numbers: per item, per store, the counted quote (the app's before the file's, two sources
// within a cent = confirmed; the owner's receipt only where the store has neither), its cost for the quantity on the shopping day (offers that ended are ignored), the products
// that were found but are not counted (alternatives), a guess for what a shop lacks, the total per shop and the three plans. Pure: the quotes and their verdicts come in, so the screen, the sheets and the tests
// share one reading.
export interface StoreLine { store: string; cents: number; chosen: Quote; state: CheckState; offerApplied: boolean; quotes: Quote[]; /** How many whole packs `cents` buys; not for goods by weight. */ packs?: number; /** A guess from the other shops' prices (engine/estimate.ts): it has no quotes, is never an item's best price, and `chosen` is a stand-in with the source 'estimate'. */ estimated?: true; /** Between which amounts the guessed price is taken to lie. */ limits?: Limits }
/** A product that is perhaps the one on the list, for the owner to say so (S-52): it would be cheaper than its shop's price, or is all the shop has. `cents`: what it costs for the quantity on the list. */
export interface Ask { quote: Quote; cents: number; /** Whether "This is it" makes it the price of its shop. Not when nobody can read what is in the pack and the shop has one with a size (S-62), nor when only the price file has it and the shop's app gives a price. */ counts: boolean }
/** A product of which the owner said whether it is the one (S-52); it stays visible, so that the answer can be changed (S-63). */
export interface Answered { quote: Quote; cents: number; yes: boolean }
export interface ItemPrice {
  itemId: number; lines: StoreLine[]; best: StoreLine | null; alternatives: Quote[];
  /** Of the alternatives those the owner is asked about, a few per shop. */
  asks: Ask[];
  /** What the owner answered about, the cheapest first; not among the alternatives. */
  answered: Answered[];
  /** Whether `best` may be called the cheapest found, by the rules of the whole list (S-61): every question of the check was answered, it costs no more than any other shop can ask in each of the three ways, and its own shop has no question left. */
  named: boolean;
}
/** `totals`: the whole list per shop. `cheaper`: what may be called so, without an amount. */
export interface PriceModel { items: Map<number, ItemPrice>; plans: Record<PlanKind, Plan>; usual: string | null; pricedAt: string | null; totals: ShopTotal[]; cheaper: Cheaper; /** Whether two shops surely cost € 2 less than the one of the single-shop plan. It decides which plan is offered first (P-8) and is never said: another shop may have everything for as little. */ splitPays: boolean }
/**
 * What is cheaper than what, by € 2 at the least whatever Kompas does not know about the products it found: two shops than any single one that has or
 * may have all of it, and each plan than the usual shop. In words only: an amount was more than 50 cents too high three times in ten, because the search
 * does not give every product (S-53).
 */
export interface Cheaper { split: boolean; plans: Record<PlanKind, boolean> }
/** The owner is asked about so many products of a shop at once; the next ones come when those are answered. */
const ASKS_PER_SHOP = 3;

const cheapestFirst = (a: StoreLine, b: StoreLine) => a.cents - b.cents || Number(!!a.estimated) - Number(!!b.estimated) || (a.store < b.store ? -1 : 1);

/**
 * One product as the price of a quantity, counted in the ways a shop is judged by (S-18). `packs`: at the till, in whole packs. `perUnit`: the
 * same for exactly as much as the list asks for; null when nobody knows what is in the pack: it has no size, or a piece is compared with a weight.
 * `about` is then what that costs when it holds the usual size. `anyNumber`: nor does anybody know how many of them an item in kilos or litres
 * takes; they are counted as packs of the usual size.
 * `shown`: what the list says, as at the till; only goods of 1 kg go by weight, because loose bananas cannot be told from a pack of 1 kg (then
 * `packs` has to agree as well).
 */
interface Cost { shown: number; packs: number; perUnit: number | null; about: number; anyNumber: boolean }
function costOf(q: Quote, qty: number, unit: Quote['unit'] | undefined, day: string, pack: Pack | null): Cost & { line: Pick<StoreLine, 'offerApplied' | 'packs'> } {
  const byQuantity = unit === 'kg' || unit === 'l', bySize = byQuantity && q.unit === unit && !!q.sizeNorm;
  const each = bySize ? q.sizeNorm! : byQuantity && pack?.unit === unit ? pack.sizeNorm! : 1;
  const count = Math.max(1, Math.ceil(qty / each - 1e-9));
  const till = priceFor(q, count, day);
  const loose = bySize && unit === 'kg' && q.sizeNorm === 1 ? priceFor(q, qty, day, unit) : null;
  const asked = bySize ? qty : pack && q.unit === pack.unit ? qty * pack.sizeNorm! : null;
  const perUnit = q.sizeNorm && asked != null ? Math.round((till.cents * asked) / (count * q.sizeNorm)) : null;
  return {
    shown: (loose ?? till).cents, packs: till.cents, perUnit, about: Math.round((till.cents * qty) / (count * each)), anyNumber: byQuantity && perUnit == null,
    line: { offerApplied: (loose ?? till).offerApplied, ...(loose ? {} : { packs: count }) },
  };
}
/** The three ways; the best shop and a saving have to hold in each, with the guesses made from that way's own prices. */
type Way = 'shown' | 'packs' | 'perUnit';
/** What it costs one way, as far as anybody can tell. */
const said = (c: Cost, way: Way): number => c[way] ?? c.about;
/**
 * Between which amounts that lies. When nobody knows what is in the pack: between half and twice as much (S-35), because only packs within that range are
 * compared. But for an item in kilos or litres any size is (S-50), so there it can be anything, and nothing that is said may lean on it (S-68). The
 * plans say nothing with their order (`claim` false): they still take it for half to twice.
 */
const range = (c: Cost, way: Way, claim = true): Limits => {
  const cents = said(c, way);
  if (c[way] != null && !c.anyNumber) return { low: cents, high: cents };
  return claim && c.anyNumber ? { low: 0, high: Infinity } : { low: Math.floor(cents / 2), high: cents * 2 };
};
/** Whether another product of the shop can be the cheaper one: at the till and for as much (S-36). One that is only a smaller pack would never be the shop's price. */
const cheaper = (x: Cost, than: Cost): boolean => (['packs', 'perUnit'] as const).every((way) => range(x, way).low < range(than, way).high);
/** Whether it surely is, in all three ways. A product of which nobody knows what is in it never is. */
const costsLess = (x: Cost, than: Cost): boolean => x.shown < than.shown && x.packs < than.packs && x.perUnit != null && than.perUnit != null && x.perUnit < than.perUnit;

/**
 * A product of a shop that may cost less than the shop's price, or that is perhaps the one at a shop without a price (S-22, S-36, S-49). `ask`: nobody
 * knows whether it is the product, so the owner can say (S-52); `counts`: a yes makes it the shop's price (S-62).
 */
interface Doubt { quote: Quote; cost: Cost; ask: boolean; counts: boolean }
/** What one shop has for an item. `doubts` is the one place where they are worked out: the limits of a price, the questions to the owner and every claim follow it. */
interface AtShop { store: string; /** Its price, the same without an offer, and the line that shows it; null when it has none. */ price: { cost: Cost; plain: Cost; line: StoreLine } | null; doubts: Doubt[] }

/** Two sources can give the same product: it is one question, and one answer, which holds for both. */
const productKey = (q: Quote): string => `${q.store}|${itemNorm(q.title)}|${q.unit}|${q.sizeNorm}`;
function onePerProduct<T extends { quote: Quote }>(rows: T[]): T[] {
  const seen = new Set<string>();
  return rows.filter(({ quote }) => { const key = productKey(quote), first = !seen.has(key); seen.add(key); return first; });
}

export function buildPriceModel(items: { id: number; qty: number; unit?: Quote['unit'] }[], judged: Map<number, Judged[]>, usualKey: string | null, shoppingDay: string, wanted?: Map<number, Wanted>, o: { /** False: the check left a question open, so nothing is named (S-21). */ complete?: boolean; /** item -> the shops no guess may be made for */ blocked?: ReadonlyMap<number, ReadonlySet<string>> } = {}): PriceModel {
  const usual = usualKey != null ? priceStoreOf(usualKey) ?? usualKey : null;
  const drafts = items.map(({ id, qty, unit }) => {
    const byQuantity = unit === 'kg' || unit === 'l' ? unit : null;
    const want = wanted?.get(id);
    const verdicts = judged.get(id) ?? [];
    const right = new Map<string, Quote[]>();
    for (const j of verdicts) if (j.verdict === 'use') right.set(j.quote.store, [...(right.get(j.quote.store) ?? []), j.quote]);
    /** What was once paid says nothing beside a shop's own current price; without one, the last thing paid there is the price. */
    const current = (qs: Quote[]): Quote[] => { const live = qs.filter((q) => q.kind !== 'receipt'); return live.length || !qs.length ? live : [qs.reduce((a, b) => (b.fetchedAt > a.fetchedAt ? b : a))]; };
    const basis = basisOf(want, [...right.values()].flatMap(current), (q, pack) => costOf({ ...q, offer: undefined }, qty, unit, shoppingDay, pack).packs, byQuantity);
    const cost = (q: Quote) => costOf(q, qty, unit, shoppingDay, basis.pack);
    const own = ownPack(want, byQuantity != null);
    /** Whether a shop is priced on the owner's own pack (S-43). A shop that has not that pack is priced and doubted as if no size were asked for. */
    const keeps = (price: Quote): boolean => own != null && !!sameSize(price, own);
    /** What a shop is priced on (S-39): not the pack nearest to the size when it has a right one that costs less in every way; of several the one that costs least for as much. */
    const cheapestPack = (q: Quote, all: Quote[]): Quote => {
      const first = cost(q);
      return all.filter((x) => x.sourceId === q.sourceId && (!keeps(q) || keeps(x)) && costsLess(cost(x), first)).sort((a, b) => cost(a).perUnit! - cost(b).perUnit!)[0] ?? q;
    };
    /** S-42: the owner asks where their own pack is cheapest, so beside that one another size is no reason to doubt the price. */
    const beside = (q: Quote, price: Quote): boolean => keeps(price) && sameSize(q, own!) === false;
    /** The price a shop has when these are its right products; null when none of them is compared. */
    const priceOf = (all: Quote[]) => {
      const near = all.filter(basis.counts);
      const picks = pickPerSource(near, basis.pack ?? want).map((q) => cheapestPack(q, near));
      const main = crossCheck(picks)?.chosen;
      // the price file says nothing about the app's price when it has another pack; that one can still be the cheaper one (a doubt, below)
      const quotes = main ? picks.filter((q) => q === main || sameSize(q, main) !== false) : picks;
      const c = crossCheck(quotes);
      return c && { chosen: c.chosen, state: c.state, quotes };
    };
    // A product nobody judged yet (S-22), or that is perhaps the one (S-49), can be the shop's cheapest, or the one it is not known to have. A receipt
    // that does not say its size is the product, but is not compared (S-5).
    const maybe = verdicts.filter((j) => j.verdict === 'alternative' && (j.unjudged || j.quote.kind !== 'receipt') && basis.counts(j.quote)).map((j) => j.quote);
    const notPicked: Quote[] = []; // right products of a shop that are not its price, or of another size
    const shops = [...new Set([...right.keys(), ...maybe.map((q) => q.store)])].map((store): AtShop => {
      const known = right.get(store) ?? [], all = current(known), p = priceOf(all);
      notPicked.push(...all.filter((q) => !p?.quotes.includes(q)));
      // A right product that is not the price is a doubt when nobody knows what is in it, or only the price file has it; an older price of a pack the app gave as well says nothing.
      const replaced = (q: Quote) => q.kind === 'file' && all.some((x) => x.kind === 'app' && itemNorm(x.title) === itemNorm(q.title) && x.unit === q.unit && x.sizeNorm === q.sizeNorm);
      const others = [
        ...maybe.filter((q) => q.store === store).map((quote) => ({ quote, ask: true, counts: priceOf(current([...known, ...maybe.filter((q) => productKey(q) === productKey(quote))]))?.chosen === quote })),
        ...(p ? all.filter((q) => basis.counts(q) && q !== p.chosen && !replaced(q)).map((quote) => ({ quote, ask: false, counts: false })) : []),
      ].map((d): Doubt => ({ ...d, cost: cost(d.quote) }));
      if (!p) return { store, price: null, doubts: others };
      const { line, ...price } = cost(p.chosen);
      return {
        store, price: { cost: price, plain: cost({ ...p.chosen, offer: undefined }), line: { store, ...p, cents: price.shown, ...line } },
        doubts: others.filter((d) => !beside(d.quote, p.chosen) && cheaper(d.cost, price)),
      };
    });
    const waits = new Set(verdicts.filter((j) => j.unjudged).map((j) => j.quote));
    const asks = [...shops].sort((a, b) => (a.store < b.store ? -1 : 1)).flatMap((s): Ask[] => {
      const all = s.doubts.filter((d) => d.ask).map(({ quote, cost: c, counts }) => ({ quote, cents: c.shown, counts }));
      // of one product the source that would be the price, when a yes counts (S-69)
      const open = all.filter((a) => a.counts || !all.some((b) => b.counts && productKey(b.quote) === productKey(a.quote)));
      return onePerProduct([...open.filter((a) => !waits.has(a.quote)).sort((a, b) => a.cents - b.cents), ...open.filter((a) => waits.has(a.quote))]).slice(0, ASKS_PER_SHOP);
    });
    const answered = onePerProduct(verdicts.filter((j) => j.owner).map((j): Answered => ({ quote: j.quote, cents: cost(j.quote).shown, yes: j.verdict === 'use' })).sort((a, b) => a.cents - b.cents));
    const said = new Set(verdicts.filter((j) => j.owner).map((j) => j.quote));
    const lines = shops.flatMap((s) => (s.price ? [s.price.line] : [])).sort(cheapestFirst), priced = new Set(lines.map((l) => l.store));
    const spare = (q: Quote) => q.kind === 'receipt' && priced.has(q.store); // another size of an old receipt, at a shop that has a price
    const found = [...verdicts.filter((j) => j.verdict === 'alternative' && !spare(j.quote)).map((j) => j.quote), ...notPicked];
    return { id, shops, lines, best: lines[0] ?? null, asks, answered, alternatives: found.filter((q) => !said.has(q)), /** The shops that have another product for it. */ others: new Set(found.map((q) => q.store)) };
  });
  const stores = [...new Set(drafts.flatMap((d) => d.lines.map((l) => l.store)))].sort();

  /** The list counted one way: what is known, and a guess for what a shop lacks. No guess over another product the shop has for it (that one is among the alternatives), nor where the caller blocks it. */
  const countedAs = (way: Way, claim: boolean): { items: PlanItem[]; guesses: Map<number, Map<string, Guess>> } => {
    const lowest = (doubts: Doubt[]) => Math.min(...doubts.map((d) => range(d.cost, way, claim).low));
    const known = drafts.map((d) => new Map(d.shops.flatMap(({ store, price, doubts }): [string, RealPrice & { limits?: Limits }][] => {
      if (!price) return [];
      const own = range(price.cost, way, claim), low = Math.min(own.low, lowest(doubts));
      return [[store, { cents: said(price.cost, way), normal: said(price.plain, way), ...(own.low < own.high ? { unsure: own.high === Infinity ? Infinity : 2 } : {}), ...(low < own.high ? { limits: { low, high: own.high } } : {}) }]];
    })));
    const guesses = estimateMissing(drafts.map((d, n) => ({ itemId: d.id, real: known[n], blocked: new Set([...d.others, ...(o.blocked?.get(d.id) ?? [])]) })), stores);
    return {
      guesses,
      items: drafts.map((d, n) => {
        const guessed = guesses.get(d.id) ?? new Map<string, Guess>();
        return {
          itemId: d.id, estimated: new Set(guessed.keys()), perhaps: new Map(d.shops.filter((s) => !s.price && s.doubts.length).map((s) => [s.store, lowest(s.doubts)])),
          perStore: new Map([...known[n], ...guessed].map(([s, p]): [string, number] => [s, p.cents])),
          limits: new Map<string, Limits>([...[...known[n]].flatMap(([s, p]): [string, Limits][] => (p.limits ? [[s, p.limits]] : [])), ...guessed]),
        };
      }),
    };
  };
  const shown = countedAs('shown', false);
  // What is on the shelf is what the page shows. What is named has to hold at the till and for as much too, in each of the three ways (S-25).
  const ways = (['shown', 'packs', 'perUnit'] as const).map((way) => countedAs(way, true).items);

  const out = new Map<number, ItemPrice>();
  let pricedAt: string | null = null;
  for (const [n, { id, lines, best, alternatives, asks, answered }] of drafts.entries()) {
    if (best && (pricedAt === null || best.chosen.fetchedAt > pricedAt)) pricedAt = best.chosen.fetchedAt;
    const guessed = shown.guesses.get(id);
    const all = !guessed || !best ? lines : [...lines, ...[...guessed].map(([store, g]): StoreLine => ({
      store, cents: g.cents, estimated: true, limits: { low: g.low, high: g.high }, state: 'single', offerApplied: false, quotes: [],
      chosen: { store, title: wanted?.get(id)?.name ?? '', sizeNorm: null, unit: null, priceCents: g.cents, unitPriceCents: null, kind: 'file', sourceId: 'estimate', fetchedAt: best.chosen.fetchedAt },
    }))].sort(cheapestFirst);
    const named = best !== null && o.complete !== false && !asks.some((a) => a.quote.store === best.store) && ways.every((its) => surelyCheapest(its[n], best.store));
    out.set(id, { itemId: id, lines: all, best, alternatives, asks, answered, named });
  }
  const p = plans(shown.items, usual);

  const totals = shopTotals(shown.items);
  const sure = o.complete !== false && ways.every((its) => shopTotals(its).find((t) => t.best)?.store === totals[0]?.store);
  const pays = (saving: (its: PlanItem[]) => number | null) => ways.every((its) => (saving(its) ?? 0) >= SPLIT_MIN_CENTS);
  const saves = (saving: (its: PlanItem[]) => number | null) => o.complete !== false && pays(saving);
  const shops = [...new Set(drafts.flatMap((d) => d.shops.map((s) => s.store)))];
  const splitPays = pays((its) => sureSaving(its, p.one_store, p.two_stores));
  const than = (plan: Plan) => usual !== null && saves((its) => savingOn(usual, its, plan.byStore));
  return {
    items: out, usual, pricedAt, plans: p,
    totals: totals.map((t) => ({ ...t, best: t.best && sure })),
    splitPays,
    cheaper: { split: splitPays && saves((its) => Math.min(...shops.map((s) => savingOnShop(its, p.two_stores, s)))), plans: { one_store: than(p.one_store), two_stores: than(p.two_stores), per_item: than(p.per_item) } },
  };
}

/** Prices asked before this no longer count. */
const sinceOf = (now: Date): string => new Date(now.getTime() - config.limits.quoteTtlHours * 3_600_000).toISOString();

/** What the list wants and what the cache holds for it (quotes within their time to live), per item. `askedAt`: when the oldest of those was asked. */
export async function cachedListQuotes(db: Db, listId: number, now: Date, known?: List | null): Promise<{ items: ItemRow[]; wanted: Map<number, Wanted>; found: Map<number, Quote[]>; askedAt: string | null }> {
  const list = known !== undefined ? known : await getList(db, listId); // the caller that already read the list passes it
  const stores = new Set(list ? listPriceStores(list.storeKeys) : []); // quotes of other lists' stores, or of a store taken off this list, do not count
  const items = await listItems(db, listId);
  const productIds = [...new Set(items.map((i) => i.productId).filter((id): id is number => id != null))];
  const [names, sizes] = await Promise.all([
    productIds.length ? db.select({ id: products.id, name: products.canonicalName, unit: products.unit }).from(products).where(inArray(products.id, productIds)) : [],
    usualSizes(db, productIds),
  ]);
  const productOf = new Map(names.map((p) => [p.id, p]));
  const wanted = new Map<number, Wanted>();
  const queryOf = new Map<number, string>();
  for (const i of items) {
    const p = i.productId != null ? productOf.get(i.productId) : undefined;
    const usual = i.productId != null ? sizes.get(i.productId) : undefined; // what is usually bought; none known: no size wanted
    const sized = usual && (!p?.unit || p.unit === usual.unit) ? usual : null;
    wanted.set(i.id, { name: p?.name ?? i.text, unit: p?.unit ?? sized?.unit ?? null, sizeNorm: sized?.sizeNorm ?? null, ...(i.unit === 'kg' || i.unit === 'l' ? { byQuantity: i.unit } : {}) });
    queryOf.set(i.id, itemNorm(p?.name ?? i.text));
  }
  const rows = (await cachedQuotesFor(db, [...new Set(queryOf.values())], sinceOf(now))).filter((r) => stores.has(r.storeKey));
  const askedAt = rows.map((r) => r.cachedAt ?? r.fetchedAt).sort()[0] ?? null;
  const byQuery = new Map<string, Quote[]>();
  for (const r of rows) byQuery.set(r.queryNorm, [...(byQuery.get(r.queryNorm) ?? []), toQuote(r)]);
  const found = new Map<number, Quote[]>();
  for (const i of items) { const qs = byQuery.get(queryOf.get(i.id)!); if (qs?.length) found.set(i.id, qs); }
  return { items, wanted, found, askedAt };
}

const dayOf = (q: Quote): string => amsterdamDay(new Date(q.fetchedAt));
/** How old a price may be to count (P-3). A check does not find an older one, but one it kept can pass the limit at midnight. */
const MAX_AGE_DAYS: Partial<Record<PriceKind, number>> = { file: config.limits.fileMaxAgeDays, receipt: config.limits.receiptMaxAgeDays };
const current = (q: Quote, today: string): boolean => { const days = MAX_AGE_DAYS[q.kind]; return days == null || dayOf(q) >= addDays(today, -days); };

/** The shops that had a price for an item which no longer counts, by its age: such a price is not guessed again (S-24). Not one that was judged to be another product. */
async function pastPrices(db: Db, stores: string[], wanted: Map<number, Wanted>, kept: Map<number, Quote[]>, found: Map<number, Quote[]>, before: string): Promise<Map<number, Set<string>>> {
  const lacking = [...wanted].map(([id, w]) => ({ id, query: itemNorm(w.name), stores: stores.filter((s) => !found.get(id)?.some((q) => q.store === s)) })).filter((x) => x.stores.length > 0);
  const byQuery = new Map<string, Quote[]>();
  for (const r of await pastProductsFor(db, [...new Set(lacking.map((x) => x.query))], before)) {
    byQuery.set(r.queryNorm, [...(byQuery.get(r.queryNorm) ?? []), { store: r.storeKey, title: r.title, sizeNorm: r.sizeNorm, unit: r.unit, kind: r.kind, priceCents: 0, unitPriceCents: null, sourceId: '', fetchedAt: '' }]);
  }
  const past = new Map(lacking.map((x): [number, Quote[]] => [x.id, [...(byQuery.get(x.query) ?? []), ...(kept.get(x.id) ?? [])].filter((q) => x.stores.includes(q.store))]).filter(([, qs]) => qs.length > 0));
  if (!past.size) return new Map();
  return new Map([...await readVerdicts(db, wanted, past)].map(([id, js]) => [id, new Set(js.filter((j) => j.verdict !== 'drop').map((j) => j.quote.store))]));
}

/** `last`: the check that was kept, and what it is worth now; null when the outcome was given. `unjudged`: something was found that nobody judged yet. */
export interface ListPriceModel { items: ItemRow[]; model: PriceModel | null; askedAt: string | null; last: { check: ListCheck; status: CheckStatus } | null; unjudged: boolean }
/**
 * A list's prices from what the phone keeps: the one reading behind the list's own screen and the best shop kept for the Shopping page
 * (listBest.ts). `usual` is asked for only when there is a price. `outcome`: what a check that just ended came to. Without it the kept one
 * holds (S-21): a best shop or a saving is named only while that stands, had no question open, and says the same shop. The model is null when no price is kept.
 */
export async function listPriceModel(db: Db, list: List, now: Date, usual: () => Promise<string | null>, o: { outcome?: Outcome } = {}): Promise<ListPriceModel> {
  const today = amsterdamDay(now);
  const last = !o.outcome ? await standingCheck(db, list, now) : null;
  const outcome: Outcome = o.outcome ?? { complete: last?.status === 'stands' && last.check.complete, failed: last?.check.failed ?? {} };
  const { items, wanted, found: kept, askedAt } = await cachedListQuotes(db, list.id, now, list);
  const found = new Map([...kept].map(([id, qs]): [number, Quote[]] => [id, qs.filter((q) => current(q, today))]).filter(([, qs]) => qs.length > 0));
  if (!found.size) return { items, model: null, askedAt, last, unjudged: false };
  const judged = await readVerdicts(db, wanted, found);
  const blocked = await pastPrices(db, listPriceStores(list.storeKeys), wanted, kept, found, sinceOf(now));
  for (const [store, ids] of Object.entries(outcome.failed)) for (const id of ids) blocked.set(id, new Set([...(blocked.get(id) ?? []), store]));
  const model = buildPriceModel(items.map((i) => ({ id: i.id, qty: i.qty, unit: i.unit })), judged, await usual(), buyingDay(list.shoppingDay, today), wanted, { complete: outcome.complete, blocked });
  if (last) model.totals = model.totals.map((t) => ({ ...t, best: t.best && t.store === last.check.best?.store }));
  return { items, askedAt, model, last, unjudged: [...judged.values()].some((js) => js.some((j) => j.unjudged)) };
}

/** Choosing a plan: the list remembers it and each item its store, cost, source ('estimate' for a guess) and the day of its price (items the plan leaves out lose theirs). */
export async function choosePlan(db: Db, listId: number, kind: PlanKind, model: PriceModel, now: Date): Promise<void> {
  const plan = model.plans[kind];
  const planned: { itemId: number; store: string; cents: number; source: string; day: string }[] = [];
  for (const [store, ids] of Object.entries(plan.byStore)) for (const id of ids) { const line = model.items.get(id)?.lines.find((l) => l.store === store); if (line) planned.push({ itemId: id, store, cents: line.cents, source: line.chosen.sourceId, day: dayOf(line.chosen) }); }
  await setPlannedDays(db, listId, null); // first: a write that stops halfway leaves amounts without a day, never with the day of others
  await setPlanned(db, listId, [...model.items.keys()], planned, now);
  await setPlannedDays(db, listId, Object.fromEntries(planned.map((x) => [x.itemId, x.day])));
  await updateList(db, listId, { chosenPlan: kind }, now);
}

/** The stops of a plan, the biggest spend first, with what each costs. */
export function planStops(plan: Plan, model: PriceModel): { store: string; cents: number }[] {
  return Object.entries(plan.byStore)
    .map(([store, ids]) => ({ store, cents: ids.reduce((a, id) => a + (model.items.get(id)?.lines.find((l) => l.store === store)?.cents ?? 0), 0) }))
    .sort((a, b) => b.cents - a.cents || (a.store < b.store ? -1 : 1));
}

/** "Back to prices": the list forgets its plan and every item its planned store. */
export async function clearPlan(db: Db, listId: number, now: Date): Promise<void> {
  await clearPlanned(db, listId, now);
  await setPlannedDays(db, listId, null);
  await updateList(db, listId, { chosenPlan: null }, now);
}
