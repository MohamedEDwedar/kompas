// A shop that was not found to have a product gets a guess for it (spec 2026-10-05 §10), so that a whole list can be compared: the
// average of what the other shops ask, times this shop's own price level. Pure, integer cents. The guess is made from normal prices: an
// offer at one shop says nothing about another. A shop is guessed for only when most of the list is really known there (ruling P-6).
export const MIN_REAL_ITEMS = 3; // a shop needs real prices for at least this many products ...
export const MIN_COVERAGE = 0.7; // ... and for this share of the list
export const MIN_COMPARABLE = 3; // products both a shop and another one price, to trust its level
export const LEVEL_MIN = 0.6;
export const LEVEL_MAX = 1.4;

/** Between these the real price is taken to lie. */
export interface Limits { low: number; high: number }
export interface Guess extends Limits { cents: number }
/** Nothing is known about an amount. The top is a number no list reaches, so that sums and differences stay numbers. */
export const ANYTHING: Limits = { low: 0, high: 1e9 };
/** What the quantity on the list costs at a shop: on the shopping day, offers applied, and without any offer. `unsure`: it cannot be told, so it sets no limit to a guess. */
export interface RealPrice { cents: number; normal: number; unsure?: boolean }
export interface EstimateItem {
  itemId: number;
  /** shop -> its counted price */
  real: ReadonlyMap<string, RealPrice>;
  /** shops that have another product for the item: that one is shown to the owner, never guessed over */
  blocked?: ReadonlySet<string>;
}

const mean = (xs: number[]) => xs.reduce((a, b) => a + b, 0) / xs.length;
const median = (xs: number[]) => {
  const s = [...xs].sort((a, b) => a - b);
  return s.length % 2 ? s[(s.length - 1) / 2] : (s[s.length / 2 - 1] + s[s.length / 2]) / 2;
};

/** item -> shop -> the guess for what is missing there. Its limits: the cheapest and the dearest real price elsewhere; with one other price, LEVEL_MIN and LEVEL_MAX times that (S-19); the guess itself when it lies outside them. */
export function estimateMissing(items: EstimateItem[], stores: readonly string[]): Map<number, Map<string, Guess>> {
  const out = new Map<number, Map<string, Guess>>();
  for (const store of stores) {
    const mine = items.filter((i) => i.real.has(store));
    if (mine.length < MIN_REAL_ITEMS || mine.length / items.length < MIN_COVERAGE) continue;
    const elsewhere = (i: EstimateItem) => [...i.real].filter(([s]) => s !== store).map(([, p]) => p);
    const average = (i: EstimateItem) => mean(elsewhere(i).map((p) => p.normal));
    const ratios = mine.filter((i) => elsewhere(i).length > 0).map((i) => i.real.get(store)!.normal / average(i));
    const level = ratios.length >= MIN_COMPARABLE ? Math.min(LEVEL_MAX, Math.max(LEVEL_MIN, median(ratios))) : 1;
    for (const i of items) {
      const others = elsewhere(i);
      if (i.real.has(store) || i.blocked?.has(store) || !others.length) continue;
      const cents = Math.round(average(i) * level);
      const [down, up] = others.length > 1 ? [1, 1] : [LEVEL_MIN, LEVEL_MAX];
      const guess = others.some((p) => p.unsure) ? { cents, ...ANYTHING }
        : { cents, low: Math.min(cents, ...others.map((p) => Math.round(p.cents * down))), high: Math.max(cents, ...others.map((p) => Math.round(p.normal * up))) };
      out.set(i.itemId, (out.get(i.itemId) ?? new Map<string, Guess>()).set(store, guess));
    }
  }
  return out;
}
