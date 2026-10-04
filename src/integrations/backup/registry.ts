import cfg from '../../../config/backup.json';
import { imageStore } from '../images/registry';
import type { BackupStore, DatabaseSnapshot, PhotoVault } from './types';

// AGENTS.md §6: the one place that knows the adapters, required lazily so tests and the web build never load
// expo-file-system unless that adapter is the configured one.
const STORES: Record<string, () => BackupStore> = {
  folder: () => require('./providers/folder').folderStore,
  memory: () => require('./providers/memory').createMemoryBackupStore(),
};
const overrides: { store?: BackupStore; db?: DatabaseSnapshot; photos?: PhotoVault } = {};
let cached: BackupStore | null = null;

export function backupStore(): BackupStore {
  if (overrides.store) return overrides.store;
  if (!cached) {
    const make = STORES[cfg.store];
    if (!make) throw new Error(`unknown backup store: ${cfg.store}`);
    cached = make();
  }
  return cached;
}
export const photoVault = (): PhotoVault => overrides.photos ?? { readAll: () => imageStore().readAll(), writeAll: (f) => imageStore().writeAll(f) };
export function databaseSnapshot(): DatabaseSnapshot {
  if (overrides.db) return overrides.db;
  const { replaceDb, scrubSerialized, serializeDb } = require('../../data/db') as typeof import('../../data/db');
  return { serialize: () => serializeDb('kompas.db'), scrub: (b, sql) => scrubSerialized(b, sql), replace: (b) => replaceDb('kompas.db', b) };
}

/** Tests only: replace the default instance's ports; call with no argument to restore the real adapters. */
export function __setBackupForTests(o: typeof overrides = {}): void {
  for (const k of Object.keys(overrides)) delete overrides[k as keyof typeof overrides];
  Object.assign(overrides, o);
}
