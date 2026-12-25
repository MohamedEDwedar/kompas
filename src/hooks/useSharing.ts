import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { isNull, sql } from 'drizzle-orm';
import { getDb, type Db } from '@/data/db';
import { shareMembers, shareOutbox } from '@/data/schema';
import { useSession } from '@/state/session';
import { amsterdamDay, formatDay, formatTime } from '@/lib/dates';
import { addDays } from '@/lib/dateMath';
import { createHousehold, leaveHousehold, leaveRotation, removeMember } from '@/sharing/household';
import { editMember as writeMember, setCarrier as writeCarrier, shareCounts } from '@/sharing/settings';
import { backfillWaiting } from '@/sharing/backfill';
import { switchOf } from '@/sharing/records';
import type { SharedType } from '@/sharing/records';
import { getHousehold, setSharedType, sharedTypes } from '@/sharing/repo';
import { exportChanges, householdCarrier, registry } from '@/sharing/carriers/registry';
import type { Problems } from '@/sharing/problems';
import { readStatus } from '@/sharing/syncState';
import type { SyncState } from '@/sharing/syncStatus';
import { runShareSync } from '@/sharing/sync';
import { invalidate, qk } from './queryKeys';

// The five switches of Settings → Sharing; a list's items follow the list (src/sharing/repo.ts sharedTypes).
export type ShareKind = 'list' | 'wish' | 'purchase' | 'goal' | 'task';
export const SHARE_KINDS: ShareKind[] = ['list', 'wish', 'purchase', 'goal', 'task'];

export interface SharingMember { id: string; name: string; color: string; lastSeenAt: string | null; isMe: boolean }
export interface SharingModel {
  household: { id: string; name: string; carrier: string; lastSyncAt: string | null } | null;
  members: SharingMember[];
  types: Record<ShareKind, boolean>;
  /** What the switches would share, for their sub lines; `one`: the lists that are shared one at a time (sharing/settings.ts shareCounts). */
  counts: { list: number; wish: number; one: number | null };
  /** What needs the owner: a file that would not open, a carrier that needs signing in or lost its folder. */
  problems: Problems;
  /** What is known of the other phones (sharing/syncStatus.ts syncLine); null without a household. */
  sync: Omit<SyncState, 'now'> | null;
}

// A change is one shared item with something to send (its several field records count once).
const ENTITY = sql`json_extract(${shareOutbox.record}, '$.entity.shareId')`;
const pendingChanges = async (db: Db): Promise<number> => Number((await db.select({ n: sql<number>`count(distinct ${ENTITY})` }).from(shareOutbox))[0]?.n ?? 0);

/** What Send changes names: the five switches, and the shared costs and settle-ups, which have no switch (sharing/repo.ts ALWAYS_ON). */
export type SendKind = ShareKind | 'split' | 'settle';
const SEND_KINDS: readonly SendKind[] = [...SHARE_KINDS, 'split', 'settle'];

/** What Send changes would carry, by kind: lists and their items together. Members travel always and are not a row. */
export async function pendingByKind(db: Db): Promise<Partial<Record<SendKind, number>>> {
  const type = sql<string>`json_extract(${shareOutbox.record}, '$.entity.type')`;
  const rows = await db.select({ type, n: sql<number>`count(distinct ${ENTITY})` }).from(shareOutbox).groupBy(type);
  const out: Partial<Record<SendKind, number>> = {};
  for (const r of rows) {
    const k = switchOf(r.type as SharedType) as SendKind;
    if (SEND_KINDS.includes(k)) out[k] = (out[k] ?? 0) + Number(r.n);
  }
  // A switch that was just turned on recorded nothing yet, but the file carries all of it.
  for (const [type, n] of await backfillWaiting(db, await sharedTypes(db))) out[type as SendKind] = (out[type as SendKind] ?? 0) + n;
  return out;
}

/** Seven statements whatever the household's size, and at most eight more while switches that were just turned on have rows to send (AGENTS §7: a screen query is at most 15). */
export async function loadSharing(db: Db): Promise<SharingModel> {
  const h = await getHousehold(db);
  const types = await sharedTypes(db);
  const flags = Object.fromEntries(SHARE_KINDS.map((k) => [k, types.has(k)])) as Record<ShareKind, boolean>;
  if (!h) return { household: null, members: [], types: flags, counts: { list: 0, wish: 0, one: null }, problems: { file: false, carrier: null }, sync: null };
  const rows = await db.select().from(shareMembers).where(isNull(shareMembers.removedAt)).orderBy(shareMembers.joinedAt);
  // Changes that no file or sync has carried yet: the recorded ones, and what a switch just turned on still has to send.
  const waiting = (await pendingChanges(db)) + [...(await backfillWaiting(db, types)).values()].reduce((a, n) => a + n, 0);
  const carrier = h.carrier ?? registry.defaultCarrier()?.id ?? 'file';
  const { problems, sent, peers } = await readStatus(db);
  return {
    household: { id: h.id, name: h.name, carrier, lastSyncAt: h.lastSyncAt },
    members: rows.map((m) => ({ id: m.id, name: m.name, color: m.color, lastSeenAt: m.lastSeenAt, isMe: m.id === h.myMemberId })),
    types: flags,
    counts: await shareCounts(db),
    problems,
    sync: {
      manual: (registry.carrierById(carrier) ?? registry.defaultCarrier())?.manual === true, problem: problems.carrier?.error ?? (problems.file ? 'file' : null), waiting, sent, lastSyncAt: h.lastSyncAt,
      peers: rows.filter((m) => m.id !== h.myMemberId).map((m) => ({ name: m.name, got: peers.get(m.id)?.got ?? null, openedAt: peers.get(m.id)?.at ?? null, wroteAt: m.lastSeenAt })),
    },
  };
}

/** English fragment for `last seen …` ("just now", "2 min ago", "3 h ago", "12 Sep"), null when never seen. */
export function seenWhen(iso: string | null, now: Date): string | null {
  if (!iso) return null;
  const min = Math.floor((now.getTime() - Date.parse(iso)) / 60_000);
  if (min < 1) return 'just now';
  if (min < 60) return `${min} min ago`;
  if (min < 24 * 60) return `${Math.floor(min / 60)} h ago`;
  return formatDay(amsterdamDay(new Date(iso)), 'en');
}

/** The English day label and time of `last file …`, null day when no file has travelled yet. */
export function fileWhen(iso: string | null, now: Date): { day: string | null; time: string } {
  if (!iso) return { day: null, time: '' };
  const day = amsterdamDay(new Date(iso));
  const today = amsterdamDay(now);
  return { day: day === today ? 'today' : day === addDays(today, -1) ? 'yesterday' : formatDay(day, 'en'), time: formatTime(iso, 'en') };
}

// One write of the household: runs against the open database and refreshes what reads it (WRITE_AREAS.sharingEdit).
function useWrite<V, R>(fn: (db: Db, v: V, now: Date) => Promise<R>) {
  const client = useQueryClient();
  return useMutation({ mutationFn: (v: V) => fn(getDb(), v, new Date()), onSuccess: () => invalidate(client, 'sharingEdit') });
}

export function useSharing() {
  const demo = useSession((s) => s.demo);
  const q = useQuery({ queryKey: [qk.sharing, demo], queryFn: () => loadSharing(getDb()) });

  const create = useWrite(async (db, v: { name: string; myName: string }, now) => { await createHousehold(db, v.name, v.myName, now); });
  const setType = useWrite((db, v: { type: ShareKind; on: boolean }) => setSharedType(db, v.type, v.on));
  const setCarrier = useWrite(writeCarrier);
  // Leaving tells the others first (a new key sealed to each of them). Over the share file that needs a file sent before the
  // wipe, which deletes the queue: 'send' means the Send sheet takes over and `finishLeave` wipes after the export.
  const leave = useWrite(async (db, _v: void, now): Promise<'left' | 'send'> => {
    const carrier = await householdCarrier(db);
    if (carrier?.manual && (await leaveRotation(db, carrier, now))) return 'send';
    await leaveHousehold(db, now, carrier?.manual ? undefined : (carrier ?? undefined));
    return 'left';
  });
  const finishLeave = useWrite((db, _v: void, now) => leaveHousehold(db, now));
  const remove = useWrite(async (db, id: string, now) => { await removeMember(db, id, (await householdCarrier(db))!, now); });
  // Me: a name and colour that travel as records; another member: only how this phone shows them (src/sharing/settings.ts).
  const editMember = useWrite(writeMember);
  // The file carrier: one sealed snapshot into the system share sheet (null: no household or no key on this phone).
  const sendChanges = useWrite(async (db, _v: void, now) => (await exportChanges(db, now)) !== null);
  // One sync with the household's carrier (a no-op for the manual file carrier); Tasks 14 and 15 drive it from the screen.
  const syncNow = useWrite(async (db, _v: void, now) => runShareSync(db, await householdCarrier(db), now));

  return { model: q.data, create, setType, setCarrier, leave, finishLeave, remove, editMember, sendChanges, syncNow };
}
