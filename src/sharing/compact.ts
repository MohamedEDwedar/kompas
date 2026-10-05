import { and, eq, isNull } from 'drizzle-orm';
import type { Db } from '@/data/db';
import { shareFields, shareInboxSeen, shareLinks, shareMembers } from '@/data/schema';
import { getSetting, setSetting } from '@/data/repos/settings';
import { log } from '@/lib/log';
import config from '../../config/sharing.json';
import { adapterFor, adapters } from './adapters';
import { encodeBatch } from './batch';
import { loadKeys } from './household';
import { compareHlc, decodeHlc, type Hlc } from './hlc';
import type { Carrier } from './carriers/types';
import { switchOf, wireType, type ChangeRecord, type SharedType } from './records';
import { getHousehold, randomHex, sharedTypes } from './repo';
import { onlyShareable, shareableFields } from './shareable';

const COMPACTED = 'share.compactedAt';
const SNAPSHOT_GEN = 'share.snapshotGen'; // the key generation of the last snapshot this phone wrote
const DAY = 86_400_000;

export const SNAPSHOTS = 'share.snapshotsSeen'; // names, not "the newest": a bogus name that sorts last must not hide the real snapshots
/** `members/<id>/<wall>-<counter>.kch`, `snapshot-<wall>-<counter>.kch`: the upload time in the name is what ages a file (a carrier's own times are not comparable). */
export const clockName = (h: Hlc) => `${String(h.wall).padStart(13, '0')}-${String(h.counter).padStart(5, '0')}.kch`;
export const wallOf = (name: string): number => Number(/(\d{13})-\d{5}\.kch$/.exec(name)?.[1] ?? NaN);

/** Every winning field of every shared row (and the roster) as records: what a phone needs to start from nothing. Private rows are skipped. */
export async function snapshotRecords(db: Db, author: string, keyGen: number): Promise<ChangeRecord[]> {
  const out: ChangeRecord[] = [];
  const clocks = new Map<string, Map<string, Hlc>>();
  for (const r of await db.select().from(shareFields)) {
    const m = clocks.get(r.shareId) ?? clocks.set(r.shareId, new Map()).get(r.shareId)!;
    m.set(r.field, decodeHlc(r.hlc));
  }
  const push = (type: SharedType, shareId: string, field: string, value: unknown, hlc: Hlc) =>
    out.push({ id: `snap-${shareId}-${field}`, entity: { type, shareId }, field, value, hlc, author: hlc.member || author, keyGen });

  const on = await sharedTypes(db);
  const links = await db.select().from(shareLinks);
  for (const a of adapters()) {
    if (!on.has(switchOf(a.type))) continue;
    for (const l of links.filter((x) => x.entityType === a.type)) {
      const c = clocks.get(l.shareId);
      const row = c && (await a.read(db, l.localId));
      if (!c || !row || (await a.isPrivate(db, l.localId))) continue;
      const fields = onlyShareable(a.type, row);
      if (c.has('_created')) push(wireType(a.type), l.shareId, '_created', true, c.get('_created')!);
      for (const f of shareableFields(a.type)) if (c.has(f) && f in fields) push(wireType(a.type), l.shareId, f, fields[f], c.get(f)!);
    }
  }
  // Tombstones: a shared row that is gone must stay gone for a phone that never saw the delete.
  for (const l of links) {
    const t = clocks.get(l.shareId)?.get('_deleted');
    if (t && adapterFor(l.entityType as SharedType)) push(wireType(l.entityType as SharedType), l.shareId, '_deleted', true, t);
  }
  for (const m of await db.select().from(shareMembers)) {
    const c = clocks.get(m.id);
    const base: Hlc = { wall: Date.parse(m.joinedAt) || 0, counter: 0, member: m.id };
    for (const [f, v] of [['name', m.name], ['color', m.color], ['publicKey', m.publicKey], ['joinedAt', m.joinedAt]] as const) push('member', m.id, f, v, c?.get(f) ?? base);
    if (m.splitIncomeCents != null || c?.has('splitIncomeCents')) push('member', m.id, 'splitIncomeCents', m.splitIncomeCents, c?.get('splitIncomeCents') ?? base);
    push('member', m.id, '_created', true, c?.get('_created') ?? base);
    if (c?.get('_deleted')) push('member', m.id, '_deleted', true, c.get('_deleted')!);
  }
  return out;
}

/** A member's batch was just read: it is around (what picks the compactor). */
export async function markSeen(db: Db, memberId: string, now: Date): Promise<void> {
  const h = await getHousehold(db);
  if (h && memberId !== h.myMemberId) await db.update(shareMembers).set({ lastSeenAt: now.toISOString() }).where(and(eq(shareMembers.id, memberId), isNull(shareMembers.removedAt)));
}

/**
 * One member (the lowest member id among the active ones seen within `compactAfterDays`, itself included: the same on every phone that
 * sees the same activity; the next one when that member is removed or went silent) writes `snapshot-<hlc>.kch` once the last
 * one is `compactAfterDays` old, or at once when the household moved to a newer key generation than the last snapshot (a member
 * invited after a removal can read nothing older), then removes the batches older than that and the older snapshots. Called by runShareSync only after
 * it read every batch the carrier listed, so a removed batch is one this phone already applied; a member that was offline longer
 * catches up from the snapshot (readers always apply snapshots they have not seen). Returns whether a snapshot was written.
 */
export async function compactIfDue(db: Db, carrier: Carrier, now: Date): Promise<boolean> {
  const h = await getHousehold(db);
  if (!h) return false;
  const last = (await getSetting<string>(db, COMPACTED)) ?? h.createdAt;
  const rotated = ((await getSetting<number>(db, SNAPSHOT_GEN)) ?? 1) < h.keyGen;
  if (!rotated && now.getTime() - Date.parse(last) < config.limits.compactAfterDays * DAY) return false;
  const around = (m: { id: string; lastSeenAt: string | null; joinedAt: string }) =>
    m.id === h.myMemberId || now.getTime() - Date.parse(m.lastSeenAt ?? m.joinedAt) < config.limits.compactAfterDays * DAY;
  const members = (await db.select().from(shareMembers).where(isNull(shareMembers.removedAt))).filter(around);
  const compactor = [...members].sort((x, y) => x.id.localeCompare(y.id))[0]; // joinedAt of old S1 members differs per phone; the lowest id is the same on every phone
  if (compactor?.id !== h.myMemberId) return false;
  return writeSnapshotNow(db, carrier, now);
}

/**
 * Writes `snapshot-<hlc>.kch` under the household's current key generation right now, with no due or compactor check, then removes the
 * older snapshots and the batches older than the period. For the phone that just rotated the key (removeMember, the leave rotation, or
 * runShareSync's fallback): a member invited after a removal can read nothing sealed with an older key. False when this phone has no key
 * for the current generation.
 */
export async function writeSnapshotNow(db: Db, carrier: Carrier, now: Date): Promise<boolean> {
  const h = await getHousehold(db);
  if (!h) return false;
  const key = (await loadKeys(db)).get(h.keyGen);
  if (!key) return false;

  const records = await snapshotRecords(db, h.myMemberId, h.keyGen);
  const top = records.map((r) => r.hlc).reduce<Hlc>((a, b) => (compareHlc(a, b) >= 0 ? a : b), { wall: now.getTime(), counter: 0, member: h.myMemberId });
  const name = `snapshot-${clockName(top)}`;
  const batchId = randomHex(16);
  await carrier.put(name, encodeBatch(records, key, { householdId: h.id, keyGen: h.keyGen, batchId }));
  // This phone wrote it: it must not read it back (nothing in it is news), so it counts as received already.
  await db.insert(shareInboxSeen).values({ batchId, appliedAt: now.toISOString() }).onConflictDoNothing();
  await setSetting(db, SNAPSHOTS, [...((await getSetting<string[] | null>(db, SNAPSHOTS)) ?? []), name].slice(-20));
  await setSetting(db, COMPACTED, now.toISOString());
  await setSetting(db, SNAPSHOT_GEN, h.keyGen);
  if (carrier.remove) {
    const cutoff = now.getTime() - config.limits.compactAfterDays * DAY;
    try {
      const old = [...(await carrier.list('members/')), ...(await carrier.list('snapshot-')).filter((f) => f.name !== name)];
      for (const f of old) if (f.name.startsWith('snapshot-') || wallOf(f.name) < cutoff) await carrier.remove(f.name);
    } catch (e) {
      log.warn('share: compaction cleanup failed', { error: e instanceof Error ? e.name : 'error' }); // the snapshot is safe; the next month retries
    }
  }
  return true;
}
