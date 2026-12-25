import { itemName } from '../itemName';
const fig = { name: 'Vijgen vers', canonicalName: 'vijg', nameEn: 'Fresh figs', nameAr: 'تين طازج' };
test('a translated product shows in the language with the print under it', () => {
  expect(itemName(fig, 'en')).toEqual({ main: 'Fresh figs', printed: 'Vijgen vers' });
  expect(itemName(fig, 'ar')).toEqual({ main: 'تين طازج', printed: 'Vijgen vers' });
  expect(itemName(fig, 'nl')).toEqual({ main: 'Vijg', printed: 'Vijgen vers' });
  expect(itemName({ ...fig, name: 'Vijg' }, 'nl')).toEqual({ main: 'Vijg', printed: null });
});
test('no product or no AI: the word list, then the print; never empty', () => {
  expect(itemName({ name: 'Kinder jurk', canonicalName: null, nameEn: null, nameAr: null }, 'en')).toEqual({ main: 'Kinder jurk', printed: null });
  expect(itemName({ name: 'Halfvolle melk 1,5L', canonicalName: null, nameEn: null, nameAr: null }, 'en')).toEqual({ main: 'Semi-skimmed milk 1.5L', printed: null });
});
test('the shops own words (deposit, stamps, bonus, deposit return) follow the app language; the code stays', () => {
  const n = (name: string, lang: 'en' | 'nl' | 'ar') => itemName({ name, canonicalName: null, nameEn: null, nameAr: null }, lang).main;
  expect(n('Statiegeld', 'en')).toBe('Deposit');
  expect(n('Koopzegels', 'en')).toBe('Stamps');
  expect(n('Bonus 12345', 'en')).toBe('Bonus offer 12345');
  expect(n('Emballage', 'ar')).toBe('استرجاع الوديعة');
  expect(n('Statiegeld', 'nl')).toBe('Statiegeld');
  expect(n('Bonus 12345', 'nl')).toBe('Bonus 12345');
});
test('a product not translated yet falls back to the word list in English', () => {
  expect(itemName({ name: 'Halfvolle melk 1,5L', canonicalName: 'halfvolle melk', nameEn: null, nameAr: null }, 'en')).toEqual({ main: 'Semi-skimmed milk 1.5L', printed: null });
});
test('a line without a product: its translation with what was received; the owner can have every line as it was received', () => {
  const lamp = { name: 'Bureaulamp', canonicalName: null, nameEn: null, nameAr: null };
  const shown = { text: 'Desk lamp', original: 'Bureaulamp' };
  expect(itemName(lamp, 'en', { shown })).toEqual({ main: 'Desk lamp', printed: 'Bureaulamp' });
  expect(itemName(lamp, 'en', { shown: { text: 'Bureaulamp', original: null } })).toEqual({ main: 'Bureaulamp', printed: null });
  expect(itemName(lamp, 'en', { shown, original: true })).toEqual({ main: 'Bureaulamp', printed: null });
  expect(itemName(fig, 'en', { original: true })).toEqual({ main: 'Vijgen vers', printed: null });
  expect(itemName(fig, 'en', { shown })).toEqual({ main: 'Fresh figs', printed: 'Vijgen vers' }); // the product's name goes first
});
