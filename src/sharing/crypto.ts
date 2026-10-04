import { xchacha20poly1305 } from '@noble/ciphers/chacha.js';
import { x25519 } from '@noble/curves/ed25519.js';
import { hkdf } from '@noble/hashes/hkdf.js';
import { sha256 } from '@noble/hashes/sha2.js';
import { randomBytes } from '@noble/hashes/utils.js';

const enc = new TextEncoder();

export const newHouseholdKey = (): Uint8Array => randomBytes(32);

export function newMemberKeyPair(): { publicKey: Uint8Array; privateKey: Uint8Array } {
  const privateKey = x25519.utils.randomSecretKey();
  return { privateKey, publicKey: x25519.getPublicKey(privateKey) };
}

const shared = (myPrivate: Uint8Array, theirPublic: Uint8Array, salt: Uint8Array, info: string) =>
  hkdf(sha256, x25519.getSharedSecret(myPrivate, theirPublic), salt, enc.encode(info), 32);

/** X25519 then HKDF-SHA256 (salt = the pairing nonce): both sides derive the same key. */
export const pairingKey = (myPrivate: Uint8Array, theirPublic: Uint8Array, nonce: Uint8Array): Uint8Array =>
  shared(myPrivate, theirPublic, nonce, 'kompas-pairing');

const compareBytes = (a: Uint8Array, b: Uint8Array) => {
  for (let i = 0; i < Math.min(a.length, b.length); i++) if (a[i] !== b[i]) return a[i] - b[i];
  return a.length - b.length;
};

/** Six digits both devices show; equal on both sides, from SHA-256 of the sorted public keys. */
export function confirmationCode(a: Uint8Array, b: Uint8Array): string {
  const [lo, hi] = compareBytes(a, b) <= 0 ? [a, b] : [b, a];
  const h = sha256(new Uint8Array([...lo, ...hi]));
  return String(new DataView(h.buffer, h.byteOffset).getUint32(0) % 1_000_000).padStart(6, '0');
}

// Sealed key: nonce(24) | XChaCha20-Poly1305. The nonce is random per call (24 bytes: collision-safe across devices).
export function sealKey(key: Uint8Array, toPublic: Uint8Array, fromPrivate: Uint8Array): Uint8Array {
  const nonce = randomBytes(24);
  const ct = xchacha20poly1305(shared(fromPrivate, toPublic, new Uint8Array(0), 'kompas-key-seal'), nonce).encrypt(key);
  const out = new Uint8Array(24 + ct.length);
  out.set(nonce); out.set(ct, 24);
  return out;
}

/** Throws when the key was not sealed for this private key by that public key, or was altered. */
export function openKey(sealed: Uint8Array, fromPublic: Uint8Array, myPrivate: Uint8Array): Uint8Array {
  if (sealed.length < 24 + 16) throw new Error('sealed key too short');
  return xchacha20poly1305(shared(myPrivate, fromPublic, new Uint8Array(0), 'kompas-key-seal'), sealed.subarray(0, 24)).decrypt(sealed.subarray(24));
}
