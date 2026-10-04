import { Directory, File, Paths } from 'expo-file-system';
import { ImageStoreError, type ImageStore } from '../../types';

// Photos live under the app's documents directory as receipts/<year>/<uuid>[-2].jpg, or directly under receipts/
// (older builds); paths are relative inside the store, a full uri (a picked photo) is used as given.
const isUri = (p: string) => /^[a-z][a-z0-9+.-]*:\/\//i.test(p);
const fileOf = (p: string) => (isUri(p) ? new File(p) : new File(Paths.document, p));
const fail = (e: unknown) => new ImageStoreError(/ENOSPC|no space|not enough space/i.test(String(e)) ? 'no-space' : 'failed');

// Makes the parent folder, clears the target, lets `fill` write it.
function place(fill: (target: File) => void, path: string): File {
  const slash = path.lastIndexOf('/');
  const parent = slash > 0 ? new Directory(Paths.document, path.slice(0, slash)) : new Directory(Paths.document);
  if (!parent.exists) parent.create({ intermediates: true });
  const target = new File(Paths.document, path);
  if (target.exists) target.delete();
  fill(target);
  return target;
}

export const documents: ImageStore = {
  async save(tmpUri, path) {
    try {
      const target = place((t) => new File(tmpUri).move(t), path);
      return { uri: target.uri, path };
    } catch (e) {
      throw fail(e);
    }
  },
  async base64(p) {
    const f = fileOf(p);
    if (!f.exists) throw new ImageStoreError('not-found');
    try {
      return await f.base64();
    } catch (e) {
      throw fail(e);
    }
  },
  async delete(p) {
    try {
      const f = fileOf(p);
      if (f.exists) f.delete();
    } catch (e) {
      throw fail(e);
    }
  },
  async exists(p) {
    try {
      return fileOf(p).exists;
    } catch {
      return false;
    }
  },
  // Photos sit directly under receipts/ (older builds) or in a year folder (receipts/<year>/...).
  async readAll() {
    try {
      const dir = new Directory(Paths.document, 'receipts');
      if (!dir.exists) return [];
      const found: { path: string; file: File }[] = [];
      for (const e of dir.list()) {
        if (e instanceof File) found.push({ path: `receipts/${e.name}`, file: e });
        else if (e instanceof Directory && /^\d{4}$/.test(e.name)) {
          for (const f of e.list()) if (f instanceof File) found.push({ path: `receipts/${e.name}/${f.name}`, file: f });
        }
      }
      return await Promise.all(found.map(async ({ path, file }) => ({ path, bytes: await file.bytes() })));
    } catch (e) {
      throw fail(e);
    }
  },
  async writeAll(files) {
    try {
      for (const f of files) {
        place((t) => {
          t.create();
          t.write(f.bytes);
        }, f.path);
      }
    } catch (e) {
      throw fail(e);
    }
  },
};
