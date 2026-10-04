import type { PriceSource } from './types';
import { adapters } from './providers';
import { allDescriptors } from '@/integrations/receipts/descriptors';
import config from '../../../config/prices.json';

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

interface Chain { id: string; label: string; pattern: RegExp }
// The receipt adapters' chains first, then the config chains (stores with no receipt adapter).
const chains = (): Chain[] => [
  ...allDescriptors().filter((d) => d.chain).map((d) => ({ id: d.id, label: d.chain!.label, pattern: d.chain!.pattern })),
  ...(config.chains as { id: string; label: string; pattern: string }[]).map((c) => ({ id: c.id, label: c.label, pattern: new RegExp(c.pattern, 'i') })),
];

export const priceStoreOf = (storeName: string): string | null => {
  const name = storeName.trim();
  return chains().find((c) => c.pattern.test(name))?.id ?? null;
};
export const priceStoreLabel = (id: string): string => chains().find((c) => c.id === id)?.label ?? id;
