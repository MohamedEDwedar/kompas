import type { PriceSource } from './types';
import { adapters } from './providers';
import config from '../../../config/prices.json';

export { priceStoreOf, priceStoreLabel, priceStoreIds, listStoreId, listStoreIds, unkeyed } from './chains';

// AGENTS.md §6: the one place that picks price adapters. config/prices.json orders and enables them.
type Entry = { id: string; enabled?: boolean };
const entries = config.sources as Entry[];
const byId = new Map(adapters.map((s) => [s.id, s]));
const seen = new Set<string>();
for (const e of entries) {
  if (!byId.has(e.id)) throw new Error(`config/prices.json: no adapter for "${e.id}"`);
  if (seen.has(e.id)) throw new Error(`config/prices.json: duplicate source "${e.id}"`);
  seen.add(e.id);
}
const enabled = entries.filter((e) => e.enabled !== false).map((e) => byId.get(e.id)!);

export const priceSources = (): PriceSource[] => enabled;
export const sourcesFor = (store: string): PriceSource[] => enabled.filter((s) => s.stores.includes(store));
