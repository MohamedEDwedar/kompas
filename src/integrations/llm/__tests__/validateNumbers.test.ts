import { amountsIn, validateNumbers } from '../validateNumbers';

// Build spec §27.7: every euro amount in model prose must be a number the input carried.
test('reads Dutch and English euro amounts as cents, sign dropped', () => {
  expect(amountsIn('Je gaf € 41,20 uit, − € 14 minder en €1.234,56 in totaal.')).toEqual([4120, 1400, 123456]);
  expect(amountsIn('You spent €46.50 and € 1,234.56 and € 12.')).toEqual([4650, 123456, 1200]);
  expect(amountsIn('geen bedragen')).toEqual([]);
});

// English first (Task 4): the model is given amounts in the owner's language notation and quotes them back that way.
test('reads Arabic amounts, Arabic-Indic or Latin digits, as cents', () => {
  expect(amountsIn('الفجوة ٤٦ يورو، وتنخفض ١٬٢٣٤٫٥٦ يورو و−14٫50\u00a0يورو.')).toEqual([4600, 123456, 1450]);
  expect(validateNumbers('الفجوة ٤٧ يورو.', { gap_cents: 4600 })).toBe(false);
  expect(validateNumbers('الفجوة ٤٦ يورو.', { gap_cents: 4600 })).toBe(true);
});

test('passes when every amount is in the input (exact, or the app\'s whole-euro rounding)', () => {
  const input = { gap_cents: 4600, cut: [{ key: 'uiteten', delta_cents: -1450 }], label: 'Kleding', income: '€ 3.200' };
  expect(validateNumbers('Het gat is € 46; uit eten gaat € 14,50 omlaag.', input)).toBe(true);
  expect(validateNumbers('Uit eten gaat € 15 omlaag van € 3.200.', input)).toBe(true);
  expect(validateNumbers('Dat scheelt € 999.', input)).toBe(false);
  expect(validateNumbers('Het gat is € 47.', input)).toBe(false);
  expect(validateNumbers('Geen bedragen hier.', input)).toBe(true);
});
