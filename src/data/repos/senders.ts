import { and, asc, eq } from 'drizzle-orm';
import type { Db } from '../db';
import { mailSenders } from '../schema';
import { SENDERS, type SenderRaw } from '../demo/senders';

export type { SenderRaw };

const MONTHS_NL = ['jan', 'feb', 'mrt', 'apr', 'mei', 'jun', 'jul', 'aug', 'sep', 'okt', 'nov', 'dec'];
const dayLabel = (iso: string) => `${Number(iso.slice(8, 10))} ${MONTHS_NL[Number(iso.slice(5, 7)) - 1]}`;

// Plan → Te bevestigen → E-mail: the senders discovery proposed (Phase 6c; headers only). The demo keeps the
// prototype's two cards. `meta` is the Dutch source line SenderCard translates itself.
export async function listSenders(db: Db, demo: boolean): Promise<SenderRaw[]> {
  if (demo) return SENDERS;
  const rows = await db.select().from(mailSenders).where(and(eq(mailSenders.status, 'proposed'))).orderBy(asc(mailSenders.id));
  return rows.map((s) => ({
    id: s.id,
    name: s.displayName,
    avatarKey: 'overig',
    initials: s.displayName.replace(/[^A-Za-z]/g, '').slice(0, 2).toUpperCase() || '?',
    meta: [s.addressPattern, s.sampleSubject ? `'${s.sampleSubject}'` : null, s.sampleDate ? dayLabel(s.sampleDate) : null].filter(Boolean).join(' · '),
    ordersRead: s.messageCount,
  }));
}
