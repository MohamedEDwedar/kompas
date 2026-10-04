import { receiptPath, targetLongestEdge, resizeFor, receiptImageFiles } from '../../receipts/capture';

jest.mock('expo-file-system', () => ({ Paths: { document: { uri: 'file:///docs/' } }, File: jest.fn(), Directory: jest.fn() }));

test('receipt path is per year and uuid, -2 for the second part', () => {
  expect(receiptPath(new Date('2026-09-13T12:00:00+02:00'), 'abc')).toBe('receipts/2026/abc.jpg');
  expect(receiptPath(new Date('2026-09-13T12:00:00+02:00'), 'abc', 1)).toBe('receipts/2026/abc.jpg');
  expect(receiptPath(new Date('2026-09-13T12:00:00+02:00'), 'abc', 2)).toBe('receipts/2026/abc-2.jpg');
});
test('long receipts get 2000 px', () => {
  expect(targetLongestEdge(12)).toBe(1600);
  expect(targetLongestEdge(30)).toBe(1600);
  expect(targetLongestEdge(31)).toBe(2000);
  expect(targetLongestEdge(null)).toBe(1600);
});
test('the longest edge is the one resized, and a small photo is never enlarged', () => {
  expect(resizeFor(3000, 4000, 1600)).toEqual({ height: 1600 });
  expect(resizeFor(4000, 3000, 1600)).toEqual({ width: 1600 });
  expect(resizeFor(900, 1200, 1600)).toBeNull();
  expect(resizeFor(1600, 1600, 1600)).toBeNull();
});
test('deleting a receipt removes the second photo too', () => {
  expect(receiptImageFiles('file:///docs/receipts/2026/abc.jpg')).toEqual(['file:///docs/receipts/2026/abc.jpg', 'file:///docs/receipts/2026/abc-2.jpg']);
  expect(receiptImageFiles('receipts/2026/abc.jpg')).toEqual(['receipts/2026/abc.jpg', 'receipts/2026/abc-2.jpg']);
  expect(receiptImageFiles('content://media/external/images/12')).toEqual(['content://media/external/images/12']);
});
