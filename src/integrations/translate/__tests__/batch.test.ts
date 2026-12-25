import { packTexts } from '../batch';

const LIMITS = { maxPerRequest: 100, maxCharsPerRequest: 5000 };
const sizes = (texts: string[]) => packTexts(texts, LIMITS).map((b) => b.length);

test('a request holds at most 100 texts and 5,000 characters, in order', () => {
  expect(sizes(Array.from({ length: 250 }, (_, i) => `t${i}`))).toEqual([100, 100, 50]);
  expect(sizes(Array.from({ length: 100 }, () => 'x'.repeat(500)))).toEqual(Array.from({ length: 10 }, () => 10));
  const texts = ['a'.repeat(3000), 'b'.repeat(2000), 'c', 'd'.repeat(4999)];
  expect(packTexts(texts, LIMITS)).toEqual([[texts[0], texts[1]], [texts[2], texts[3]]]);
  expect(packTexts(texts, LIMITS).flat()).toEqual(texts);
});
test('a text that is too long alone goes alone, and nothing gives no request', () => {
  expect(sizes(['a', 'x'.repeat(6000), 'b'])).toEqual([1, 1, 1]);
  expect(packTexts([], LIMITS)).toEqual([]);
});
