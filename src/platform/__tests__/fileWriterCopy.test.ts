import { fileWriter } from '../providers/fileWriter';

// Found on two emulators: File.copy finishes after it returns, so a file opened with Kompas was read before its copy existed
// ("This file can't be opened"). The copy is made from the source's bytes, so the file is there when copyToCache resolves.
const mockFiles = new Map<string, Uint8Array>();
jest.mock('expo-file-system', () => {
  const uriOf = (p: any[]) => p.map((x) => (typeof x === 'string' ? x : x.uri)).join('/').replace(/([^:])\/+/g, '$1/');
  class File {
    uri: string;
    constructor(...p: any[]) { this.uri = uriOf(p); }
    get name() { return this.uri.split('/').pop()!; }
    write(b: Uint8Array) { mockFiles.set(this.uri, b.slice()); }
    async bytes() { const b = mockFiles.get(this.uri); if (!b) throw new Error('ENOENT'); return b.slice(); }
    copy(dest: File) { setTimeout(() => mockFiles.set(dest.uri, mockFiles.get(this.uri)!), 20); } // finishes later, like the device
  }
  class Directory { uri: string; exists = true; constructor(...p: any[]) { this.uri = uriOf(p); } create() {} }
  return { File, Directory, Paths: { cache: { uri: 'mem:///cache' } } };
});

test('the copy of an opened file is readable as soon as copyToCache resolves', async () => {
  mockFiles.set('content://x/welcome.kompas', new Uint8Array([1, 2, 3]));
  const copy = await fileWriter.copyToCache('share', 'in-1.kompas', 'content://x/welcome.kompas');
  expect(copy.name).toBe('welcome.kompas');
  expect(Array.from(mockFiles.get(copy.uri) ?? [])).toEqual([1, 2, 3]);
});
