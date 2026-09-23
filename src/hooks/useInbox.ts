import { useQuery } from '@tanstack/react-query';
import { getDb } from '@/data/db';
import { listAlerts, type AlertRow } from '@/data/repos/alerts';
import { ALERT_COPY } from '@/data/demo/alertCopy';
import { t } from '@/i18n';
import { log } from '@/lib/log';
import { useClock } from '@/lib/clock';
import { amsterdamDay, formatTime, relativeDay } from '@/lib/dates';
import { useSession, type Lang } from '@/state/session';

export interface InboxAlertModel {
  id: number;
  kind: string;
  title: string;
  body: string;
  tone: 'default' | 'warn' | 'critical';
  link: string | null;
  toast: string | null;
  read: boolean;
  time: string;
}

// Today's own alerts show a clock time (they're still "vandaag"); older ones show a relative day
// ("gisteren", "27 aug"), same rule as a transaction's dateLabel (src/lib/dates.ts relativeDay).
// Both the day buckets and the time are Europe/Amsterdam (formatTime's zone, ruling H), so the result
// doesn't depend on the host's time zone — the old host-local toDateString() bucket could print
// "23:50" for an alert that was yesterday in Amsterdam.
export function alertTime(createdAt: string, now: Date, lang: Lang): string {
  const day = amsterdamDay(new Date(createdAt));
  const today = amsterdamDay(now);
  return day === today ? formatTime(createdAt) : relativeDay(day, now, lang, today);
}

// The copy table (src/data/demo/alertCopy.ts) is demo data keyed by the fixture's dedupeKey; a real,
// non-demo alert kind won't be in it yet, so this falls back visibly (kind as title, logged) rather than
// silently rendering nothing.
function resolveCopy(alert: AlertRow, lang: Lang): { title: string; body: string } {
  const known = ALERT_COPY[alert.dedupeKey];
  if (!known) {
    log.warn('useInbox: no alert copy for dedupeKey', alert.dedupeKey);
    return { title: alert.kind, body: '' };
  }
  return { title: t(known.titleId, lang), body: known.bodyId ? t(known.bodyId, lang) : '' };
}

export function useInbox() {
  const now = useClock();
  const lang = useSession((s) => s.lang);
  const demo = useSession((s) => s.demo);
  const state = useSession((s) => s.state);
  return useQuery({
    queryKey: ['inbox', demo, state, lang],
    queryFn: async (): Promise<InboxAlertModel[]> => {
      const rows = await listAlerts(getDb());
      return rows.map((a) => {
        const { title, body } = resolveCopy(a, lang);
        return {
          id: a.id,
          kind: a.kind,
          title,
          body,
          tone: a.tone,
          link: a.link,
          toast: a.toastId ? t(a.toastId, lang) : null,
          read: a.readAt != null,
          time: alertTime(a.createdAt, now, lang),
        };
      });
    },
  });
}
