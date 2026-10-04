import { allDescriptors } from '@/integrations/receipts/descriptors';
import config from '../../../config/prices.json';

interface Chain { id: string; label: string; pattern: RegExp }
type ConfigChain = { id: string; label?: string; pattern?: string; color?: string; hint?: string };
const configChains = config.chains as ConfigChain[];
// The receipt adapters' chains first, then the config chains that bring their own pattern (stores with no receipt adapter; an
// entry with only an id and a colour colours a receipt chain). Static, built once.
let memo: Chain[] | null = null;
const chains = (): Chain[] => memo ??= [
  ...allDescriptors().filter((d) => d.chain).map((d) => ({ id: d.id, label: d.chain!.label, pattern: d.chain!.pattern })),
  ...configChains.filter((c) => c.pattern).map((c) => ({ id: c.id, label: c.label ?? c.id, pattern: new RegExp(c.pattern!, 'i') })),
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
/** What Kompas can price at a chain (a string id the sheet words), from config; null when nothing special. */
/** The hint a chain shows in the stores sheet (config/prices.json), or null. */
export const priceStoreHint = (id: string): string | null => configChains.find((c) => c.id === id)?.hint ?? null;
/** Every store id a name can map to (what a source may be asked about). */
export const priceStoreIds = (): string[] => chains().map((c) => c.id);
/** The category colour key a chain's badge wears (config/prices.json), or null for a chain without one. */
export const priceStoreColor = (id: string): string | null => configChains.find((c) => c.id === id)?.color ?? null;

/** Our words for a coupon of this source (config/prices.json; the strings are in the prototype dictionaries), or null for a source with none. */
export const couponWords = (source: string): { label: string; activate: string } | null =>
  (config.coupons as Record<string, { label: string; activate: string }>)[source] ?? null;
