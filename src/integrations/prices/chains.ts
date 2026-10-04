import { allDescriptors } from '@/integrations/receipts/descriptors';
import config from '../../../config/prices.json';

interface Chain { id: string; label: string; pattern: RegExp }
// The receipt adapters' chains first, then the config chains (stores with no receipt adapter). Static, built once.
let memo: Chain[] | null = null;
const chains = (): Chain[] => memo ??= [
  ...allDescriptors().filter((d) => d.chain).map((d) => ({ id: d.id, label: d.chain!.label, pattern: d.chain!.pattern })),
  ...(config.chains as { id: string; label: string; pattern: string }[]).map((c) => ({ id: c.id, label: c.label, pattern: new RegExp(c.pattern, 'i') })),
];

export const priceStoreOf = (storeName: string): string | null => {
  const name = storeName.trim();
  return chains().find((c) => c.pattern.test(name))?.id ?? null;
};
export const priceStoreLabel = (id: string): string => chains().find((c) => c.id === id)?.label ?? id;
/** Every store id a name can map to (what a source may be asked about). */
export const priceStoreIds = (): string[] => chains().map((c) => c.id);
