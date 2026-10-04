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

type Decoded = ReturnType<typeof decodeBatch>;
type Inspected = { error: 'other-household' | 'unreadable' } | { batches: Uint8Array[]; checks: Decoded[] };

/** Decodes every batch without applying: a file that is wholly foreign or damaged is an error, so it applies nothing. */
async function inspect(db: Db, bytes: Uint8Array): Promise<Inspected> {
  const h = await getHousehold(db);
  const batches = bytes.length <= MAX_FILE ? unpackFile(bytes) : null;
  if (!h || !batches) return { error: 'unreadable' };
  const keys = await loadKeys(db);
  const checks = batches.map((b) => decodeBatch(b, keys, h.id));
  const errors = checks.flatMap((c) => ('error' in c ? [c.error] : []));
  if (errors.length && errors.every((e) => e === 'other-household')) return { error: 'other-household' };
  if (errors.some((e) => e === 'other-household' || e === 'format' || e === 'tampered')) return { error: 'unreadable' };
  return { batches, checks };
}

/** What a file would change, by area (a list's items count with the list): for the sheet before Apply. The roster is not an area. */
export async function previewBytes(db: Db, bytes: Uint8Array): Promise<{ error: 'other-household' | 'unreadable' } | { size: number; authors: string[]; rows: { area: 'list' | 'wish' | 'purchase' | 'goal' | 'task'; count: number }[] }> {
  const r = await inspect(db, bytes);
  if ('error' in r) return r;
  const seen = new Map<string, Set<string>>();
  const authors = new Set<string>();
  for (const c of r.checks) {
    if (!('records' in c) || !Array.isArray(c.records)) continue;
    for (const rec of c.records) {
      const t = rec?.entity?.type === 'listItem' ? 'list' : rec?.entity?.type;
      if (typeof rec?.author === 'string') authors.add(rec.author);
      if (!t || t === 'member') continue;
      (seen.get(t) ?? seen.set(t, new Set()).get(t)!).add(rec.entity.shareId);
    }
  }
  return { size: bytes.length, authors: [...authors], rows: [...seen].map(([area, ids]) => ({ area: area as 'list', count: ids.size })) };
}

/**
 * Applies a `.kompas` file's bytes. A batch already applied counts as seen (its records are counted from the decoded batch).
 * A file of another household, or one that does not decode, changes nothing. Logs counts and reasons only.
 */
export async function importBytes(db: Db, bytes: Uint8Array, now: Date): Promise<ImportResult> {
  const r = await inspect(db, bytes);
  if ('error' in r) return { applied: 0, alreadySeen: 0, error: r.error };
  const { batches, checks } = r;
  let applied = 0, alreadySeen = 0;
  for (let i = 0; i < batches.length; i++) {
    const res = await applyBatchDetailed(db, batches[i], now);
    const c = checks[i];
    const n = 'records' in c && Array.isArray(c.records) ? c.records.length : 0;
    if (res.status === 'applied') applied += res.records;
    else if (res.status === 'replay') alreadySeen += n;
  }
  log.info('share: file imported', { batches: batches.length, applied, alreadySeen });
  return { applied, alreadySeen };
}
