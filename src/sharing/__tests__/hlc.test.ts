import { MAX_DRIFT_MS, compareHlc, decodeHlc, encodeHlc, receive, tick, type Hlc } from '../hlc';

const rnd = (seed: number) => () => ((seed = (seed * 1664525 + 1013904223) >>> 0) / 2 ** 32);

test('tick is strictly increasing when the wall clock goes backwards', () => {
  let h: Hlc = { wall: 1000, counter: 0, member: 'a' };
  for (const now of [900, 900, 500, 1000, 1001, 1001]) {
    const n = tick(h, now, 'a');
    expect(compareHlc(n, h)).toBeGreaterThan(0);
    h = n;
  }
  expect(tick({ wall: 1000, counter: 0, member: 'a' }, 900, 'a')).toEqual({ wall: 1000, counter: 1, member: 'a' });
});

test('receive is greater than both inputs', () => {
  const r = rnd(7);
  for (let i = 0; i < 200; i++) {
    const a: Hlc = { wall: Math.floor(r() * 50), counter: Math.floor(r() * 4), member: 'a' };
    const b: Hlc = { wall: Math.floor(r() * 50), counter: Math.floor(r() * 4), member: 'b' };
    const now = Math.floor(r() * 50);
    const out = receive(a, b, now);
    expect(compareHlc(out, a)).toBeGreaterThan(0);
    expect(compareHlc(out, b)).toBeGreaterThan(0);
    expect(out.member).toBe('a');
  }
});

test('encode/decode round-trips and string order equals compareHlc order', () => {
  const r = rnd(3);
  const mk = (): Hlc => ({ wall: Math.floor(r() * 3) + 1.7e12, counter: Math.floor(r() * 3), member: ['a', 'b', 'm-1'][Math.floor(r() * 3)] });
  for (let i = 0; i < 200; i++) {
    const a = mk(), b = mk();
    expect(decodeHlc(encodeHlc(a))).toEqual(a);
    expect(Math.sign(compareHlc(a, b))).toBe(Math.sign(encodeHlc(a) < encodeHlc(b) ? -1 : encodeHlc(a) > encodeHlc(b) ? 1 : 0));
  }
});

test('receive ignores a remote clock beyond MAX_DRIFT_MS and adopts one 1 h ahead', () => {
  const local: Hlc = { wall: 1000, counter: 0, member: 'a' };
  const far = receive(local, { wall: 4_070_908_800_000, counter: 0, member: 'b' }, 1000);
  expect(far.wall).toBeLessThanOrEqual(1000 + MAX_DRIFT_MS);
  expect(far).toEqual({ wall: 1000, counter: 1, member: 'a' });
  const near = receive(local, { wall: 1000 + 3_600_000, counter: 2, member: 'b' }, 1000);
  expect(near).toEqual({ wall: 1000 + 3_600_000, counter: 3, member: 'a' });
});

test('a counter past 99999 bumps the wall so the text order still holds', () => {
  const a: Hlc = { wall: 5, counter: 99999, member: 'a' };
  const n = tick(a, 0, 'a');
  expect(n).toEqual({ wall: 6, counter: 0, member: 'a' });
  expect(encodeHlc(n) > encodeHlc(a)).toBe(true);
  const r = receive(a, a, 0);
  expect(compareHlc(r, a)).toBeGreaterThan(0);
  expect(encodeHlc(r) > encodeHlc(a)).toBe(true);
});
