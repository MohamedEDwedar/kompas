import { priceFor } from '@/engine/offers';
import type { Quote } from '@/engine/priceTypes';

// Clarity C11 (S-44): what a product really costs at a shop, worked out from a made-up world alone. The tests that ask whether a best shop, a
// split or a "saves" is true may not ask the price model, or a rule would judge itself. Only `priceFor` (one price with its offer) is shared.

/** What the shopper gets for a price: the money at the till, in whole packs, and the same for exactly as much as the list asks for. */
export interface Cost { till: number; much: number }
export interface Pack<T> { of: T; size: number; cost: Cost }
type Item = { qty: number; unit?: Quote['unit'] };

/** An item in kilos or litres asks for a quantity; any other one for so many packs. */
export const byQuantity = (it: Item): boolean => it.unit === 'kg' || it.unit === 'l';
/** `size`: what is really in the pack. `base`: the size a pack of this product is held against. */
export function costOfPack(q: Quote, size: number, it: Item, base: number, day: string): Cost {
  const packs = Math.ceil((byQuantity(it) ? it.qty / size : it.qty) - 1e-9);
  const till = priceFor(q, packs, day).cents;
  return { till, much: (till * (byQuantity(it) ? it.qty : it.qty * base)) / (packs * size) };
}

/**
 * What the shopper takes of the right packs a shop sells. A pack is held against `base`: between half and twice as much (`anySize`: whatever its
 * size). Where the shop has the owner's own size, within 5 %, only that is what the owner buys. Of those the pack nearest to the size, or one that
 * is cheaper at the till and for as much, the cheapest for as much first. Null: the shop does not sell it.
 */
export function take<T>(packs: Pack<T>[], base: number, own: number | null, anySize = false): Pack<T> | null {
  let from = anySize ? packs : packs.filter((p) => p.size >= base / 2 - 1e-9 && p.size <= base * 2 + 1e-9);
  const owns = own == null ? [] : packs.filter((p) => Math.abs(p.size - own) <= own * 0.05 + 1e-9);
  if (owns.length) from = owns;
  if (!from.length) return null;
  const to = own ?? base;
  const usual = [...from].sort((a, b) => Math.abs(a.size - to) - Math.abs(b.size - to) || a.cost.till - b.cost.till)[0];
  return from.filter((p) => p.cost.till < usual.cost.till && p.cost.much < usual.cost.much).sort((a, b) => a.cost.much - b.cost.much)[0] ?? usual;
}

const sum = (costs: Cost[], way: keyof Cost) => costs.reduce((a, c) => a + c[way], 0);
/**
 * "Buying `plan` saves `cents` on buying `base`" (0: it costs no more). By how many cents that is not true: `both` at the till and for as much
 * at once, `one` in the worse of the two. At or below 0 it is true.
 */
export function untrue(cents: number, base: Cost[], plan: Cost[]): { both: number; one: number } {
  const short = (['till', 'much'] as const).map((way) => cents - (sum(base, way) - sum(plan, way)));
  return { both: Math.min(...short), one: Math.max(...short) };
}
