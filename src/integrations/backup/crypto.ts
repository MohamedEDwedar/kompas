import { gcm } from '@noble/ciphers/aes.js';
import { scryptAsync } from '@noble/hashes/scrypt.js';
import { randomBytes } from '@noble/hashes/utils.js';

export type BackupErrorCode = 'wrong-passphrase' | 'corrupt' | 'no-folder' | 'no-passphrase';
export class BackupError extends Error {
  constructor(public code: BackupErrorCode) {
    super(code);
    this.name = 'BackupError';
  }
}

const enc = new TextEncoder();
const KMP1 = enc.encode('KMP1');
const KMP2 = enc.encode('KMP2');
const HEADER = 4 + 16 + 12;
// KMP2 adds the chunk size (u32) after the nonce: a later size still reads every file written before it.
const HEADER2 = HEADER + 4;
const TAG = 16;
/** KMP2 seals the archive in chunks of this many bytes, each its own GCM with a yield between (input never freezes). */
export const CHUNK = 1 << 20;
// A size field outside this range is not a file this app wrote.
const MAX_CHUNK = 64 << 20;

export const deriveKey = (passphrase: string, salt: Uint8Array): Promise<Uint8Array> =>
  scryptAsync(enc.encode(passphrase.normalize('NFKC')), salt, { N: 2 ** 15, r: 8, p: 1, dkLen: 32, asyncTick: 10 });

const yieldToUi = () => new Promise<void>((resolve) => setTimeout(resolve, 0));
// Chunk i's nonce: the file's nonce with i XOR-ed into its last 4 bytes; its AAD says i, whether it is the last chunk
// and the chunk size, so a cut, reordered or extended file, or a changed size field, fails its tag.
const chunkNonce = (base: Uint8Array, i: number) => { const n = base.slice(); const v = new DataView(n.buffer); v.setUint32(8, v.getUint32(8) ^ i); return n; };
const chunkAad = (i: number, last: boolean, size: number) => { const a = new Uint8Array(9); const v = new DataView(a.buffer); v.setUint32(0, i); a[4] = last ? 1 : 0; v.setUint32(5, size); return a; };
const isMagic = (blob: Uint8Array, magic: Uint8Array) => magic.every((b, i) => blob[i] === b);

// kompas-build-spec Phase 1 backup format, v2 (Performance B): 'KMP2' | salt(16) | nonce(12) | chunk size(u32) | chunks,
// each AES-256-GCM ciphertext + tag of up to that many bytes; key from the passphrase with scrypt (N=2^15, r=8, p=1).
// KMP1 (one GCM over the whole archive) still restores. Encryption still runs on the JS thread; it yields between steps.
export const encrypt = (plain: Uint8Array, passphrase: string, opts: { chunk?: number } = {}): Promise<Uint8Array> =>
  encryptWith(plain, passphrase, randomBytes(16), randomBytes(12), opts.chunk ?? CHUNK);

// A fixed nonce breaks AES-GCM when reused, so only encrypt (fresh randomBytes) is public.
async function encryptWith(plain: Uint8Array, passphrase: string, salt: Uint8Array, nonce: Uint8Array, size: number): Promise<Uint8Array> {
  const key = await deriveKey(passphrase, salt);
  const n = Math.max(1, Math.ceil(plain.length / size));
  const out = new Uint8Array(HEADER2 + plain.length + n * TAG);
  out.set(KMP2, 0);
  out.set(salt, 4);
  out.set(nonce, 20);
  new DataView(out.buffer).setUint32(HEADER, size);
  let at = HEADER2;
  for (let i = 0; i < n; i++) {
    const ct = gcm(key, chunkNonce(nonce, i), chunkAad(i, i === n - 1, size)).encrypt(plain.subarray(i * size, (i + 1) * size));
    out.set(ct, at);
    at += ct.length;
    if (i < n - 1) await yieldToUi();
  }
  return out;
}

// A wrong passphrase and a tampered file both fail a GCM tag ('wrong-passphrase'); a blob without a header is 'corrupt'.
export async function decrypt(blob: Uint8Array, passphrase: string): Promise<Uint8Array> {
  if (blob.length < HEADER + TAG) throw new BackupError('corrupt');
  const v1 = isMagic(blob, KMP1);
  if (!v1 && !isMagic(blob, KMP2)) throw new BackupError('corrupt');
  const size = v1 ? 0 : blob.length < HEADER2 + TAG ? -1 : new DataView(blob.buffer, blob.byteOffset).getUint32(HEADER);
  if (!v1 && (size < 1 || size > MAX_CHUNK)) throw new BackupError('corrupt');
  const key = await deriveKey(passphrase, blob.slice(4, 20));
  const nonce = blob.slice(20, HEADER);
  try {
    if (v1) return gcm(key, nonce).decrypt(blob.slice(HEADER));
    const parts: Uint8Array[] = [];
    let at = HEADER2;
    for (let i = 0; at < blob.length; i++) {
      const take = Math.min(size + TAG, blob.length - at);
      const last = at + take === blob.length;
      parts.push(gcm(key, chunkNonce(nonce, i), chunkAad(i, last, size)).decrypt(blob.subarray(at, at + take)));
      at += take;
      if (!last) await yieldToUi();
    }
    const out = new Uint8Array(parts.reduce((s, p) => s + p.length, 0));
    let o = 0;
    for (const p of parts) { out.set(p, o); o += p.length; }
    return out;
  } catch {
    throw new BackupError('wrong-passphrase');
  }
}

// Test only (the golden-bytes test): nothing outside __tests__ may import this (boundary.test.ts checks).
export const __forGoldenTests = { encryptWith };
