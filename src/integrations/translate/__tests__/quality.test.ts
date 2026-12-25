import { borderline, flagsOf } from '../quality';

test('a clean translation raises no flag', () => {
  expect(flagsOf({ kind: 'tx_text', source: 'Huur van september ⟦1⟧', output: 'Rent for September ⟦1⟧' })).toEqual([]);
});
test('output equal to the input is flagged, whatever the case and the placeholders', () => {
  expect(flagsOf({ kind: 'tx_text', source: 'Hotel', output: 'Hotel' })).toEqual(['unchanged']);
  expect(flagsOf({ kind: 'tx_text', source: 'Hotel ⟦1⟧', output: '⟦1⟧ hotel' })).toEqual(['unchanged']);
});
test('a code, an abbreviation in capitals or a unit that survives is flagged', () => {
  expect(flagsOf({ kind: 'order_line', source: 'Melk halfvol 2L', output: 'Milk semi-skimmed 2L' })).toEqual(['code']);
  expect(flagsOf({ kind: 'order_line', source: 'Kaas 500G', output: 'Cheese 500G' })).toEqual(['code']);
  expect(flagsOf({ kind: 'order_line', source: 'Bestelling XYZ', output: 'Order XYZ' })).toEqual(['code']);
});
test('a kept-back name or number is no code: it stands behind a placeholder', () => {
  expect(flagsOf({ kind: 'tx_text', source: 'Betaling bij ⟦1⟧ voor boodschappen ⟦2⟧', output: 'Payment at ⟦1⟧ for groceries ⟦2⟧' })).toEqual([]);
  expect(flagsOf({ kind: 'order_line', source: 'Verse melk 12 stuks', output: 'Fresh milk 12 pieces' })).toEqual([]); // a bare number is no code
});
test('a word the till cut off is flagged on a receipt line only', () => {
  expect(flagsOf({ kind: 'receipt_line', source: 'AH HALFV MELK VERSE', output: 'AH SEMI-S MILK FRESH' })).toEqual(expect.arrayContaining(['cut']));
  expect(flagsOf({ kind: 'tx_text', source: 'HALFV melk verse boter', output: 'semi milk fresh butter' })).not.toContain('cut');
  expect(flagsOf({ kind: 'receipt_line', source: 'APPELSAP VERSE GEPERST BIO', output: 'Orange juice fresh pressed organic' })).not.toContain('cut');
});
test('a receipt line of three words or fewer is flagged, four is not', () => {
  expect(flagsOf({ kind: 'receipt_line', source: 'Verse volle melk', output: 'Fresh whole milk' })).toEqual(['short']);
  expect(flagsOf({ kind: 'receipt_line', source: 'Verse volle melk ⟦1⟧', output: 'Fresh whole milk ⟦1⟧' })).toEqual(['short']);
  expect(flagsOf({ kind: 'receipt_line', source: 'Verse volle melk uit Friesland', output: 'Fresh whole milk from Friesland' })).toEqual([]);
  expect(flagsOf({ kind: 'tx_text', source: 'Verse volle melk', output: 'Fresh whole milk' })).toEqual([]);
});
test('borderline: two words or fewer, or half of the output shared with the input', () => {
  expect(borderline({ kind: 'tx_text', source: 'Huur september', output: 'Rent September' })).toBe(true);
  expect(borderline({ kind: 'tx_text', source: 'Maandelijkse bijdrage voor de sportschool', output: 'Monthly contribution for the gym' })).toBe(false);
  expect(borderline({ kind: 'tx_text', source: 'Bol.com bestelling retour ontvangen', output: 'Bol.com order retour received' })).toBe(true);
});
