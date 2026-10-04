import { ImageStoreError, type ImageStore } from '../../types';

/** The fake for tests and the web: files live in a map keyed by relative path; `seed` stands in for a camera temp file. */
export function createMemoryImageStore(tmp: Record<string, Uint8Array> = {}): ImageStore & { seed(uri: string, bytes: Uint8Array): void } {
  const tmpFiles = new Map(Object.entries(tmp));
  const files = new Map<string, Uint8Array>();
  const key = (p: string) => (p.startsWith('mem://') ? p.slice('mem://'.length) : p);
  const bytesOf = (p: string) => {
    const b = files.get(key(p));
    if (!b) throw new ImageStoreError('not-found');
    return b;
  };
  return {
    seed: (uri, bytes) => void tmpFiles.set(uri, bytes),
    async save(tmpUri, path) {
      const b = tmpFiles.get(tmpUri);
      if (!b) throw new ImageStoreError('not-found');
      tmpFiles.delete(tmpUri);
      files.set(path, b);
      return { uri: `mem://${path}`, path };
    },
    async base64(p) {
      return Buffer.from(bytesOf(p)).toString('base64');
    },
    async delete(p) {
      files.delete(key(p));
    },
    async exists(p) {
      return files.has(key(p));
    },
    async readAll() {
      return [...files].map(([path, bytes]) => ({ path, bytes }));
    },
    async writeAll(list) {
      for (const f of list) files.set(f.path, f.bytes);
    },
  };
}
