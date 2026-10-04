import { eq, and, isNull, sql } from 'drizzle-orm';
import { randomBytes } from '@noble/hashes/utils.js';
import type { Db } from '@/data/db';
import { goals, purchases, shareFields, shareHousehold, shareMembers, shareLinks, shoppingItems, shoppingLists, tasks, wishlist } from '@/data/schema';
import { getSetting, setSetting } from '@/data/repos/settings';
import { deleteSecret } from '@/integrations/secrets/secureStore';
import { log } from '@/lib/log';
import { adapters } from './adapters';
import config from '../../config/sharing.json';
import { recordLocalChanges } from './record'; // a cycle with record.ts, harmless: both only call each other at run time
import { switchOf, type SharedType } from './records';

type HouseholdRow = typeof shareHousehold.$inferSelect;
type MemberRow = typeof shareMembers.$inferSelect;
/** The most key generations a phone stores or looks for (loadKeys, clearHousehold): a bogus huge keyGen can never become a huge loop. */
export const MAX_KEY_GENS = 64;
export const randomHex = (n: number): string => Array.from(randomBytes(n), (b) => b.toString(16).padStart(2, '0')).join('');

export async function getHousehold(db: Db): Promise<HouseholdRow | null> {
  return (await db.select().from(shareHousehold).limit(1))[0] ?? null;
}

export async function createHouseholdRow(db: Db, h: { name: string; myMemberId: string; now: Date; id?: string; keyGen?: number }): Promise<HouseholdRow> {
  await db.insert(shareHousehold).values({ id: h.id ?? randomHex(16), name: h.name, myMemberId: h.myMemberId, keyGen: h.keyGen ?? 1, createdAt: h.now.toISOString() });
  return (await getHousehold(db))!;
}

export const addMember = (db: Db, m: Omit<MemberRow, 'lastSeenAt' | 'removedAt'>): Promise<unknown> =>
  db.insert(shareMembers).values(m).onConflictDoUpdate({ target: shareMembers.id, set: { name: m.name, color: m.color, publicKey: m.publicKey, removedAt: null } });

/** Removal is a mark, not a delete: the member's old records still name an author. */
export const removeMemberRow = (db: Db, id: string, now: Date): Promise<unknown> =>
  db.update(shareMembers).set({ removedAt: now.toISOString() }).where(eq(shareMembers.id, id));

const TYPES_KEY = 'share.types';
/** The per-household switches (default off). A list's items follow the list. */
export async function sharedTypes(db: Db): Promise<Set<SharedType>> {
  return new Set((await getSetting<SharedType[]>(db, TYPES_KEY)) ?? []);
}
const BACKFILL_CHUNK = 100;
/**
 * Stores the switch. Switching ON also records every non-private row that exists already (a list's items with the list) as
 * 'created', once: a row that already carries a `_created` clock is skipped, so off and on again resends nothing. Without a
 * household nothing is recorded (the household's first sync-on is the join, not this switch).
 */
export async function setSharedType(db: Db, type: SharedType, on: boolean, now: Date = new Date()): Promise<void> {
  const t = await sharedTypes(db);
  if (on) t.add(type); else t.delete(type);
  await setSetting(db, TYPES_KEY, [...t].sort());
  if (!on || !(await getHousehold(db))) return;
  for (const a of adapters()) {
    if (switchOf(a.type) !== type || !a.snapshot) continue;
    const have = new Set((await db.select({ l: shareLinks.localId }).from(shareLinks).innerJoin(shareFields, and(eq(shareFields.shareId, shareLinks.shareId), eq(shareFields.field, '_created'))).where(eq(shareLinks.entityType, a.type))).map((r) => r.l));
    let chunk: number[] = [];
    const flush = async () => { if (chunk.length) await recordLocalChanges(db, a.type, chunk.map((id) => [id, 'created'] as const), now); chunk = []; };
    for await (const id of a.snapshot(db)) {
      if (have.has(id)) continue;
      chunk.push(id);
      if (chunk.length >= BACKFILL_CHUNK) await flush();
    }
    await flush();
  }
}

/** The share id of a local row: the existing one, or a new random one (a lost insert race reads the winner's). */
export async function linkFor(db: Db, type: SharedType, localId: number, _now: Date): Promise<string> {
  const find = async () => (await db.select({ s: shareLinks.shareId }).from(shareLinks).where(and(eq(shareLinks.entityType, type), eq(shareLinks.localId, localId))).limit(1))[0]?.s;
  const have = await find();
  if (have) return have;
  await db.insert(shareLinks).values({ entityType: type, localId, shareId: randomHex(16) }).onConflictDoNothing();
  return (await find())!;
}

export async function localIdOf(db: Db, type: SharedType, shareId: string): Promise<number | null> {
  const r = (await db.select({ l: shareLinks.localId }).from(shareLinks).where(and(eq(shareLinks.entityType, type), eq(shareLinks.shareId, shareId), isNull(shareLinks.deletedHlc))).limit(1))[0];
  return r?.l ?? null;
}

const TABLES = ['share_outbox', 'share_inbox_seen', 'share_state', 'share_fields', 'share_links', 'share_members', 'share_household'];
const SHARED_TABLES = [wishlist, shoppingLists, shoppingItems, goals, purchases, tasks] as const;
// The carriers' OAuth tokens live under `share.token.<carrier id>` (carriers/oauth.ts tokenKey; importing it here would pull the browser module into every repo user).
const tokenKeys = config.carriers.filter((c) => c.id !== 'file').map((c) => `share.token.${c.id}`);

/**
 * Forgets the household: every share table, the `share.*` settings, the `share_id` of every shared row (a restored or reset phone
 * must not carry links to a household it left), and the keys and carrier tokens in the keystore. Called by Leave, reset and restore
 * (a backup never holds keys, so a restored phone re-joins by QR). `knownKeyGens` covers keys that belong to a household row other than the current one.
 */
export async function clearHousehold(db: Db, knownKeyGens = 0): Promise<void> {
  const gens = Math.min(Math.max((await getHousehold(db))?.keyGen ?? 1, knownKeyGens, 1), MAX_KEY_GENS);
  for (const t of TABLES) await db.run(sql.raw(`delete from ${t}`));
  await db.run(sql`delete from settings where key like 'share.%'`);
  for (const t of SHARED_TABLES) await db.update(t).set({ shareId: null });
  for (const k of [...Array.from({ length: gens }, (_, i) => `share.key.${i + 1}`), 'share.member.private', ...tokenKeys]) {
    try { await deleteSecret(k); } catch (e) { log.warn('share: key delete failed', String(e)); }
  }
}

type PrivateType = Exclude<SharedType, 'member'>;
const flag = (on: boolean) => ({ private: on ? 1 : 0 });
// One typed update per table (a to-do from mail has no switch): no cast over the table union.
const SET_PRIVATE: Record<PrivateType, (db: Db, id: number, on: boolean) => Promise<unknown>> = {
  list: (db, id, on) => db.update(shoppingLists).set(flag(on)).where(eq(shoppingLists.id, id)),
  listItem: (db, id, on) => db.update(shoppingItems).set(flag(on)).where(eq(shoppingItems.id, id)),
  wish: (db, id, on) => db.update(wishlist).set(flag(on)).where(eq(wishlist.id, id)),
  purchase: (db, id, on) => db.update(purchases).set(flag(on)).where(eq(purchases.id, id)),
  goal: (db, id, on) => db.update(goals).set(flag(on)).where(eq(goals.id, id)),
  task: (db, id, on) => db.update(tasks).set(flag(on)).where(and(eq(tasks.id, id), eq(tasks.source, 'manual'))),
};
/**
 * The Private switch of one row: flips the column and sends nothing (private after sharing is not retracted, spec §3). A to-do from
 * mail has no switch. Edits after this are never recorded (the adapters' isPrivate). The one repo-level write into other repos'
 * tables: the flag is the sharing feature's own column.
 */
export async function setPrivate(db: Db, type: PrivateType, localId: number, on: boolean): Promise<void> {
  await SET_PRIVATE[type](db, localId, on);
}

/** Binds a received share id to its new local row; a stale link of the same type (a tombstone of an earlier delete) gives way. The caller has checked `linkedUnderOtherType`. */
export async function bindLink(db: Db, type: SharedType, localId: number, shareId: string): Promise<void> {
  await db.delete(shareLinks).where(and(eq(shareLinks.shareId, shareId), eq(shareLinks.entityType, type)));
  await db.insert(shareLinks).values({ entityType: type, localId, shareId });
}
