import { useCallback } from 'react';
import * as DocumentPicker from 'expo-document-picker';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { count, eq, isNull, sql } from 'drizzle-orm';
import { getDb, type Db } from '@/data/db';
import { shareHousehold, shareMembers, shareOutbox, shoppingLists, wishlist } from '@/data/schema';
import { useSession } from '@/state/session';
import { useOverlay } from '@/state/overlay';
import { amsterdamDay, formatDay, formatTime } from '@/lib/dates';
import { addDays } from '@/lib/dateMath';
import { log } from '@/lib/log';
import { createHousehold, leaveHousehold, removeMember } from '@/sharing/household';
import { renameMe } from '@/sharing/members';
import { getHousehold, setSharedType, sharedTypes } from '@/sharing/repo';
import { exportChanges, householdCarrier, previewFile, registry } from '@/sharing/carriers/registry';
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
  /** Changes recorded on this phone that no file or sync has carried yet. */
  waiting: number;
  /** What the switches would share, for their sub lines. */
  counts: { list: number; wish: number };
}

// A change is one shared item with something to send (its several field records count once).
const ENTITY = sql`json_extract(${shareOutbox.record}, '$.entity.shareId')`;
const pendingChanges = async (db: Db): Promise<number> => Number((await db.select({ n: sql<number>`count(distinct ${ENTITY})` }).from(shareOutbox))[0]?.n ?? 0);

/** What Send changes would carry, by switch: lists and their items together. Members travel always and are not a row. */
export async function pendingByKind(db: Db): Promise<Partial<Record<ShareKind, number>>> {
  const type = sql<string>`json_extract(${shareOutbox.record}, '$.entity.type')`;
  const rows = await db.select({ type, n: sql<number>`count(distinct ${ENTITY})` }).from(shareOutbox).groupBy(type);
  const out: Partial<Record<ShareKind, number>> = {};
  for (const r of rows) {
    const k = r.type === 'listItem' ? 'list' : (r.type as ShareKind);
    if (SHARE_KINDS.includes(k)) out[k] = (out[k] ?? 0) + Number(r.n);
  }
  return out;
}

/** Six statements whatever the household's size (AGENTS §7: a screen query is at most 15). */
export async function loadSharing(db: Db): Promise<SharingModel> {
  const h = await getHousehold(db);
  const types = await sharedTypes(db);
  const flags = Object.fromEntries(SHARE_KINDS.map((k) => [k, types.has(k)])) as Record<ShareKind, boolean>;
  if (!h) return { household: null, members: [], types: flags, waiting: 0, counts: { list: 0, wish: 0 } };
  const rows = await db.select().from(shareMembers).where(isNull(shareMembers.removedAt)).orderBy(shareMembers.joinedAt);
  const waiting = await pendingChanges(db);
  const lists = (await db.select({ n: count() }).from(shoppingLists))[0]?.n ?? 0;
  const wishes = (await db.select({ n: count() }).from(wishlist))[0]?.n ?? 0;
  return {
    household: { id: h.id, name: h.name, carrier: h.carrier ?? registry.carriers()[0]?.id ?? 'file', lastSyncAt: h.lastSyncAt },
    members: rows.map((m) => ({ id: m.id, name: m.name, color: m.color, lastSeenAt: m.lastSeenAt, isMe: m.id === h.myMemberId })),
    types: flags,
    waiting,
    counts: { list: lists, wish: wishes },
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
  const setCarrier = useWrite(async (db, id: string) => { await db.update(shareHousehold).set({ carrier: id }).where(eq(shareHousehold.id, (await getHousehold(db))!.id)); });
  const leave = useWrite((db, _v: void, now) => leaveHousehold(db, now));
  const remove = useWrite(async (db, id: string, now) => { await removeMember(db, id, (await householdCarrier(db))!, now); });
  // Me: a name that travels as a record; another member: only how this phone shows them (they announce their own name).
  const editMember = useWrite(async (db, v: { id: string; name: string; color: string; me: boolean }, now) => {
    const name = v.name.trim();
    if (!name) return;
    if (v.me) await renameMe(db, name, now);
    else await db.update(shareMembers).set({ name: name.slice(0, 40) }).where(eq(shareMembers.id, v.id));
    await db.update(shareMembers).set({ color: v.color }).where(eq(shareMembers.id, v.id));
  });
  // The file carrier: one sealed snapshot into the system share sheet (null: no household or no key on this phone).
  const sendChanges = useWrite(async (db, _v: void, now) => (await exportChanges(db, now)) !== null);
  // One sync with the household's carrier (a no-op for the manual file carrier); Tasks 14 and 15 drive it from the screen.
  const syncNow = useWrite(async (db, _v: void, now) => runShareSync(db, await householdCarrier(db), now));

  /** Pick a `.kompas` file and show what it holds in the import sheet (Open a share file). Null when the picker was cancelled. */
  const openFile = useCallback(async (): Promise<void> => {
    const res = await DocumentPicker.getDocumentAsync({ type: '*/*', copyToCacheDirectory: true });
    if (res.canceled || !res.assets.length) return;
    const { openSheet } = useOverlay.getState();
    try {
      const a = res.assets[0];
      const p = await previewFile(getDb(), a.uri);
      if ('error' in p) openSheet('share-import-error', { name: '' });
      else openSheet('share-import', { uri: a.uri, name: p.names[0] ?? '', fileName: a.name, size: p.size, rows: p.rows });
    } catch (e) {
      log.warn('share: open failed', { error: e instanceof Error ? e.name : 'error' });
      useOverlay.getState().openSheet('share-import-error', { name: '' });
    }
  }, []);

  return { model: q.data, create, setType, setCarrier, leave, remove, editMember, sendChanges, syncNow, openFile };
}
