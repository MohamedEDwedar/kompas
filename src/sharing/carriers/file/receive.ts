import type { Db } from '@/data/db';
import { log } from '@/lib/log';
import { decodeBatch } from '../../batch';
import { markSeen } from '../../compact';
import { collectKeys, loadKeys } from '../../household';
import { applyBatchDetailed } from '../../incoming';
import { clearProblem, noteProblem } from '../../problems';
import { switchOf } from '../../records';
import { getHousehold } from '../../repo';
import { withShareLock } from '../../sync';
import { GOT_LIMIT, notePeer } from '../../syncState';
import { inboxCarrier, MAX_ENTRY, storeEntries, type Entry } from './entries';

export const MIME = 'application/x-kompas';
const MAX_FILE = 32 * 1024 * 1024; // a file bigger than this is not ours

/**
 * A `.kompas` file: frames back to back, each as `u32 length (big endian) | frame`. A frame is either an encrypted batch (starts
 * 'KSH1') or a JSON frame (starts '{'): an entry the carrier's `put` queued (`{k:'e', n:name, d:base64}`: a pairing message or an
 * invite) or the sender (`{k:'from', m, got}`: the member id and the batches that phone has applied). Old files hold batches only, or no `got`.
 */
export function packFile(batches: Uint8Array[], jsonFrames: Uint8Array[] = []): Uint8Array {
  const frames = [...jsonFrames, ...batches];
  const out = new Uint8Array(frames.reduce((n, b) => n + 4 + b.length, 0));
  let o = 0;
  for (const b of frames) { new DataView(out.buffer).setUint32(o, b.length); out.set(b, o + 4); o += 4 + b.length; }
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

// Only pairing traffic travels as entries: a join request or a sealed key, each named for the household and the member it is for,
// and the invite. Anything else in a file is not an entry. A pairing message is small (a public key, a sealed key, a roster).
const PAIR_NAME = /^pair-(join|key)-[0-9a-f]{32}-[0-9a-f]{32}(-\d{1,6})?$/;
const INVITE_NAME = /^pair-invite-[0-9a-f]{32}$/;
const MEMBER_ID = /^[0-9a-f]{32}$/;
const BATCH_ID = MEMBER_ID;
const dec = new TextDecoder();
const unb64 = (t: string) => Uint8Array.from(atob(t), (c) => c.charCodeAt(0));

/** Reads one JSON frame; null when it is not a well-formed pairing entry (such a frame is ignored, not an error). */
function readEntry(frame: Uint8Array): Entry | null {
  try {
    const j = JSON.parse(dec.decode(frame));
    if (j?.k !== 'e' || typeof j.n !== 'string' || typeof j.d !== 'string' || !(PAIR_NAME.test(j.n) || INVITE_NAME.test(j.n))) return null;
    if (j.d.length > Math.ceil((MAX_ENTRY * 4) / 3) + 4) return null;
    const data = unb64(j.d);
    if (data.length > MAX_ENTRY || JSON.parse(dec.decode(data))?.kind !== 'pair') return null;
    return { name: j.n, data };
  } catch { return null; }
}

/** A file split into encrypted batches, pairing entries, the sender's id and what that phone has (null when the file does not say); null when the framing is broken or it is too big. */
export function splitFrames(bytes: Uint8Array): { batches: Uint8Array[]; entries: Entry[]; from: string | null; got: string[] | null } | null {
  const frames = bytes.length <= MAX_FILE ? unpackFile(bytes) : null;
  if (!frames) return null;
  const batches: Uint8Array[] = [], entries: Entry[] = [];
  let from: string | null = null, got: string[] | null = null;
  for (const f of frames) {
    if (f[0] !== 0x7b) { batches.push(f); continue; }
    try {
      const j = JSON.parse(dec.decode(f));
      if (j?.k === 'from' && typeof j.m === 'string' && MEMBER_ID.test(j.m)) {
        from = j.m;
        got = Array.isArray(j.got) ? j.got.filter((x: unknown) => typeof x === 'string' && BATCH_ID.test(x)).slice(0, GOT_LIMIT) : null;
      }
    } catch { /* not a sender frame */ }
    const e = readEntry(f);
    if (e) entries.push(e);
  }
  return { batches, entries, from, got };
}

export type ImportResult = { applied: number; alreadySeen: number; error?: 'other-household' | 'unreadable' };

type Decoded = ReturnType<typeof decodeBatch>;
type Inspected = { error: 'other-household' | 'unreadable' } | { batches: Uint8Array[]; checks: Decoded[]; keys: ReadonlyMap<number, Uint8Array> };

/** Decodes every batch without applying: a file that is wholly foreign or damaged is an error, so it applies nothing. */
async function inspect(db: Db, batches: Uint8Array[] | null): Promise<Inspected> {
  const h = await getHousehold(db);
  if (!h || !batches) return { error: 'unreadable' };
  if (!batches.length) return { batches: [], checks: [], keys: new Map() };
  const keys = await loadKeys(db);
  const checks = batches.map((b) => decodeBatch(b, keys, h.id));
  const errors = checks.flatMap((c) => ('error' in c ? [c.error] : []));
  if (errors.length && errors.every((e) => e === 'other-household')) return { error: 'other-household' };
  if (errors.some((e) => e === 'other-household' || e === 'format' || e === 'tampered')) return { error: 'unreadable' };
  return { batches, checks, keys };
}

// The areas the import sheet draws a row for (the roster is applied but not listed).
export type ImportArea = 'list' | 'wish' | 'purchase' | 'goal' | 'task' | 'split' | 'settle';
const SHEET_AREAS: readonly string[] = ['list', 'wish', 'purchase', 'goal', 'task', 'split', 'settle'];

/** What a file would change, by area (a list's items count with the list): for the sheet before Apply. */
export async function previewBytes(db: Db, bytes: Uint8Array): Promise<{ error: 'other-household' | 'unreadable' } | { size: number; authors: string[]; rows: { area: ImportArea; count: number }[] }> {
  const r = await inspect(db, splitFrames(bytes)?.batches ?? null);
  if ('error' in r) return r;
  const seen = new Map<string, Set<string>>();
  const authors = new Set<string>();
  for (const c of r.checks) {
    if (!('records' in c) || !Array.isArray(c.records)) continue;
    for (const rec of c.records) {
      const t = rec?.entity?.type ? switchOf(rec.entity.type) : undefined;
      if (typeof rec?.author === 'string') authors.add(rec.author);
      if (!t || !SHEET_AREAS.includes(t)) continue;
      (seen.get(t) ?? seen.set(t, new Set()).get(t)!).add(rec.entity.shareId);
    }
  }
  return { size: bytes.length, authors: [...authors], rows: [...seen].map(([area, ids]) => ({ area: area as ImportArea, count: ids.size })) };
}

/**
 * Applies a `.kompas` file's bytes. The pairing entries it carries go to the inbox first (and a key sealed for this phone is
 * picked up), then its batches apply: a batch already applied counts as seen (its records are counted from the decoded batch).
 * A file of another household, or one that does not decode, changes nothing. A file of entries only is fine.
 * Logs counts and reasons only. `sender` (the file's `from` frame) is the member the file came from: seen now when a batch applied.
 * Under the lock of every writer of shared records: a sync, a match of settle-ups or a Save of a split never runs in between.
 */
export const importBytes = (db: Db, bytes: Uint8Array, now: Date): Promise<ImportResult> => withShareLock(() => importNow(db, bytes, now));

async function importNow(db: Db, bytes: Uint8Array, now: Date): Promise<ImportResult> {
  const f = splitFrames(bytes);
  if (!f) { await noteFileProblem(db); return { applied: 0, alreadySeen: 0, error: 'unreadable' }; }
  await absorbEntries(db, f.entries, now);
  const r = await inspect(db, f.batches);
  if ('error' in r) { await noteFileProblem(db); return { applied: 0, alreadySeen: 0, error: r.error }; }
  const { batches, checks, keys } = r;
  let applied = 0, alreadySeen = 0, fresh = false;
  for (let i = 0; i < batches.length; i++) {
    const res = await applyBatchDetailed(db, batches[i], now, keys);
    const c = checks[i];
    const n = 'records' in c && Array.isArray(c.records) ? c.records.length : 0;
    if (res.status === 'applied') { applied += res.applied; fresh = true; }
    else if (res.status === 'replay') alreadySeen += n;
  }
  if (applied > 0 && f.from) await markSeen(db, f.from, now);
  if (batches.length && f.from) await notePeer(db, f.from, f.got, fresh, now);
  if (batches.length) await clearProblem(db, 'file');
  log.info('share: file imported', { batches: batches.length, entries: f.entries.length, applied, alreadySeen });
  return { applied, alreadySeen };
}

/** Pairing entries into the inbox; a key message for this phone (after a rotation) is picked up at once. */
export async function absorbEntries(db: Db, entries: Entry[], now: Date): Promise<void> {
  if (!entries.length) return;
  await storeEntries(db, entries, now);
  if (entries.some((e) => e.name.startsWith('pair-key-')) && (await getHousehold(db))) await collectKeys(db, inboxCarrier(db));
}

/** A file that would not open is a problem to show, once there is a household to show it in. */
export async function noteFileProblem(db: Db): Promise<void> {
  if (await getHousehold(db)) await noteProblem(db, { file: true });
}
