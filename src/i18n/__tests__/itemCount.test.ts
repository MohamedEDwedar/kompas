import { itemCount } from '../compose';

// The share import sheet showed "1 items" (and "1 artikelen"): one item reads as a singular in every language.
test('one item is singular in en, nl and ar; more are plural', () => {
  expect(itemCount(1, 'en')).toBe('1 item');
  expect(itemCount(1, 'nl')).toBe('1 artikel');
  expect(itemCount(1, 'ar')).toBe('صنف واحد');
  expect(itemCount(4, 'en')).toBe('4 items');
  expect(itemCount(4, 'nl')).toBe('4 artikelen');
});
