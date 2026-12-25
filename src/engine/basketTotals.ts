import { MIN_COVERAGE } from './estimate';
import { buyAt, byCost, pricedIn, type Plan, type PlanItem, type PlanKind, type Weighed } from './plans';

// The whole list per shop (spec 2026-10-05 §10): what it costs there, whether one shop may be called the best, and what two shops save.
// A wrong "best" sends the owner to a shop that costs more, so in doubt there is none. Pure, integer cents.
/** A saving under this is not worth a second stop (ruling P-8). */
export const SPLIT_MIN_CENTS = 200;

/** `priced`: items with a real price there. `missing`: items another shop has a price for and this one has not. Items no shop has a price for are in neither. */
export interface ShopTotal { store: string; totalCents: number; priced: number; estimated: number; missing: number; best: boolean }

/** Each shop on its own, in the order of byCost: the first is the "Best single shop" plan. */
function singles(items: PlanItem[]): Weighed[] {
  const { priced, stores } = pricedIn(items);
  return stores.map((s) => buyAt(priced, items.length - priced.length, [s], null)).sort(byCost);
}

/**
 * The shops with the whole list first, the cheapest first, then those that lack something. The first one is the best (ruling P-7) when
 * another shop has the whole list too and costs more, with the guesses of the first at their dearest and those of the other at their
 * cheapest. Of a list whose prices are known for less than MIN_COVERAGE nobody can say which shop is cheapest for all of it.
 */
export function shopTotals(items: PlanItem[]): ShopTotal[] {
  const shops = singles(items);
  const [first, ...others] = shops.filter((s) => !s.plan.notHere.length);
  const known = items.filter((i) => i.perStore.size > 0).length / items.length >= MIN_COVERAGE;
  const sure = known && others.length > 0 && others.every((o) => first.high < o.low);
  return shops.map((s) => {
    const { totalCents, estimatedItems, notHere, priced } = s.plan;
    return { store: s.key, totalCents, priced: priced - notHere.length - estimatedItems, estimated: estimatedItems, missing: notHere.length, best: sure && s === first };
  });
}

/** What `two` saves on one shop, over the items with a real price in both, and the least it saves when the guessed prices turn out against it. */
function savedOn(items: PlanItem[], one: Plan, two: Plan): { cents: number; least: number } {
  const shopOf = (p: Plan) => new Map(Object.entries(p.byStore).flatMap(([s, ids]) => ids.map((id): [number, string] => [id, s])));
  const from = shopOf(one), to = shopOf(two);
  let cents = 0, loss = 0;
  for (const it of items) {
    const a = from.get(it.itemId), b = to.get(it.itemId);
    if (a === undefined || b === undefined || a === b) continue;
    const pa = it.perStore.get(a)!, pb = it.perStore.get(b)!, ga = it.estimated?.get(a), gb = it.estimated?.get(b);
    if (ga || gb) loss += Math.min(0, (ga?.low ?? pa) - (gb?.high ?? pb));
    else cents += pa - pb;
  }
  return { cents, least: cents + loss };
}

/**
 * What the best two shops save on going to one: on every shop that has the same items, not only on the cheapest one, so that it is no
 * saving on a shop the owner had no reason to go to. A guess is never part of it, and it is not named when a guess could take it away.
 * Null: no single shop has these items, or it is not worth the stop.
 */
export function splitSaving(items: PlanItem[], p: Record<PlanKind, Plan>): number | null {
  const two = p.two_stores, same = singles(items).filter((s) => s.plan.notHere.join() === two.notHere.join());
  if (!same.length) return null;
  const saved = same.map((s) => savedOn(items, s.plan, two));
  return Math.min(...saved.map((s) => s.least)) >= SPLIT_MIN_CENTS ? Math.min(...saved.map((s) => s.cents)) : null;
}
