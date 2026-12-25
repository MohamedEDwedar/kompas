import type { Quote } from '@/engine/priceTypes';
import { extractQuantity } from '@/normalise/item';

// Which of an item's products are compared, and at what size (P-9, P-16, S-32). Pure: the price model and the questions to the classifier
// follow the same rule.

export interface Wanted { name: string; unit: 'kg' | 'l' | 'pc' | null; sizeNorm: number | null; /** The item is counted in kilos or litres: it asks for a quantity, not for packs. */ byQuantity?: 'kg' | 'l' }
export type Pack = Pick<Wanted, 'unit' | 'sizeNorm'>;

/** The size as a receipt line gives it: the one usually bought, else the one in the words on the list. Of "Cola 6 x 330 ml" that is one can. */
export function lineSize(w: Wanted): Pack | null {
  if (w.sizeNorm != null) return { unit: w.unit, sizeNorm: w.sizeNorm };
  const typed = extractQuantity(w.name);
  return typed && { unit: typed.unit, sizeNorm: typed.quantity };
}
/** The size of the pack the list asks for: the one usually bought, else the one in the words on the list ("Cola 1,5 L", "Cola 6 x 330 ml": 1,98 l); null when neither is known. */
export function wantedSize(w: Wanted): Pack | null {
  const several = w.sizeNorm == null ? /(\d+)\s*x\s*(\d+(?:[.,]\d+)?\s*[a-z]+)/i.exec(w.name) : null;
  const one = several && extractQuantity(several[2]);
  return one ? { unit: one.unit, sizeNorm: Math.round(one.quantity * Number(several![1]) * 1e6) / 1e6 } : lineSize(w);
}
/** Whether a product is a pack of this size: within 5 %, because "ca. 498 g" and "ca. 490 g" are one size to a buyer. Null: nobody knows what is in it. */
export function sameSize(q: Pack, pack: Pack): boolean | null {
  return q.sizeNorm == null || pack.sizeNorm == null || q.unit !== pack.unit ? null : Math.abs(q.sizeNorm - pack.sizeNorm) <= pack.sizeNorm * 0.05 + 1e-9;
}
/**
 * The owner's own pack: the size the list asks for, where the list counts packs (S-43). A shop that has it is judged by it, and its other sizes
 * say nothing. An item in kilos or litres asks for a quantity, which any pack can give; a product chosen by hand says nothing about a size.
 */
export const ownPack = (w: Wanted | undefined, byQuantity: boolean): Pack | null => (w && !byQuantity ? wantedSize(w) : null);

const hasSize = (q: Quote): boolean => q.sizeNorm != null && q.unit != null;
const middle = <T>(sorted: T[]): T | undefined => sorted[Math.floor(sorted.length / 2)];
/** "Per stuk": beside packs by weight or volume it says nothing about the size. */
export const isPiece = (p: Pack): boolean => p.unit === 'pc' && p.sizeNorm === 1;

/** The middle size in the most common unit; null when no product has a size. */
function commonSize(sized: Quote[]): Pack | null {
  const count = new Map<string, number>();
  for (const q of sized) count.set(q.unit!, (count.get(q.unit!) ?? 0) + 1);
  const unit = [...count].sort((a, b) => b[1] - a[1] || (a[0] < b[0] ? -1 : 1))[0]?.[0] as Pack['unit'] | undefined;
  return unit ? { unit, sizeNorm: middle(sized.filter((q) => q.unit === unit).map((q) => q.sizeNorm!).sort((a, b) => a - b))! } : null;
}

export interface Basis {
  /** The one size an item is compared at; null when no counted product has one. */
  pack: Pack | null;
  /** The middle price at the till of the counted packs of about that size. */
  price: number | null;
  /** Whether a product is compared. What is in it is not known when it has no size, or another unit than the pack. */
  counts(q: Quote): boolean;
}
/**
 * The size an item is compared at: the one the list asks for, else the middle one of all shops' counted products. Only packs between half and
 * twice that are compared: 200 g of cheese is not cheaper than 500 g. But a list that asks for kilos or litres can have them in packs of any size
 * (S-50). One without a size counts. So does a single piece beside packs by weight,
 * as one without a size, when it costs between half and twice what those cost: a loaf "per stuk" is a loaf, one banana is not a kilo of them. And
 * a pack by weight beside single pieces. `item`: the list asks for kilos or litres. Then a product sold so goes before any number of others that
 * are sold by the number, of which nobody knows how many it takes: 4,5 kg of apples is no five bags of six (S-48).
 */
export function basisOf(want: Wanted | undefined, counted: Quote[], till: (q: Quote, pack: Pack | null) => number, item?: 'kg' | 'l' | null): Basis {
  const asked = want ? wantedSize(want) : null;
  const sized = counted.filter(hasSize);
  const weighed = sized.some((q) => q.unit !== 'pc');
  const at = (pack: Pack | null): Basis => {
    const near = (q: Quote) => q.unit === pack!.unit && ((item != null && q.unit === item) || (q.sizeNorm! >= pack!.sizeNorm! / 2 && q.sizeNorm! <= pack!.sizeNorm! * 2));
    const price = pack ? middle(sized.filter(near).map((q) => till(q, pack)).sort((a, b) => a - b)) ?? null : null;
    const loose = (q: Quote) => (isPiece(q) ? pack!.unit !== 'pc' : isPiece(pack!) && q.unit !== 'pc') && price != null && till(q, pack) >= price / 2 && till(q, pack) <= price * 2;
    return { pack, price, counts: (q) => !pack || !hasSize(q) || near(q) || loose(q) };
  };
  const byItem = item ? sized.filter((q) => q.unit === item) : [];
  if (byItem.length) return at(asked?.unit === item ? asked : commonSize(byItem));
  if (asked && !(isPiece(asked) && weighed)) return at(asked);
  const basis = at(commonSize(weighed ? sized.filter((q) => !isPiece(q)) : sized));
  // one piece is asked for, and no shop's piece costs about what the packs by weight cost: then it is one banana that is wanted
  return asked && sized.some(isPiece) && !sized.some((q) => isPiece(q) && basis.counts(q)) ? at(asked) : basis;
}

/**
 * Which of one store's counted quotes is its price for the item, per source. A size wanted: the closest of the same unit,
 * then the cheapest. No size (or none comparable): the median-sized quote of the most common unit, the cheaper on a tie;
 * quotes without a size only when none has one. Never the cheapest outright (always the smallest pack) nor the lowest unit
 * price (the biggest). In the whole-list form a pack that costs less in every way goes before it (S-39, prices.ts). crossCheck then compares the sources on those picks.
 * ponytail: the median pack stands for "the usual size"; a per-category default size (a litre of milk, a dozen eggs) would
 * be the upgrade when a store's range is skewed.
 */
export function pickPerSource(quotes: Quote[], wanted?: Pack): Quote[] {
  const bySource = new Map<string, Quote[]>();
  for (const q of quotes) bySource.set(q.sourceId, [...(bySource.get(q.sourceId) ?? []), q]);
  const cheapest = (qs: Quote[]) => qs.reduce((a, b) => (b.priceCents < a.priceCents ? b : a));
  const pick = (qs: Quote[]): Quote => {
    const sized = qs.filter(hasSize);
    if (wanted?.sizeNorm != null) {
      const same = sized.filter((q) => q.unit === wanted.unit);
      if (same.length) { const d = (q: Quote) => Math.abs(q.sizeNorm! - wanted.sizeNorm!); const near = Math.min(...same.map(d)); return cheapest(same.filter((q) => d(q) === near)); }
    }
    if (!sized.length) return cheapest(qs);
    const count = new Map<string, number>();
    for (const q of sized) count.set(q.unit!, (count.get(q.unit!) ?? 0) + 1);
    const unit = [...count].sort((a, b) => b[1] - a[1])[0][0]; // a tie keeps the first seen
    const sorted = sized.filter((q) => q.unit === unit).sort((a, b) => a.sizeNorm! - b.sizeNorm!);
    const median = middle(sorted)!.sizeNorm;
    return cheapest(sorted.filter((q) => q.sizeNorm === median));
  };
  return [...bySource.values()].map(pick);
}
