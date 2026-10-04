import type { Db } from '@/data/db';
import { log } from '@/lib/log';
import { decodeBatch } from '../../batch';
import { loadKeys } from '../../household';
import { applyBatchDetailed } from '../../incoming';
import { getHousehold } from '../../repo';

export const MIME = 'application/x-kompas';
const MAX_FILE = 32 * 1024 * 1024; // a file bigger than this is not ours

/** A `.kompas` file: batches back to back, each as `u32 length (big endian) | batch`. */
export function packFile(batches: Uint8Array[]): Uint8Array {
  const out = new Uint8Array(batches.reduce((n, b) => n + 4 + b.length, 0));
  let o = 0;
  for (const b of batches) { new DataView(out.buffer).setUint32(o, b.length); out.set(b, o + 4); o += 4 + b.length; }
  return out;
}

/** Null when the framing is broken. */
export function unpackFile(bytes: Uint8Array): Uint8Array[] | null {
  const out: Uint8Array[] = [];
  const dv = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  for (let o = 0; o < bytes.length; ) {
    if (o + 4 > bytes.length) return null;
    const n = dv.getUint32(o);
    if (n === 0 || o + 4 + n > bytes.length) return null;
    out.push(bytes.subarray(o + 4, o + 4 + n));
    o += 4 + n;
  }
  return out.length ? out : null;
}

export type ImportResult = { applied: number; alreadySeen: number; error?: 'other-household' | 'unreadable' };

/**
 * Applies a `.kompas` file's bytes. A batch already applied counts as seen (its records are counted from the decoded batch).
 * A file of another household, or one that does not decode, changes nothing. Logs counts and reasons only.
 */
export async function importBytes(db: Db, bytes: Uint8Array, now: Date): Promise<ImportResult> {
  const h = await getHousehold(db);
  const batches = bytes.length <= MAX_FILE ? unpackFile(bytes) : null;
  if (!h || !batches) return { applied: 0, alreadySeen: 0, error: 'unreadable' };
  const keys = await loadKeys(db);
  // check every batch first: a file that is wholly foreign or damaged applies nothing
  const checks = batches.map((b) => decodeBatch(b, keys, h.id));
  const errors = checks.flatMap((c) => ('error' in c ? [c.error] : []));
  if (errors.length && errors.every((e) => e === 'other-household')) return { applied: 0, alreadySeen: 0, error: 'other-household' };
  if (errors.some((e) => e === 'other-household' || e === 'format' || e === 'tampered')) return { applied: 0, alreadySeen: 0, error: 'unreadable' };
  let applied = 0, alreadySeen = 0;
  for (let i = 0; i < batches.length; i++) {
    const r = await applyBatchDetailed(db, batches[i], now);
    const c = checks[i];
    const n = 'records' in c && Array.isArray(c.records) ? c.records.length : 0;
    if (r.status === 'applied') applied += r.records;
    else if (r.status === 'replay') alreadySeen += n;
  }
  log.info('share: file imported', { batches: batches.length, applied, alreadySeen });
  return { applied, alreadySeen };
}
