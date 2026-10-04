import { CATEGORY_KEY } from '@/lib/categoryKeys';
import { priceStoreColor, priceStoreLabel, priceStoreOf, unkeyed } from '@/integrations/prices';
import { descriptorOf } from '@/integrations/receipts/descriptors';

// A list's store key as the owner reads it, and the colour its badge wears. The chains with a colour in config/prices.json have
// their own (as in the prototype's frames), every other store one from a fixed set by its name, so a store keeps its colour on every screen.
const OTHER = [CATEGORY_KEY.other, CATEGORY_KEY.clothing, CATEGORY_KEY.household, CATEGORY_KEY.transport, CATEGORY_KEY.subscriptions];

/** A list store as the owner reads it, the one way every list screen words a store: the shop's own display name (`names`: its merchant rule, as the Shops screen shows it), else the chain's label, else the key title-cased. */
export const storeLabel = (key: string, names?: Record<string, string>): string => names?.[key] ?? storeName(key);

function storeName(key: string): string {
  const chain = priceStoreOf(key);
  if (chain) return priceStoreLabel(chain);
  return unkeyed(key).toLowerCase().replace(/(^|[\s-])(\p{L})/gu, (_, sp: string, c: string) => sp + c.toUpperCase());
}

export function storeColorKey(key: string): string {
  const chain = priceStoreOf(key);
  const own = chain && priceStoreColor(chain);
  if (own) return own;
  let h = 0;
  for (const ch of (chain ?? key).toLowerCase()) h = (h * 31 + ch.charCodeAt(0)) >>> 0;
  return OTHER[h % OTHER.length];
}

/** The short form the lists use in a line of text ("AH, Lidl, Jumbo"); a store without one keeps its name. */
export function storeShort(key: string, names?: Record<string, string>): string {
  return descriptorOf(priceStoreOf(key) ?? key)?.shortName || storeLabel(key, names);
}
