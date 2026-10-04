import { confirmationCode, newHouseholdKey, newMemberKeyPair, openKey, pairingKey, sealKey } from '../crypto';

test('the confirmation code is equal on both sides and differs for a different key; sealKey/openKey round-trip', () => {
  const a = newMemberKeyPair(), b = newMemberKeyPair(), c = newMemberKeyPair();
  expect(confirmationCode(a.publicKey, b.publicKey)).toBe(confirmationCode(b.publicKey, a.publicKey));
  expect(confirmationCode(a.publicKey, b.publicKey)).not.toBe(confirmationCode(a.publicKey, c.publicKey));
  expect(confirmationCode(a.publicKey, b.publicKey)).toMatch(/^\d{6}$/);
  const k = newHouseholdKey();
  expect(k).toHaveLength(32);
  expect(openKey(sealKey(k, b.publicKey, a.privateKey), a.publicKey, b.privateKey)).toEqual(k);
  expect(() => openKey(sealKey(k, b.publicKey, a.privateKey), a.publicKey, c.privateKey)).toThrow();
});
test('a sealed key that was flipped is refused, and two seals of one key differ (random nonce)', () => {
  const a = newMemberKeyPair(), b = newMemberKeyPair(), k = newHouseholdKey();
  const s = sealKey(k, b.publicKey, a.privateKey);
  for (const i of [0, 30, s.length - 1]) { const bad = s.slice(); bad[i] ^= 1; expect(() => openKey(bad, a.publicKey, b.privateKey)).toThrow(); }
  expect(sealKey(k, b.publicKey, a.privateKey)).not.toEqual(s);
});
test('pairingKey agrees on both sides, depends on the nonce, and is 32 bytes', () => {
  const a = newMemberKeyPair(), b = newMemberKeyPair(), n = new Uint8Array(16).fill(7);
  expect(pairingKey(a.privateKey, b.publicKey, n)).toEqual(pairingKey(b.privateKey, a.publicKey, n));
  expect(pairingKey(a.privateKey, b.publicKey, n)).not.toEqual(pairingKey(a.privateKey, b.publicKey, new Uint8Array(16).fill(8)));
  expect(pairingKey(a.privateKey, b.publicKey, n)).toHaveLength(32);
});
