import type { Limits } from './estimate';

export interface PlanItem {
  itemId: number;
  /** shop -> cents for the quantity on the list, a guess included */
  perStore: ReadonlyMap<string, number>;
  /** the shops whose price is a guess (engine/estimate.ts) */
  estimated?: ReadonlySet<string>;
  /** Where an amount is not certain: between which amounts it lies. A guess has its own limits; a real price can turn out lower when the shop has a product nobody judged yet. */
  limits?: ReadonlyMap<string, Limits>;
  /** Shops not known to have the item, with a product nobody judged yet: the least that one costs. In no total; it only keeps another shop from being the best. */
  perhaps?: ReadonlyMap<string, number>;
}
export type PlanKind = 'per_item' | 'one_store' | 'two_stores';
export interface Plan { totalCents: number; priced: number; unpriced: number; savingCents: number | null; byStore: Record<string, number[]>; notHere: number[]; /** items bought on a guess */ estimatedItems: number }
/** A plan with what it costs at the most, whatever the guessed prices turn out to be, and `compare`: what plans are compared by. */
export interface Weighed { key: string; plan: Plan; high: number; compare: number }

const isGuess = (it: PlanItem, s: string) => it.estimated?.has(s) === true;
/** The cheapest price of an item that some shop really asks. */
const realLow = (it: PlanItem) => Math.min(...[...it.perStore].filter(([s]) => !isGuess(it, s)).map(([, c]) => c));

// Each priced item bought at its cheapest store within `stores`; the rest are notHere. A guess competes only for an item no store of the
// set has a real price for; it saves nothing, and what it can cost comes off the saving. A tie goes to the store that is cheapest for the most items of the list (then the usual
// store, then the id), so a tie never adds a stop.
export function buyAt(priced: PlanItem[], unpriced: number, stores: string[], usual: string | null, whole = true): Weighed {
  const byStore: Record<string, number[]> = {};
  const notHere: number[] = [];
  let total = 0, saving = 0, high = 0, gap = 0, estimatedItems = 0;
  const among = (it: PlanItem) => { const has = stores.filter((s) => it.perStore.has(s)), real = has.filter((s) => !isGuess(it, s)); return real.length ? real : has; };
  const wins = new Map(stores.map((s) => [s, 0]));
  for (const it of priced) {
    const from = among(it), cheapest = Math.min(...from.map((s) => it.perStore.get(s)!));
    for (const s of from) if (it.perStore.get(s) === cheapest) wins.set(s, wins.get(s)! + 1);
  }
  const order = [...stores].sort((a, b) => wins.get(b)! - wins.get(a)! || Number(b === usual) - Number(a === usual) || (a < b ? -1 : a > b ? 1 : 0));
  for (const it of priced) {
    const from = among(it);
    let pick: string | null = null;
    for (const s of order) if (from.includes(s) && (pick === null || it.perStore.get(s)! < it.perStore.get(pick)!)) pick = s;
    if (pick === null) { notHere.push(it.itemId); gap += realLow(it); continue; }
    const cents = it.perStore.get(pick)!, limits = it.limits?.get(pick);
    total += cents;
    high += limits?.high ?? cents;
    (byStore[pick] ??= []).push(it.itemId);
    const base = (usual !== null && !isGuess(it, usual) ? it.perStore.get(usual) : undefined) ?? realLow(it);
    if (isGuess(it, pick)) { estimatedItems++; saving += Math.min(0, base - (limits?.high ?? cents)); } else saving += base - cents; // a guess is no saving, and may be a loss (S-20)
  }
  // Two sets of stores are compared with every guess at its dearest, so a guess is no reason to go to a shop, and with what they lack at the
  // cheapest price elsewhere, so a shop is not the cheaper one because it lacks the coffee.
  return { key: stores.join(','), high, compare: whole ? high + gap : total, plan: { totalCents: total, priced: priced.length, unpriced, savingCents: usual === null ? null : saving, byStore, notHere, estimatedItems } };
}

/** The most items first; then the least cost as `compare` has it, the fewest guesses, the lowest total, the fewest stores actually used, the ids. */
export function byCost(a: Weighed, b: Weighed): number {
  const used = (p: Plan) => Object.keys(p.byStore).length;
  return a.plan.notHere.length - b.plan.notHere.length || a.compare - b.compare || a.plan.estimatedItems - b.plan.estimatedItems || a.plan.totalCents - b.plan.totalCents
    || used(a.plan) - used(b.plan) || (a.key < b.key ? -1 : a.key > b.key ? 1 : 0);
}

/** The items some shop has a price for, and those shops by id. */
export function pricedIn(items: PlanItem[]): { priced: PlanItem[]; stores: string[] } {
  const priced = items.filter((i) => i.perStore.size > 0);
  return { priced, stores: [...new Set(priced.flatMap((i) => [...i.perStore.keys()]))].sort() };
}

/** `whole` false: what the screens read until they mark a guess (services/shopping/prices.ts, SHOW_WHOLE_LIST); shops are compared by their bare totals, whatever they lack. */
export function plans(items: PlanItem[], usualStore: string | null, whole = true): Record<PlanKind, Plan> {
  const { priced, stores } = pricedIn(items);
  const buy = (set: string[]) => buyAt(priced, items.length - priced.length, set, usualStore, whole);
  const best = (sets: string[][]) => sets.map(buy).sort(byCost)[0].plan;
  if (!stores.length) {
    const zero = buy([]).plan;
    return { per_item: zero, one_store: zero, two_stores: zero };
  }
  const one = best(stores.map((s) => [s]));
  const pairs = stores.flatMap((a, i) => stores.slice(i + 1).map((b) => [a, b]));
  return { per_item: buy(stores).plan, one_store: one, two_stores: pairs.length ? best(pairs) : one };
}
