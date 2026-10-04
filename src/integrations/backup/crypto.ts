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
const KMP3 = enc.encode('KMP3');
const HEADER = 4 + 16 + 12;
// KMP2 adds the chunk size (u32) after the nonce: a later size still reads every file written before it.
const HEADER2 = HEADER + 4;
// KMP3 adds the scrypt parameters after the chunk size: log2(N), r and p, one byte each.
const HEADER3 = HEADER2 + 3;
const TAG = 16;
/** KMP2 seals the archive in chunks of this many bytes, each its own GCM with a yield between (input never freezes). */
export const CHUNK = 1 << 20;
// A size field outside this range is not a file this app wrote.
const MAX_CHUNK = 64 << 20;

export type Kdf = { N: number; r: number; p: number };
/** What KMP1 and KMP2 files were written with. */
export const KDF_V2: Kdf = { N: 2 ** 15, r: 8, p: 1 };
/**
 * THE cost of new backups (review S10): the OWASP scrypt floor, about 128 MB of memory while it runs. Change it here
 * only; KMP3 stores N, r and p in the header, so files written with another choice stay readable.
 */
export const KDF_V3: Kdf = { N: 2 ** 17, r: 8, p: 1 };
// The header holds log2(N); a value outside these bounds is not a file this app wrote (and must not make the phone
// allocate gigabytes).
const kdfOk = (k: Kdf, logN: number) => Number.isInteger(logN) && logN >= 10 && logN <= 18 && k.r >= 1 && k.r <= 8 && k.p >= 1 && k.p <= 4;

export const deriveKey = (passphrase: string, salt: Uint8Array, kdf: Kdf = KDF_V2): Promise<Uint8Array> =>
  scryptAsync(enc.encode(passphrase.normalize('NFKC')), salt, { N: kdf.N, r: kdf.r, p: kdf.p, dkLen: 32, asyncTick: 10 });

const yieldToUi = () => new Promise<void>((resolve) => setTimeout(resolve, 0));
// Chunk i's nonce: the file's nonce with i XOR-ed into its last 4 bytes; its AAD says i, whether it is the last chunk
// and the chunk size, so a cut, reordered or extended file, or a changed size field, fails its tag.
const chunkNonce = (base: Uint8Array, i: number) => { const n = base.slice(); const v = new DataView(n.buffer); v.setUint32(8, v.getUint32(8) ^ i); return n; };
const chunkAad = (i: number, last: boolean, size: number) => { const a = new Uint8Array(9); const v = new DataView(a.buffer); v.setUint32(0, i); a[4] = last ? 1 : 0; v.setUint32(5, size); return a; };
const isMagic = (blob: Uint8Array, magic: Uint8Array) => magic.every((b, i) => blob[i] === b);

// kompas-build-spec Phase 1 backup format, v3 (review S10): 'KMP3' | salt(16) | nonce(12) | chunk size(u32) |
// log2 N, r, p (3 bytes) | chunks, each AES-256-GCM ciphertext + tag of up to that many bytes; key from the passphrase
// with scrypt (new files N=2^17, r=8, p=1). KMP2 (the same without the three KDF bytes, N=2^15) and KMP1 (one GCM
// over the whole archive) still restore. Encryption still runs on the JS thread; it yields between steps.
// `kdf` is for tests, which pass a cheap one; the app never does.
export const encrypt = (plain: Uint8Array, passphrase: string, opts: { chunk?: number; kdf?: Kdf } = {}): Promise<Uint8Array> =>
  encryptWith(plain, passphrase, randomBytes(16), randomBytes(12), opts.chunk ?? CHUNK, opts.kdf ?? KDF_V3);

// A fixed nonce breaks AES-GCM when reused, so only encrypt (fresh randomBytes) is public.
// Without `kdf` it writes a KMP2 file (the golden test keeps proving that format).
async function encryptWith(plain: Uint8Array, passphrase: string, salt: Uint8Array, nonce: Uint8Array, size: number, kdf?: Kdf): Promise<Uint8Array> {
  const key = await deriveKey(passphrase, salt, kdf);
  const n = Math.max(1, Math.ceil(plain.length / size));
  const head = kdf ? HEADER3 : HEADER2;
  const out = new Uint8Array(head + plain.length + n * TAG);
  out.set(kdf ? KMP3 : KMP2, 0);
  out.set(salt, 4);
  out.set(nonce, 20);
  new DataView(out.buffer).setUint32(HEADER, size);
  if (kdf) out.set([Math.log2(kdf.N), kdf.r, kdf.p], HEADER2);
  let at = head;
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
  const v3 = isMagic(blob, KMP3);
  if (!v1 && !v3 && !isMagic(blob, KMP2)) throw new BackupError('corrupt');
  const head = v3 ? HEADER3 : HEADER2;
  const size = v1 ? 0 : blob.length < head + TAG ? -1 : new DataView(blob.buffer, blob.byteOffset).getUint32(HEADER);
  if (!v1 && (size < 1 || size > MAX_CHUNK)) throw new BackupError('corrupt');
  const kdf: Kdf = v3 ? { N: 2 ** blob[HEADER2], r: blob[HEADER2 + 1], p: blob[HEADER2 + 2] } : KDF_V2;
  if (v3 && !kdfOk(kdf, blob[HEADER2])) throw new BackupError('corrupt');
  const key = await deriveKey(passphrase, blob.slice(4, 20), kdf);
  const nonce = blob.slice(20, HEADER);
  try {
    if (v1) return gcm(key, nonce).decrypt(blob.slice(HEADER));
    const parts: Uint8Array[] = [];
    let at = head;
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
