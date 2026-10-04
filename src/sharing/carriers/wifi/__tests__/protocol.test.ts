import { challenge, dayTag, hello, macEqual, newerThan, openState, parseChallenge, parseHello, parseProof, proof, proofMsg, sealState, splitBySize } from '../protocol';
import type { ChangeRecord } from '../../../records';

jest.mock('@/integrations/secrets/registry', () => { const m = (() => ({ getSecret: async () => null, setSecret: async () => undefined, deleteSecret: async () => undefined }))(); return { secretStore: () => ({ get: m.getSecret, set: m.setSecret, delete: m.deleteSecret }) }; });

const key = new Uint8Array(32).fill(7);
const rec = (author: string, wall: number, n = 1): ChangeRecord => ({ id: `r${author}${wall}${n}`, entity: { type: 'wish', shareId: 's' }, field: 'label', value: 'x'.repeat(n), hlc: { wall, counter: 0, member: author }, author, keyGen: 1 });

test('the tag is 8 hex characters that change with the day and the key, and are stable within a day', () => {
  expect(dayTag(key, '2026-10-04')).toMatch(/^[0-9a-f]{8}$/);
  expect(dayTag(key, '2026-10-04')).toBe(dayTag(key, '2026-10-04'));
  expect(dayTag(key, '2026-10-05')).not.toBe(dayTag(key, '2026-10-04'));
  expect(dayTag(new Uint8Array(32).fill(8), '2026-10-04')).not.toBe(dayTag(key, '2026-10-04'));
});

test('a wrong MAC of equal or of different length fails without throwing; the right one passes', () => {
  const m = proof('init', key, 'ba7816bf', 1, 'a'.repeat(32), 'b'.repeat(32));
  expect(macEqual(m, m)).toBe(true);
  expect(macEqual(m, m.replace(/^./, m[0] === '0' ? '1' : '0'))).toBe(false);
  expect(macEqual(m, m.slice(1))).toBe(false);
  expect(macEqual(m, '')).toBe(false);
});

test('the proof binds the role, the key, the generation and both nonces', () => {
  const a = 'a'.repeat(32), b = 'b'.repeat(32);
  const m = proof('init', key, 'ba7816bf', 1, a, b);
  expect(proof('resp', key, 'ba7816bf', 1, a, b)).not.toBe(m); // a proof cannot be reflected back
  expect(proof('init', new Uint8Array(32).fill(8), 'ba7816bf', 1, a, b)).not.toBe(m);
  expect(proof('init', key, 'ba7816bf', 2, a, b)).not.toBe(m);
  expect(proof('init', key, 'ba7816bf', 1, b, a)).not.toBe(m);
});

test('messages parse only in their exact shape', () => {
  const n = 'a'.repeat(32);
  expect(parseHello(hello('ba7816bf', 3, n))).toEqual({ h: 'ba7816bf', g: 3, n });
  expect(parseHello(hello('BA7816BF', 3, n))).toBeNull();
  expect(parseHello(hello('ba7816bf', 0, n))).toBeNull();
  expect(parseHello(new TextEncoder().encode('not json'))).toBeNull();
  expect(parseHello(new TextEncoder().encode('[1]'))).toBeNull();
  expect(parseChallenge(challenge(n))).toBe(n);
  expect(parseChallenge(challenge('zz'))).toBeNull();
  expect(parseProof(proofMsg('a'.repeat(64)))).toBe('a'.repeat(64));
  expect(parseProof(proofMsg('a'.repeat(63)))).toBeNull();
});

test('share_state is sealed to the session: another nonce or key opens nothing', () => {
  const sealed = sealState({ m1: '0000000000001:00000:m1' }, key, 'a', 'b');
  expect(openState(sealed, key, 'a', 'b')).toEqual({ m1: '0000000000001:00000:m1' });
  expect(openState(sealed, key, 'a', 'c')).toBeNull();
  expect(openState(sealed, new Uint8Array(32).fill(1), 'a', 'b')).toBeNull();
  expect(openState(new Uint8Array(5), key, 'a', 'b')).toBeNull();
});

test('only records above the peer clock for their author are sent; an unknown author sends everything', () => {
  const peer = { m1: '0000000000100:00000:m1' };
  const out = newerThan([rec('m1', 99), rec('m1', 100), rec('m1', 101), rec('m2', 1)], peer);
  expect(out.map((r) => [r.author, r.hlc.wall])).toEqual([['m1', 101], ['m2', 1]]);
});

test('a batch larger than the cap is split; a record bigger than the cap travels alone', () => {
  const rs = [rec('m', 1, 100), rec('m', 2, 100), rec('m', 3, 100), rec('m', 4, 5000)];
  const size = JSON.stringify(rs[0]).length;
  expect(splitBySize(rs, size * 2 + 10).map((g) => g.length)).toEqual([2, 1, 1]);
  expect(splitBySize([], 10)).toEqual([]);
});
