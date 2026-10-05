import { and, eq, sql } from 'drizzle-orm';
import type { Db } from '@/data/db';
import { shareLinks, shareOutbox, shareFields, shareState } from '@/data/schema';
import { adapterFor } from './adapters';
import { decodeHlc, encodeHlc, MAX_DRIFT_MS, tick, type Hlc } from './hlc';
import { getHousehold, linkFor, randomHex, sharedTypes } from './repo';
import { switchOf, wireType, type ChangeRecord, type SharedType } from './records';
import { assertShareable, onlyShareable } from './shareable';

const CHUNK = 100;
const chunks = <T,>(xs: T[], n = CHUNK) => Array.from({ length: Math.ceil(xs.length / n) }, (_, i) => xs.slice(i * n, i * n + n));

/** A clock that ran ahead of the real time by more than the drift limit is dropped: stamping on top of it would put every later record beyond the receivers' limit. */
export const clampClock = (h: Hlc, now: number): Hlc => (h.wall > now + MAX_DRIFT_MS ? { wall: 0, counter: 0, member: h.member } : h);

export type Change = Record<string, unknown> | 'created' | 'deleted';
type Household = NonNullable<Awaited<ReturnType<typeof getHousehold>>>;
/** `coalesce`: drop the earlier unsent records of the same share id and field first (an outbox stays one row per field, not one per edit). */
type Entry = { type: SharedType; shareId: string; writes: Array<[string, unknown]>; coalesce?: boolean };

/**
 * Writes one outbox record per field (HLC-stamped by this member) and the winning clocks for every entry, in a handful of
 * statements however many entries there are: one clock read, one outbox insert and one clock upsert per chunk, one clock write.
 * Returns the last clock of each entry.
 */
export async function emitBatch(db: Db, household: Household, entries: Entry[], now: Date): Promise<Hlc[]> {
  const me = household.myMemberId;
  const last = (await db.select({ hlc: shareState.hlc }).from(shareState).where(eq(shareState.memberId, me)).limit(1))[0];
  let hlc: Hlc = clampClock(last ? decodeHlc(last.hlc) : { wall: 0, counter: 0, member: me }, now.getTime());
  const rows: Array<typeof shareOutbox.$inferInsert> = [];
  const clocks = new Map<string, { shareId: string; field: string; hlc: string }>();
  const needles: string[] = [];
  const ends: Hlc[] = [];
  for (const e of entries) {
    for (const [field, value] of e.writes) {
      hlc = tick(hlc, now.getTime(), me);
      const record: ChangeRecord = { id: randomHex(16), entity: { type: e.type, shareId: e.shareId }, field, value, hlc, author: me, keyGen: household.keyGen };
      rows.push({ id: record.id, record: JSON.stringify(record), createdAt: now.toISOString() });
      clocks.set(`${e.shareId}:${field}`, { shareId: e.shareId, field, hlc: encodeHlc(hlc) });
      // ponytail: matches the JSON text written just above (`"shareId":..},"field":..,`), so a coalesce is a substring scan and not a JSON parse per row; an indexed column replaces it if the outbox ever holds tens of thousands of rows.
      if (e.coalesce) needles.push(`"shareId":${JSON.stringify(e.shareId)}},"field":${JSON.stringify(field)},`);
    }
    ends.push(hlc);
  }
  for (const part of chunks(needles, 50)) await db.delete(shareOutbox).where(sql.join(part.map((n) => sql`instr(${shareOutbox.record}, ${n}) > 0`), sql` or `));
  for (const part of chunks(rows)) await db.insert(shareOutbox).values(part);
  for (const part of chunks([...clocks.values()])) {
    await db.insert(shareFields).values(part).onConflictDoUpdate({ target: [shareFields.shareId, shareFields.field], set: { hlc: sql`excluded.hlc` } });
  }
  await db.insert(shareState).values({ memberId: me, hlc: encodeHlc(hlc) }).onConflictDoUpdate({ target: shareState.memberId, set: { hlc: encodeHlc(hlc) } });
  return ends;
}

/** One entity's records (the member roster and the like). */
export async function emitRecords(db: Db, household: Household, type: SharedType, shareId: string, writes: Array<[string, unknown]>, now: Date): Promise<Hlc> {
  return (await emitBatch(db, household, [{ type, shareId, writes }], now))[0];
}

/** The row's share id and whether its `_created` record was ever recorded: one statement. */
async function shareStateOf(db: Db, type: SharedType, localId: number): Promise<{ shareId: string | null; created: boolean }> {
  const r = (await db.select({ s: shareLinks.shareId, c: shareFields.hlc }).from(shareLinks)
    .leftJoin(shareFields, and(eq(shareFields.shareId, shareLinks.shareId), eq(shareFields.field, '_created')))
    .where(and(eq(shareLinks.entityType, type), eq(shareLinks.localId, localId))).limit(1))[0];
  return { shareId: r?.s ?? null, created: r?.c != null };
}

/**
 * The one place a shared type's local write becomes outbox records. Repos call it after every write (before a delete, so the
 * privacy of the row can still be read). Returns the records written; 0 without a household, with the type off, for a private
 * row, for a type with no adapter, or when nothing shareable changed. Cost with no household: one indexed select.
 * A row no phone has seen yet (no `_created` clock) is sent whole whatever the change was, after its parent (an item's list):
 * a receiver cannot build a wish or an item from one edited field. No transaction (the sync driver commits early, see seed.ts):
 * each step is idempotent, a lost tail is re-recorded by the next edit.
 */
export const recordLocalChange = (db: Db, type: SharedType, localId: number, change: Change, now: Date): Promise<number> => recordLocalChanges(db, type, [[localId, change]], now);

/**
 * `recordLocalChange` for many rows of one type (a receipt tick-off, the switch-on backfill): the household, the switches and the
 * adapter are looked up once and the records are written in batches. Rows are looked at one by one (state, read, privacy).
 */
export async function recordLocalChanges(db: Db, type: SharedType, changes: ReadonlyArray<readonly [number, Change]>, now: Date): Promise<number> {
  if (!changes.length) return 0;
  const household = await getHousehold(db);
  if (!household) return 0;
  const adapter = adapterFor(type);
  if (!adapter || !(await sharedTypes(db)).has(switchOf(type))) return 0;

  const entries: Entry[] = [];
  const tombstones: boolean[] = []; // parallel to entries
  for (const [localId, change] of changes) {
    if (typeof change === 'object') {
      assertShareable(type, change); // a forbidden field is a bug: throw before anything is written
      if (!Object.keys(onlyShareable(type, change)).length) continue; // a local-only edit sends nothing, not even the row
    }
    const deleting = change === 'deleted';
    const st = deleting ? { shareId: null, created: true } : await shareStateOf(db, type, localId);
    const whole = !deleting && (change === 'created' || !st.created);
    if (whole && adapter.parentOf) {
      const parent = await adapter.parentOf(db, localId);
      if (parent && !(await shareStateOf(db, parent.type, parent.localId)).created) await recordLocalChanges(db, parent.type, [[parent.localId, 'created']], now);
    }
    const row = await adapter.read(db, localId);
    if (row && (await adapter.isPrivate(db, localId))) continue;

    let writes: Array<[string, unknown]>;
    let shareId = st.shareId;
    if (deleting) {
      shareId = (await db.select({ s: shareLinks.shareId }).from(shareLinks).where(and(eq(shareLinks.entityType, type), eq(shareLinks.localId, localId))).limit(1))[0]?.s ?? null;
      if (!shareId) continue; // never shared
      writes = [['_deleted', true]];
    } else if (whole) {
      if (!row) continue;
      const fields = onlyShareable(type, row);
      assertShareable(type, fields);
      writes = [['_created', true], ...Object.entries(fields)];
    } else {
      writes = Object.entries(onlyShareable(type, change as Record<string, unknown>));
    }
    if (!writes.length) continue;
    entries.push({ type: wireType(type), shareId: shareId ?? (await linkFor(db, type, localId, now)), writes, coalesce: !deleting && !whole });
    tombstones.push(deleting);
  }
  if (!entries.length) return 0;
  const ends = await emitBatch(db, household, entries, now);
  for (const [i, e] of entries.entries()) if (tombstones[i]) await db.update(shareLinks).set({ deletedHlc: encodeHlc(ends[i]) }).where(eq(shareLinks.shareId, e.shareId));
  return entries.reduce((n, e) => n + e.writes.length, 0);
}
