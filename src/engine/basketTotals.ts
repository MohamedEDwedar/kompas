import { MIN_COVERAGE } from './estimate';
import { buyAt, byCost, pricedIn, type Plan, type PlanItem } from './plans';

// The whole list per shop (spec 2026-10-05 §10): what it costs there, whether one shop may be called the best, and what two shops save.
// A wrong "best" sends the owner to a shop that costs more, so in doubt there is none. Pure, integer cents.
/** A saving under this is not worth a second stop (ruling P-8), nor a word (S-46). */
export const SPLIT_MIN_CENTS = 200;

/** `priced`: items with a real price there. `missing`: items another shop has a price for and this one has not. Items no shop has a price for are in neither. */
export interface ShopTotal { store: string; totalCents: number; priced: number; estimated: number; missing: number; best: boolean }

/**
 * The shops with the whole list first, the cheapest first, then those that lack something. The first one is the best (ruling P-7) when
 * another shop has the whole list too, and every shop that has it, or may have it, costs more: the first with its guesses at their dearest,
 * the others at the least they can ask. Of a list whose prices are known for less than MIN_COVERAGE nobody can say which shop is cheapest.
 */
export function shopTotals(items: PlanItem[]): ShopTotal[] {
  const { priced: known, stores } = pricedIn(items);
  const shops = stores.map((s) => buyAt(known, items.length - known.length, [s], null)).sort(byCost); // the first is the "Best single shop" plan
  const [first, ...others] = shops.filter((s) => !s.plan.notHere.length);
  const least = (s: string) => known.reduce((a, i) => a + (i.perStore.has(s) ? i.limits?.get(s)?.low ?? i.perStore.get(s)! : i.perhaps?.get(s) ?? Infinity), 0);
  const rivals = new Set([...stores, ...known.flatMap((i) => [...(i.perhaps?.keys() ?? [])])]);
  const sure = known.length / items.length >= MIN_COVERAGE && others.length > 0 && [...rivals].every((s) => s === first.key || first.high < least(s));
  return shops.map((s) => {
    const { totalCents, estimatedItems, notHere, priced } = s.plan;
    return { store: s.key, totalCents, priced: priced - notHere.length - estimatedItems, estimated: estimatedItems, missing: notHere.length, best: sure && s === first };
  });
}

const shopOf = (p: Plan) => new Map(Object.entries(p.byStore).flatMap(([s, ids]) => ids.map((id): [number, string] => [id, s])));

/**
 * What going to a plan's shops surely saves on going to `shops` instead, each product bought where it is cheapest of them. A product nobody judged
 * yet, or that is perhaps the one, counts there (S-49): then those shops may have everything after all. What a shop of the plan itself then has for
 * less, the plan has too. Infinity when they are known to lack something of it.
 */
export function savingOnShops(items: PlanItem[], plan: Plan, shops: readonly string[]): number {
  const at = shopOf(plan), own = new Set(at.values());
  let cents = 0;
  for (const it of items) {
    const mine = at.get(it.itemId);
    if (mine === undefined) continue;
    const price = it.limits?.get(mine)?.high ?? it.perStore.get(mine)!, guess = it.estimated?.has(mine);
    const there = shops.flatMap((s) => {
      if (s === mine) return [0]; // the same product at the same price
      const low = it.perStore.has(s) ? it.limits?.get(s)?.low ?? it.perStore.get(s)! : it.perhaps?.get(s);
      if (low === undefined) return [];
      const saved = guess || it.estimated?.has(s) ? Math.min(0, low - price) : low - price;
      return [own.has(s) ? Math.max(0, saved) : saved];
    });
    if (!there.length) return Infinity;
    cents += Math.min(...there);
  }
  return cents;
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
    const sure = (it.limits?.get(a)?.low ?? it.perStore.get(a)!) - (it.limits?.get(b)?.high ?? it.perStore.get(b)!);
    cents += it.estimated?.has(a) || it.estimated?.has(b) ? Math.min(0, sure) : sure;
  }
  return cents;
}
