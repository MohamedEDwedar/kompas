import { and, desc, eq, gte, inArray, isNull, lt, or, sql } from 'drizzle-orm';
import type { Db } from '@/data/db';
import { getSetting, setSetting } from '@/data/repos/settings';
import { settings, shareInboxSeen, shareMembers } from '@/data/schema';
import { PROBLEM_KEYS, problemsIn, type Problems } from './problems';
import { getHousehold } from './repo';

// What this phone knows of the others for the SyncLine (./syncStatus.ts): what went out last, and which of that each member's own file says that it has. The share
// file is carried by hand, so nothing else proves that it arrived. The ids are the random ones that stand in the clear at the head of every batch.
// Settings under `share.`, so leaving the household forgets them.
const SENT = 'share.sent';
const PEER = 'share.peer.';
/** What one file says that it has, at most: more batches than that are in no file (carriers/file/receive.ts MAX_FILE, config maxBatchBytes). */
export const GOT_LIMIT = 128;

/** The last file made here with its batch ids, or the last upload to a folder (no ids: nothing there confirms them). */
export interface Sent { ids: string[]; at: string }
/** Of a member's own files: the batches among those of `Sent` that their phone has applied (null: a version that does not say), and when something new was last heard from it. */
export interface PeerFile { got: string[] | null; at: string }

export const noteSent = (db: Db, sent: Sent): Promise<unknown> => setSetting(db, SENT, sent);

/** The batches that were applied on this phone, the newest first: what a file of mine tells the others. */
export const appliedBatches = async (db: Db): Promise<string[]> =>
  (await db.select({ id: shareInboxSeen.batchId }).from(shareInboxSeen).orderBy(desc(shareInboxSeen.appliedAt), desc(sql`rowid`)).limit(GOT_LIMIT)).map((r) => r.id.replace(/-/g, '')); // a batch is read with its id written as a UUID (batch.ts idText)

/** A file of this member was opened. `fresh`: something in it was not here yet. An old file that comes late takes nothing back, and the same file again is no news. */
export async function notePeer(db: Db, memberId: string, got: string[] | null, fresh: boolean, now: Date): Promise<void> {
  const h = await getHousehold(db);
  if (!h || memberId === h.myMemberId) return;
  if (!(await db.select({ id: shareMembers.id }).from(shareMembers).where(and(eq(shareMembers.id, memberId), isNull(shareMembers.removedAt))))[0]) return;
  const was = await getSetting<PeerFile | null>(db, PEER + memberId);
  const mine = new Set((await getSetting<Sent | null>(db, SENT))?.ids);
  const has = [...mine].filter((id) => got?.includes(id) || was?.got?.includes(id));
  if (was && !fresh && has.length <= (was.got ?? []).filter((id) => mine.has(id)).length) return;
  await setSetting(db, PEER + memberId, { got: got || was?.got ? has : null, at: now.toISOString() });
}

/** The problems, what went out and what each member has, in one statement: the pages that show them have a budget. */
export async function readStatus(db: Db): Promise<{ problems: Problems; sent: Sent | null; peers: Map<string, PeerFile> }> {
  const rows = await db.select({ key: settings.key, value: settings.value }).from(settings)
    .where(or(inArray(settings.key, [...PROBLEM_KEYS, SENT]), and(gte(settings.key, PEER), lt(settings.key, 'share.peer/'))));
  const read = <T>(key: string): T | null => { try { return JSON.parse(rows.find((r) => r.key === key)?.value ?? 'null') as T; } catch { return null; } };
  const peers = rows.filter((r) => r.key.startsWith(PEER)).flatMap((r) => { const p = read<PeerFile>(r.key); return p ? [[r.key.slice(PEER.length), p] as const] : []; });
  return { problems: problemsIn(rows), sent: read<Sent>(SENT), peers: new Map(peers) };
}
