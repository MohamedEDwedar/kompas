import { Directory, File, Paths } from 'expo-file-system';
import * as Sharing from 'expo-sharing';
import { sql } from 'drizzle-orm';
import type { Db } from '@/data/db';
import { shareOutbox } from '@/data/schema';
import config from '../../../../config/sharing.json';
import { encodeBatch } from '../../batch';
import { loadKeys } from '../../household';
import type { ChangeRecord } from '../../records';
import { getHousehold, randomHex } from '../../repo';
import type { Carrier } from '../types';
import { importBytes, MIME, packFile, type ImportResult } from './receive';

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
 * Writes one `.kompas` file with every record still in the outbox and opens the share sheet on it. Null when there is nothing to send.
 * The outbox rows stay (no one confirms a file), so a lost file is re-sent whole next time; applying is idempotent.
 * ponytail: the outbox of a file-only household is never pruned; prune by member acknowledgement if it grows.
 */
export async function exportChanges(db: Db, now: Date, send: (uri: string) => Promise<void> = shareSheet): Promise<{ uri: string; mime: typeof MIME; name: string } | null> {
  const h = await getHousehold(db);
  const rows = h ? await db.select().from(shareOutbox).orderBy(sql`rowid`) : [];
  if (!h || !rows.length) return null;
  const key = (await loadKeys(db)).get(h.keyGen);
  if (!key) return null;
  const batches: Uint8Array[] = [];
  let chunk: ChangeRecord[] = [];
  let bytes = 0;
  const flush = () => {
    if (chunk.length) batches.push(encodeBatch(chunk, key, { householdId: h.id, keyGen: h.keyGen, batchId: randomHex(16) }));
    chunk = []; bytes = 0;
  };
  for (const r of rows) {
    if (chunk.length && bytes + r.record.length > config.limits.maxBatchBytes) flush();
    chunk.push(JSON.parse(r.record) as ChangeRecord);
    bytes += r.record.length;
  }
  flush();
  const name = `kompas-${now.toISOString().slice(0, 10)}-${randomHex(2)}.kompas`;
  const dir = new Directory(Paths.cache, 'share');
  if (!dir.exists) dir.create({ intermediates: true });
  const file = new File(dir, name);
  file.write(packFile(batches));
  await send(file.uri);
  return { uri: file.uri, mime: MIME, name };
}

/** Reads the file at `uri` (a copy in the cache) and applies it. */
export async function importFile(db: Db, uri: string, now: Date): Promise<ImportResult> {
  let bytes: Uint8Array;
  try { bytes = await new File(uri).bytes(); } catch { return { applied: 0, alreadySeen: 0, error: 'unreadable' }; }
  return importBytes(db, bytes, now);
}
