/** `estimated`, `missing`: how many products of the list are a guess there, or have no price. */
export interface ShopTotalView { store: string; name: string; cents: number; best: boolean; estimated: number; missing: number }

export function ShopTotals(_p: { rows: ShopTotalView[]; says: string[]; split?: string }) {
  return null;
}
