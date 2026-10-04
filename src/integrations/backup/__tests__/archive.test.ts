import { pack, unpack } from '../archive';

const enc = (s: string) => new TextEncoder().encode(s);

test('pack → unpack returns the manifest and every file byte for byte', () => {
  const blob = pack([{ path: 'db', bytes: enc('sqlite') }, { path: 'receipts/a.jpg', bytes: new Uint8Array([0, 255, 7]) }], '2026-09-27T12:02:00.000Z');
  const { manifest, files } = unpack(blob);
  expect(manifest).toEqual({ version: 1, createdAt: '2026-09-27T12:02:00.000Z', files: [{ path: 'db', bytes: 6 }, { path: 'receipts/a.jpg', bytes: 3 }] });
  expect(new TextDecoder().decode(files[0].bytes)).toBe('sqlite');
  expect([...files[1].bytes]).toEqual([0, 255, 7]);
});

test('the manifest length is a 4-byte little-endian prefix', () => {
  const blob = pack([], '2026-09-27T12:02:00.000Z');
  const len = blob[0] | (blob[1] << 8) | (blob[2] << 16) | (blob[3] << 24);
  expect(len).toBe(blob.length - 4);
  expect(JSON.parse(new TextDecoder().decode(blob.slice(4)))).toEqual({ version: 1, createdAt: '2026-09-27T12:02:00.000Z', files: [] });
});

test('a truncated archive or an unknown version is corrupt', () => {
  const blob = pack([{ path: 'db', bytes: enc('sqlite') }], '2026-09-27T12:02:00.000Z');
  expect(() => unpack(blob.slice(0, blob.length - 2))).toThrow('corrupt');
  expect(() => unpack(new Uint8Array([200, 0, 0, 0, 1]))).toThrow('corrupt');
  const v2 = enc(JSON.stringify({ version: 2, createdAt: 'x', files: [] }));
  const withV2 = new Uint8Array(4 + v2.length); withV2[0] = v2.length; withV2.set(v2, 4);
  expect(() => unpack(withV2)).toThrow('corrupt');
});
