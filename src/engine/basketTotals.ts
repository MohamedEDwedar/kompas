import { MIN_COVERAGE } from './estimate';
import { buyAt, byCost, pricedIn, type Plan, type PlanItem, type PlanKind } from './plans';

// The whole list per shop (spec 2026-10-05 §10): what it costs there, whether one shop may be called the best, and what two shops save.
// A wrong "best" sends the owner to a shop that costs more, so in doubt there is none. Pure, integer cents.
/** A saving under this is not worth a second stop (ruling P-8). */
export const SPLIT_MIN_CENTS = 200;

/** `priced`: items with a real price there. `missing`: items another shop has a price for and this one has not. Items no shop has a price for are in neither. */
export interface ShopTotal { store: string; totalCents: number; priced: number; estimated: number; missing: number; best: boolean }

/**
 * The shops with the whole list first, the cheapest first, then those that lack something. The first one is the best (ruling P-7) when
 * another shop has the whole list too and costs more, with the guesses of the first at their dearest and those of the other at their
 * cheapest. Of a list whose prices are known for less than MIN_COVERAGE nobody can say which shop is cheapest for all of it.
 */
export function shopTotals(items: PlanItem[]): ShopTotal[] {
  const { priced: known, stores } = pricedIn(items);
  const shops = stores.map((s) => buyAt(known, items.length - known.length, [s], null)).sort(byCost); // the first is the "Best single shop" plan
  const [first, ...others] = shops.filter((s) => !s.plan.notHere.length);
  const sure = known.length / items.length >= MIN_COVERAGE && others.length > 0 && others.every((o) => first.high < o.low);
  return shops.map((s) => {
    const { totalCents, estimatedItems, notHere, priced } = s.plan;
    return { store: s.key, totalCents, priced: priced - notHere.length - estimatedItems, estimated: estimatedItems, missing: notHere.length, best: sure && s === first };
  });
}

/**
 * What the best two shops save on the best single one, over the items with a real price in both plans: a guess is never a saving. Null when
 * the plans do not buy the same items, when it is not worth the stop, and when the guessed prices could still turn out so that it is not.
 */
export function splitSaving(items: PlanItem[], p: Record<PlanKind, Plan>): number | null {
  if (p.one_store.notHere.join() !== p.two_stores.notHere.join()) return null;
  const shopOf = (plan: Plan) => new Map(Object.entries(plan.byStore).flatMap(([s, ids]) => ids.map((id): [number, string] => [id, s])));
  const from = shopOf(p.one_store), to = shopOf(p.two_stores);
  let cents = 0, loss = 0;
  for (const it of items) {
    const a = from.get(it.itemId), b = to.get(it.itemId);
    if (a === undefined || b === undefined || a === b) continue;
    const pa = it.perStore.get(a)!, pb = it.perStore.get(b)!, ga = it.estimated?.has(a) ? it.limits?.get(a) : undefined, gb = it.estimated?.has(b) ? it.limits?.get(b) : undefined;
    if (ga || gb) loss += Math.min(0, (ga?.low ?? pa) - (gb?.high ?? pb));
    else cents += pa - pb;
  }
  return cents + loss >= SPLIT_MIN_CENTS ? cents : null;
}
