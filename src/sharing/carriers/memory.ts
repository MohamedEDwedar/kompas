import type { Carrier } from './types';

/** In-memory carrier for tests only. `modified` is a padded counter, so "since" comparisons sort as text. */
export function memoryCarrier(id = 'memory'): Carrier & { files: Map<string, { bytes: Uint8Array; modified: string }> } {
  const files = new Map<string, { bytes: Uint8Array; modified: string }>();
  let n = 0;
  return {
    id, files,
    async put(name, bytes) { files.set(name, { bytes: bytes.slice(), modified: String(++n).padStart(10, '0') }); },
    async list(prefix, since) {
      return [...files].filter(([k, v]) => k.startsWith(prefix) && (!since || v.modified > since)).map(([name, v]) => ({ name, modified: v.modified }));
    },
    async get(name) {
      const f = files.get(name);
      if (!f) throw new Error('not found');
      return f.bytes.slice();
    },
    async remove(name) { files.delete(name); },
  };
}
