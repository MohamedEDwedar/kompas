import fs from 'node:fs';
import { KDF_V3, __forGoldenTests, decrypt } from '../crypto';
import { pack, unpack } from '../archive';

jest.setTimeout(60_000);
const dir = 'tests/fixtures/backup-golden';
const read = (f: string) => fs.readFileSync(`${dir}/${f}`, 'utf8').trim();
const plain = pack([{ path: 'kompas.db', bytes: new Uint8Array([1, 2, 3]) }, { path: 'receipts/2026/a.jpg', bytes: new Uint8Array([9, 9]) }], '2026-10-04T10:00:00.000Z');

test('KMP2 bytes for fixed salt/nonce are exactly the recorded ones', async () => {
  const blob = await __forGoldenTests.encryptWith(plain, 'correct horse', new Uint8Array(16).fill(7), new Uint8Array(12).fill(5), 1 << 20);
  expect(Buffer.from(blob).toString('base64')).toBe(read('kmp2.b64'));
});

test('the recorded KMP1 and KMP2 files still restore', async () => {
  for (const f of ['kmp1.b64', 'kmp2.b64']) {
    const { files } = unpack(await decrypt(Uint8Array.from(Buffer.from(read(f), 'base64')), 'correct horse'));
    expect(files.map((x) => x.path)).toEqual(['kompas.db', 'receipts/2026/a.jpg']);
    expect([...files[1].bytes]).toEqual([9, 9]);
  }
});

// S10: a KMP3 file (scrypt N=2^17 in its header) for the same fixed salt, nonce and archive.
test('KMP3 bytes for fixed salt/nonce are exactly the recorded ones, and the file restores', async () => {
  const blob = await __forGoldenTests.encryptWith(plain, 'correct horse', new Uint8Array(16).fill(7), new Uint8Array(12).fill(5), 1 << 20, KDF_V3);
  expect(Buffer.from(blob).toString('base64')).toBe(read('kmp3.b64'));
  const { files } = unpack(await decrypt(Uint8Array.from(Buffer.from(read('kmp3.b64'), 'base64')), 'correct horse'));
  expect(files.map((x) => x.path)).toEqual(['kompas.db', 'receipts/2026/a.jpg']);
});
