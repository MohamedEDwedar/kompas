import { CATEGORY_KEY } from '@/lib/categoryKeys';
import { and, asc, eq } from 'drizzle-orm';
import type { Db } from '../db';
import { mailSenders } from '../schema';
import { SENDERS, type SenderRaw } from '../demo/senders';
import { rawDayMonth } from '@/lib/dates';

export type { SenderRaw };

const dayLabel = (iso: string) => rawDayMonth(iso);

// Plan → Te bevestigen → E-mail: the senders discovery proposed (Phase 6c; headers only). The demo keeps the
// prototype's two cards. `meta` is the Dutch source line SenderCard translates itself.
export async function listSenders(db: Db, demo: boolean): Promise<SenderRaw[]> {
  if (demo) return SENDERS;
  const rows = await db.select().from(mailSenders).where(and(eq(mailSenders.status, 'proposed'))).orderBy(asc(mailSenders.id));
  return rows.map((s) => ({
    id: s.id,
    name: s.displayName,
    avatarKey: CATEGORY_KEY.other,
    initials: s.displayName.replace(/[^A-Za-z]/g, '').slice(0, 2).toUpperCase() || '?',
    meta: [s.addressPattern, s.sampleSubject ? `'${s.sampleSubject}'` : null, s.sampleDate ? dayLabel(s.sampleDate) : null].filter(Boolean).join(' · '),
    ordersRead: s.messageCount,
  }));
}
