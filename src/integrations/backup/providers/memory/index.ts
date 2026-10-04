import { BackupStoreError, type BackupStore } from '../../types';

/** In-memory store for tests: refs are `memory://<dest>/<name>`. */
export function createMemoryBackupStore(dest = 'memory://backups'): BackupStore & { files: Map<string, { bytes: Uint8Array; modifiedAt: number }> } {
  const files = new Map<string, { bytes: Uint8Array; modifiedAt: number }>();
  let clock = 0;
  return {
    files,
    pickDestination: async () => dest,
    list: async (d) => [...files].filter(([ref]) => ref.startsWith(`${d}/`)).map(([ref, f]) => ({ name: ref.slice(d.length + 1), ref, bytes: f.bytes.length, modifiedAt: f.modifiedAt })),
    write: async (d, name, bytes) => { const ref = `${d}/${name}`; files.set(ref, { bytes, modifiedAt: ++clock }); return ref; },
    read: async (ref) => { const f = files.get(ref); if (!f) throw new BackupStoreError('not-found'); return f.bytes; },
    delete: async (ref) => { files.delete(ref); },
  };
}
