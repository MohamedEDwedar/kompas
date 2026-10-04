import { storeLabel, storeShort } from '../storeName';

test('a list store is shown by its display name, never as its merchant key', () => {
  expect(storeLabel('name:ah - jan linders')).toBe('Albert Heijn');
  expect(storeShort('name:ah - jan linders')).toBe('AH');
  expect(storeLabel('ah')).toBe('Albert Heijn');
  expect(storeLabel('name:aldi cul029')).toBe('Aldi');
  expect(storeLabel('name:oost-west supermarkt b')).toBe('Oost-West Supermarkt B');
  expect(storeLabel('iban:NL91')).toBe('Nl91');
  expect(storeLabel('name:OOST-WEST SUPERMARKT B')).toBe('Oost-West Supermarkt B'); // as the Shops screen words a key
});

test('storeLabel: the shop own display name first, then the chain label, then the title-cased key', () => {
  const names = { 'name:oost-west supermarkt b': 'Oost en West' };
  expect(storeLabel('name:oost-west supermarkt b', names)).toBe('Oost en West');
  expect(storeLabel('name:oost-west supermarkt b')).toBe('Oost-West Supermarkt B');
  expect(storeLabel('name:ah - jan linders', names)).toBe('Albert Heijn');
  expect(storeLabel('name:andere winkel', names)).toBe('Andere Winkel');
  expect(storeShort('name:oost-west supermarkt b', names)).toBe('Oost en West');
});
