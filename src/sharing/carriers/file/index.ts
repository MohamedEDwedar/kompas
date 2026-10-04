import { Directory, File, Paths } from 'expo-file-system';
import * as Sharing from 'expo-sharing';
import { eq, inArray } from 'drizzle-orm';
import type { Db } from '@/data/db';
import { shareHousehold, shareMembers, shareOutbox } from '@/data/schema';
import config from '../../../../config/sharing.json';
import { encodeBatch } from '../../batch';
import { loadKeys } from '../../household';
import { snapshotRecords } from '../../compact';
import { getHousehold, randomHex } from '../../repo';
import type { Carrier } from '../types';
import { importBytes, MIME, packFile, previewBytes, type ImportResult } from './receive';

/** Not a polling carrier: sending and receiving are the user's actions (Send changes, open-with), so sync skips it. */
export const fileCarrier: Carrier = {
  id: 'file', manual: true,
  async put() { throw new Error('the file carrier is not polled'); },
  async list() { return []; },
  async get() { throw new Error('the file carrier is not polled'); },
};

/** The default sender: the Android share sheet. */
const shareSheet = (uri: string) => Sharing.shareAsync(uri, { mimeType: MIME, dialogTitle: 'Kompas' });

/**
 * Writes one `.kompas` file holding a snapshot of the shared state (every live shared row's fields with their clocks, every tombstone,
 * the roster; the same snapshot compaction builds) and opens the share sheet on it. Its size follows the shared state, not the history.
 * The outbox is cleared once the file is written: the snapshot supersedes it and applying is idempotent (last writer wins per field).
 * Null without a household or a key. Rows written between the read and the clear are kept (only the rows read are deleted).
 */
export async function exportChanges(db: Db, now: Date, send: (uri: string) => Promise<void> = shareSheet): Promise<{ uri: string; mime: typeof MIME; name: string } | null> {
  const h = await getHousehold(db);
  const key = h ? (await loadKeys(db)).get(h.keyGen) : null;
  if (!h || !key) return null;
  const pending = (await db.select({ id: shareOutbox.id }).from(shareOutbox)).map((r) => r.id);
  const records = await snapshotRecords(db, h.myMemberId, h.keyGen);
  const batches: Uint8Array[] = [];
  for (let i = 0; i < records.length; ) {
    let n = 0, bytes = 0; // by the plain size: the packed batch is smaller
    while (i + n < records.length && (n === 0 || bytes + JSON.stringify(records[i + n]).length <= config.limits.maxBatchBytes)) bytes += JSON.stringify(records[i + n++]).length;
    batches.push(encodeBatch(records.slice(i, i + n), key, { householdId: h.id, keyGen: h.keyGen, batchId: randomHex(16) }));
    i += n;
  }
  const name = `kompas-${now.toISOString().slice(0, 10)}-${randomHex(2)}.kompas`;
  const dir = new Directory(Paths.cache, 'share');
  if (!dir.exists) dir.create({ intermediates: true });
  const file = new File(dir, name);
  file.write(packFile(batches));
  for (let i = 0; i < pending.length; i += 500) await db.delete(shareOutbox).where(inArray(shareOutbox.id, pending.slice(i, i + 500)));
  await send(file.uri);
  await db.update(shareHousehold).set({ lastSyncAt: now.toISOString() }).where(eq(shareHousehold.id, h.id)); // Settings → Sharing shows "last file …"
  return { uri: file.uri, mime: MIME, name };
}

/** Reads the file at `uri` (a copy in the cache) and applies it. */
export async function importFile(db: Db, uri: string, now: Date): Promise<ImportResult> {
  let bytes: Uint8Array;
  try { bytes = await new File(uri).bytes(); } catch { return { applied: 0, alreadySeen: 0, error: 'unreadable' }; }
  const r = await importBytes(db, bytes, now);
  if (!r.error) await db.update(shareHousehold).set({ lastSyncAt: now.toISOString() });
  return r;
}

/** What the file at `uri` would change, without applying it (the sheet's rows), and the names of the members who wrote it. */
export async function previewFile(db: Db, uri: string): Promise<{ error: 'other-household' | 'unreadable' } | { size: number; names: string[]; rows: { area: 'list' | 'wish' | 'purchase' | 'goal' | 'task'; count: number }[] }> {
  try {
    const p = await previewBytes(db, await new File(uri).bytes());
    if ('error' in p) return p;
    const h = await getHousehold(db);
    const members = await db.select({ id: shareMembers.id, name: shareMembers.name }).from(shareMembers);
    const names = p.authors.filter((a) => a !== h?.myMemberId).flatMap((a) => members.filter((m) => m.id === a).map((m) => m.name));
    return { size: p.size, names, rows: p.rows };
  } catch { return { error: 'unreadable' }; }
}
