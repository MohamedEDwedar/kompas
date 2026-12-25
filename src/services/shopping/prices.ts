import { inArray } from 'drizzle-orm';
import type { Db } from '@/data/db';
import { cachedQuotesFor, clearPlanned, getList, listItems, pastProductsFor, setPlanned, setPlannedDays, standingCheck, updateList, usualSizes, type CheckStatus, type ItemRow, type List, type ListCheck, type Outcome } from '@/data/repos/shopping';
import { products } from '@/data/schema';
import { savingOnShops, shopTotals, SPLIT_MIN_CENTS, sureSaving, type ShopTotal } from '@/engine/basketTotals';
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
// that were found but are not counted (alternatives), and the three plans over the counted prices; in the whole-list form also a guess
// for what a shop lacks and the total per shop. Pure: the quotes and their verdicts come in, so the screen, the sheets and the tests
// share one reading.
export interface StoreLine { store: string; cents: number; chosen: Quote; state: CheckState; offerApplied: boolean; quotes: Quote[]; /** How many whole packs `cents` buys, in the whole-list form; not for goods by weight. */ packs?: number; /** A guess from the other shops' prices (engine/estimate.ts): it has no quotes, is never an item's best price, and `chosen` is a stand-in with the source 'estimate'. */ estimated?: true; /** Between which amounts the guessed price is taken to lie. */ limits?: Limits }
/** A product that is perhaps the one on the list, for the owner to say so (S-52): it would be cheaper than its shop's price, or is all the shop has. `cents`: what it costs for the quantity on the list. */
export interface Ask { quote: Quote; cents: number }
export interface ItemPrice {
  itemId: number; lines: StoreLine[]; best: StoreLine | null; alternatives: Quote[];
  /** Of the alternatives those the owner is asked about, a few per shop. */
  asks: Ask[];
  /** The alternatives of which nobody knows yet whether they are the product. */
  undecided: ReadonlySet<Quote>;
  /** Whether `best` may be called the cheapest found: every question of the check was answered, and no cheaper product is still open. */
  named: boolean;
}
/** `totals`: the whole list per shop, empty in the form without guesses (SHOW_WHOLE_LIST). `thirdStopCents` and the plans' `savingCents` are only for that form: the whole one says that something is `cheaper`, without an amount. */
export interface PriceModel { items: Map<number, ItemPrice>; plans: Record<PlanKind, Plan>; usual: string | null; pricedAt: string | null; totals: ShopTotal[]; thirdStopCents: number; cheaper: Cheaper; /** Whether two shops surely cost € 2 less than the one of the single-shop plan. It decides which plan is offered first (P-8) and is never said: another shop may have everything for as little. */ splitPays: boolean }
/**
 * What is cheaper than what, by € 2 at the least whatever Kompas does not know about the products it found: two shops than any single one that has or
 * may have all of it, the cheapest shop per product than any two, and each plan than the usual shop. In words only: an amount was more than 50 cents too high three
 * times in ten, because the search does not give every product (S-53).
 */
export interface Cheaper { split: boolean; third: boolean; plans: Record<PlanKind, boolean> }
const NOTHING: Cheaper = { split: false, third: false, plans: { one_store: false, two_stores: false, per_item: false } };

/**
 * Whether the screens get the whole-list form of the model: guesses for what a shop lacks, totals per shop, and only packs of about one
 * size compared (P-16). Off until they mark a guess (C11 step 8: the "Estimated" chips, the card, the price sheet, which cannot draw a
 * line without quotes yet); a plan must not hold a price that no screen marks. Step 8 turns it on and removes the other form.
 */
export const SHOW_WHOLE_LIST: boolean = false;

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
/** Between which amounts that lies: when nobody knows what is in the pack between half and twice as much (S-35), because only packs within that range are compared. */
const range = (c: Cost, way: Way): Limits => { const cents = said(c, way); return c[way] != null && !c.anyNumber ? { low: cents, high: cents } : { low: Math.floor(cents / 2), high: cents * 2 }; };
/** Whether another product of the shop can be the cheaper one: at the till and for as much (S-36). One that is only a smaller pack would never be the shop's price. */
const cheaper = (x: Cost, than: Cost): boolean => (['packs', 'perUnit'] as const).every((way) => range(x, way).low < range(than, way).high);
/** Whether it surely is, in all three ways. A product of which nobody knows what is in it never is. */
const costsLess = (x: Cost, than: Cost): boolean => x.shown < than.shown && x.packs < than.packs && x.perUnit != null && than.perUnit != null && x.perUnit < than.perUnit;

export function buildPriceModel(items: { id: number; qty: number; unit?: Quote['unit'] }[], judged: Map<number, Judged[]>, usualKey: string | null, shoppingDay: string, wanted?: Map<number, Wanted>, o: { whole?: boolean; /** False: the check left a question open, so nothing is named (S-21). */ complete?: boolean; /** item -> the shops no guess may be made for */ blocked?: ReadonlyMap<number, ReadonlySet<string>> } = {}): PriceModel {
  const whole = o.whole ?? SHOW_WHOLE_LIST;
  const usual = usualKey != null ? priceStoreOf(usualKey) ?? usualKey : null;
  const drafts = items.map(({ id, qty, unit }) => {
    const byQuantity = unit === 'kg' || unit === 'l' ? unit : null;
    const want = wanted?.get(id);
    const verdicts = judged.get(id) ?? [];
    const byStore = new Map<string, Quote[]>();
    for (const j of verdicts) if (j.verdict === 'use') byStore.set(j.quote.store, [...(byStore.get(j.quote.store) ?? []), j.quote]);
    // What was once paid says nothing beside a shop's own current price; without one, the last thing paid there is the price.
    const counted = [...byStore].map(([store, qs]) => {
      const live = qs.filter((q) => q.kind !== 'receipt');
      return { store, all: live.length ? live : [qs.reduce((a, b) => (b.fetchedAt > a.fetchedAt ? b : a))] };
    });
    const basis = whole ? basisOf(want, counted.flatMap((c) => c.all), (q, pack) => costOf({ ...q, offer: undefined }, qty, unit, shoppingDay, pack).packs, byQuantity) : null;
    const compared = (q: Quote): boolean => !basis || basis.counts(q);
    const cost = (q: Quote) => costOf(q, qty, unit, shoppingDay, basis?.pack ?? null);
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
    // A product nobody judged yet (S-22), or that is perhaps the one (S-49), can be the shop's cheapest, or the one it is not known to have. A receipt
    // that does not say its size is the product, but is not compared (S-5).
    const maybe = whole ? verdicts.filter((j) => j.verdict === 'alternative' && (j.unjudged || j.quote.kind !== 'receipt') && compared(j.quote)).map((j) => j.quote) : [];
    const lines: StoreLine[] = [];
    const rows: { store: string; cost: Cost; plain: Cost; rest: Cost[] }[] = []; // the whole-list form: the line, the same without an offer, and what else the shop has that could be cheaper
    const notPicked: Quote[] = []; // counted products of a store that are not its pick, or of another size: shown as alternatives
    for (const { store, all } of counted) {
      const right = all.filter(compared), nearest = pickPerSource(right, basis?.pack ?? want);
      const picks = whole ? nearest.map((q) => cheapestPack(q, right)) : nearest;
      const main = crossCheck(picks)?.chosen;
      // the price file says nothing about the app's price when it has another pack; that one can still be the cheaper one (below)
      const quotes = whole && main ? picks.filter((q) => q === main || sameSize(q, main) !== false) : picks;
      const spare = all.filter((q) => !quotes.includes(q));
      notPicked.push(...spare);
      const c = crossCheck(quotes);
      if (!c) continue;
      const base = { store, chosen: c.chosen, state: c.state, quotes };
      if (!whole) {
        const { cents, offerApplied } = priceFor(c.chosen, qty, shoppingDay, unit);
        lines.push({ ...base, cents, offerApplied });
        continue;
      }
      const { line, ...price } = cost(c.chosen);
      lines.push({ ...base, cents: price.shown, ...line });
      // So can one that counts and is not the price: nobody knows what is in it, or only the price file has it (an older price of a pack the app gave as well says nothing).
      const replaced = (q: Quote) => q.kind === 'file' && all.some((x) => x.kind === 'app' && itemNorm(x.title) === itemNorm(q.title) && x.unit === q.unit && x.sizeNorm === q.sizeNorm);
      const others = [...maybe.filter((q) => q.store === store), ...right.filter((q) => q !== c.chosen && !replaced(q))].filter((q) => !beside(q, c.chosen));
      rows.push({ store, cost: price, plain: cost({ ...c.chosen, offer: undefined }), rest: others.map(cost).filter((x) => cheaper(x, price)) });
    }
    const priced = new Set(lines.map((l) => l.store));
    const asks = [...new Set(maybe.map((q) => q.store))].sort().flatMap((store): Ask[] => {
      const row = rows.find((r) => r.store === store), chosen = lines.find((l) => l.store === store)?.chosen;
      const open = maybe.filter((q) => q.store === store && (!row || (!beside(q, chosen!) && cheaper(cost(q), row.cost)))).map((quote) => ({ quote, cents: cost(quote).shown }));
      const waits = new Set(verdicts.filter((j) => j.unjudged).map((j) => j.quote));
      const ordered = [...open.filter((a) => !waits.has(a.quote)).sort((a, b) => a.cents - b.cents), ...open.filter((a) => waits.has(a.quote))];
      const asked = new Set<string>(); // two sources can give the same product: it is one question, and one answer
      return ordered.filter(({ quote: q }) => { const key = `${itemNorm(q.title)}|${q.unit}|${q.sizeNorm}`, first = !asked.has(key); asked.add(key); return first; }).slice(0, ASKS_PER_SHOP);
    });
    const spare = (q: Quote) => q.kind === 'receipt' && priced.has(q.store); // another size of an old receipt, at a shop that has a price
    lines.sort(cheapestFirst);
    const best = lines[0] ?? null;
    const open = best !== null && maybe.some((q) => cheaper(cost(q), cost(best.chosen)));
    return { id, lines, rows, asks, undecided: new Set(maybe), named: best !== null && !open && o.complete !== false, maybe: maybe.filter((q) => !priced.has(q.store)).map((q) => ({ store: q.store, cost: cost(q) })), best, alternatives: [...verdicts.filter((j) => j.verdict === 'alternative' && !spare(j.quote)).map((j) => j.quote), ...notPicked] };
  });
  const stores = [...new Set(drafts.flatMap((d) => d.lines.map((l) => l.store)))].sort();

  /** The list counted one way: what is known, and a guess for what a shop lacks. No guess over another product the shop has for it (that one is among the alternatives), nor where the caller blocks it. */
  const countedAs = (way: Way): { items: PlanItem[]; guesses: Map<number, Map<string, Guess>> } => {
    const known = drafts.map((d) => new Map(d.rows.map(({ store, cost, plain, rest }): [string, RealPrice & { limits?: Limits }] => {
      const own = range(cost, way), low = Math.min(own.low, ...rest.map((r) => range(r, way).low));
      return [store, { cents: said(cost, way), normal: said(plain, way), ...(own.low < own.high ? { unsure: true } : {}), ...(low < own.high ? { limits: { low, high: own.high } } : {}) }];
    })));
    const guesses = estimateMissing(drafts.map((d, n) => ({ itemId: d.id, real: known[n], blocked: new Set([...d.alternatives.map((q) => q.store), ...(o.blocked?.get(d.id) ?? [])]) })), stores);
    return {
      guesses,
      items: drafts.map((d, n) => {
        const guessed = guesses.get(d.id) ?? new Map<string, Guess>();
        const perhaps = new Map<string, number>();
        for (const { store, cost } of d.maybe) perhaps.set(store, Math.min(perhaps.get(store) ?? Infinity, range(cost, way).low));
        return {
          itemId: d.id, estimated: new Set(guessed.keys()), perhaps,
          perStore: new Map([...known[n], ...guessed].map(([s, p]): [string, number] => [s, p.cents])),
          limits: new Map<string, Limits>([...[...known[n]].flatMap(([s, p]): [string, Limits][] => (p.limits ? [[s, p.limits]] : [])), ...guessed]),
        };
      }),
    };
  };
  const shown = whole ? countedAs('shown') : null;
  const planItems = shown?.items ?? drafts.map((d): PlanItem => ({ itemId: d.id, perStore: new Map(d.lines.map((l) => [l.store, l.cents])) }));

  const out = new Map<number, ItemPrice>();
  let pricedAt: string | null = null;
  for (const { id, lines, best, alternatives, asks, undecided, named } of drafts) {
    if (best && (pricedAt === null || best.chosen.fetchedAt > pricedAt)) pricedAt = best.chosen.fetchedAt;
    const guessed = shown?.guesses.get(id);
    const all = !guessed || !best ? lines : [...lines, ...[...guessed].map(([store, g]): StoreLine => ({
      store, cents: g.cents, estimated: true, limits: { low: g.low, high: g.high }, state: 'single', offerApplied: false, quotes: [],
      chosen: { store, title: wanted?.get(id)?.name ?? '', sizeNorm: null, unit: null, priceCents: g.cents, unitPriceCents: null, kind: 'file', sourceId: 'estimate', fetchedAt: best.chosen.fetchedAt },
    }))].sort(cheapestFirst);
    out.set(id, { itemId: id, lines: all, best, alternatives, asks, undecided, named });
  }
  const p = plans(planItems, usual, whole);
  if (!shown) return { items: out, plans: p, usual, pricedAt, totals: [], thirdStopCents: p.two_stores.totalCents - p.per_item.totalCents, cheaper: NOTHING, splitPays: false };

  // The totals are those on the shelf. What is named has to hold at the till and for as much too, in each of the three ways (S-25).
  const ways = [shown.items, countedAs('packs').items, countedAs('perUnit').items];
  const totals = shopTotals(shown.items);
  const sure = o.complete !== false && ways.every((its) => shopTotals(its).find((t) => t.best)?.store === totals[0]?.store);
  const pays = (saving: (its: PlanItem[]) => number | null) => ways.every((its) => (saving(its) ?? 0) >= SPLIT_MIN_CENTS);
  const saves = (saving: (its: PlanItem[]) => number | null) => o.complete !== false && pays(saving);
  const shops = [...new Set([...stores, ...drafts.flatMap((d) => d.maybe.map((x) => x.store))])];
  const pairs = shops.flatMap((a, i) => shops.slice(i + 1).map((b) => [a, b]));
  const splitPays = pays((its) => sureSaving(its, p.one_store, p.two_stores));
  const than = (plan: Plan) => usual !== null && saves((its) => savingOn(usual, its, plan.byStore));
  const plain = (plan: Plan): Plan => ({ ...plan, savingCents: null });
  return {
    items: out, usual, pricedAt, thirdStopCents: 0,
    plans: { per_item: plain(p.per_item), one_store: plain(p.one_store), two_stores: plain(p.two_stores) },
    totals: totals.map((t) => ({ ...t, best: t.best && sure })),
    splitPays,
    cheaper: { split: splitPays && saves((its) => Math.min(...shops.map((s) => savingOnShops(its, p.two_stores, [s])))), third: saves((its) => sureSaving(its, p.two_stores, p.per_item)) && saves((its) => Math.min(...pairs.map((x) => savingOnShops(its, p.per_item, x)))), plans: { one_store: than(p.one_store), two_stores: than(p.two_stores), per_item: than(p.per_item) } },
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

/** `last`: the check that was kept, and what it is worth now; null in today's form and when the outcome was given. `unjudged`: something was found that nobody judged yet. */
export interface ListPriceModel { items: ItemRow[]; model: PriceModel | null; askedAt: string | null; last: { check: ListCheck; status: CheckStatus } | null; unjudged: boolean }
/**
 * A list's prices from what the phone keeps: the one reading behind the list's own screen and the best shop kept for the Shopping page
 * (listBest.ts). `usual` is asked for only when there is a price. `outcome`: what a check that just ended came to. Without it the kept one
 * holds (S-21): a best shop or a saving is named only while that stands, had no question open, and says the same shop. The model is null when no price is kept.
 */
export async function listPriceModel(db: Db, list: List, now: Date, usual: () => Promise<string | null>, o: { whole?: boolean; outcome?: Outcome } = {}): Promise<ListPriceModel> {
  const whole = o.whole ?? SHOW_WHOLE_LIST;
  const today = amsterdamDay(now);
  const last = whole && !o.outcome ? await standingCheck(db, list, now) : null;
  const outcome: Outcome = o.outcome ?? { complete: last?.status === 'stands' && last.check.complete, failed: last?.check.failed ?? {} };
  const { items, wanted, found: kept, askedAt } = await cachedListQuotes(db, list.id, now, list);
  const found = !whole ? kept : new Map([...kept].map(([id, qs]): [number, Quote[]] => [id, qs.filter((q) => current(q, today))]).filter(([, qs]) => qs.length > 0));
  if (!found.size) return { items, model: null, askedAt, last, unjudged: false };
  const judged = await readVerdicts(db, wanted, found);
  const blocked = whole ? await pastPrices(db, listPriceStores(list.storeKeys), wanted, kept, found, sinceOf(now)) : new Map<number, Set<string>>();
  for (const [store, ids] of Object.entries(outcome.failed)) for (const id of ids) blocked.set(id, new Set([...(blocked.get(id) ?? []), store]));
  const model = buildPriceModel(items.map((i) => ({ id: i.id, qty: i.qty, unit: i.unit })), judged, await usual(), buyingDay(list.shoppingDay, today), wanted, { whole, complete: outcome.complete, blocked });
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
