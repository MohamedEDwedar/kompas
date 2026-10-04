import fs from 'node:fs';
import { createMemoryImageStore } from '../providers/memory';
import { __setImageStoreForTests } from '../registry';

afterEach(() => __setImageStoreForTests());

test('deleting a receipt removes every photo file of it, and a missing file is not an error', async () => {
  const s = createMemoryImageStore({ '/t/1': new Uint8Array([1]), '/t/2': new Uint8Array([2]) });
  __setImageStoreForTests(s);
  await s.save('/t/1', 'receipts/2026/u.jpg');
  await s.save('/t/2', 'receipts/2026/u-2.jpg');
  const { deleteReceiptPhotos } = require('@/hooks/useReceiptWrites');
  await deleteReceiptPhotos('receipts/2026/u.jpg');
  expect(await s.readAll()).toEqual([]);
  await expect(deleteReceiptPhotos('receipts/2026/u.jpg')).resolves.toBeUndefined();
});

test('prune and reset delete photos through the image store, not through backup', () => {
  const src = fs.readFileSync('src/services/history.ts', 'utf8') + fs.readFileSync('src/services/reset.ts', 'utf8');
  expect(src).not.toMatch(/services\/backup|integrations\/backup/);
});

test('backups read and write the photos through the image store', async () => {
  const s = createMemoryImageStore({ 'file:///n.jpg': new Uint8Array([7]) });
  __setImageStoreForTests(s);
  const { photoVault } = require('@/integrations/backup/registry');
  await s.save('file:///n.jpg', 'receipts/2026/a.jpg');
  expect((await photoVault().readAll()).map((f: { path: string }) => f.path)).toEqual(['receipts/2026/a.jpg']);
  await photoVault().writeAll([{ path: 'receipts/2026/b.jpg', bytes: new Uint8Array([1]) }]);
  expect(await s.exists('receipts/2026/b.jpg')).toBe(true);
});

// AGENTS.md §6 / §7: the registry loads adapters on first use, so importing it pulls no native image module.
test('importing the registry loads no adapter; the configured one loads on first use', () => {
  const loaded: string[] = [];
  jest.isolateModules(() => {
    for (const m of ['expo-image-manipulator', 'expo-image-picker', 'expo-file-system']) jest.doMock(m, () => { loaded.push(m); return {}; });
    const r = require('../registry');
    expect(loaded).toEqual([]);
    r.imageProcessor();
    expect(loaded).toEqual(['expo-image-manipulator']);
    r.imageSource();
    expect(loaded).toEqual(['expo-image-manipulator', 'expo-image-picker']);
  });
});
