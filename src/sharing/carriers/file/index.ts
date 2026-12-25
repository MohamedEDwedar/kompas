import { eq, inArray } from 'drizzle-orm';
import { getDb, type Db } from '@/data/db';
import { log } from '@/lib/log';
import { fileReader, fileSharer, fileWriter } from '@/platform/registry';
import { followPayments } from '@/data/repos/split';
import { shareHousehold, shareInboxSeen, shareMembers, shareOutbox } from '@/data/schema';
import config from '../../../../config/sharing.json';
import { backfillStep } from '../../backfill';
import { decodeBatch, encodeBatch } from '../../batch';
import { finishJoin, HouseholdFull, loadKeys, pendingJoin } from '../../household';
import { snapshotRecords } from '../../compact';
import { getHousehold, randomHex } from '../../repo';
import { settleStep } from '../../settleUp';
import { appliedBatches, noteSent } from '../../syncState';
import { withShareLock } from '../../sync';
import type { Carrier } from '../types';
import { entryFrame, fromFrame, inboxCarrier, queuedFrames, storeEntries } from './entries';
import { absorbEntries, importBytes, MIME, noteFileProblem, packFile, previewBytes, splitFrames, type ImportArea, type ImportResult } from './receive';
import { amsterdamDay } from '@/lib/dateMath';

/**
 * The share file as a carrier. Not polled (sending and receiving are the user's actions: Send changes, open-with), so sync skips
 * it; but `put` queues for the next export and `list`/`get` read what opened files brought, so pairing and key rotation run over it
 * unchanged (./entries.ts). `db` defaults to the open database.
 */
export const fileCarrier = (db?: Db): Carrier => inboxCarrier(() => db ?? getDb());

/** The default sender: the Android share sheet. */
const shareSheet = (uri: string) => fileSharer().share(uri, { mime: MIME, title: 'Kompas' });

const writeFile = (name: string, bytes: Uint8Array) => fileWriter().writeCache('share', name, bytes);

/**
 * Writes one `.kompas` file and opens the share sheet on it: a snapshot of the shared state (every live shared row's fields with
 * their clocks, every tombstone, the roster; the same snapshot compaction builds) plus everything the carrier queued (the joiner's
 * reply, the inviter's welcome, rotated keys). Its size follows the shared state, not the history. The outbox is cleared once the
 * file is written: the snapshot supersedes it and applying is idempotent (last writer wins per field); queued entries stay (a file
 * that was not sent can be sent again, and they expire). A phone with no household yet (a joiner) sends just its queue.
 * Null with nothing to send. Rows written between the read and the clear are kept (only the rows read are deleted).
 */
export async function exportChanges(db: Db, now: Date, send: (uri: string) => Promise<void> = shareSheet): Promise<{ uri: string; mime: typeof MIME; name: string } | null> {
  const h = await getHousehold(db);
  const key = h ? (await loadKeys(db)).get(h.keyGen) : null;
  const queued = await queuedFrames(db, now);
  if (!(h && key) && !queued.length) return null;
  if (h && key) {
    await withShareLock(() => followPayments(db, now));
    await backfillStep(db, now, Number.MAX_SAFE_INTEGER); // an export is user-initiated: everything switched on goes
  }
  const batches: Uint8Array[] = [], ids: string[] = [];
  let pending: string[] = [];
  if (h && key) {
    pending = (await db.select({ id: shareOutbox.id }).from(shareOutbox)).map((r) => r.id);
    const records = await snapshotRecords(db, h.myMemberId, h.keyGen);
    for (let i = 0; i < records.length; ) {
      let n = 0, bytes = 0; // by the plain size: the packed batch is smaller
      while (i + n < records.length && (n === 0 || bytes + JSON.stringify(records[i + n]).length <= config.limits.maxBatchBytes)) bytes += JSON.stringify(records[i + n++]).length;
      ids.push(randomHex(16));
      batches.push(encodeBatch(records.slice(i, i + n), key, { householdId: h.id, keyGen: h.keyGen, batchId: ids[ids.length - 1] }));
      i += n;
    }
  }
  const name = `kompas-${amsterdamDay(now)}-${randomHex(2)}.kompas`;
  const uri = writeFile(name, packFile(batches, [...(h ? [fromFrame(h.myMemberId, await appliedBatches(db))] : []), ...queued]));
  if (ids.length) await noteSent(db, { ids, at: now.toISOString() });
  for (let i = 0; i < pending.length; i += 500) await db.delete(shareOutbox).where(inArray(shareOutbox.id, pending.slice(i, i + 500)));
  await send(uri);
  if (h) await db.update(shareHousehold).set({ lastSyncAt: now.toISOString() }).where(eq(shareHousehold.id, h.id));
  return { uri, mime: MIME, name };
}

/** "Send the invite as a file": the QR's content as a file the other phone opens instead of scanning (public data only). */
export async function exportInvite(db: Db, qrPayload: string, now: Date, send: (uri: string) => Promise<void> = shareSheet): Promise<{ uri: string; mime: typeof MIME; name: string } | null> {
  const h = await getHousehold(db);
  if (!h) return null;
  const data = new TextEncoder().encode(JSON.stringify({ kind: 'pair', type: 'invite', payload: qrPayload }));
  const name = `kompas-invite-${amsterdamDay(now)}-${randomHex(2)}.kompas`;
  const uri = writeFile(name, packFile([], [entryFrame(`pair-invite-${h.id}`, data)]));
  await send(uri);
  return { uri, mime: MIME, name };
}

/** Reads the file at `uri` (a copy in the cache) and applies it; a settle-up it brought meets the payment it stands for at once. */
export async function importFile(db: Db, uri: string, now: Date): Promise<ImportResult> {
  let bytes: Uint8Array;
  try { bytes = await fileReader().readBytes(uri); } catch { return { applied: 0, alreadySeen: 0, error: 'unreadable' }; }
  const r = await importBytes(db, bytes, now);
  if (!r.error && (await getHousehold(db))) {
    await db.update(shareHousehold).set({ lastSyncAt: now.toISOString() });
    await settleStep(db, now).catch((e) => log.warn('share: settle-up match failed', { error: e instanceof Error ? e.name : 'error' })); // the changes are in: never an error for the file
  }
  return r;
}

/** What the file at `uri` would change, without applying it (the sheet's rows), and the names of the members who wrote it. */
export async function previewFile(db: Db, uri: string): Promise<{ error: 'other-household' | 'unreadable' } | { size: number; names: string[]; rows: { area: ImportArea; count: number }[] }> {
  try {
    const p = await previewBytes(db, await fileReader().readBytes(uri));
    if ('error' in p) return p;
    const h = await getHousehold(db);
    const members = await db.select({ id: shareMembers.id, name: shareMembers.name }).from(shareMembers);
    const names = p.authors.filter((a) => a !== h?.myMemberId).flatMap((a) => members.filter((m) => m.id === a).map((m) => m.name));
    return { size: p.size, names, rows: p.rows };
  } catch { return { error: 'unreadable' }; }
}

/** True when every batch is one this phone applied before (or the file has none). */
async function allApplied(db: Db, batches: Uint8Array[]): Promise<boolean> {
  if (!batches.length) return true;
  const keys = await loadKeys(db), h = await getHousehold(db);
  if (!h) return false;
  for (const b of batches) {
    const d = decodeBatch(b, keys, h.id);
    if ('error' in d) return false;
    if (!(await db.select({ b: shareInboxSeen.batchId }).from(shareInboxSeen).where(eq(shareInboxSeen.batchId, d.batchId)).limit(1))[0]) return false;
  }
  return true;
}

/** What opening a `.kompas` file means on this phone. */
export type Incoming =
  | { kind: 'invite'; payload: string }
  | { kind: 'join-request'; code: string; pendingId: string; name: string }
  | { kind: 'joined' }
  | { kind: 'full' }
  | { kind: 'already-member' }
  | { kind: 'changes'; size: number; names: string[]; rows: { area: ImportArea; count: number }[] }
  /** An answer to an invite of this household that is not open any more: it lapsed, or another took its place. */
  | { kind: 'expired' }
  | { kind: 'stored' }
  | { error: 'other-household' | 'unreadable' };

/**
 * Opens a `.kompas` file by what is in it, in this order. An invite: the other phone starts a join from it (like a scan; nothing is
 * stored). Entries go to the inbox; then, on a phone that is joining and whose owner already said the digits match, the welcome
 * in it finishes the join (the file's state then applies too); on the inviter's phone a join request of the open invite is the
 * code to compare; otherwise batches are previewed for Apply. A file of entries that changes nothing is "stored", or "expired" when it answers an invite that is
 * over from somebody who is not in the household.
 */
export async function openIncoming(db: Db, uri: string, now: Date): Promise<Incoming> {
  let bytes: Uint8Array;
  try { bytes = await fileReader().readBytes(uri); } catch { return { error: 'unreadable' }; }
  const f = splitFrames(bytes);
  if (!f) { await noteFileProblem(db); return { error: 'unreadable' }; }
  const invite = f.entries.find((e) => e.name.startsWith('pair-invite-'));
  if (invite) {
    try {
      const payload = JSON.parse(new TextDecoder().decode(invite.data))?.payload;
      if (typeof payload === 'string') return { kind: 'invite', payload };
    } catch { /* a damaged invite is no invite */ }
    return { error: 'unreadable' };
  }
  const entries = f.entries.filter((e) => e.name.startsWith('pair-join-') || e.name.startsWith('pair-key-'));
  const carrier = inboxCarrier(db);
  if (!(await getHousehold(db))) {
    await storeEntries(db, entries, now);
    if (await finishJoin(db, carrier, now)) {
      for (const e of entries) await carrier.remove!(e.name); // the welcome was used; it is not kept in the inbox
      await importBytes(db, bytes, now); // the welcome file also carries the state: now there is a household to apply it to
      return { kind: 'joined' };
    }
    if (await getHousehold(db)) return { kind: 'already-member' }; // a second open of the same welcome ran the join first
    return entries.length ? { kind: 'stored' } : { error: 'unreadable' };
  }
  const h = (await getHousehold(db))!;
  const keyGen = h.keyGen;
  await withShareLock(() => absorbEntries(db, entries, now)); // a new key changes what every writer of shared records seals with
  // A welcome (or key) for this very household and member that brings no newer key and nothing this phone has not applied: already in.
  const mine = `pair-key-${h.id}-${h.myMemberId}-`;
  if (entries.some((e) => e.name.startsWith(mine)) && (await getHousehold(db))?.keyGen === keyGen && (await allApplied(db, f.batches)) && !(await pendingJoin(db, carrier, now).catch(() => null))) return { kind: 'already-member' };
  try {
    const join = await pendingJoin(db, carrier, now);
    if (join) return { kind: 'join-request', code: join.code, pendingId: join.pendingId, name: join.name };
  } catch (e) {
    if (e instanceof HouseholdFull) return { kind: 'full' };
    throw e;
  }
  if (!f.batches.length) {
    const answer = `pair-join-${h.id}-`;
    const known = new Set((await db.select({ id: shareMembers.id }).from(shareMembers)).map((m) => m.id));
    return { kind: entries.some((e) => e.name.startsWith(answer) && !known.has(e.name.slice(answer.length))) ? 'expired' : 'stored' };
  }
  const p = await previewFile(db, uri);
  if ('error' in p) { await noteFileProblem(db); return p; }
  return { kind: 'changes', ...p };
}

export type { ImportArea } from './receive';
