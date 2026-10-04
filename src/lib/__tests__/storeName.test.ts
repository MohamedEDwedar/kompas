import { storeName, storeShort } from '../storeName';

test('a list store is shown by its display name, never as its merchant key', () => {
  expect(storeName('name:ah - jan linders')).toBe('Albert Heijn');
  expect(storeShort('name:ah - jan linders')).toBe('AH');
  expect(storeName('ah')).toBe('Albert Heijn');
  expect(storeName('name:aldi cul029')).toBe('Aldi');
  expect(storeName('name:oost-west supermarkt b')).toBe('Oost-West Supermarkt B');
  expect(storeName('iban:NL91')).toBe('NL91');
});
