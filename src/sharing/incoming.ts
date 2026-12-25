import { and, eq, inArray, sql } from 'drizzle-orm';
import type { Db } from '@/data/db';
import { shareFields, shareInboxSeen, shareLinks, shareState } from '@/data/schema';
import { getSetting, setSetting } from '@/data/repos/settings';
import { log } from '@/lib/log';
import { adapterFor, type AdapterCtx, type ShareArea } from './adapters';
import { MissingParentError } from './adapters/list';
import { MissingMemberError } from './adapters/split';
import { decodeBatch } from './batch';
import { loadKeys } from './household';
import { applyMemberFields, applyMemberRemoved, MEMBER_ID, vetMemberRecords } from './members';
import { compareHlc, decodeHlc, encodeHlc, receive, type Hlc } from './hlc';
import { acceptable, applyRecords, isLive, type EntityState } from './merge';
import { clampClock } from './record';
import { switchOf, type ChangeRecord, type SharedType } from './records';
import { getHousehold, localIdOf, sharedTypes, takeLists } from './repo';
import { shareableFields } from './shareable';

const DEFERRED = 'share.deferred';
const MAX_DEFERRED = 500; // records waiting for a parent; the oldest go first
const SHARE_ID = /^[0-9a-f]{32}$/;
const META = new Set(['_created', '_deleted']);
const rank = (t: SharedType) => (t === 'member' ? -1 : t === 'list' ? 0 : t === 'listItem' ? 2 : 1); // the roster first, then lists before items
const keyOf = (r: ChangeRecord) => `${r.entity.type}:${r.entity.shareId}`;
// The clock is stored as fixed-width text (hlc.ts encodeHlc): a counter past 5 digits or a fractional or negative wall would sort wrongly for ever.
const wellFormed = (r: any): r is ChangeRecord =>
  !!r && typeof r.id === 'string' && typeof r.field === 'string' && typeof r.author === 'string' && SHARE_ID.test(r.entity?.shareId ?? '')
  && typeof r.entity.type === 'string' && Number.isSafeInteger(r.hlc?.wall) && r.hlc.wall >= 0 && Number.isInteger(r.hlc?.counter) && r.hlc.counter >= 0 && r.hlc.counter <= 99999
  && typeof r.hlc?.member === 'string' && MEMBER_ID.test(r.hlc.member) && r.hlc.member === r.author; // a record is written by its own clock's member

type Area = Set<ShareArea>;
const empty = (): EntityState => ({ fields: {}, deleted: null });

async function priorState(db: Db, ids: string[], types: Map<string, SharedType>): Promise<Map<string, EntityState>> {
  const out = new Map<string, EntityState>();
  for (let i = 0; i < ids.length; i += 500) {
    const rows = await db.select().from(shareFields).where(inArray(shareFields.shareId, ids.slice(i, i + 500)));
    for (const r of rows) {
      const key = `${types.get(r.shareId)}:${r.shareId}`;
      const e = out.get(key) ?? out.set(key, empty()).get(key)!;
      const hlc = decodeHlc(r.hlc);
      if (r.field === '_deleted') e.deleted = hlc;
      else e.fields[r.field] = { value: undefined, hlc };
    }
  }
  return out;
}

/**
 * Merges a member's records into this phone: last-writer-wins per field against the stored winning clocks, then the adapter writes
 * the row. Writes no outbox row (no echo). Records of a switched-off type are skipped (lists: only when the owner switched them off); an item whose list has not arrived is parked
 * and retried with the next call. Idempotent: the same records twice change nothing the second time.
 */
export async function applyIncoming(db: Db, records: ChangeRecord[], now: Date): Promise<{ applied: number; areas: Set<ShareArea> }> {
  const areas: Area = new Set();
  const h = await getHousehold(db);
  if (!h) return { applied: 0, areas };
  const parked = (await getSetting<ChangeRecord[] | null>(db, DEFERRED)) ?? [];
  const { accepted, dropped } = acceptable([...parked, ...records].filter(wellFormed), now.getTime());
  if (dropped) log.warn('share: records beyond the clock limit dropped', { dropped });
  const on = await sharedTypes(db);
  // A list is shared by its own switch (P-8), so it has to arrive on a phone where lists were never on; none of that phone's own lists goes out by it.
  if (!on.has('list') && accepted.some((r) => r.entity.type === 'list' && r.field === '_created') && (await takeLists(db))) on.add('list');
  const ok = await vetMemberRecords(db, h.myMemberId, accepted.filter((r) => {
    const t = r.entity.type;
    return (t === 'member' || (!!adapterFor(t) && on.has(switchOf(t)))) && (META.has(r.field) || shareableFields(t).includes(r.field));
  }));
  const idType = new Map(ok.map((r) => [r.entity.shareId, r.entity.type]));
  // A share id belongs to one type: a record naming an id that is linked under another type would take that row's link over.
  for (let i = 0, ids = [...idType.keys()]; i < ids.length; i += 500) {
    for (const l of await db.select({ s: shareLinks.shareId, t: shareLinks.entityType }).from(shareLinks).where(inArray(shareLinks.shareId, ids.slice(i, i + 500)))) {
      if (idType.get(l.s) !== l.t) idType.delete(l.s);
    }
  }
  const groups = new Map<string, ChangeRecord[]>();
  for (const r of ok) if (idType.get(r.entity.shareId) === r.entity.type) groups.set(keyOf(r), [...(groups.get(keyOf(r)) ?? []), r]);
  const prior = await priorState(db, [...idType.keys()], idType);
  const merged = applyRecords(prior, ok);
  const ctx: AdapterCtx = { author: h.myMemberId, now };

  let applied = 0;
  const seen: Hlc[] = [];
  const newest = new Map<string, Hlc>(); // author -> highest applied
  const deferred: string[] = [];

  async function process(key: string): Promise<'done' | 'deferred' | 'failed'> {
    const [type, shareId] = [groups.get(key)![0].entity.type, groups.get(key)![0].entity.shareId];
    const e = merged.get(key)!;
    const p = prior.get(key) ?? empty();
    const changed = Object.entries(e.fields).filter(([f, v]) => !p.fields[f] || compareHlc(p.fields[f].hlc, v.hlc) !== 0);
    const deletedChanged = !!e.deleted && (!p.deleted || compareHlc(p.deleted, e.deleted) !== 0);
    if (!changed.length && !deletedChanged) return 'done';
    const adapter = adapterFor(type);
    const values = Object.fromEntries(changed.filter(([f]) => !META.has(f)).map(([f, v]) => [f, v.value]));
    try {
      if (type === 'member') { // the roster always travels and has no local row of its own
        if (!isLive(e)) await applyMemberRemoved(db, shareId, new Date(Math.min(e.deleted!.wall, now.getTime()))); // dated by the removal's own clock: the same on every phone
        else if (Object.keys(values).length) await applyMemberFields(db, shareId, values, now);
      } else if (!isLive(e)) {
        const local = await localIdOf(db, type, shareId);
        if (local != null) areas.add((await adapter!.remove(db, local, { ...ctx, createdBy: e.fields._created?.hlc.member, changedBy: [e.deleted!.member] })).area);
        // The link stays as the tombstone (type + share id + clock) so this phone's snapshot carries it and a stale edit can never revive the row.
        // No local row any more: a negative id, unique per type (the primary key is type + local id).
        const lowest = (await db.select({ m: sql<number>`min(${shareLinks.localId})` }).from(shareLinks).where(eq(shareLinks.entityType, type)))[0]?.m ?? 0;
        await db.delete(shareLinks).where(and(eq(shareLinks.shareId, shareId), eq(shareLinks.entityType, type)));
        await db.insert(shareLinks).values({ entityType: type, localId: Math.min(-1, lowest - 1), shareId, deletedHlc: encodeHlc(e.deleted!) });
      } else if (Object.keys(values).length) {
        areas.add((await adapter!.apply(db, shareId, values, { ...ctx, createdBy: e.fields._created?.hlc.member, changedBy: [...new Set(changed.map(([, v]) => v.hlc.member))] })).area);
      }
    } catch (err) {
      if (err instanceof MissingMemberError) return 'deferred'; // the roster record may come with a later batch (the oldest parked go first, MAX_DEFERRED)
      if (err instanceof MissingParentError) {
        const parent = values.listShareId;
        // An edit that names no list (a tick) cannot be placed by waiting; a deleted list's items are dropped too. Only an item that says which list it is in is parked.
        if (typeof parent !== 'string') return 'done';
        const gone = (await db.select({ f: shareFields.field }).from(shareFields).where(and(eq(shareFields.shareId, parent), eq(shareFields.field, '_deleted'))).limit(1))[0];
        if (!gone) return 'deferred';
      } else {
        log.warn('share: a record could not be applied', { type, error: err instanceof Error ? err.name : 'error' }); // never the values
        return 'failed';
      }
    }
    for (const [field, v] of changed) {
      await db.insert(shareFields).values({ shareId, field, hlc: encodeHlc(v.hlc) }).onConflictDoUpdate({ target: [shareFields.shareId, shareFields.field], set: { hlc: encodeHlc(v.hlc) } });
    }
    for (const f of Object.keys(p.fields)) if (!e.fields[f]) await db.delete(shareFields).where(and(eq(shareFields.shareId, shareId), eq(shareFields.field, f)));
    if (deletedChanged) {
      await db.insert(shareFields).values({ shareId, field: '_deleted', hlc: encodeHlc(e.deleted!) }).onConflictDoUpdate({ target: [shareFields.shareId, shareFields.field], set: { hlc: encodeHlc(e.deleted!) } });
    }
    applied += changed.length + (deletedChanged ? 1 : 0);
    for (const r of groups.get(key)!) {
      seen.push(r.hlc);
      if (!newest.has(r.author) || compareHlc(newest.get(r.author)!, r.hlc) < 0) newest.set(r.author, r.hlc);
    }
    return 'done';
  }

  const order = [...groups.keys()].sort((a, b) => rank(groups.get(a)![0].entity.type) - rank(groups.get(b)![0].entity.type));
  for (const key of order) if ((await process(key)) === 'deferred') deferred.push(key);
  const still: string[] = [];
  for (const key of deferred) if ((await process(key)) === 'deferred') still.push(key); // once more: the parent may have landed in this pass

  const keep = still.flatMap((k) => groups.get(k)!).slice(-MAX_DEFERRED);
  if (keep.length || parked.length) await setSetting(db, DEFERRED, keep.length ? keep : null);

  if (seen.length) {
    const top = seen.reduce((a, b) => (compareHlc(a, b) >= 0 ? a : b));
    const mine = (await db.select({ hlc: shareState.hlc }).from(shareState).where(eq(shareState.memberId, h.myMemberId)).limit(1))[0];
    const clock = receive(clampClock(mine ? decodeHlc(mine.hlc) : { wall: 0, counter: 0, member: h.myMemberId }, now.getTime()), top, now.getTime());
    await db.insert(shareState).values({ memberId: h.myMemberId, hlc: encodeHlc(clock) }).onConflictDoUpdate({ target: shareState.memberId, set: { hlc: encodeHlc(clock) } });
    for (const [author, hlc] of newest) {
      if (author === h.myMemberId) continue;
      const row = (await db.select({ hlc: shareState.hlc }).from(shareState).where(eq(shareState.memberId, author)).limit(1))[0];
      if (!row || compareHlc(decodeHlc(row.hlc), hlc) < 0) {
        await db.insert(shareState).values({ memberId: author, hlc: encodeHlc(hlc) }).onConflictDoUpdate({ target: shareState.memberId, set: { hlc: encodeHlc(hlc) } });
      }
    }
  }
  return { applied, areas };
}

export type BatchResult = { status: 'applied'; applied: number; records: number; areas: Set<ShareArea> } | { status: 'replay' | 'rejected' | 'future-key' };

/**
 * The sync driver's entry for one downloaded batch: decodes with the household's keys (`keys`: load them once per receive, S9),
 * drops replays (batch ids already applied) and batches of an older key generation (a removed member still holds those keys), then applies. A batch of a generation this phone
 * has no key for is refused before any decrypt; one of a newer generation ('future-key') is not marked seen: the key may arrive
 * later. Decoding caps the inflated size. Logs reasons and counts only, never contents.
 */
export async function applyBatchDetailed(db: Db, bytes: Uint8Array, now: Date, keys?: ReadonlyMap<number, Uint8Array>): Promise<BatchResult> {
  const h = await getHousehold(db);
  if (!h) return { status: 'rejected' };
  const batch = decodeBatch(bytes, keys ?? (await loadKeys(db)), h.id);
  if ('error' in batch) {
    log.warn('share: batch refused', { reason: batch.error });
    const gen = bytes.length >= 25 ? new DataView(bytes.buffer, bytes.byteOffset).getUint32(21) : 0;
    return { status: batch.error === 'unknown-key' && gen > h.keyGen ? 'future-key' : 'rejected' };
  }
  if ((await db.select({ b: shareInboxSeen.batchId }).from(shareInboxSeen).where(eq(shareInboxSeen.batchId, batch.batchId)).limit(1))[0]) return { status: 'replay' };
  const markSeen = () => db.insert(shareInboxSeen).values({ batchId: batch.batchId, appliedAt: now.toISOString() }).onConflictDoNothing();
  const records = Array.isArray(batch.records) ? batch.records : [];
  if (batch.keyGen < h.keyGen) {
    // Author claims are self-declared, so an older generation is never trusted by author. A lagging member's edits survive because
    // runShareSync receives before collectKeys: it reads every file already on the carrier at its old generation, then adopts the new
    // key. Accepted window: on that one catch-up sync a laggard also accepts old-key files a removed member uploaded after the
    // removal; it closes as soon as the laggard has collected the new key.
    log.warn('share: batch of an old key generation dropped', { keyGen: batch.keyGen, current: h.keyGen, records: records.length });
    await markSeen();
    return { status: 'rejected' };
  }
  const result = await applyIncoming(db, records, now);
  await markSeen(); // after the apply: a throw above retries the batch
  return { status: 'applied', applied: result.applied, records: records.length, areas: result.areas };
}

/** Null = nothing applied (replay, refused or old key). */
export async function applyBatch(db: Db, bytes: Uint8Array, now: Date, keys?: ReadonlyMap<number, Uint8Array>): Promise<{ applied: number; areas: Set<ShareArea> } | null> {
  const r = await applyBatchDetailed(db, bytes, now, keys);
  return r.status === 'applied' ? { applied: r.applied, areas: r.areas } : null;
}
