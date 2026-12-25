import { inArray } from 'drizzle-orm';
import type { Db } from '@/data/db';
import { cachedQuotesFor, clearPlanned, getList, listItems, setPlanned, updateList, usualSizes, type ItemRow, type List } from '@/data/repos/shopping';
import { products } from '@/data/schema';
import { crossCheck, type CheckState } from '@/engine/crossCheck';
import { priceFor } from '@/engine/offers';
import { plans, type Plan, type PlanItem, type PlanKind } from '@/engine/plans';
import type { ShopTotal } from '@/engine/basketTotals';
import type { Quote } from '@/engine/priceTypes';
import { priceStoreOf } from '@/integrations/prices';
import config from '../../../config/prices.json';
import { readVerdicts, type Judged, type Wanted } from './equivalence';
import { listPriceStores, toQuote } from './priceCheck';
import { amsterdamDay } from '@/lib/dateMath';
import { itemNorm } from '@/normalise/item';

// What a list's prices are, as numbers: per item, per store, the counted quote (the app's before the file's, two sources
// within a cent = confirmed; the owner's receipt only where the store has neither), its cost for the quantity on the shopping day (offers that ended are ignored), the products
// that were found but are not counted (alternatives), and the three plans over the counted prices. Pure: the quotes and
// their verdicts come in, so the screen, the sheets and the tests share one reading.
export interface StoreLine { store: string; cents: number; chosen: Quote; state: CheckState; offerApplied: boolean; quotes: Quote[]; estimated?: true }
export interface ItemPrice { itemId: number; lines: StoreLine[]; best: StoreLine | null; alternatives: Quote[] }
export interface PriceModel { items: Map<number, ItemPrice>; plans: Record<PlanKind, Plan>; usual: string | null; pricedAt: string | null; totals: ShopTotal[]; splitSavingCents: number | null }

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

export function buildPriceModel(items: { id: number; qty: number; unit?: Quote['unit'] }[], judged: Map<number, Judged[]>, usualKey: string | null, shoppingDay: string, wanted?: Map<number, Wanted>, _o: { whole?: boolean } = {}): PriceModel {
  const usual = usualKey != null ? priceStoreOf(usualKey) ?? usualKey : null;
  const out = new Map<number, ItemPrice>();
  const planItems: PlanItem[] = [];
  let pricedAt: string | null = null;
  for (const { id, qty, unit } of items) {
    const verdicts = judged.get(id) ?? [];
    const byStore = new Map<string, Quote[]>();
    for (const j of verdicts) if (j.verdict === 'use') byStore.set(j.quote.store, [...(byStore.get(j.quote.store) ?? []), j.quote]);
    const lines: StoreLine[] = [];
    const notPicked: Quote[] = []; // counted products of a store that are not its pick: shown as alternatives
    for (const [store, counted] of byStore) {
      // What was once paid says nothing beside a shop's own current price; without one, the last thing paid there is the price.
      const live = counted.filter((q) => q.kind !== 'receipt');
      const all = live.length ? live : [counted.reduce((a, b) => (b.fetchedAt > a.fetchedAt ? b : a))];
      const quotes = pickPerSource(all, wanted?.get(id));
      notPicked.push(...all.filter((q) => !quotes.includes(q)));
      const c = crossCheck(quotes)!;
      const priced = priceFor(c.chosen, qty, shoppingDay, unit);
      lines.push({ store, cents: priced.cents, chosen: c.chosen, state: c.state, offerApplied: priced.offerApplied, quotes });
    }
    const spare = (q: Quote) => q.kind === 'receipt' && byStore.has(q.store); // another size of an old receipt, at a shop that has a price
    lines.sort((a, b) => a.cents - b.cents || (a.store < b.store ? -1 : 1));
    const best = lines[0] ?? null;
    if (best && (pricedAt === null || best.chosen.fetchedAt > pricedAt)) pricedAt = best.chosen.fetchedAt;
    out.set(id, { itemId: id, lines, best, alternatives: [...verdicts.filter((j) => j.verdict === 'alternative' && !spare(j.quote)).map((j) => j.quote), ...notPicked] });
    planItems.push({ itemId: id, perStore: new Map(lines.map((l) => [l.store, l.cents])) });
  }
  return { items: out, plans: plans(planItems, usual), usual, pricedAt, totals: [], splitSavingCents: null };
}

/** What the list wants and what the cache holds for it (quotes within their time to live), per item. */
export async function cachedListQuotes(db: Db, listId: number, now: Date, known?: List | null): Promise<{ items: ItemRow[]; wanted: Map<number, Wanted>; found: Map<number, Quote[]> }> {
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
  const rows = await cachedQuotesFor(db, [...new Set(queryOf.values())], since);
  const byQuery = new Map<string, Quote[]>();
  for (const r of rows) if (stores.has(r.storeKey)) byQuery.set(r.queryNorm, [...(byQuery.get(r.queryNorm) ?? []), toQuote(r)]);
  const found = new Map<number, Quote[]>();
  for (const i of items) { const qs = byQuery.get(queryOf.get(i.id)!); if (qs?.length) found.set(i.id, qs); }
  return { items, wanted, found };
}

export async function listPriceModel(db: Db, list: List, now: Date, usual: () => Promise<string | null>, _o: { whole?: boolean; skipped?: number } = {}): Promise<{ items: ItemRow[]; model: PriceModel | null; askedAt: string | null }> {
  const { items, wanted, found } = await cachedListQuotes(db, list.id, now, list);
  if (!found.size) return { items, model: null, askedAt: null };
  const judged = await readVerdicts(db, wanted, found);
  return { items, model: buildPriceModel(items.map((i) => ({ id: i.id, qty: i.qty, unit: i.unit })), judged, await usual(), list.shoppingDay ?? amsterdamDay(now), wanted), askedAt: null };
}

/** Choosing a plan: the list remembers it and each item its store, cost and source (items the plan leaves out lose theirs). */
export async function choosePlan(db: Db, listId: number, kind: PlanKind, model: PriceModel, now: Date): Promise<void> {
  const plan = model.plans[kind];
  const planned: { itemId: number; store: string; cents: number; source: string }[] = [];
  for (const [store, ids] of Object.entries(plan.byStore)) for (const id of ids) { const line = model.items.get(id)?.lines.find((l) => l.store === store); if (line) planned.push({ itemId: id, store, cents: line.cents, source: line.chosen.sourceId }); }
  await setPlanned(db, listId, [...model.items.keys()], planned, now);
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
  await updateList(db, listId, { chosenPlan: null }, now);
}
