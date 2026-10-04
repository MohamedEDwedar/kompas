import { gcm } from '@noble/ciphers/aes.js';
import { scrypt } from '@noble/hashes/scrypt.js';
import { CHUNK, decrypt, encrypt, BackupError } from '../crypto';

// scrypt runs per test: under a full parallel run it outlasts Jest's 5 s default (as in BackupService.test.ts).
jest.setTimeout(30_000);

const hello = new TextEncoder().encode('hello kompas');
test('round trip', async () => { expect(new TextDecoder().decode(await decrypt(await encrypt(hello, 'pw'), 'pw'))).toBe('hello kompas'); });
test('wrong passphrase', async () => { await expect(decrypt(await encrypt(hello, 'pw'), 'nope')).rejects.toThrow('wrong-passphrase'); });
test('tampered → corrupt', async () => { const b = await encrypt(hello, 'pw'); b[b.length - 1] ^= 1; await expect(decrypt(b, 'pw')).rejects.toThrow(/wrong-passphrase|corrupt/); });
test('magic header', async () => { expect(new TextDecoder().decode((await encrypt(hello, 'pw')).slice(0, 4))).toBe('KMP2'); });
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

test('KMP2: an archive over several chunks round-trips; empty too', async () => {
  const plain = bytes(2 * CHUNK + 123);
  const blob = await encrypt(plain, 'pw');
  expect(new TextDecoder().decode(blob.slice(0, 4))).toBe('KMP2');
  // Buffer.equals: toEqual walks 2 MiB element by element (seconds).
  expect(Buffer.from(await decrypt(blob, 'pw')).equals(Buffer.from(plain))).toBe(true);
  expect(await decrypt(await encrypt(new Uint8Array(0), 'pw'), 'pw')).toEqual(new Uint8Array(0));
}, 30_000);

test('KMP2: cut at a chunk boundary, or two chunks swapped, never restores', async () => {
  const blob = await encrypt(bytes(2 * CHUNK + 10), 'pw');
  const H = 36, C = CHUNK + 16;
  await expect(decrypt(blob.slice(0, H + 2 * C), 'pw')).rejects.toBeInstanceOf(BackupError);
  const swapped = blob.slice();
  swapped.set(blob.slice(H + C, H + 2 * C), H);
  swapped.set(blob.slice(H, H + C), H + C);
  await expect(decrypt(swapped, 'pw')).rejects.toBeInstanceOf(BackupError);
  await expect(decrypt(blob, 'wrong')).rejects.toMatchObject({ code: 'wrong-passphrase' });
}, 30_000);

// Final review: the chunk size is in the header (bound into every chunk's AAD), so a later size still reads old files.
test('KMP2: the chunk size travels in the file; a changed size field never restores', async () => {
  const plain = bytes(3000);
  const blob = await encrypt(plain, 'pw', { chunk: 1024 });
  expect(new DataView(blob.buffer, blob.byteOffset).getUint32(32)).toBe(1024);
  expect(await decrypt(blob, 'pw')).toEqual(plain);
  const bent = blob.slice();
  new DataView(bent.buffer).setUint32(32, 2048);
  await expect(decrypt(bent, 'pw')).rejects.toBeInstanceOf(BackupError);
  const zero = blob.slice();
  new DataView(zero.buffer).setUint32(32, 0);
  await expect(decrypt(zero, 'pw')).rejects.toMatchObject({ code: 'corrupt' });
});

test('KMP2: an appended chunk, a cut inside a chunk, or a short tail never restores', async () => {
  const blob = await encrypt(bytes(3000), 'pw', { chunk: 1024 });
  const extra = new Uint8Array(blob.length + 1040); extra.set(blob); extra.set(blob.slice(36, 36 + 1040), blob.length);
  await expect(decrypt(extra, 'pw')).rejects.toBeInstanceOf(BackupError);
  await expect(decrypt(blob.slice(0, 36 + 1040 + 500), 'pw')).rejects.toBeInstanceOf(BackupError);
  await expect(decrypt(blob.slice(0, blob.length - 5), 'pw')).rejects.toBeInstanceOf(BackupError);
});
