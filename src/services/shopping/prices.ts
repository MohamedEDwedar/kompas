import { inArray } from 'drizzle-orm';
import type { Db } from '@/data/db';
import { cachedQuotesFor, clearPlanned, getList, listItems, pastProductsFor, setPlanned, setPlannedDays, standingCheck, updateList, usualSizes, type ItemRow, type List, type Outcome } from '@/data/repos/shopping';
import { products } from '@/data/schema';
import { shopTotals, splitSaving, type ShopTotal } from '@/engine/basketTotals';
import { crossCheck, type CheckState } from '@/engine/crossCheck';
import { ANYTHING, estimateMissing, type Guess, type Limits, type RealPrice } from '@/engine/estimate';
import { buyingDay, priceFor } from '@/engine/offers';
import { plans, type Plan, type PlanItem, type PlanKind } from '@/engine/plans';
import type { PriceKind, Quote } from '@/engine/priceTypes';
import { priceStoreOf } from '@/integrations/prices';
import config from '../../../config/prices.json';
import { readVerdicts, wantedSize, type Judged, type Wanted } from './equivalence';
import { listPriceStores, toQuote } from './priceCheck';
import { addDays, amsterdamDay } from '@/lib/dateMath';
import { itemNorm } from '@/normalise/item';

// What a list's prices are, as numbers: per item, per store, the counted quote (the app's before the file's, two sources
// within a cent = confirmed; the owner's receipt only where the store has neither), its cost for the quantity on the shopping day (offers that ended are ignored), the products
// that were found but are not counted (alternatives), and the three plans over the counted prices; in the whole-list form also a guess
// for what a shop lacks and the total per shop. Pure: the quotes and their verdicts come in, so the screen, the sheets and the tests
// share one reading.
export interface StoreLine { store: string; cents: number; chosen: Quote; state: CheckState; offerApplied: boolean; quotes: Quote[]; /** How many whole packs `cents` buys, in the whole-list form; not for goods by weight. */ packs?: number; /** A guess from the other shops' prices (engine/estimate.ts): it has no quotes, is never an item's best price, and `chosen` is a stand-in with the source 'estimate'. */ estimated?: true; /** Between which amounts the guessed price is taken to lie. */ limits?: Limits }
export interface ItemPrice { itemId: number; lines: StoreLine[]; best: StoreLine | null; alternatives: Quote[] }
/** `totals`: the whole list per shop, empty in the form without guesses (SHOW_WHOLE_LIST). `splitSavingCents`: what the best two shops save, null when it is not worth naming. */
export interface PriceModel { items: Map<number, ItemPrice>; plans: Record<PlanKind, Plan>; usual: string | null; pricedAt: string | null; totals: ShopTotal[]; splitSavingCents: number | null; thirdStopCents: number }

/**
 * Whether the screens get the whole-list form of the model: guesses for what a shop lacks, totals per shop, and only packs of about one
 * size compared (P-16). Off until they mark a guess (C11 step 8: the "Estimated" chips, the card, the price sheet, which cannot draw a
 * line without quotes yet); a plan must not hold a price that no screen marks. Step 8 turns it on and removes the other form.
 */
export const SHOW_WHOLE_LIST: boolean = false;

/**
 * Which of one store's counted quotes is its price for the item, per source. A size wanted: the closest of the same unit,
 * then the cheapest. No size (or none comparable): the median-sized quote of the most common unit, the cheaper on a tie;
 * quotes without a size only when none has one. Never the cheapest outright (always the smallest pack) nor the lowest unit
 * price (the biggest). crossCheck then compares the sources on those picks.
 * ponytail: the median pack stands for "the usual size"; a per-category default size (a litre of milk, a dozen eggs) would
 * be the upgrade when a store's range is skewed.
 */
export function pickPerSource(quotes: Quote[], wanted?: Pick<Wanted, 'unit' | 'sizeNorm'>): Quote[] {
  const bySource = new Map<string, Quote[]>();
  for (const q of quotes) bySource.set(q.sourceId, [...(bySource.get(q.sourceId) ?? []), q]);
  const cheapest = (qs: Quote[]) => qs.reduce((a, b) => (b.priceCents < a.priceCents ? b : a));
  const pick = (qs: Quote[]): Quote => {
    const sized = qs.filter((q) => q.sizeNorm != null && q.unit != null);
    if (wanted?.sizeNorm != null) {
      const same = sized.filter((q) => q.unit === wanted.unit);
      if (same.length) { const d = (q: Quote) => Math.abs(q.sizeNorm! - wanted.sizeNorm!); const near = Math.min(...same.map(d)); return cheapest(same.filter((q) => d(q) === near)); }
    }
    if (!sized.length) return cheapest(qs);
    const count = new Map<string, number>();
    for (const q of sized) count.set(q.unit!, (count.get(q.unit!) ?? 0) + 1);
    const unit = [...count].sort((a, b) => b[1] - a[1])[0][0]; // a tie keeps the first seen
    const sorted = sized.filter((q) => q.unit === unit).sort((a, b) => a.sizeNorm! - b.sizeNorm!);
    const median = sorted[Math.floor(sorted.length / 2)].sizeNorm;
    return cheapest(sorted.filter((q) => q.sizeNorm === median));
  };
  return [...bySource.values()].map(pick);
}

type Pack = Pick<Wanted, 'unit' | 'sizeNorm'>;
/** The one size an item is compared at: the size the list asks for, else the middle one of all shops' counted quotes in their most common unit. */
function packOf(want: Wanted | undefined, counted: Quote[]): Pack | null {
  const asked = want && wantedSize(want);
  if (asked) return asked;
  const sized = counted.filter((q) => q.sizeNorm != null && q.unit != null);
  if (!sized.length) return null;
  const count = new Map<string, number>();
  for (const q of sized) count.set(q.unit!, (count.get(q.unit!) ?? 0) + 1);
  const unit = [...count].sort((a, b) => b[1] - a[1] || (a[0] < b[0] ? -1 : 1))[0][0] as Pack['unit'];
  const sizes = sized.filter((q) => q.unit === unit).map((q) => q.sizeNorm!).sort((a, b) => a - b);
  return { unit, sizeNorm: sizes[Math.floor(sizes.length / 2)] };
}
/** P-16: only packs between half and twice that size are compared: 200 g of cheese is not cheaper than 500 g. A product without a size counts (P-9). */
const comparable = (q: Quote, pack: Pack): boolean =>
  q.sizeNorm == null || q.unit == null || (q.unit === pack.unit && q.sizeNorm >= pack.sizeNorm! / 2 && q.sizeNorm <= pack.sizeNorm! * 2);
const cheapestFirst = (a: StoreLine, b: StoreLine) => a.cents - b.cents || Number(!!a.estimated) - Number(!!b.estimated) || (a.store < b.store ? -1 : 1);

/**
 * One product as the price of a quantity, counted in the ways a shop is judged by (S-18). `packs`: at the till, in whole packs. `perUnit`: the
 * same for exactly as much as the list asks for; null when the product has no size. `shown`: what the list says, as at the till; only goods of
 * 1 kg go by weight, because loose bananas cannot be told from a pack of 1 kg (then `packs` has to agree as well).
 */
interface Cost { shown: number; packs: number; perUnit: number | null }
function costOf(q: Quote, qty: number, unit: Quote['unit'] | undefined, day: string, pack: Pack | null): Cost & { line: Pick<StoreLine, 'offerApplied' | 'packs'> } {
  const bySize = (unit === 'kg' || unit === 'l') && q.unit === unit && !!q.sizeNorm;
  const count = Math.max(1, Math.ceil((bySize ? qty / q.sizeNorm! : qty) - 1e-9));
  const till = priceFor(q, count, day);
  const loose = bySize && unit === 'kg' && q.sizeNorm === 1 ? priceFor(q, qty, day, unit) : null;
  const asked = bySize ? qty : pack && q.unit === pack.unit ? qty * pack.sizeNorm! : null;
  return {
    shown: (loose ?? till).cents, packs: till.cents, perUnit: q.sizeNorm && asked != null ? Math.round((till.cents * asked) / (count * q.sizeNorm)) : null,
    line: { offerApplied: (loose ?? till).offerApplied, ...(loose ? {} : { packs: count }) },
  };
}
/** The three ways; the best shop and a saving have to hold in each, with the guesses made from that way's own prices. */
type Way = keyof Cost;

export function buildPriceModel(items: { id: number; qty: number; unit?: Quote['unit'] }[], judged: Map<number, Judged[]>, usualKey: string | null, shoppingDay: string, wanted?: Map<number, Wanted>, o: { whole?: boolean; /** False: the check left a question open, so nothing is named (S-21). */ complete?: boolean; /** item -> the shops no guess may be made for */ blocked?: ReadonlyMap<number, ReadonlySet<string>> } = {}): PriceModel {
  const whole = o.whole ?? SHOW_WHOLE_LIST;
  const usual = usualKey != null ? priceStoreOf(usualKey) ?? usualKey : null;
  const drafts = items.map(({ id, qty, unit }) => {
    const want = wanted?.get(id);
    const verdicts = judged.get(id) ?? [];
    const byStore = new Map<string, Quote[]>();
    for (const j of verdicts) if (j.verdict === 'use') byStore.set(j.quote.store, [...(byStore.get(j.quote.store) ?? []), j.quote]);
    // What was once paid says nothing beside a shop's own current price; without one, the last thing paid there is the price.
    const counted = [...byStore].map(([store, qs]) => {
      const live = qs.filter((q) => q.kind !== 'receipt');
      return { store, all: live.length ? live : [qs.reduce((a, b) => (b.fetchedAt > a.fetchedAt ? b : a))] };
    });
    const pack = whole ? packOf(want, counted.flatMap((c) => c.all)) : null;
    const cost = (q: Quote) => costOf(q, qty, unit, shoppingDay, pack);
    // A product nobody judged yet can be the shop's cheapest (S-22), or the one it is not known to have.
    const unjudged = whole ? verdicts.filter((j) => j.unjudged && (!pack || comparable(j.quote, pack))).map((j) => ({ store: j.quote.store, cost: cost(j.quote) })) : [];
    const lines: StoreLine[] = [];
    const rows: { store: string; cost: Cost; plain: Cost; rest: Cost[] }[] = []; // the whole-list form: the line, the same without an offer, and what else the shop has that could be cheaper
    const notPicked: Quote[] = []; // counted products of a store that are not its pick, or of another size: shown as alternatives
    for (const { store, all } of counted) {
      const quotes = pickPerSource(all, pack ?? want).filter((q) => !pack || comparable(q, pack));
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
      const { line, ...own } = cost(c.chosen);
      lines.push({ ...base, cents: own.shown, ...line });
      // So can one that counts but has not quite the size, if it is cheaper both ways.
      const cheaper = spare.filter((q) => !pack || comparable(q, pack)).map(cost).filter((x) => x.packs < own.packs && x.perUnit != null && own.perUnit != null && x.perUnit < own.perUnit);
      rows.push({ store, cost: own, plain: cost({ ...c.chosen, offer: undefined }), rest: [...unjudged.filter((u) => u.store === store).map((u) => u.cost), ...cheaper] });
    }
    const priced = new Set(lines.map((l) => l.store));
    const spare = (q: Quote) => q.kind === 'receipt' && priced.has(q.store); // another size of an old receipt, at a shop that has a price
    const sized = lines.some((l) => l.chosen.sizeNorm != null);
    lines.sort(cheapestFirst);
    return { id, lines, rows, unjudged: unjudged.filter((u) => !priced.has(u.store)), sized, best: lines[0] ?? null, alternatives: [...verdicts.filter((j) => j.verdict === 'alternative' && !spare(j.quote)).map((j) => j.quote), ...notPicked] };
  });
  const stores = [...new Set(drafts.flatMap((d) => d.lines.map((l) => l.store)))].sort();

  /** The list counted one way: what is known, and a guess for what a shop lacks. No guess over another product the shop has for it (that one is among the alternatives), nor where the caller blocks it. */
  const countedAs = (way: Way): { items: PlanItem[]; guesses: Map<number, Map<string, Guess>> } => {
    /** Null: beside products with a size, one without a size confirms nothing; per unit it can cost anything (S-18). */
    const count = (c: Cost, sized: boolean): number | null => (way === 'perUnit' && !sized ? c.packs : c[way]);
    const known = drafts.map((d) => new Map(d.rows.map(({ store, cost, plain, rest }): [string, RealPrice & { limits?: Limits }] => {
      const cents = count(cost, d.sized);
      if (cents == null) return [store, { cents: cost.packs, normal: plain.packs, unsure: true, limits: ANYTHING }];
      const low = Math.min(cents, ...rest.map((r) => count(r, d.sized) ?? r.packs));
      return [store, { cents, normal: count(plain, d.sized) ?? cents, ...(low < cents ? { limits: { low, high: cents } } : {}) }];
    })));
    const guesses = estimateMissing(drafts.map((d, n) => ({ itemId: d.id, real: known[n], blocked: new Set([...d.alternatives.map((q) => q.store), ...(o.blocked?.get(d.id) ?? [])]) })), stores);
    return {
      guesses,
      items: drafts.map((d, n) => {
        const guessed = guesses.get(d.id) ?? new Map<string, Guess>();
        const perhaps = new Map<string, number>();
        for (const { store, cost } of d.unjudged) perhaps.set(store, Math.min(perhaps.get(store) ?? Infinity, count(cost, d.sized) ?? cost.packs));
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
  for (const { id, lines, best, alternatives } of drafts) {
    if (best && (pricedAt === null || best.chosen.fetchedAt > pricedAt)) pricedAt = best.chosen.fetchedAt;
    const guessed = shown?.guesses.get(id);
    const all = !guessed || !best ? lines : [...lines, ...[...guessed].map(([store, g]): StoreLine => ({
      store, cents: g.cents, estimated: true, limits: { low: g.low, high: g.high }, state: 'single', offerApplied: false, quotes: [],
      chosen: { store, title: wanted?.get(id)?.name ?? '', sizeNorm: null, unit: null, priceCents: g.cents, unitPriceCents: null, kind: 'file', sourceId: 'estimate', fetchedAt: best.chosen.fetchedAt },
    }))].sort(cheapestFirst);
    out.set(id, { itemId: id, lines: all, best, alternatives });
  }
  const p = plans(planItems, usual, whole);
  if (!shown) return { items: out, plans: p, usual, pricedAt, totals: [], splitSavingCents: null, thirdStopCents: 0 };

  // The amounts are those on the shelf; what is named has to hold at the till and per unit too.
  const others = o.complete === false ? [] : [countedAs('packs').items, countedAs('perUnit').items];
  const bestOf = (its: PlanItem[]) => shopTotals(its).find((t) => t.best)?.store;
  const totals = shopTotals(shown.items);
  const best = others.length > 0 && others.every((its) => bestOf(its) === totals[0]?.store) ? totals[0]?.store : undefined;
  return {
    items: out, plans: p, usual, pricedAt,
    totals: totals.map((t) => ({ ...t, best: t.best && t.store === best })),
    splitSavingCents: others.length > 0 && others.every((its) => splitSaving(its, p) != null) ? splitSaving(shown.items, p) : null,
    thirdStopCents: 0,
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
    wanted.set(i.id, { name: p?.name ?? i.text, unit: p?.unit ?? sized?.unit ?? null, sizeNorm: sized?.sizeNorm ?? null });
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

/**
 * A list's prices from what the phone keeps: the one reading behind the list's own screen and the best shop kept for the Shopping page
 * (listBest.ts). `usual` is asked for only when there is a price. `outcome`: what a check that just ended came to. Without it the kept one
 * holds (S-21): a best shop or a saving is named only while that stands, had no question open, and says the same shop. The model is null when no price is kept.
 */
export async function listPriceModel(db: Db, list: List, now: Date, usual: () => Promise<string | null>, o: { whole?: boolean; outcome?: Outcome } = {}): Promise<{ items: ItemRow[]; model: PriceModel | null; askedAt: string | null }> {
  const whole = o.whole ?? SHOW_WHOLE_LIST;
  const today = amsterdamDay(now);
  const last = whole && !o.outcome ? await standingCheck(db, list, now) : null;
  const outcome: Outcome = o.outcome ?? { complete: !!last?.stands && last.check.complete, failed: last?.check.failed ?? {} };
  const { items, wanted, found: kept, askedAt } = await cachedListQuotes(db, list.id, now, list);
  const found = !whole ? kept : new Map([...kept].map(([id, qs]): [number, Quote[]] => [id, qs.filter((q) => current(q, today))]).filter(([, qs]) => qs.length > 0));
  if (!found.size) return { items, model: null, askedAt };
  const judged = await readVerdicts(db, wanted, found);
  const blocked = whole ? await pastPrices(db, listPriceStores(list.storeKeys), wanted, kept, found, sinceOf(now)) : new Map<number, Set<string>>();
  for (const [store, ids] of Object.entries(outcome.failed)) for (const id of ids) blocked.set(id, new Set([...(blocked.get(id) ?? []), store]));
  const model = buildPriceModel(items.map((i) => ({ id: i.id, qty: i.qty, unit: i.unit })), judged, await usual(), buyingDay(list.shoppingDay, today), wanted, { whole, complete: outcome.complete, blocked });
  if (last) model.totals = model.totals.map((t) => ({ ...t, best: t.best && t.store === last.check.best?.store }));
  return { items, askedAt, model };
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
