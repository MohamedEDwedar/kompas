import { MIN_COVERAGE } from './estimate';
import { buyAt, byCost, pricedIn, type Plan, type PlanItem } from './plans';

// The whole list per shop (spec 2026-10-05 §10): what it costs there, whether one shop may be called the best, and what two shops save.
// A wrong "best" sends the owner to a shop that costs more, so in doubt there is none. Pure, integer cents.
/** A saving under this is not worth a second stop (ruling P-8), nor a word (S-46). */
export const SPLIT_MIN_CENTS = 200;

/** `priced`: items with a real price there. `missing`: items another shop has a price for and this one has not. Items no shop has a price for are in neither. */
export interface ShopTotal { store: string; totalCents: number; priced: number; estimated: number; missing: number; best: boolean }

/** The least a product can cost at a shop: its price or what that may turn out to be, or what is perhaps the product there. Infinity when it is known to have nothing for it. */
const least = (i: PlanItem, s: string): number => (i.perStore.has(s) ? i.limits?.get(s)?.low ?? i.perStore.get(s)! : i.perhaps?.get(s) ?? Infinity);
const most = (i: PlanItem, s: string): number => i.limits?.get(s)?.high ?? i.perStore.get(s)!;

/**
 * Whether a shop surely asks the least that was found for one product (S-61): another shop has a price for it too, and at its dearest it is not above the
 * least any of them can ask, nor above what is perhaps the product at a shop without a price. A guess is not found, so it is no rival, as a shop that
 * lacks a product is none for the whole list (P-7).
 */
export function surelyCheapest(i: PlanItem, store: string): boolean {
  const found = [...i.perStore.keys()].filter((s) => s !== store && !i.estimated?.has(s));
  return found.length > 0 && [...found, ...(i.perhaps?.keys() ?? [])].every((s) => most(i, store) <= least(i, s));
}

/**
 * The shops with the whole list first, the cheapest first, then those that lack something. The first one is the best (ruling P-7) when
 * another shop has the whole list too, and every shop that has it, or may have it, costs more: the first with its guesses at their dearest,
 * the others at the least they can ask. Of a list whose prices are known for less than MIN_COVERAGE nobody can say which shop is cheapest.
 */
export function shopTotals(items: PlanItem[]): ShopTotal[] {
  const { priced: known, stores } = pricedIn(items);
  const shops = stores.map((s) => buyAt(known, items.length - known.length, [s], null)).sort(byCost); // the first is the "Best single shop" plan
  const [first, ...others] = shops.filter((s) => !s.plan.notHere.length);
  const rivals = new Set([...stores, ...known.flatMap((i) => [...(i.perhaps?.keys() ?? [])])]);
  const sure = known.length / items.length >= MIN_COVERAGE && others.length > 0 && [...rivals].every((s) => s === first.key || first.high < known.reduce((a, i) => a + least(i, s), 0));
  return shops.map((s) => {
    const { totalCents, estimatedItems, notHere, priced } = s.plan;
    return { store: s.key, totalCents, priced: priced - notHere.length - estimatedItems, estimated: estimatedItems, missing: notHere.length, best: sure && s === first };
  });
}

const shopOf = (p: Plan) => new Map(Object.entries(p.byStore).flatMap(([s, ids]) => ids.map((id): [number, string] => [id, s])));

/**
 * What going to a plan's shops surely saves on going to one shop for all of it. A product nobody judged yet, or that is perhaps the one, counts there
 * (S-49): then that shop may have everything after all. When it is a shop of the plan itself, the plan has for less what that shop then has for less.
 * Infinity when it is known to lack something of it; -Infinity when the plan buys a pack of which nobody knows what is in it (S-68).
 */
export function savingOnShop(items: PlanItem[], plan: Plan, shop: string): number {
  const at = shopOf(plan), own = plan.byStore[shop] !== undefined;
  const elsewhere = items.filter((it) => at.has(it.itemId) && at.get(it.itemId) !== shop);
  if (elsewhere.some((it) => least(it, shop) === Infinity)) return Infinity;
  return elsewhere.reduce((a, it) => {
    const mine = at.get(it.itemId)!, sure = least(it, shop) - most(it, mine);
    const saved = it.estimated?.has(mine) || it.estimated?.has(shop) ? Math.min(0, sure) : sure;
    return a + (own && saved > -Infinity ? Math.max(0, saved) : saved);
  }, 0);
}

/**
 * What one plan surely saves on another (S-20): a guess is never a saving, and what it can cost comes off; the plan it is compared with is
 * taken at the least it may ask (S-22). Null when the two do not buy the same items.
 */
export function sureSaving(items: PlanItem[], on: Plan, plan: Plan): number | null {
  if (on.notHere.join() !== plan.notHere.join()) return null;
  const from = shopOf(on), to = shopOf(plan);
  let cents = 0;
  for (const it of items) {
    const a = from.get(it.itemId), b = to.get(it.itemId);
    if (a === undefined || b === undefined || a === b) continue;
    const sure = least(it, a) - most(it, b);
    cents += it.estimated?.has(a) || it.estimated?.has(b) ? Math.min(0, sure) : sure;
  }
  return cents;
}
