import { notUpdatedSince, updatedAt } from '@/i18n/compose';
import { t } from '@/i18n';
import { amsterdamDay, formatTime } from '@/lib/dates';
import { daysBetween } from '@/lib/dateMath';
import { STALE_BANK_HOURS } from '@/services/status/sourceStatus';
import type { Lang } from '@/state/session';

/** The "last updated" line (Today's last line, Settings > Sources): the time, how many days after 24 hours, or not yet. */
export function lastUpdateLine(at: string | null, now: Date, lang: Lang): { state: 'ok' | 'stale' | 'never'; text: string } {
  if (!at) return { state: 'never', text: t('not-updated-yet', lang) };
  if ((now.getTime() - new Date(at).getTime()) / 3_600_000 > STALE_BANK_HOURS) {
    return { state: 'stale', text: notUpdatedSince(daysBetween(amsterdamDay(new Date(at)), amsterdamDay(now)), lang) };
  }
  return { state: 'ok', text: updatedAt(formatTime(at, lang), lang) };
}
