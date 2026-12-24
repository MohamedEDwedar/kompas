// src/services/stores/shopTotals.ts
import type { Db } from '@/data/db';
import type { ResolvedPeriod } from '@/engine/period';
import { storeCatalog, type Loaded } from './queries';

export interface ShopRow { key: string; name: string; categoryKey: string | null; cents: number; beforeCents: number; deltaCents: number }

/** Money → by shop: the Shops screen's definition of a shop (non-shops excluded), over the period and its compare window. */
export async function shopTotals(db: Db, p: ResolvedPeriod, today: string, loaded: Loaded = {}): Promise<ShopRow[]> {
  const rows = await storeCatalog(db, { cycle: p.window, compare: p.compare, today, ...loaded });
  return rows
    .filter((r) => !r.excluded && (r.cycleCents !== 0 || r.compareCents !== 0))
    .map((r) => ({ key: r.key, name: r.name, categoryKey: r.categoryKey, cents: r.cycleCents, beforeCents: r.compareCents, deltaCents: r.cycleCents - r.compareCents }))
    .sort((a, b) => b.cents - a.cents || a.name.localeCompare(b.name));
}
