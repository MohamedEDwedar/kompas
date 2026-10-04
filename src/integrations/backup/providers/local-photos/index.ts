import { Directory, File, Paths } from 'expo-file-system';
import type { PhotoVault } from '../../types';

// ponytail: the ImageStore (adapter conversions 3.9) replaces this.
// Receipt photos live under the app's documents directory as `receipts/<file>` (receipts.image_path).
const receiptsDir = () => new Directory(Paths.document, 'receipts');

export const localPhotos: PhotoVault = {
  // Photos sit directly under receipts/ (older builds) or in a year folder (receipts/<year>/…, capture.ts).
  async readAll() {
    const dir = receiptsDir();
    if (!dir.exists) return [];
    const found: { path: string; file: File }[] = [];
    for (const e of dir.list()) {
      if (e instanceof File) found.push({ path: `receipts/${e.name}`, file: e });
      else if (e instanceof Directory && /^\d{4}$/.test(e.name)) {
        for (const f of e.list()) if (f instanceof File) found.push({ path: `receipts/${e.name}/${f.name}`, file: f });
      }
    }
    return Promise.all(found.map(async ({ path, file }) => ({ path, bytes: await file.bytes() })));
  },
  async writeAll(files) {
    if (files.length === 0) return;
    const dir = receiptsDir();
    if (!dir.exists) dir.create({ intermediates: true });
    for (const f of files) {
      const rel = f.path.replace(/^receipts\//, '');
      const slash = rel.indexOf('/');
      const parent = slash > 0 ? new Directory(dir, rel.slice(0, slash)) : dir;
      if (!parent.exists) parent.create({ intermediates: true });
      const file = new File(parent, slash > 0 ? rel.slice(slash + 1) : rel);
      if (file.exists) file.delete();
      file.create();
      file.write(f.bytes);
    }
  },
};
