import { confirmationCode, joinMac, newHouseholdKey, newMemberKeyPair, openKey, pairingKey, sealContext, sealKey } from '../crypto';

const N = new Uint8Array(16).fill(3);
const AAD = sealContext(1, 'h', 'm');
test('the confirmation code is equal on both sides and differs for a different key; sealKey/openKey round-trip', () => {
  const a = newMemberKeyPair(), b = newMemberKeyPair(), c = newMemberKeyPair();
  expect(confirmationCode(a.publicKey, b.publicKey, N)).toBe(confirmationCode(b.publicKey, a.publicKey, N));
  expect(confirmationCode(a.publicKey, b.publicKey, N)).not.toBe(confirmationCode(a.publicKey, c.publicKey, N));
  expect(confirmationCode(a.publicKey, b.publicKey, N)).toMatch(/^\d{6}$/);
  const k = newHouseholdKey();
  expect(k).toHaveLength(32);
  expect(openKey(sealKey(k, b.publicKey, a.privateKey, AAD), a.publicKey, b.privateKey, AAD)).toEqual(k);
  expect(() => openKey(sealKey(k, b.publicKey, a.privateKey, AAD), a.publicKey, c.privateKey, AAD)).toThrow();
});
test('a sealed key that was flipped is refused, and two seals of one key differ (random nonce)', () => {
  const a = newMemberKeyPair(), b = newMemberKeyPair(), k = newHouseholdKey();
  const s = sealKey(k, b.publicKey, a.privateKey, AAD);
  for (const i of [0, 30, s.length - 1]) { const bad = s.slice(); bad[i] ^= 1; expect(() => openKey(bad, a.publicKey, b.privateKey, AAD)).toThrow(); }
  expect(sealKey(k, b.publicKey, a.privateKey, AAD)).not.toEqual(s);
});
test('pairingKey agrees on both sides, depends on the nonce, and is 32 bytes', () => {
  const a = newMemberKeyPair(), b = newMemberKeyPair(), n = new Uint8Array(16).fill(7);
  expect(pairingKey(a.privateKey, b.publicKey, n)).toEqual(pairingKey(b.privateKey, a.publicKey, n));
  expect(pairingKey(a.privateKey, b.publicKey, n)).not.toEqual(pairingKey(a.privateKey, b.publicKey, new Uint8Array(16).fill(8)));
  expect(pairingKey(a.privateKey, b.publicKey, n)).toHaveLength(32);
});

test('S3: the code depends on the QR nonce, and the join mac needs the nonce and binds the household, member and public key', () => {
  const a = newMemberKeyPair(), b = newMemberKeyPair(), n2 = new Uint8Array(16).fill(4);
  expect(confirmationCode(a.publicKey, b.publicKey, N)).not.toBe(confirmationCode(a.publicKey, b.publicKey, n2));
  const mac = joinMac(N, 'h', 'm', 'pk');
  expect(mac).toBe(joinMac(N, 'h', 'm', 'pk'));
  for (const other of [joinMac(n2, 'h', 'm', 'pk'), joinMac(N, 'h2', 'm', 'pk'), joinMac(N, 'h', 'm2', 'pk'), joinMac(N, 'h', 'm', 'pk2')]) expect(other).not.toBe(mac);
});
test('S2: a key sealed under one context (gen, household, recipient) does not open under another', () => {
  const a = newMemberKeyPair(), b = newMemberKeyPair(), k = newHouseholdKey();
  const s = sealKey(k, b.publicKey, a.privateKey, sealContext(2, 'h', 'm'));
  expect(openKey(s, a.publicKey, b.privateKey, sealContext(2, 'h', 'm'))).toEqual(k);
  for (const c of [sealContext(3, 'h', 'm'), sealContext(2, 'x', 'm'), sealContext(2, 'h', 'x'), sealContext(2, 'h', 'm', 'meta')]) expect(() => openKey(s, a.publicKey, b.privateKey, c)).toThrow();
});
