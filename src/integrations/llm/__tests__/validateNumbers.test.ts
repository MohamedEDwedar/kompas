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

// Review I3 / M6: the validator failed open — an invented amount it could not see as an amount passed. It now reads the
// currency before or after the number, with or without the Arabic article, as €, EUR, euro, euros, يورو or اليورو, with
// Latin, Arabic-Indic or Persian digits on either side; a digit run next to a currency word that it cannot read rejects
// the prose (fail closed); and a Latin-digit Arabic amount is read whole ("123.45 يورو" is 12345 cents, not 4500).
describe('review I3: invented amounts are rejected in every notation', () => {
  const input = { gap_cents: 12300 };
  test.each([
    ['٥٠٠ اليورو', '١٢٣ اليورو'],
    ['€٥٠٠', '€١٢٣'],
    ['€۵۰۰', '€۱۲۳'],
    ['٥٠٠ €', '١٢٣ €'],
    ['500 €', '123 €'],
    ['يورو ٥٠٠', 'يورو ١٢٣'],
    ['اليورو ٥٠٠', 'اليورو ١٢٣'],
    ['500 euros', '123 euros'],
    ['500 euro', '123 euro'],
    ['EUR 500', 'EUR 123'],
    ['500 EUR', '123 EUR'],
    ['500EUR', '123EUR'],
    ['€\u00a0500', '€\u00a0123'],
    ['\u2066\u061c٥٠٠\u00a0يورو\u2069', '\u2066\u061c١٢٣\u00a0يورو\u2069'],
  ])('%s is rejected, %s accepted', (invented, real) => {
    expect(validateNumbers(`الفجوة ${invented}.`, input)).toBe(false);
    expect(validateNumbers(`الفجوة ${real}.`, input)).toBe(true);
    expect(validateNumbers(`The gap is ${invented}.`, input)).toBe(false);
    expect(validateNumbers(`The gap is ${real}.`, input)).toBe(true);
  });
  test('a digit run next to a currency word that cannot be read rejects the prose', () => {
    expect(validateNumbers('الفجوة ١٢٣٫٤٫٥ يورو.', input)).toBe(false);
    expect(validateNumbers('The gap is € 1.2.3.', input)).toBe(false);
    expect(validateNumbers('The gap is €٫٥.', input)).toBe(false);
    expect(validateNumbers('The gap is € ,5.', input)).toBe(false);
  });
  test('M6: a Latin-digit Arabic amount is read whole', () => {
    expect(amountsIn('123.45 يورو')).toEqual([12345]);
    expect(amountsIn('123٫45 يورو')).toEqual([12345]);
    expect(amountsIn('1٬234٫50 يورو')).toEqual([123450]);
    expect(validateNumbers('الفجوة 123.45 يورو.', { gap_cents: 12345 })).toBe(true);
    expect(validateNumbers('الفجوة 123٫45 يورو.', { gap_cents: 12345 })).toBe(true);
    expect(validateNumbers('الفجوة 123.45 يورو.', { gap_cents: 4500 })).toBe(false);
  });
  test('words that only contain the letters are not currency', () => {
    expect(validateNumbers('Europe had 500 visitors.', input)).toBe(true);
    expect(validateNumbers('A neuro 5 scan, 500 Neuros.', input)).toBe(true);
  });
});
