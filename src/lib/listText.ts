import type { Lang } from '@/state/session';
import { itemName } from '@/i18n/itemName';
import { localizeText, tr } from '@/i18n';
import { MONTH_ABBR, rawDayMonth } from './dates';

// Words the shopping list's screens and sheets share: an item or product in the owner's language, a day ("9 Sep"), and the
// "last bought · 9 Sep · AH · 12×" line of a product the owner bought before.
type Named = { canonicalName: string | null; nameEn: string | null; nameAr: string | null };
export const nameOf = (i: Named & { text: string }, lang: Lang): string => itemName({ name: i.text, canonicalName: i.canonicalName, nameEn: i.nameEn, nameAr: i.nameAr }, lang).main;
export const dayLabel = (iso: string, lang: Lang): string => tr(rawDayMonth(iso), lang);
const days = (n: number) => `${n} ${n === 1 ? 'day' : 'days'}`;
export const lastBoughtAgo = (n: number, lang: Lang) => tr(`last bought ${days(n)} ago`, lang);
export const aboutEvery = (n: number, lang: Lang) => tr(`about every ${days(n)}`, lang);

/** Parts of a bought-before line; `verb` is "last bought" (add sheet) or "bought" (pick sheet, which counts instead of dating). */
export function boughtParts(c: { lastBought: string | null; lastStore: string | null; count: number }, verb: 'last bought' | 'bought', lang: Lang): string[] {
  const parts: string[] = [];
  const add = (p: string) => { if (parts.length) parts.push('·'); parts.push(p); };
  if (verb === 'last bought') { if (c.lastBought) { parts.push(tr('last bought', lang), dayLabel(c.lastBought, lang)); } } else if (c.count > 0) parts.push(tr('bought', lang), localizeText(`${c.count}×`, lang));
  if (c.lastStore) add(c.lastStore);
  if (verb === 'last bought' && c.count > 0) add(localizeText(`${c.count}×`, lang));
  return parts;
}

const WEEKDAYS = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'] as const;
/** "Saturday 19 Sep" in the language: the real weekday of the day (the dictionary names the weekdays and the months). */
export function weekdayDay(iso: string, lang: Lang): string {
  const [, m, d] = iso.split('-').map(Number);
  return tr(`${WEEKDAYS[new Date(`${iso}T00:00:00Z`).getUTCDay()]} ${d} ${MONTH_ABBR[m - 1]}`, lang);
}
