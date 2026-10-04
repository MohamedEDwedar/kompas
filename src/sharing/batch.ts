import { xchacha20poly1305 } from '@noble/ciphers/chacha.js';
import { randomBytes } from '@noble/hashes/utils.js';
import { deflateSync, Inflate, strFromU8, strToU8 } from 'fflate';
import type { ChangeRecord } from './records';

export interface BatchMeta { householdId: string; keyGen: number; batchId: string }
export type DecodeError = 'tampered' | 'unknown-key' | 'other-household' | 'format';

const MAGIC = strToU8('KSH1');
const VERSION = 1;
// 'KSH1' | version(1) | householdId(16) | keyGen(u32) | batchId(16) | nonce(24) | ciphertext+tag. The first 41 bytes are the AAD.
const HEADER = 4 + 1 + 16 + 4 + 16;
const NONCE = 24;
/** The most a batch may inflate to (and the most a batch file may weigh). A compressed bomb is aborted here, never inflated in full. */
export const MAX_PLAIN = 16 * 1024 * 1024; // a whole household's snapshot is a few MB; a batch is far smaller
const CHUNK = 1024; // input fed per step: output per step is at most ~1 MB (deflate expands at most ~1032x), so memory stays near the cap

/** Inflates `data`, throwing as soon as the output passes `cap` (exported for its test). */
export function inflateCapped(data: Uint8Array, cap = MAX_PLAIN): Uint8Array {
  const parts: Uint8Array[] = [];
  let total = 0;
  const inf = new Inflate((c) => {
    total += c.length;
    if (total > cap) throw new Error('batch too large');
    parts.push(c);
  });
  for (let i = 0; i < data.length; i += CHUNK) inf.push(data.subarray(i, i + CHUNK), i + CHUNK >= data.length);
  const out = new Uint8Array(total);
  let at = 0;
  for (const c of parts) { out.set(c, at); at += c.length; }
  return out;
}
const TAG = 16;

const idBytes = (id: string): Uint8Array => {
  const hex = id.replace(/-/g, '');
  if (!/^[0-9a-f]{32}$/i.test(hex)) throw new Error('id must be a 16-byte UUID');
  return Uint8Array.from(hex.match(/../g)!, (h) => parseInt(h, 16));
};
const idText = (b: Uint8Array) => {
  const h = Array.from(b, (x) => x.toString(16).padStart(2, '0')).join('');
  return `${h.slice(0, 8)}-${h.slice(8, 12)}-${h.slice(12, 16)}-${h.slice(16, 20)}-${h.slice(20)}`;
};

export function encodeBatch(records: ChangeRecord[], k: Uint8Array, meta: BatchMeta): Uint8Array {
  const out = new Uint8Array(HEADER + NONCE);
  out.set(MAGIC); out[4] = VERSION;
  out.set(idBytes(meta.householdId), 5);
  new DataView(out.buffer).setUint32(21, meta.keyGen);
  out.set(idBytes(meta.batchId), 25);
  const nonce = randomBytes(NONCE); // random per batch: never a counter, which two devices could repeat
  out.set(nonce, HEADER);
  const ct = xchacha20poly1305(k, nonce, out.subarray(0, HEADER)).encrypt(deflateSync(strToU8(JSON.stringify(records))));
  const full = new Uint8Array(HEADER + NONCE + ct.length);
  full.set(out); full.set(ct, HEADER + NONCE);
  return full;
}

export function decodeBatch(bytes: Uint8Array, keys: ReadonlyMap<number, Uint8Array>, householdId: string): { batchId: string; keyGen: number; records: ChangeRecord[] } | { error: DecodeError } {
  if (bytes.length < HEADER + NONCE + TAG || bytes.length > MAX_PLAIN || !MAGIC.every((b, i) => bytes[i] === b) || bytes[4] !== VERSION) return { error: 'format' };
  let want: Uint8Array;
  try { want = idBytes(householdId); } catch { return { error: 'other-household' }; }
  if (!want.every((b, i) => bytes[5 + i] === b)) return { error: 'other-household' };
  const keyGen = new DataView(bytes.buffer, bytes.byteOffset).getUint32(21);
  const k = keys.get(keyGen);
  if (!k) return { error: 'unknown-key' };
  try {
    const plain = xchacha20poly1305(k, bytes.subarray(HEADER, HEADER + NONCE), bytes.subarray(0, HEADER)).decrypt(bytes.subarray(HEADER + NONCE));
    const json = inflateCapped(plain); // a removed member still holds an old key, so the tag passing does not bound the size
    return { batchId: idText(bytes.subarray(25, 41)), keyGen, records: JSON.parse(strFromU8(json)) };
  } catch {
    return { error: 'tampered' };
  }
}
