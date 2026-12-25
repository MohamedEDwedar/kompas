import type { Plan, PlanItem, PlanKind } from './plans';

export const SPLIT_MIN_CENTS = 200;
export interface ShopTotal { store: string; totalCents: number; priced: number; estimated: number; missing: number; best: boolean }

// C11 step 4: the names only, so that its tests compile and fail.
export function shopTotals(_items: PlanItem[]): ShopTotal[] {
  return [];
}
export function splitSaving(_items: PlanItem[], _p: Record<PlanKind, Plan>): number | null {
  return null;
}
