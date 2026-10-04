import { and, eq } from 'drizzle-orm';
import type { Db } from '@/data/db';
import { shareLinks, shareOutbox, shareFields, shareState } from '@/data/schema';
import { adapterFor } from './adapters';
import { decodeHlc, encodeHlc, tick, type Hlc } from './hlc';
import { getHousehold, linkFor, randomHex, sharedTypes } from './repo';
import type { ChangeRecord, SharedType } from './records';
import { assertShareable, onlyShareable } from './shareable';

// A list's items are switched with the list.
const switchOf = (t: SharedType): SharedType => (t === 'listItem' ? 'list' : t);

/** Writes one outbox record per field (HLC-stamped by this member) and the winning clocks; returns the last clock. */
export async function emitRecords(db: Db, household: NonNullable<Awaited<ReturnType<typeof getHousehold>>>, type: SharedType, shareId: string, writes: Array<[string, unknown]>, now: Date): Promise<Hlc> {
  const me = household.myMemberId;
  const last = (await db.select({ hlc: shareState.hlc }).from(shareState).where(eq(shareState.memberId, me)).limit(1))[0];
  let hlc: Hlc = last ? decodeHlc(last.hlc) : { wall: 0, counter: 0, member: me };
  for (const [field, value] of writes) {
    hlc = tick(hlc, now.getTime(), me);
    const record: ChangeRecord = { id: randomHex(16), entity: { type, shareId }, field, value, hlc, author: me, keyGen: household.keyGen };
    await db.insert(shareOutbox).values({ id: record.id, record: JSON.stringify(record), createdAt: now.toISOString() });
    await db.insert(shareFields).values({ shareId, field, hlc: encodeHlc(hlc) }).onConflictDoUpdate({ target: [shareFields.shareId, shareFields.field], set: { hlc: encodeHlc(hlc) } });
  }
  await db.insert(shareState).values({ memberId: me, hlc: encodeHlc(hlc) }).onConflictDoUpdate({ target: shareState.memberId, set: { hlc: encodeHlc(hlc) } });
  return hlc;
}

/**
 * The one place a shared type's local write becomes outbox records. Repos call it after every write (before a delete, so the
 * privacy of the row can still be read). Returns the records written; 0 without a household, with the type off, for a private
 * row, for a type with no adapter, or when nothing shareable changed. Cost with no household: one indexed select.
 * No transaction (the sync driver commits early, see seed.ts): each step is idempotent, a lost tail is re-recorded by the next edit.
 */
export async function recordLocalChange(db: Db, type: SharedType, localId: number, change: Record<string, unknown> | 'created' | 'deleted', now: Date): Promise<number> {
  const household = await getHousehold(db);
  if (!household) return 0;
  const adapter = adapterFor(type);
  if (!adapter || !(await sharedTypes(db)).has(switchOf(type))) return 0;
  if (typeof change === 'object') assertShareable(type, change); // a forbidden field is a bug: throw before anything is written
  const row = await adapter.read(db, localId);
  if (row && (await adapter.isPrivate(db, localId))) return 0;

  const writes: Array<[string, unknown]> = [];
  if (change === 'deleted') {
    if (!(await db.select({ s: shareLinks.shareId }).from(shareLinks).where(and(eq(shareLinks.entityType, type), eq(shareLinks.localId, localId))).limit(1))[0]) return 0; // never shared
    writes.push(['_deleted', true]);
  } else if (change === 'created') {
    if (!row) return 0;
    const fields = onlyShareable(type, row);
    assertShareable(type, fields);
    writes.push(['_created', true], ...Object.entries(fields));
  } else {
    writes.push(...Object.entries(onlyShareable(type, change)));
  }
  if (!writes.length) return 0;

  const shareId = await linkFor(db, type, localId, now);
  const hlc = await emitRecords(db, household, type, shareId, writes, now);
  if (change === 'deleted') await db.update(shareLinks).set({ deletedHlc: encodeHlc(hlc) }).where(eq(shareLinks.shareId, shareId));
  return writes.length;
}
