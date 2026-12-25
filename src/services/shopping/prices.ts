import { inArray } from 'drizzle-orm';
import type { Db } from '@/data/db';
import { cachedQuotesFor, clearPlanned, getList, listItems, setPlanned, setPlannedDays, updateList, usualSizes, type ItemRow, type List, type Outcome } from '@/data/repos/shopping';
import { products } from '@/data/schema';
import { shopTotals, splitSaving, type ShopTotal } from '@/engine/basketTotals';
import { crossCheck, type CheckState } from '@/engine/crossCheck';
import { estimateMissing, type Guess } from '@/engine/estimate';
import { priceFor } from '@/engine/offers';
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
export interface StoreLine { store: string; cents: number; chosen: Quote; state: CheckState; offerApplied: boolean; quotes: Quote[]; /** A guess from the other shops' prices (engine/estimate.ts): it has no quotes, is never an item's best price, and `chosen` is a stand-in with the source 'estimate'. */ estimated?: true }
export interface ItemPrice { itemId: number; lines: StoreLine[]; best: StoreLine | null; alternatives: Quote[] }
/** `totals`: the whole list per shop, empty in the form without guesses (SHOW_WHOLE_LIST). `splitSavingCents`: what the best two shops save, null when it is not worth naming. */
export interface PriceModel { items: Map<number, ItemPrice>; plans: Record<PlanKind, Plan>; usual: string | null; pricedAt: string | null; totals: ShopTotal[]; splitSavingCents: number | null }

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

export function buildPriceModel(items: { id: number; qty: number; unit?: Quote['unit'] }[], judged: Map<number, Judged[]>, usualKey: string | null, shoppingDay: string, wanted?: Map<number, Wanted>, o: { whole?: boolean; complete?: boolean; blocked?: ReadonlyMap<number, ReadonlySet<string>> } = {}): PriceModel {
  const whole = o.whole ?? SHOW_WHOLE_LIST;
  const usual = usualKey != null ? priceStoreOf(usualKey) ?? usualKey : null;
  const priced = items.map(({ id, qty, unit }) => {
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
    const lines: StoreLine[] = [];
    const normal = new Map<string, number>(); // shop -> the same without an offer
    const notPicked: Quote[] = []; // counted products of a store that are not its pick, or of another size: shown as alternatives
    for (const { store, all } of counted) {
      const quotes = pickPerSource(all, pack ?? want).filter((q) => !pack || comparable(q, pack));
      notPicked.push(...all.filter((q) => !quotes.includes(q)));
      const c = crossCheck(quotes);
      if (!c) continue;
      const cost = priceFor(c.chosen, qty, shoppingDay, unit);
      lines.push({ store, cents: cost.cents, chosen: c.chosen, state: c.state, offerApplied: cost.offerApplied, quotes });
      normal.set(store, priceFor({ ...c.chosen, offer: undefined }, qty, shoppingDay, unit).cents);
    }
    const spare = (q: Quote) => q.kind === 'receipt' && normal.has(q.store); // another size of an old receipt, at a shop that has a price
    lines.sort(cheapestFirst);
    return { id, lines, normal, best: lines[0] ?? null, alternatives: [...verdicts.filter((j) => j.verdict === 'alternative' && !spare(j.quote)).map((j) => j.quote), ...notPicked] };
  });

  // What a shop lacks is guessed, never over another product the shop has for it: that one is among the alternatives.
  const guesses = !whole ? new Map<number, Map<string, Guess>>() : estimateMissing(
    priced.map((p) => ({ itemId: p.id, real: new Map(p.lines.map((l) => [l.store, { cents: l.cents, normal: p.normal.get(l.store)! }])), blocked: new Set(p.alternatives.map((q) => q.store)) })),
    [...new Set(priced.flatMap((p) => p.lines.map((l) => l.store)))].sort(),
  );
  const out = new Map<number, ItemPrice>();
  const planItems: PlanItem[] = [];
  let pricedAt: string | null = null;
  for (const { id, lines, best, alternatives } of priced) {
    if (best && (pricedAt === null || best.chosen.fetchedAt > pricedAt)) pricedAt = best.chosen.fetchedAt;
    const guessed = guesses.get(id);
    const all = !guessed || !best ? lines : [...lines, ...[...guessed].map(([store, g]): StoreLine => ({
      store, cents: g.cents, estimated: true, state: 'single', offerApplied: false, quotes: [],
      chosen: { store, title: wanted?.get(id)?.name ?? '', sizeNorm: null, unit: null, priceCents: g.cents, unitPriceCents: null, kind: 'file', sourceId: 'estimate', fetchedAt: best.chosen.fetchedAt },
    }))].sort(cheapestFirst);
    out.set(id, { itemId: id, lines: all, best, alternatives });
    planItems.push({ itemId: id, perStore: new Map(all.map((l) => [l.store, l.cents])), estimated: guessed && new Set(guessed.keys()), limits: guessed });
  }
  const p = plans(planItems, usual, whole);
  const claims = o.complete ?? true;
  return { items: out, plans: p, usual, pricedAt, totals: !whole ? [] : shopTotals(planItems).map((t) => ({ ...t, best: claims && t.best })), splitSavingCents: whole && claims ? splitSaving(planItems, p) : null };
}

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
  const since = new Date(now.getTime() - config.limits.quoteTtlHours * 3_600_000).toISOString();
  const rows = (await cachedQuotesFor(db, [...new Set(queryOf.values())], since)).filter((r) => stores.has(r.storeKey));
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

/**
 * A list's prices from what the phone keeps: the one reading behind the list's own screen and the best shop kept for the Shopping page
 * (listBest.ts). `usual` is asked for only when there is a price. `skipped`: how many questions the last check left out; what was not
 * asked can be the cheaper one, so then no shop is the best and no saving is named. The model is null when nothing is kept.
 */
export async function listPriceModel(db: Db, list: List, now: Date, usual: () => Promise<string | null>, o: { whole?: boolean; outcome?: Outcome } = {}): Promise<{ items: ItemRow[]; model: PriceModel | null; askedAt: string | null }> {
  const whole = o.whole ?? SHOW_WHOLE_LIST;
  const today = amsterdamDay(now);
  const { items, wanted, found: kept, askedAt } = await cachedListQuotes(db, list.id, now, list);
  const found = !whole ? kept : new Map([...kept].map(([id, qs]): [number, Quote[]] => [id, qs.filter((q) => current(q, today))]).filter(([, qs]) => qs.length > 0));
  if (!found.size) return { items, model: null, askedAt };
  const judged = await readVerdicts(db, wanted, found);
  const model = buildPriceModel(items.map((i) => ({ id: i.id, qty: i.qty, unit: i.unit })), judged, await usual(), list.shoppingDay ?? today, wanted, { whole, complete: o.outcome?.complete });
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
