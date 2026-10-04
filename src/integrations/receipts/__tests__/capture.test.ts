import { receiptPath, targetLongestEdge, resizeFor, receiptImageFiles } from '../../images/naming';

jest.mock('expo-file-system', () => ({ Paths: { document: { uri: 'file:///docs/' } }, File: jest.fn(), Directory: jest.fn() }));

test('receipt path is per year and uuid', () => {
  expect(receiptPath(new Date('2026-09-13T12:00:00+02:00'), 'abc')).toBe('receipts/2026/abc.jpg');
  expect(receiptPath(new Date('2026-09-13T12:00:00+02:00'), 'abc', 2)).toBe('receipts/2026/abc-2.jpg');
});
test('long receipts get 2000 px', () => {
  expect(targetLongestEdge(12)).toBe(1600);
  expect(targetLongestEdge(31)).toBe(2000);
  expect(targetLongestEdge(null)).toBe(1600);
});
test('the longest edge is the one resized, and a small photo is never enlarged', () => {
  expect(resizeFor(3000, 4000, 1600)).toEqual({ height: 1600 });
  expect(resizeFor(4000, 3000, 1600)).toEqual({ width: 1600 });
  expect(resizeFor(900, 1200, 1600)).toBeNull();
});

test('a receipt stores its first photo; deleting it removes the second photo too', () => {
  expect(receiptImageFiles('file:///docs/receipts/2026/abc.jpg')).toEqual(['file:///docs/receipts/2026/abc.jpg', 'file:///docs/receipts/2026/abc-2.jpg']);
  expect(receiptImageFiles('content://media/external/images/12')).toEqual(['content://media/external/images/12']);
});

test('preprocess normalises, then stores under the year path through the image store; vision reads through the store', async () => {
  const { createMemoryImageStore } = require('@/integrations/images/providers/memory');
  const { __setImageStoreForTests } = require('@/integrations/images/registry');
  const { imageStore } = require('@/integrations/images/registry');
  const s = createMemoryImageStore({ 'file:///norm.jpg': new Uint8Array([5]) });
  __setImageStoreForTests(s);
  const proc = jest.spyOn(require('@/integrations/images/providers/manipulator').manipulator, 'normalise').mockResolvedValue({ uri: 'file:///norm.jpg', width: 1200, height: 1600 });
  const { preprocess } = require('../capture');
  const out = await preprocess('file:///raw.jpg', { longestEdge: 1600, now: new Date('2026-09-13T12:00:00+02:00'), uuid: 'abc', part: 2, width: 3000, height: 4000 });
  expect(proc).toHaveBeenCalledWith('file:///raw.jpg', { resize: { height: 1600 }, quality: 0.85 });
  expect(out).toEqual({ uri: 'mem://receipts/2026/abc-2.jpg', path: 'receipts/2026/abc-2.jpg', width: 1200, height: 1600 });
  expect(await imageStore().base64(out.uri)).toBe('BQ==');
  __setImageStoreForTests();
  proc.mockRestore();
});
