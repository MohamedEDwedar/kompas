import { tr } from '@/i18n';
import type { Lang } from '@/state/session';
export { toIso, addDays } from './dateMath';
import { toIso, addDays } from './dateMath';
const NL_MONTHS = ['jan', 'feb', 'mrt', 'apr', 'mei', 'jun', 'jul', 'aug', 'sep', 'okt', 'nov', 'dec'];
export function formatDay(iso: string, lang: Lang): string {
  const [, m, d] = iso.split('-').map(Number);
  return tr(`${d} ${NL_MONTHS[m - 1]}`, lang);
}
export function relativeDay(iso: string, now: Date, lang: Lang): string {
  const today = toIso(now);
  if (iso === today) return tr('vandaag', lang);
  if (iso === addDays(today, -1)) return tr('gisteren', lang);
  return formatDay(iso, lang);
}
