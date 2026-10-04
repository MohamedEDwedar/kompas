import { priceStoreLabel, priceStoreOf, unkeyed } from '@/integrations/prices/chains';
import { descriptorOf } from '@/integrations/receipts/descriptors';

// A list's store key as the owner reads it, and the colour its badge wears. The big chains have their own colour (as in the
// prototype's frames), every other store one from a fixed set by its name, so a store keeps its colour on every screen.
const CHAIN_COLOR: Record<string, string> = { ah: 'bezorgd', lidl: 'koffie', jumbo: 'vers' };
const OTHER = ['overig', 'kleding', 'huishouden', 'vervoer', 'abonnementen'];

/** A list store as the owner reads it: the shop's own display name (`names`: its merchant rule, as the Shops screen shows it), else the chain's label, else the key title-cased. */
export const storeLabel = (key: string, names?: Record<string, string>): string => names?.[key] ?? storeName(key);

export function storeName(key: string): string {
  const chain = priceStoreOf(key);
  if (chain) return priceStoreLabel(chain);
  return unkeyed(key).toLowerCase().replace(/(^|[\s-])(\p{L})/gu, (_, sp: string, c: string) => sp + c.toUpperCase());
}

export function storeColorKey(key: string): string {
  const chain = priceStoreOf(key);
  if (chain && CHAIN_COLOR[chain]) return CHAIN_COLOR[chain];
  let h = 0;
  for (const ch of (chain ?? key).toLowerCase()) h = (h * 31 + ch.charCodeAt(0)) >>> 0;
  return OTHER[h % OTHER.length];
}

/** The short form the lists use in a line of text ("AH, Lidl, Jumbo"); a store without one keeps its name. */
export function storeShort(key: string, names?: Record<string, string>): string {
  const chain = priceStoreOf(key);
  return (chain && descriptorOf(chain)?.shortName) || storeLabel(key, names);
}
