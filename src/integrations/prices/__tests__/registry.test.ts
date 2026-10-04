import { priceSources, priceStoreLabel, priceStoreOf } from '../registry';

test('a store name maps to a price store through the receipt descriptors, then the chains in config', () => {
  expect(priceStoreOf('Albert Heijn')).toBe('ah');
  expect(priceStoreOf('PLUS Veghel')).toBe('plus');
  expect(priceStoreOf('Bakkerij Jansen')).toBeNull();
  expect(priceStoreLabel('plus')).toBe('Plus');
  expect(priceStoreLabel('zzz')).toBe('zzz');
});
test('no source is configured yet', () => { expect(priceSources()).toEqual([]); });
