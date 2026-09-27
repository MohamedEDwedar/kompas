import { useQuery } from '@tanstack/react-query';
import { getDb } from '@/data/db';
import { listAlerts, type AlertRow } from '@/data/repos/alerts';
import { ALERT_COPY, type AlertCopyEntry } from '@/data/demo/alertCopy';
import { t } from '@/i18n';
import { leakAlertBody, leakAlertTitle } from '@/i18n/compose';
import { formatCents } from '@/lib/money';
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

// The copy table (src/data/demo/alertCopy.ts) is demo data keyed by the fixture's dedupeKey, so it is
// read only in demo: a real alert whose key happens to match (commitment_detected:11) must not get the
// fixture's Disney+ sentence or link. Without copy it falls back visibly (kind as title, logged).
function resolveCopy(known: AlertCopyEntry | undefined, alert: AlertRow, lang: Lang): { title: string; body: string } {
  if (!known) {
    log.warn('useInbox: no alert copy for dedupeKey', alert.dedupeKey);
    return { title: alert.kind, body: '' };
  }
  return { title: t(known.titleId, lang), body: known.bodyId ? t(known.bodyId, lang) : '' };
}

// Copy for alerts the app raises on real data, from their payload (the demo keeps its own table above). Kinds
// without copy yet fall back to the kind (Phase 6a writes the rest).
export function realAlertCopy(a: AlertRow, lang: Lang): { title: string; body: string; link: string | null } | undefined {
  if (a.kind === 'leak_summary') {
    const p = JSON.parse(a.payloadJson) as { name: string; totalCents: number; count: number; medianCents: number };
    return { title: leakAlertTitle(p.name, formatCents(p.totalCents, { whole: true }), lang), body: leakAlertBody(p.count, formatCents(p.medianCents, { whole: true }), lang), link: '/insights/leaks' };
  }
  return undefined;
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
        const copy = demo ? ALERT_COPY[a.dedupeKey] : undefined;
        const real = demo ? undefined : realAlertCopy(a, lang);
        const { title, body } = real ?? resolveCopy(copy, a, lang);
        return {
          id: a.id,
          kind: a.kind,
          title,
          body,
          tone: a.tone,
          link: real?.link ?? copy?.link ?? null,
          toast: copy?.toastId ? t(copy.toastId, lang) : null,
          read: a.readAt != null,
          time: alertTime(a.createdAt, now, lang),
        };
      });
    },
  });
}
