import { eq, sql } from 'drizzle-orm';
import type { Db } from '@/data/db';
import { goals, purchases, receipts, shareHousehold, shareOutbox, shareSettlements, shareSplits, shoppingItems, shoppingLists, tasks, wishlist } from '@/data/schema';
import { getSetting, setSetting } from '@/data/repos/settings';
import { followPayments } from '@/data/repos/split';
import { log } from '@/lib/log';
import config from '../../config/sharing.json';
import { type ShareArea } from './adapters';
import { backfillStep } from './backfill';
import { encodeBatch } from './batch';
import { CarrierAuthRequired, CarrierFolderGone, CarrierUnavailable, type Carrier } from './carriers/types';
import { clockName, compactIfDue, markSeen, SNAPSHOTS, writeSnapshotNow } from './compact';
import { collectKeys, loadKeys } from './household';
import { applyBatchDetailed } from './incoming';
import type { ChangeRecord } from './records';
import { clearProblem, noteProblem, readProblems } from './problems';
import { getHousehold, randomHex } from './repo';
import { noteSent } from './syncState';

const SINCE = 'share.listSince';
const SYNCED_GEN = 'share.syncedGen'; // the key generation at the end of the last sync: a rise nobody sent me is a rotation I made
const FUTURE = 'share.futureKey'; // file name -> { first, tries }: files sealed with a key that has not arrived
const MAX_SEEN_SNAPSHOTS = 20;
const FUTURE_TRIES = 5;
const FUTURE_MS = 7 * 86_400_000;
const SINCE_SLACK_MS = 5 * 60_000; // carriers stamp files to the second and show late uploads late: list from a bit before the cursor
const { maxRecordsPerSync, maxBatchBytes, syncBudgetMs } = config.limits;

type Household = NonNullable<Awaited<ReturnType<typeof getHousehold>>>;
export type ShareSyncError = 'unavailable' | 'auth' | 'folder-gone';
export interface ShareSyncResult { sent: number; received: number; rejected: number; areas: Set<ShareArea>; error?: ShareSyncError }

const LINKED_TABLES = { list: shoppingLists, listItem: shoppingItems, wish: wishlist, purchase: purchases, receipt: receipts, goal: goals, task: tasks, split: shareSplits, settle: shareSettlements } as const;

/** A link whose row was deleted by a path that never recorded the delete would keep a dead share id; drop it. One statement per type. */
async function clearOrphanLinks(db: Db): Promise<void> {
  for (const [type, t] of Object.entries(LINKED_TABLES)) {
    await db.run(sql`delete from share_links where deleted_hlc is null and entity_type = ${type} and local_id not in (select ${t.id} from ${t})`);
  }
}

/** Packs the oldest unconfirmed records into batches (by size, over several `put`s) and deletes each outbox row once its batch is stored. */
async function send(db: Db, carrier: Carrier, h: Household, now: Date, out: ShareSyncResult): Promise<void> {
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
    await noteSent(db, { ids: [], at: now.toISOString() });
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

type FutureState = Record<string, { first: string; tries: number }>;

/** `since` minus the slack; a cursor that is not a time (a test carrier's counter) is used as it is. */
const rewind = (since?: string): string | undefined => {
  const t = since && /^\d{4}-\d{2}-\d{2}T/.test(since) ? Date.parse(since) : NaN;
  return Number.isNaN(t) ? since : new Date(t - SINCE_SLACK_MS).toISOString();
};

/**
 * Applies the newest snapshot that decodes (when none of the listed ones was applied before), then every other member's files newer than
 * the last one read. Returns whether
 * every listed file was dealt with, which compaction needs.
 * ponytail: files of the last 5 minutes are read again every run (replays are cheap); a per-file "read" list would avoid it.
 */
async function receive(db: Db, carrier: Carrier, h: Household, now: Date, out: ShareSyncResult, keys: ReadonlyMap<number, Uint8Array>): Promise<boolean> {
  const t0 = Date.now();
  const since = (await getSetting<string | null>(db, SINCE)) ?? undefined;
  const mine = `members/${h.myMemberId}/`;
  let seenSnaps = (await getSetting<string[] | null>(db, SNAPSHOTS)) ?? [];
  const snaps = (await carrier.list('snapshot-')).map((f) => f.name).sort().reverse().filter((n) => !seenSnaps.includes(n));
  const files = (await carrier.list('members/', rewind(since)))
    .filter((f) => !f.name.startsWith(mine))
    .sort((a, b) => a.modified.localeCompare(b.modified));
  const future = (await getSetting<FutureState | null>(db, FUTURE)) ?? {};
  const names = new Set([...snaps, ...files.map((f) => f.name)]);
  for (const n of Object.keys(future)) if (!names.has(n)) delete future[n];

  /** A file whose key has not arrived is read again next run, up to 5 tries or 7 days; then it counts as refused. */
  const waits = (name: string): boolean => {
    const f = (future[name] ??= { first: now.toISOString(), tries: 0 });
    f.tries++;
    return f.tries < FUTURE_TRIES && now.getTime() - Date.parse(f.first) < FUTURE_MS;
  };
  const read = async (name: string) => applyBatchDetailed(db, await carrier.get(name), now, keys);

  let advance = since;
  let complete = true; // every listed file was read: what compaction needs
  try {
    for (const name of snaps) { // newest first: the first that decodes covers the older ones
      if (Date.now() - t0 > syncBudgetMs) { complete = false; break; }
      const r = await read(name);
      if (r.status === 'applied') { out.received += r.applied; for (const a of r.areas) out.areas.add(a); }
      else if (r.status === 'rejected' || r.status === 'future-key') out.rejected++;
      if (r.status === 'future-key' && waits(name)) { complete = false; continue; } // its key may still come
      const decoded = r.status === 'applied' || r.status === 'replay';
      seenSnaps = [...seenSnaps, ...(decoded ? snaps.filter((n) => n <= name) : [name])].slice(-MAX_SEEN_SNAPSHOTS);
      await setSetting(db, SNAPSHOTS, seenSnaps);
      if (decoded) break;
    }
    for (const f of files) {
      if (Date.now() - t0 > syncBudgetMs) { complete = false; break; }
      const r = await read(f.name);
      if (r.status === 'applied') {
        out.received += r.applied;
        for (const a of r.areas) out.areas.add(a);
        await markSeen(db, f.name.split('/')[1] ?? '', now);
      } else if (r.status === 'rejected' || r.status === 'future-key') out.rejected++;
      if (r.status === 'future-key' && waits(f.name)) complete = false; // read again next run, when the key may have arrived
      if (complete && (!advance || f.modified > advance)) advance = f.modified;
    }
  } finally {
    if (advance !== since) await setSetting(db, SINCE, advance ?? null); // a failed download keeps the progress made before it
    await setSetting(db, FUTURE, Object.keys(future).length ? future : null);
  }
  return complete;
}

/**
 * One sync with the household's carrier: read what the others sent, collect keys, send what is waiting, compact when due.
 * No household or no carrier: zeros after one select. A carrier error never throws out of here; local data and the outbox stay as they were.
 * Logs counts and reasons only, never record contents.
 */
export const runShareSync = (db: Db, carrier: Carrier | null, now: Date): Promise<ShareSyncResult> => withShareLock(() => syncOnce(db, carrier, now));

let lockTail: Promise<unknown> = Promise.resolve();
/** The one lock over everything that applies or sends shared records: a carrier sync and a nearby (Wi-Fi) exchange never interleave. */
export function withShareLock<T>(fn: () => Promise<T>): Promise<T> {
  const run = lockTail.then(fn, fn);
  lockTail = run.catch(() => undefined);
  return run;
}

async function syncOnce(db: Db, carrier: Carrier | null, now: Date): Promise<ShareSyncResult> {
  const out: ShareSyncResult = { sent: 0, received: 0, rejected: 0, areas: new Set() };
  const h = await getHousehold(db);
  if (!h || !carrier || carrier.manual) return out;
  try {
    await clearOrphanLinks(db);
    // Receive first, so a member that was offline during a rotation reads what the others wrote under the old key before it moves to the new
    // one; then collect keys; then send, sealed with the generation the household is on by now.
    let complete = await receive(db, carrier, h, now, out, await loadKeys(db));
    const collected = await collectKeys(db, carrier);
    if (collected !== null && !complete) complete = await receive(db, carrier, h, now, out, await loadKeys(db)); // files that waited for the new key
    const now2 = (await getHousehold(db)) ?? h;
    await followPayments(db, now);
    await backfillStep(db, now, Math.ceil(config.limits.maxRecordsPerSync / 10));
    await send(db, carrier, now2, now, out);
    // This phone rotated the key (the generation rose without a key message for it): the snapshot under the new key goes up now, so a member invited next is not left with an empty household.
    // ponytail: a rotator that never synced before rotating has no baseline; removeMember/leaveRotation call writeSnapshotNow themselves.
    const prev = await getSetting<number | null>(db, SYNCED_GEN);
    if (prev != null && now2.keyGen > prev && collected === null) await writeSnapshotNow(db, carrier, now);
    if (prev !== now2.keyGen) await setSetting(db, SYNCED_GEN, now2.keyGen);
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
