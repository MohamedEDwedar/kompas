import type { Lang } from '@/state/session';
import { trName } from './index';

// Shops repair Part 5 (spec 5.3): a receipt line in the app language. A product shows its name in the language (Dutch: the
// canonical name, first letter upper), the printed line small under it when it differs (it still matches the paper);
// no product, or not translated yet: the word list (trName), then the print as it is.
const cap = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);
export function itemName(i: { name: string; canonicalName: string | null; nameEn: string | null; nameAr: string | null }, lang: Lang): { main: string; printed: string | null } {
  const main = lang === 'en' ? i.nameEn : lang === 'ar' ? i.nameAr : i.canonicalName ? cap(i.canonicalName) : null;
  if (main) return { main, printed: main.toLowerCase() === i.name.trim().toLowerCase() ? null : i.name };
  return { main: trName(i.name, lang), printed: null };
}
