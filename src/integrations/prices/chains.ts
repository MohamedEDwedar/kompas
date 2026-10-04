import { allDescriptors } from '@/integrations/receipts/descriptors';
import config from '../../../config/prices.json';

interface Chain { id: string; label: string; pattern: RegExp }
// The receipt adapters' chains first, then the config chains (stores with no receipt adapter). Static, built once.
let memo: Chain[] | null = null;
const chains = (): Chain[] => memo ??= [
  ...allDescriptors().filter((d) => d.chain).map((d) => ({ id: d.id, label: d.chain!.label, pattern: d.chain!.pattern })),
  ...(config.chains as { id: string; label: string; pattern: string }[]).map((c) => ({ id: c.id, label: c.label, pattern: new RegExp(c.pattern, 'i') })),
];

/** What a merchant key reads as: "name:ah - jan linders" is the name "ah - jan linders". */
export const unkeyed = (key: string): string => key.trim().replace(/^(name|iban):\s*/i, '');

// A name or a merchant key (the chain patterns read the name).
export const priceStoreOf = (storeName: string): string | null => {
  const name = unkeyed(storeName);
  return chains().find((c) => c.pattern.test(name))?.id ?? null;
};

/** The one id a store option is saved under in a list's stores: its price store (one per chain), else its merchant key. */
export const listStoreId = (o: { key: string; name: string }): string => priceStoreOf(o.name) ?? o.key;
export const listStoreIds = (options: { key: string; name: string }[]): string[] => [...new Set(options.map(listStoreId))];
export const priceStoreLabel = (id: string): string => chains().find((c) => c.id === id)?.label ?? id;
/** Every store id a name can map to (what a source may be asked about). */
export const priceStoreIds = (): string[] => chains().map((c) => c.id);
