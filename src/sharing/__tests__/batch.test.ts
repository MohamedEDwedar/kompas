import { xchacha20poly1305 } from '@noble/ciphers/chacha.js';
import { deflateSync } from 'fflate';
import { decodeBatch, encodeBatch, inflateCapped, MAX_PLAIN } from '../batch';
import { newHouseholdKey } from '../crypto';
import type { ChangeRecord } from '../records';

const HH = '11111111-2222-4333-8444-555555555555';
const OTHER_HH = '99999999-2222-4333-8444-555555555555';
const BID = 'aaaaaaaa-bbbb-4ccc-8ddd-eeeeeeeeeeee';
const BID2 = 'aaaaaaaa-bbbb-4ccc-8ddd-eeeeeeeeeee0';
const mk = (n: number): ChangeRecord[] => Array.from({ length: n }, (_, i) => ({ id: `r${i}`, entity: { type: 'listItem', shareId: `item-${i % 40}` }, field: i % 2 ? 'text' : 'checked', value: i % 2 ? `milk ${i}` : true, hlc: { wall: 1.7e12 + i, counter: i % 3, member: 'member-a' }, author: 'member-a', keyGen: 1 }));
const RECORDS = mk(5);

test('round trip, and one flipped bit anywhere is tampered', () => {
  const k = newHouseholdKey(); const meta = { householdId: HH, keyGen: 1, batchId: BID };
  const bytes = encodeBatch(RECORDS, k, meta);
  expect(decodeBatch(bytes, new Map([[1, k]]), HH)).toEqual({ batchId: BID, keyGen: 1, records: RECORDS });
  for (let i = 0; i < bytes.length; i++) { const bad = bytes.slice(); bad[i] ^= 1; expect('error' in decodeBatch(bad, new Map([[1, k]]), HH)).toBe(true); }
});
test('Review Focus 2 (decode part): an old keyGen after rotation is unknown-key; another household is refused', () => {
  const k1 = newHouseholdKey(), k2 = newHouseholdKey();
  const old = encodeBatch(RECORDS, k1, { householdId: HH, keyGen: 1, batchId: BID });
  expect(decodeBatch(old, new Map([[2, k2]]), HH)).toEqual({ error: 'unknown-key' });
  expect(decodeBatch(old, new Map([[1, k1]]), OTHER_HH)).toEqual({ error: 'other-household' });
  expect(decodeBatch(new Uint8Array([1, 2, 3]), new Map(), HH)).toEqual({ error: 'format' });
});
test('a wrong household key is tampered, even when the key generation matches', () => {
  const bytes = encodeBatch(RECORDS, newHouseholdKey(), { householdId: HH, keyGen: 1, batchId: BID });
  expect(decodeBatch(bytes, new Map([[1, newHouseholdKey()]]), HH)).toEqual({ error: 'tampered' });
});
test('the batch id and key generation are authenticated: a header swapped onto another body is tampered', () => {
  const k = newHouseholdKey();
  const a = encodeBatch(RECORDS, k, { householdId: HH, keyGen: 1, batchId: BID });
  const b = encodeBatch(mk(3), k, { householdId: HH, keyGen: 1, batchId: BID2 });
  const spliced = a.slice(); spliced.set(b.subarray(25, 41), 25); // replay under another batch id
  expect(decodeBatch(spliced, new Map([[1, k]]), HH)).toEqual({ error: 'tampered' });
  const regen = a.slice(); regen[24] = 2; // pretend generation 2 with the same key
  expect(decodeBatch(regen, new Map([[2, k]]), HH)).toEqual({ error: 'tampered' });
});
test('a replayed batch decodes to the same batch id (the caller drops seen ids) and nonces are unique per message', () => {
  const k = newHouseholdKey(); const meta = { householdId: HH, keyGen: 1, batchId: BID };
  const one = encodeBatch(RECORDS, k, meta), two = encodeBatch(RECORDS, k, meta);
  expect(one).not.toEqual(two);
  expect(one.subarray(41, 65)).not.toEqual(two.subarray(41, 65));
  const nonces = new Set(Array.from({ length: 200 }, () => Buffer.from(encodeBatch(RECORDS, k, meta).subarray(41, 65)).toString('hex')));
  expect(nonces.size).toBe(200);
  const keys = new Map([[1, k]]);
  expect((decodeBatch(one, keys, HH) as { batchId: string }).batchId).toBe((decodeBatch(one, keys, HH) as { batchId: string }).batchId);
});
test('a 5 000-record batch compresses to under 25 % of its JSON', () => {
  const recs = mk(5000);
  const bytes = encodeBatch(recs, newHouseholdKey(), { householdId: HH, keyGen: 1, batchId: BID });
  expect(bytes.length).toBeLessThan(JSON.stringify(recs).length * 0.25);
});

test('S1: a batch that inflates past the cap is refused, without allocating the inflated size', () => {
  const k = newHouseholdKey();
  const good = encodeBatch(RECORDS, k, { householdId: HH, keyGen: 1, batchId: BID });
  const header = good.slice(0, 41), nonce = good.slice(41, 65);
  const bomb = deflateSync(new Uint8Array(4 * MAX_PLAIN)); // well under 1 MB of deflate, 64 MiB of zeros
  const full = new Uint8Array(65 + bomb.length + 16);
  const ct = xchacha20poly1305(k, nonce, header).encrypt(bomb);
  full.set(header); full.set(nonce, 41); full.set(ct, 65);
  expect(decodeBatch(full.subarray(0, 65 + ct.length), new Map([[1, k]]), HH)).toEqual({ error: 'tampered' });
});
test('S1: the capped inflate stops just past its cap and still round-trips what fits', () => {
  const cap = 1024 * 1024;
  const bomb = deflateSync(new Uint8Array(32 * cap));
  expect(() => inflateCapped(bomb, cap)).toThrow('batch too large');
  const fits = new Uint8Array(cap - 10).map((_, i) => i % 251);
  expect(inflateCapped(deflateSync(fits), cap)).toEqual(fits);
});
test('S1: an oversized file is refused as a format error before any decrypt', () => {
  const k = newHouseholdKey();
  const big = new Uint8Array(MAX_PLAIN + 1024);
  big.set(encodeBatch(RECORDS, k, { householdId: HH, keyGen: 1, batchId: BID }).subarray(0, 65));
  expect(decodeBatch(big, new Map([[1, k]]), HH)).toEqual({ error: 'format' });
});
