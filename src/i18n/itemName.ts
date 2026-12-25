import type { Lang } from '@/state/session';
import { trName } from './index';

interface Item { name: string; canonicalName: string | null; nameEn: string | null; nameAr: string | null }
const cap = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);
/** The name its product has in the language (Dutch: the canonical name, first letter upper); null without a product, or when that has no name in it yet. */
export const productName = (i: Item, lang: Lang): string | null => (lang === 'en' ? i.nameEn : lang === 'ar' ? i.nameAr : i.canonicalName ? cap(i.canonicalName) : null);

// Shops repair Part 5 (spec 5.3): a receipt line in the app language. A product shows its name in the language, the printed
// line small under it when it differs (it still matches the paper); no product, or not translated yet: what `shown` says of the
// received text (services/translate/read.ts), or without that the word list (trName), then the print as it is.
// `original`: the owner wants what was received, a product's line too.
export function itemName(i: Item, lang: Lang, o: { shown?: { text: string; original: string | null }; original?: boolean } = {}): { main: string; printed: string | null } {
  if (o.original) return { main: i.name, printed: null };
  const main = productName(i, lang);
  if (main) return { main, printed: main.toLowerCase() === i.name.trim().toLowerCase() ? null : i.name };
  return o.shown ? { main: o.shown.text, printed: o.shown.original } : { main: trName(i.name, lang), printed: null };
}
