import { nameNorm, extractQuantity, levenshtein } from '../item';

test('name normalisation', () => {
  expect(nameNorm('BIO HV MELK 1L')).toBe('biologisch halfvolle melk');
  expect(nameNorm('Kipfilet 600g')).toBe('kipfilet');
  expect(nameNorm('Bananen  1kg')).toBe('bananen');
  expect(nameNorm('Crème fraîche 125 ml')).toBe('creme fraiche');
  expect(nameNorm('VRS SLAGROOM VV 6ST')).toBe('vers slagroom volle');
  expect(nameNorm('3 x CHIPS PAPRIKA')).toBe('chips paprika');
  expect(nameNorm('2X Cola zero')).toBe('cola zero');
});
test('quantity extraction', () => {
  expect(extractQuantity('Bananen 1kg')).toEqual({ quantity: 1, unit: 'kg' });
  expect(extractQuantity('Cola zero 1,5L')).toEqual({ quantity: 1.5, unit: 'l' });
  expect(extractQuantity('Eieren 6st')).toEqual({ quantity: 6, unit: 'pc' });
  expect(extractQuantity('0,842 kg x 2,49')).toEqual({ quantity: 0.842, unit: 'kg' });
  expect(extractQuantity('Kipfilet 600g')).toEqual({ quantity: 0.6, unit: 'kg' });
  expect(extractQuantity('Room 250 ml')).toEqual({ quantity: 0.25, unit: 'l' });
  expect(extractQuantity('Chips paprika')).toBeNull();
});
test('levenshtein', () => { expect(levenshtein('banaan', 'bananen')).toBe(2); expect(levenshtein('ei', 'ei')).toBe(0); });
