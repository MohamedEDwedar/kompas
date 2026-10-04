// The device side of backups: receipt photos are read from and written back to receipts/ and its year folders
// (capture.ts stores them as receipts/<year>/<uuid>.jpg). An in-memory expo-file-system stands in for the phone.
const mockFs = new Map<string, Uint8Array>(); // path relative to the documents folder → bytes
const mockDirs = new Set<string>();

jest.mock('expo-file-system', () => {
  const join = (...p: string[]) => p.filter(Boolean).join('/');
  class File {
    path: string;
    constructor(...parts: (string | { path: string })[]) { this.path = join(...parts.map((p) => (typeof p === 'string' ? p : p.path))); }
    get name() { return this.path.split('/').pop()!; }
    get exists() { return mockFs.has(this.path); }
    async bytes() { return mockFs.get(this.path)!; }
    create() {
      const parent = this.path.split('/').slice(0, -1).join('/');
      if (!mockDirs.has(parent)) throw new Error(`no folder ${parent}`); // as on the phone
      mockFs.set(this.path, new Uint8Array());
    }
    delete() { mockFs.delete(this.path); }
    write(b: Uint8Array) { mockFs.set(this.path, b); }
  }
  class Directory {
    path: string;
    constructor(...parts: (string | { path: string })[]) { this.path = join(...parts.map((p) => (typeof p === 'string' ? p : p.path))); }
    get name() { return this.path.split('/').pop()!; }
    get exists() { return mockDirs.has(this.path); }
    create() { const segs = this.path.split('/'); for (let i = 1; i <= segs.length; i++) mockDirs.add(segs.slice(0, i).join('/')); }
    list() {
      const kids = new Map<string, File | Directory>();
      const pre = `${this.path}/`;
      for (const d of mockDirs) if (d.startsWith(pre) && !d.slice(pre.length).includes('/')) kids.set(d, new Directory(d));
      for (const f of mockFs.keys()) if (f.startsWith(pre) && !f.slice(pre.length).includes('/')) kids.set(f, new File(f));
      return [...kids.values()];
    }
  }
  return { File, Directory, Paths: { document: { path: 'doc' } } };
});
jest.mock('expo-secure-store', () => ({}));
jest.mock('expo-updates', () => ({}));

import { localPhotos } from '../providers/local-photos';

beforeEach(() => { mockFs.clear(); mockDirs.clear(); });

const put = (path: string, byte: number) => {
  const segs = `doc/${path}`.split('/');
  for (let i = 1; i < segs.length; i++) mockDirs.add(segs.slice(0, i).join('/'));
  mockFs.set(`doc/${path}`, new Uint8Array([byte]));
};

test('readAll includes the photos in year folders, not only the ones directly under receipts/', async () => {
  put('receipts/old.jpg', 1);
  put('receipts/2026/a1b2.jpg', 2);
  put('receipts/2025/c3d4-2.jpg', 3);
  put('receipts/notes/skip.jpg', 4); // not a year folder
  const got = (await localPhotos.readAll()).map((f) => [f.path, f.bytes[0]]).sort();
  expect(got).toEqual([['receipts/2025/c3d4-2.jpg', 3], ['receipts/2026/a1b2.jpg', 2], ['receipts/old.jpg', 1]]);
});

test('writeAll puts a year-folder photo back in its year folder', async () => {
  await localPhotos.writeAll([{ path: 'receipts/2026/a1b2.jpg', bytes: new Uint8Array([9]) }, { path: 'receipts/old.jpg', bytes: new Uint8Array([8]) }]);
  expect(mockFs.get('doc/receipts/2026/a1b2.jpg')?.[0]).toBe(9);
  expect(mockFs.get('doc/receipts/old.jpg')?.[0]).toBe(8);
});
