import { gcm } from '@noble/ciphers/aes.js';
import { scrypt } from '@noble/hashes/scrypt.js';
import { randomBytes } from '@noble/hashes/utils.js';

// kompas-build-spec Phase 1 backup format: 'KMP1' | salt(16) | nonce(12) | AES-256-GCM ciphertext + tag, the
// key derived from the passphrase with scrypt (N=2^15, r=8, p=1). A wrong passphrase and a tampered file both
// fail the GCM tag; any blob without the header is 'corrupt'.
export type BackupErrorCode = 'wrong-passphrase' | 'corrupt' | 'no-folder' | 'no-passphrase';
export class BackupError extends Error {
  constructor(public code: BackupErrorCode) {
    super(code);
    this.name = 'BackupError';
  }
}

const MAGIC = new TextEncoder().encode('KMP1');
const HEADER = 4 + 16 + 12;

export const deriveKey = (passphrase: string, salt: Uint8Array): Uint8Array =>
  scrypt(new TextEncoder().encode(passphrase.normalize('NFKC')), salt, { N: 2 ** 15, r: 8, p: 1, dkLen: 32 });

export function encrypt(plain: Uint8Array, passphrase: string): Uint8Array {
  const salt = randomBytes(16);
  const nonce = randomBytes(12);
  const ct = gcm(deriveKey(passphrase, salt), nonce).encrypt(plain);
  const out = new Uint8Array(HEADER + ct.length);
  out.set(MAGIC, 0);
  out.set(salt, 4);
  out.set(nonce, 20);
  out.set(ct, HEADER);
  return out;
}

export function decrypt(blob: Uint8Array, passphrase: string): Uint8Array {
  // A GCM tag is 16 bytes, so anything shorter than the header plus a tag cannot be a backup.
  if (blob.length < HEADER + 16 || MAGIC.some((b, i) => blob[i] !== b)) throw new BackupError('corrupt');
  try {
    return gcm(deriveKey(passphrase, blob.slice(4, 20)), blob.slice(20, HEADER)).decrypt(blob.slice(HEADER));
  } catch {
    throw new BackupError('wrong-passphrase');
  }
}
// ponytail: scrypt in pure JS takes ~1–2 s on a phone; acceptable for a manual action. Switch to
// react-native-quick-crypto if it ever matters.
