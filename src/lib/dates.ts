import { tr } from '@/i18n';
import type { Lang } from '@/state/session';
const NL_MONTHS = ['jan', 'feb', 'mrt', 'apr', 'mei', 'jun', 'jul', 'aug', 'sep', 'okt', 'nov', 'dec'];
export function toIso(d: Date): string {
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}
export function addDays(iso: string, n: number): string {
  const [y, m, d] = iso.split('-').map(Number);
  return toIso(new Date(y, m - 1, d + n));
}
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
