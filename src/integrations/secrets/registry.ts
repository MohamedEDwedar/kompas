import cfg from '../../../config/secrets.json';
import { log } from '@/lib/log';
import type { LargeSecretStore, SecretStore } from './types';

// AGENTS.md §6: the one place that knows the adapters. Required lazily so tests and the web build never load
// expo-secure-store or expo-file-system unless that adapter is the configured one.
const STORES: Record<string, () => SecretStore> = {
  keystore: () => require('./providers/keystore').keystore,
  memory: () => require('./providers/memory').memory,
};
const LARGE: Record<string, () => LargeSecretStore> = {
  'encrypted-file': () => require('./providers/encrypted-file').encryptedFile,
  memory: () => require('./providers/memory').memory,
};

let store: SecretStore | null = null;
let large: LargeSecretStore | null = null;

export function secretStore(): SecretStore {
  if (!store) {
    const make = STORES[cfg.store];
    if (!make) throw new Error(`unknown secret store: ${cfg.store}`);
    store = make();
  }
  return store;
}
export function largeSecretStore(): LargeSecretStore {
  if (!large) {
    const make = LARGE[cfg.large];
    if (!make) throw new Error(`unknown large secret store: ${cfg.large}`);
    large = make();
  }
  return large;
}
export function __setSecretStoreForTests(s: SecretStore | null, l: LargeSecretStore | null = null): void { store = s; large = l; }

/** A keystore failure means "no value": the one place that decides so, and logs it (by name, never the value) so it is diagnosable. */
export async function readSecretOrNull<T>(what: string, read: () => Promise<T | null>): Promise<T | null> {
  try { return await read(); } catch (e) { log.warn('secret read failed', { what, err: String(e) }); return null; }
}
