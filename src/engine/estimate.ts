export const MIN_REAL_ITEMS = 3;
export const MIN_COVERAGE = 0.7;
export const MIN_COMPARABLE = 3;
export const LEVEL_MIN = 0.6;
export const LEVEL_MAX = 1.4;
export interface Limits { low: number; high: number }
export interface Guess extends Limits { cents: number }
export interface RealPrice { cents: number; normal: number }
export interface EstimateItem { itemId: number; real: ReadonlyMap<string, RealPrice>; blocked?: ReadonlySet<string> }

// C11 step 4: the names only, so that its tests compile and fail.
export function estimateMissing(_items: EstimateItem[], _stores: readonly string[]): Map<number, Map<string, Guess>> {
  return new Map();
}
