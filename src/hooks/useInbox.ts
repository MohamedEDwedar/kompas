import { useQuery } from '@tanstack/react-query';
import { getDb } from '@/data/db';
import { listAlerts } from '@/data/repos/alerts';
import { useClock } from '@/lib/clock';
import { formatTime, relativeDay } from '@/lib/dates';
import { toIso } from '@/lib/dateMath';
import { useSession, type Lang } from '@/state/session';

export interface InboxAlertModel {
  id: number;
  kind: string;
  title: string;
  body: string;
  tone: 'default' | 'warn' | 'critical';
  link: string | null;
  read: boolean;
  time: string;
}

// Today's own alerts show a clock time (they're still "vandaag"); older ones show a relative day
// ("gisteren", "27 aug"), same rule as a transaction's dateLabel (src/lib/dates.ts relativeDay).
function alertTime(createdAt: string, now: Date, lang: Lang): string {
  const created = new Date(createdAt);
  return created.toDateString() === now.toDateString() ? formatTime(createdAt) : relativeDay(toIso(created), now, lang);
}

export function useInbox() {
  const now = useClock();
  const lang = useSession((s) => s.lang);
  return useQuery({
    queryKey: ['inbox'],
    queryFn: async (): Promise<InboxAlertModel[]> => {
      const rows = await listAlerts(getDb());
      return rows.map((a) => ({
        id: a.id,
        kind: a.kind,
        title: a.title,
        body: a.body,
        tone: a.tone,
        link: a.link,
        read: a.readAt != null,
        time: alertTime(a.createdAt, now, lang),
      }));
    },
  });
}
