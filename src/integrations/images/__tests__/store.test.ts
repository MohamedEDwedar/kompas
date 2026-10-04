import { createMemoryImageStore } from '../providers/memory';
import { ImageStoreError, type ImageStore } from '../types';

// An in-memory expo-file-system: enough of File/Directory/Paths for the documents adapter.
const mockFs = new Map<string, Uint8Array>(); // uri -> bytes
const mockDirs = new Set<string>();
jest.mock('expo-file-system', () => {
  const join = (parent: unknown, parts: string[]) =>
    [typeof parent === 'string' ? parent : (parent as { uri: string }).uri, ...parts].join('/').replace(/([^:/])\/{2,}/g, '$1/').replace(/\/$/, '');
  class File {
    uri: string;
    constructor(parent: unknown, ...parts: string[]) {
      this.uri = parts.length ? join(parent, parts) : (parent as string);
    }
    get name() {
      return this.uri.split('/').pop()!;
    }
    get exists() {
      return mockFs.has(this.uri);
    }
    create() {
      mockFs.set(this.uri, new Uint8Array());
    }
    write(b: Uint8Array) {
      mockFs.set(this.uri, b);
    }
    async bytes() {
      return mockFs.get(this.uri)!;
    }
    async base64() {
      return Buffer.from(mockFs.get(this.uri)!).toString('base64');
    }
    delete() {
      if (!mockFs.delete(this.uri)) throw new Error('missing');
    }
    move(to: File) {
      mockFs.set(to.uri, mockFs.get(this.uri)!);
      mockFs.delete(this.uri);
    }
  }
  class Directory {
    uri: string;
    constructor(parent: unknown, ...parts: string[]) {
      this.uri = join(parent, parts);
    }
    get name() {
      return this.uri.split('/').pop()!;
    }
    get exists() {
      return mockDirs.has(this.uri);
    }
    create() {
      for (let d = this.uri; d.length > 'file:///docs'.length; d = d.slice(0, d.lastIndexOf('/'))) mockDirs.add(d); // intermediates
    }
    list() {
      const prefix = `${this.uri}/`;
      const out: (File | Directory)[] = [];
      for (const u of mockFs.keys()) if (u.startsWith(prefix) && !u.slice(prefix.length).includes('/')) out.push(new File(u));
      for (const d of mockDirs) if (d.startsWith(prefix) && !d.slice(prefix.length).includes('/')) out.push(new Directory(d));
      return out;
    }
  }
  return { File, Directory, Paths: { document: 'file:///docs' } };
});

function contract(name: string, make: () => { store: ImageStore; seed: (tmp: string, b: Uint8Array) => void }) {
  describe(name, () => {
    test('save moves under a relative path; base64, exists, delete, readAll/writeAll round-trip', async () => {
      const { store: s, seed } = make();
      seed('/tmp/a.jpg', new Uint8Array([1, 2, 3]));
      const saved = await s.save('/tmp/a.jpg', 'receipts/2026/u1.jpg');
      expect(saved.path).toBe('receipts/2026/u1.jpg');
      expect(await s.exists(saved.path)).toBe(true);
      expect(await s.exists(saved.uri)).toBe(true);
      expect(await s.base64(saved.path)).toBe('AQID');
      expect(await s.readAll()).toEqual([{ path: 'receipts/2026/u1.jpg', bytes: new Uint8Array([1, 2, 3]) }]);
      await s.delete(saved.path);
      await s.delete(saved.path); // twice: missing is fine
      expect(await s.exists(saved.path)).toBe(false);
    });
    test('saving over an existing path replaces it', async () => {
      const { store: s, seed } = make();
      seed('/tmp/a.jpg', new Uint8Array([1]));
      seed('/tmp/b.jpg', new Uint8Array([2]));
      await s.save('/tmp/a.jpg', 'receipts/2026/u.jpg');
      await s.save('/tmp/b.jpg', 'receipts/2026/u.jpg');
      expect(await s.readAll()).toEqual([{ path: 'receipts/2026/u.jpg', bytes: new Uint8Array([2]) }]);
    });
    test('base64 of a missing image is a not-found error', async () => {
      const { store: s } = make();
      await expect(s.base64('receipts/2026/none.jpg')).rejects.toMatchObject({ kind: 'not-found' });
      await expect(s.base64('receipts/2026/none.jpg')).rejects.toBeInstanceOf(ImageStoreError);
    });
    test('writeAll restores nested year folders and legacy flat files', async () => {
      const { store: s } = make();
      await s.writeAll([
        { path: 'receipts/2025/x.jpg', bytes: new Uint8Array([9]) },
        { path: 'receipts/old.jpg', bytes: new Uint8Array([8]) },
      ]);
      const all = (await s.readAll()).sort((a, b) => a.path.localeCompare(b.path));
      expect(all).toEqual([
        { path: 'receipts/2025/x.jpg', bytes: new Uint8Array([9]) },
        { path: 'receipts/old.jpg', bytes: new Uint8Array([8]) },
      ]);
    });
  });
}

contract('memory', () => {
  const m = createMemoryImageStore();
  return { store: m, seed: (tmp, b) => m.seed(tmp, b) };
});

contract('documents', () => {
  mockFs.clear();
  mockDirs.clear();
  const { documents } = require('../providers/documents');
  return {
    store: documents as ImageStore,
    seed: (tmp, b) => {
      mockFs.set(tmp, b);
    },
  };
});

test('documents readAll only follows year folders under receipts/', async () => {
  mockFs.clear();
  mockDirs.clear();
  const { documents } = require('../providers/documents');
  mockDirs.add('file:///docs/receipts');
  mockDirs.add('file:///docs/receipts/notayear');
  mockFs.set('file:///docs/receipts/notayear/z.jpg', new Uint8Array([1]));
  expect(await documents.readAll()).toEqual([]);
});

test('documents readAll wraps a failing read in ImageStoreError', async () => {
  mockFs.clear();
  mockDirs.clear();
  const { documents } = require('../providers/documents');
  mockDirs.add('file:///docs/receipts');
  mockFs.set('file:///docs/receipts/a.jpg', new Uint8Array([1]));
  const { File } = require('expo-file-system');
  const orig = File.prototype.bytes;
  File.prototype.bytes = async () => {
    throw new Error('boom');
  };
  await expect(documents.readAll()).rejects.toMatchObject({ kind: 'failed' });
  File.prototype.bytes = orig;
});

// A restored database can carry any receipts.image_path: the store reaches only files inside the documents directory.
test.each(['../kompas.db', 'receipts/../../kompas.db', 'receipts\\..\\x.jpg', '/data/user/0/app/x.jpg', 'file:///other/x.jpg', 'file:///docs/../other/x.jpg', 'file:///docs/%2e%2e/x.jpg', ''])(
  'documents refuses the path %j (nothing is read, deleted or written)',
  async (bad) => {
    mockFs.clear();
    mockDirs.clear();
    const { documents } = require('../providers/documents');
    mockFs.set('file:///other/x.jpg', new Uint8Array([1]));
    mockFs.set('/tmp/a.jpg', new Uint8Array([2]));
    await expect(documents.delete(bad)).rejects.toMatchObject({ kind: 'failed' });
    await expect(documents.base64(bad)).rejects.toMatchObject({ kind: 'failed' });
    await expect(documents.save('/tmp/a.jpg', bad)).rejects.toMatchObject({ kind: 'failed' });
    await expect(documents.writeAll([{ path: bad, bytes: new Uint8Array([3]) }])).rejects.toMatchObject({ kind: 'failed' });
    expect(await documents.exists(bad)).toBe(false);
    expect([...mockFs.keys()].sort()).toEqual(['/tmp/a.jpg', 'file:///other/x.jpg']);
  },
);
