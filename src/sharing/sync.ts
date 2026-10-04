import { eq, sql } from 'drizzle-orm';
import type { Db } from '@/data/db';
import { shareHousehold, shareLinks, shareOutbox } from '@/data/schema';
import { getSetting, setSetting } from '@/data/repos/settings';
import { log } from '@/lib/log';
import config from '../../config/sharing.json';
import { adapterFor, type ShareArea } from './adapters';
import { encodeBatch } from './batch';
import { CarrierAuthRequired, CarrierFolderGone, CarrierUnavailable, type Carrier } from './carriers/types';
import { clockName, compactIfDue } from './compact';
import { collectKeys, loadKeys } from './household';
import { applyBatchDetailed } from './incoming';
import type { ChangeRecord, SharedType } from './records';
import { clearProblem, noteProblem, readProblems } from './problems';
import { getHousehold, randomHex } from './repo';

const SINCE = 'share.listSince';
const SNAPSHOT = 'share.snapshotSeen';
const ORPHAN_SCAN = 500; // links checked per run
const { maxRecordsPerSync, maxBatchBytes, syncBudgetMs } = config.limits;

export type ShareSyncError = 'unavailable' | 'auth' | 'folder-gone';
export interface ShareSyncResult { sent: number; received: number; rejected: number; areas: Set<ShareArea>; error?: ShareSyncError }

/** A link whose row was deleted by a path that never recorded the delete would keep a dead share id; drop it. */
async function clearOrphanLinks(db: Db): Promise<void> {
  for (const l of await db.select().from(shareLinks).where(sql`${shareLinks.deletedHlc} is null`).limit(ORPHAN_SCAN)) {
    const a = adapterFor(l.entityType as SharedType);
    if (a && !(await a.read(db, l.localId))) await db.delete(shareLinks).where(eq(shareLinks.shareId, l.shareId));
  }
}

/** Packs the oldest unconfirmed records into batches (by size, over several `put`s) and deletes each outbox row once its batch is stored. */
async function send(db: Db, carrier: Carrier, h: NonNullable<Awaited<ReturnType<typeof getHousehold>>>, now: Date, out: ShareSyncResult): Promise<void> {
  const rows = await db.select().from(shareOutbox).orderBy(sql`rowid`).limit(maxRecordsPerSync);
  if (!rows.length) return;
  const key = (await loadKeys(db)).get(h.keyGen);
  if (!key) return log.warn('share: no key for the current generation, nothing sent');
  let chunk: { id: string; record: ChangeRecord }[] = [];
  let bytes = 0;
  const flush = async () => {
    if (!chunk.length) return;
    // named by the upload time, not the records' clocks: a member offline for weeks uploads old records that compaction must not age out unread
    await carrier.put(`members/${h.myMemberId}/${clockName({ wall: now.getTime(), counter: Math.floor(Math.random() * 100000), member: h.myMemberId })}`, encodeBatch(chunk.map((c) => c.record), key, { householdId: h.id, keyGen: h.keyGen, batchId: randomHex(16) }));
    for (const c of chunk) await db.delete(shareOutbox).where(eq(shareOutbox.id, c.id)); // only now: the carrier confirmed
    out.sent += chunk.length;
    chunk = []; bytes = 0;
  };
  for (const r of rows) {
    const record = JSON.parse(r.record) as ChangeRecord;
    if (chunk.length && bytes + r.record.length > maxBatchBytes) await flush(); // the plain size: the packed batch is smaller
    chunk.push({ id: r.id, record });
    bytes += r.record.length;
  }
  await flush();
}

/** Applies the snapshots not seen yet, then every other member's files newer than the last one read. */
async function receive(db: Db, carrier: Carrier, h: NonNullable<Awaited<ReturnType<typeof getHousehold>>>, now: Date, out: ShareSyncResult): Promise<boolean> {
  const t0 = Date.now();
  const since = (await getSetting<string | null>(db, SINCE)) ?? undefined;
  const mine = `members/${h.myMemberId}/`;
  const snap = (await carrier.list('snapshot-')).map((f) => f.name).sort().pop(); // the newest covers the older ones
  const snapSeen = await getSetting<string | null>(db, SNAPSHOT);
  const files = [
    ...(snap && snap !== snapSeen ? [{ name: snap, modified: '' }] : []),
    ...(await carrier.list('members/', since)).filter((f) => !f.name.startsWith(mine)).sort((a, b) => a.modified.localeCompare(b.modified)),
  ];
  let advance = since;
  let complete = true; // every listed file was read: what compaction needs
  try {
    for (const f of files) {
      if (Date.now() - t0 > syncBudgetMs) { complete = false; break; }
      const r = await applyBatchDetailed(db, await carrier.get(f.name), now);
      if (r.status === 'applied') {
        out.received += r.records;
        for (const a of r.areas) out.areas.add(a);
      } else if (r.status === 'rejected' || r.status === 'future-key') out.rejected++;
      if (r.status === 'future-key') complete = false; // read again next run, when the key may have arrived
      if (r.status !== 'future-key' && f.name === snap) await setSetting(db, SNAPSHOT, snap);
      if (complete && f.name.startsWith('members/')) advance = f.modified;
    }
  } finally {
    if (advance !== since) await setSetting(db, SINCE, advance ?? null); // a failed download keeps the progress made before it
  }
  return complete;
}

/**
 * One sync with the household's carrier: send what is waiting, read what the others sent, compact when due.
 * No household or no carrier: zeros after one select. A carrier error never throws out of here; local data and the outbox stay as they were.
 * Logs counts and reasons only, never record contents.
 */
export async function runShareSync(db: Db, carrier: Carrier | null, now: Date): Promise<ShareSyncResult> {
  const out: ShareSyncResult = { sent: 0, received: 0, rejected: 0, areas: new Set() };
  const h = await getHousehold(db);
  if (!h || !carrier || carrier.manual) return out;
  try {
    await clearOrphanLinks(db);
    await send(db, carrier, h, now, out);
    await collectKeys(db, carrier); // a rotated key must be here before the batches sealed with it
    const complete = await receive(db, carrier, (await getHousehold(db)) ?? h, now, out);
    if (complete) await compactIfDue(db, carrier, now);
    await db.update(shareHousehold).set({ lastSyncAt: now.toISOString() }).where(eq(shareHousehold.id, h.id));
    if ((await readProblems(db)).carrier) await clearProblem(db, 'carrier');
  } catch (e) {
    out.error = e instanceof CarrierFolderGone ? 'folder-gone' : e instanceof CarrierAuthRequired ? 'auth' : 'unavailable';
    // what needs the owner is kept for Settings → Sharing; being offline is not a problem (changes wait)
    if (out.error !== 'unavailable') await noteProblem(db, { carrier: { id: carrier.id, error: out.error } }).catch(() => undefined);
    if (!(e instanceof CarrierFolderGone || e instanceof CarrierAuthRequired || e instanceof CarrierUnavailable)) log.warn('share: sync failed', { error: e instanceof Error ? e.name : 'error' });
    else log.info('share: carrier error', { error: out.error });
  }
  return out;
}
