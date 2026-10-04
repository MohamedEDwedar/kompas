import { inArray } from 'drizzle-orm';
import type { Db } from '@/data/db';
import { cachedQuotesFor, listItems, updateItem, updateList, type ItemRow } from '@/data/repos/shopping';
import { products } from '@/data/schema';
import { crossCheck, type CheckState } from '@/engine/crossCheck';
import { priceFor } from '@/engine/offers';
import { plans, type Plan, type PlanItem, type PlanKind } from '@/engine/plans';
import type { Quote } from '@/engine/priceTypes';
import { priceStoreOf } from '@/integrations/prices/chains';
import config from '../../../config/prices.json';
import { exact, type Judged, type Wanted } from './equivalence';
import { norm, toQuote } from './priceCheck';

// What a list's prices are, as numbers: per item, per store, the counted quote (the app's before the file's, two sources
// within a cent = confirmed), its cost for the quantity on the shopping day (offers that ended are ignored), the products
// that were found but are not counted (alternatives), and the three plans over the counted prices. Pure: the quotes and
// their verdicts come in, so the screen, the sheets and the tests share one reading.
export interface StoreLine { store: string; cents: number; chosen: Quote; state: CheckState; offerApplied: boolean; quotes: Quote[] }
export interface ItemPrice { itemId: number; lines: StoreLine[]; best: StoreLine | null; alternatives: Quote[] }
export interface PriceModel { items: Map<number, ItemPrice>; plans: Record<PlanKind, Plan>; usual: string | null; pricedAt: string | null }

export function buildPriceModel(items: { id: number; qty: number }[], judged: Map<number, Judged[]>, usualKey: string | null, shoppingDay: string): PriceModel {
  const usual = usualKey != null ? priceStoreOf(usualKey) ?? usualKey : null;
  const out = new Map<number, ItemPrice>();
  const planItems: PlanItem[] = [];
  let pricedAt: string | null = null;
  for (const { id, qty } of items) {
    const verdicts = judged.get(id) ?? [];
    const byStore = new Map<string, Quote[]>();
    for (const j of verdicts) if (j.verdict === 'use') byStore.set(j.quote.store, [...(byStore.get(j.quote.store) ?? []), j.quote]);
    const lines: StoreLine[] = [];
    for (const [store, quotes] of byStore) {
      const c = crossCheck(quotes)!;
      const priced = priceFor(c.chosen, qty, shoppingDay);
      lines.push({ store, cents: priced.cents, chosen: c.chosen, state: c.state, offerApplied: priced.offerApplied, quotes });
    }
    lines.sort((a, b) => a.cents - b.cents || (a.store < b.store ? -1 : 1));
    const best = lines[0] ?? null;
    if (best && (pricedAt === null || best.chosen.fetchedAt > pricedAt)) pricedAt = best.chosen.fetchedAt;
    out.set(id, { itemId: id, lines, best, alternatives: verdicts.filter((j) => j.verdict === 'alternative').map((j) => j.quote) });
    planItems.push({ itemId: id, perStore: new Map(lines.map((l) => [l.store, l.cents])) });
  }
  return { items: out, plans: plans(planItems, usual), usual, pricedAt };
}

/** What the list wants and what the cache holds for it (quotes within their time to live), per item. */
export async function cachedListQuotes(db: Db, listId: number, now: Date): Promise<{ items: ItemRow[]; wanted: Map<number, Wanted>; found: Map<number, Quote[]> }> {
  const items = await listItems(db, listId);
  const productIds = [...new Set(items.map((i) => i.productId).filter((id): id is number => id != null))];
  const names = productIds.length ? await db.select({ id: products.id, name: products.canonicalName, unit: products.unit }).from(products).where(inArray(products.id, productIds)) : [];
  const productOf = new Map(names.map((p) => [p.id, p]));
  const wanted = new Map<number, Wanted>();
  const queryOf = new Map<number, string>();
  for (const i of items) {
    const p = i.productId != null ? productOf.get(i.productId) : undefined;
    wanted.set(i.id, { name: p?.name ?? i.text, unit: p?.unit ?? null, sizeNorm: null });
    queryOf.set(i.id, norm(p?.name ?? i.text));
  }
  const since = new Date(now.getTime() - config.limits.quoteTtlHours * 3_600_000).toISOString();
  const rows = await cachedQuotesFor(db, [...new Set(queryOf.values())], since);
  const byQuery = new Map<string, Quote[]>();
  for (const r of rows) byQuery.set(r.queryNorm, [...(byQuery.get(r.queryNorm) ?? []), toQuote(r)]);
  const found = new Map<number, Quote[]>();
  for (const i of items) { const qs = byQuery.get(queryOf.get(i.id)!); if (qs?.length) found.set(i.id, qs); }
  return { items, wanted, found };
}

/** Without a classifier verdict (the app restarted since the check) the exact product counts and the rest is shown as an alternative. */
export function ruleVerdicts(wanted: Map<number, Wanted>, found: Map<number, Quote[]>): Map<number, Judged[]> {
  const out = new Map<number, Judged[]>();
  for (const [id, qs] of found) {
    const w = wanted.get(id);
    if (!w) continue;
    out.set(id, qs.map((quote) => ({ quote, verdict: exact(w, quote) ? 'use' : 'alternative', yes: null })));
  }
  return out;
}

/** Choosing a plan: the list remembers it and each item its store, cost and source (items the plan leaves out lose theirs). */
export async function choosePlan(db: Db, listId: number, kind: PlanKind, model: PriceModel, now: Date): Promise<void> {
  const plan = model.plans[kind];
  const at = new Map<number, { store: string; line: StoreLine }>();
  for (const [store, ids] of Object.entries(plan.byStore)) for (const id of ids) { const line = model.items.get(id)?.lines.find((l) => l.store === store); if (line) at.set(id, { store, line }); }
  for (const id of model.items.keys()) {
    const p = at.get(id);
    await updateItem(db, id, { plannedStore: p?.store ?? null, plannedCents: p?.line.cents ?? null, plannedSource: p?.line.chosen.sourceId ?? null }, now);
  }
  await updateList(db, listId, { chosenPlan: kind }, now);
}

/** The stops of a plan, the biggest spend first, with what each costs. */
export function planStops(plan: Plan, model: PriceModel): { store: string; cents: number }[] {
  return Object.entries(plan.byStore)
    .map(([store, ids]) => ({ store, cents: ids.reduce((a, id) => a + (model.items.get(id)?.lines.find((l) => l.store === store)?.cents ?? 0), 0) }))
    .sort((a, b) => b.cents - a.cents || (a.store < b.store ? -1 : 1));
}

/** "Back to prices": the list forgets its plan and every item its planned store. */
export async function clearPlan(db: Db, listId: number, itemIds: number[], now: Date): Promise<void> {
  for (const id of itemIds) await updateItem(db, id, { plannedStore: null, plannedCents: null, plannedSource: null }, now);
  await updateList(db, listId, { chosenPlan: null }, now);
}
