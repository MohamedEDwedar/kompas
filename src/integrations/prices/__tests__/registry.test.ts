import { priceSources, priceStoreLabel, priceStoreOf } from '../registry';
import { listStoreId, listStoreIds, priceStoreHint } from '../chains';

test('a store name maps to a price store through the receipt descriptors, then the chains in config', () => {
  expect(priceStoreOf('Albert Heijn')).toBe('ah');
  expect(priceStoreOf('PLUS Veghel')).toBe('plus');
  expect(priceStoreOf('Bakkerij Jansen')).toBeNull();
  expect(priceStoreLabel('plus')).toBe('Plus');
  expect(priceStoreLabel('zzz')).toBe('zzz');
});
test('the configured sources are the enabled adapters', () => { expect(priceSources().map((s) => s.id)).toEqual(['ah', 'lidl', 'jumbo', 'checkjebon', 'receipts']); });

test('the Dutch chains with no receipt adapter map from their names, and a name that only starts like one does not', () => {
  for (const [name, id] of [['Aldi Cul029', 'aldi'], ['Vomar Voordeelmarkt', 'vomar'], ['Hoogvliet Veghel', 'hoogvliet'], ['Coop Centrum', 'coop'], ['Spar City', 'spar'], ['EkoPlaza', 'ekoplaza'], ['Deka Markt', 'dekamarkt'], ['DekaMarkt Uden', 'dekamarkt'], ['Poiesz', 'poiesz'], ['Dirk van den Broek', 'dirk']]) expect(priceStoreOf(name)).toBe(id);
  expect(priceStoreLabel('aldi')).toBe('Aldi');
  for (const name of ['Sparnaay', 'Aldiana Travel', 'Coopmans', 'Plusminus']) expect(priceStoreOf(name)).toBeNull();
});

// Clarity C11: the words of the stores sheet say where a shop's prices come from, and only what is so.
test('the hint of a shop: the app for Albert Heijn, the own receipts for Lidl, the price file and the receipts for the shops the file still has', () => {
  expect(priceStoreHint('ah')).toBe('shop app signed in · offers included');
  expect(priceStoreHint('lidl')).toBe('Lidl Plus offers · prices from your own receipts');
  expect(['spar', 'poiesz'].map(priceStoreHint)).toEqual(['price file and your receipts', 'price file and your receipts']);
  expect(['plus', 'dirk', 'aldi', 'vomar', 'hoogvliet'].map(priceStoreHint)).toEqual([null, null, null, null, null]);
});

test('a merchant key reads as its name; one chain is one list store, a store with no chain keeps its key', () => {
  expect(priceStoreOf('name:ah - jan linders')).toBe('ah');
  expect(listStoreId({ key: 'name:ah - jan linders', name: 'AH - Jan Linders' })).toBe('ah');
  expect(listStoreIds([{ key: 'name:albert heijn', name: 'Albert Heijn' }, { key: 'name:ah eindhoven', name: 'AH Eindhoven' }, { key: 'name:oost-west supermarkt b', name: 'Oost-West Supermarkt B' }]))
    .toEqual(['ah', 'name:oost-west supermarkt b']);
});
