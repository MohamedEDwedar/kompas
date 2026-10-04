import { gcm } from '@noble/ciphers/aes.js';
import { randomBytes } from '@noble/hashes/utils.js';
import { Directory, File, Paths } from 'expo-file-system';
import { secretKey } from '../../keys';
import { secretStore } from '../../registry';
import type { LargeSecretStore } from '../../types';

// Secrets too large for the keystore (the bank RSA key, build spec §16.3): AES-256-GCM under a random key
// that itself lives in the keystore, written to documents/secrets/<name>.enc. Pure JS (@noble), like backups.
const b64 = (b: Uint8Array) => btoa(String.fromCharCode(...b));
const unb64 = (s: string) => Uint8Array.from(atob(s), (c) => c.charCodeAt(0));

export function encryptGcm(key: Uint8Array, plain: string): string {
  const iv = randomBytes(12);
  const sealed = gcm(key, iv).encrypt(new TextEncoder().encode(plain));
  // noble appends the 16-byte tag to the ciphertext; keep them apart in the payload.
  return JSON.stringify({ iv: b64(iv), tag: b64(sealed.slice(-16)), content: b64(sealed.slice(0, -16)) });
}

export function decryptGcm(key: Uint8Array, payload: string): string {
  const { iv, tag, content } = JSON.parse(payload) as { iv: string; tag: string; content: string };
  const sealed = new Uint8Array([...unb64(content), ...unb64(tag)]);
  return new TextDecoder().decode(gcm(key, unb64(iv)).decrypt(sealed)); // throws on a wrong key or tampering
}

async function aesKey(): Promise<Uint8Array> {
  const store = secretStore();
  let k = await store.get(secretKey.aesKey);
  if (!k) {
    k = b64(randomBytes(32));
    await store.set(secretKey.aesKey, k);
  }
  return unb64(k);
}

const fileOf = (name: string) => new File(Paths.document, 'secrets', `${name}.enc`);

export const encryptedFile: LargeSecretStore = {
  async put(name, value) {
    const dir = new Directory(Paths.document, 'secrets');
    if (!dir.exists) dir.create({ intermediates: true });
    fileOf(name).write(encryptGcm(await aesKey(), value));
  },
  async get(name) {
    const f = fileOf(name);
    if (!f.exists) return null;
    return decryptGcm(await aesKey(), await f.text());
  },
  async delete(name) {
    const f = fileOf(name);
    if (f.exists) f.delete();
  },
};
