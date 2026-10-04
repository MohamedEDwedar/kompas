import { gcm } from '@noble/ciphers/aes.js';
import { scrypt } from '@noble/hashes/scrypt.js';
import { CHUNK, KDF_V3, decrypt, encrypt, BackupError } from '../crypto';

// A cheap KDF for the tests that are not about the KDF (N=2^17 takes seconds each).
const FAST = { kdf: { N: 2 ** 10, r: 8, p: 1 } };

// scrypt runs per test: under a full parallel run it outlasts Jest's 5 s default (as in BackupService.test.ts).
jest.setTimeout(30_000);

const hello = new TextEncoder().encode('hello kompas');
test('round trip', async () => { expect(new TextDecoder().decode(await decrypt(await encrypt(hello, 'pw', FAST), 'pw'))).toBe('hello kompas'); });
test('wrong passphrase', async () => { await expect(decrypt(await encrypt(hello, 'pw', FAST), 'nope')).rejects.toThrow('wrong-passphrase'); });
test('tampered → corrupt', async () => { const b = await encrypt(hello, 'pw', FAST); b[b.length - 1] ^= 1; await expect(decrypt(b, 'pw')).rejects.toThrow(/wrong-passphrase|corrupt/); });
test('magic header', async () => { expect(new TextDecoder().decode((await encrypt(hello, 'pw', FAST)).slice(0, 4))).toBe('KMP3'); });
test('not a backup → corrupt', async () => { await expect(decrypt(new TextEncoder().encode('plain text, not a backup at all'), 'pw')).rejects.toThrow('corrupt'); });

// A KMP1 file as the previous version wrote it: 'KMP1' | salt | nonce | one GCM over the whole archive.
function kmp1(plain: Uint8Array, pass: string): Uint8Array {
  const salt = new Uint8Array(16).fill(7), nonce = new Uint8Array(12).fill(9);
  const key = scrypt(new TextEncoder().encode(pass.normalize('NFKC')), salt, { N: 2 ** 15, r: 8, p: 1, dkLen: 32 });
  const ct = gcm(key, nonce).encrypt(plain);
  return new Uint8Array([...new TextEncoder().encode('KMP1'), ...salt, ...nonce, ...ct]);
}
const bytes = (n: number) => Uint8Array.from({ length: n }, (_, i) => i % 251);

test('a KMP1 backup from the previous version still restores', async () => {
  const plain = bytes(5000);
  expect(await decrypt(kmp1(plain, 'correct horse'), 'correct horse')).toEqual(plain);
});

test('KMP3: an archive over several chunks round-trips; empty too', async () => {
  const plain = bytes(2 * CHUNK + 123);
  const blob = await encrypt(plain, 'pw', FAST);
  expect(new TextDecoder().decode(blob.slice(0, 4))).toBe('KMP3');
  // Buffer.equals: toEqual walks 2 MiB element by element (seconds).
  expect(Buffer.from(await decrypt(blob, 'pw')).equals(Buffer.from(plain))).toBe(true);
  expect(await decrypt(await encrypt(new Uint8Array(0), 'pw', FAST), 'pw')).toEqual(new Uint8Array(0));
}, 30_000);

test('KMP3: cut at a chunk boundary, or two chunks swapped, never restores', async () => {
  const blob = await encrypt(bytes(2 * CHUNK + 10), 'pw', FAST);
  const H = 39, C = CHUNK + 16;
  await expect(decrypt(blob.slice(0, H + 2 * C), 'pw')).rejects.toBeInstanceOf(BackupError);
  const swapped = blob.slice();
  swapped.set(blob.slice(H + C, H + 2 * C), H);
  swapped.set(blob.slice(H, H + C), H + C);
  await expect(decrypt(swapped, 'pw')).rejects.toBeInstanceOf(BackupError);
  await expect(decrypt(blob, 'wrong')).rejects.toMatchObject({ code: 'wrong-passphrase' });
}, 30_000);

// Final review: the chunk size is in the header (bound into every chunk's AAD), so a later size still reads old files.
test('KMP3: the chunk size travels in the file; a changed size field never restores', async () => {
  const plain = bytes(3000);
  const blob = await encrypt(plain, 'pw', { chunk: 1024, ...FAST });
  expect(new DataView(blob.buffer, blob.byteOffset).getUint32(32)).toBe(1024);
  expect(await decrypt(blob, 'pw')).toEqual(plain);
  const bent = blob.slice();
  new DataView(bent.buffer).setUint32(32, 2048);
  await expect(decrypt(bent, 'pw')).rejects.toBeInstanceOf(BackupError);
  const zero = blob.slice();
  new DataView(zero.buffer).setUint32(32, 0);
  await expect(decrypt(zero, 'pw')).rejects.toMatchObject({ code: 'corrupt' });
});

test('KMP3: an appended chunk, a cut inside a chunk, or a short tail never restores', async () => {
  const blob = await encrypt(bytes(3000), 'pw', { chunk: 1024, ...FAST });
  const extra = new Uint8Array(blob.length + 1040); extra.set(blob); extra.set(blob.slice(39, 39 + 1040), blob.length);
  await expect(decrypt(extra, 'pw')).rejects.toBeInstanceOf(BackupError);
  await expect(decrypt(blob.slice(0, 39 + 1040 + 500), 'pw')).rejects.toBeInstanceOf(BackupError);
  await expect(decrypt(blob.slice(0, blob.length - 5), 'pw')).rejects.toBeInstanceOf(BackupError);
});

// S10: the scrypt parameters travel in the KMP3 header (bound into the key, so a changed byte never restores).
test('KMP3: the default is N=2^17, r=8, p=1; the parameters are in the header and bounded', async () => {
  const blob = await encrypt(hello, 'pw');
  expect([...blob.slice(36, 39)]).toEqual([Math.log2(KDF_V3.N), KDF_V3.r, KDF_V3.p]);
  expect(KDF_V3.N).toBe(2 ** 17);
  expect(new TextDecoder().decode(await decrypt(blob, 'pw'))).toBe('hello kompas');
  const bent = blob.slice(); bent[36] = 16;
  await expect(decrypt(bent, 'pw')).rejects.toMatchObject({ code: 'wrong-passphrase' });
  for (const [i, v] of [[36, 9], [36, 31], [37, 0], [37, 9], [38, 0], [38, 9]] as const) {
    const bad = blob.slice(); bad[i] = v;
    await expect(decrypt(bad, 'pw')).rejects.toMatchObject({ code: 'corrupt' });
  }
}, 60_000);
