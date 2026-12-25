import { prepare } from '@/integrations/translate/mask';
import { bankFreeText, bankItem, type BankRow } from '../bankText';

test('the Omschrijving field is the free text, up to the next label', () => {
  expect(bankFreeText('SEPA Overboeking · IBAN: NL•• •••• 9876 · Naam: Woningstichting · Omschrijving: Huur september')).toBe('Huur september');
  expect(bankFreeText('Naam: Woningstichting   Omschrijving: Huur september Kenmerk: 12345')).toBe('Huur september');
  expect(bankFreeText('Omschrijving: Huur september · Kenmerk: 12345')).toBe('Huur september');
  expect(bankFreeText('OMSCHRIJVING: HUUR SEPTEMBER KENMERK: 12345')).toBe('HUUR SEPTEMBER');
});

test.each(['Kenmerk: 12345', 'Machtiging: NL1', 'Machtiging ID: Z1', 'Incassant: NL12ZZZ1', 'IBAN: NL91ABNA0417164300', 'BIC: ABNANL2A', 'Naam: J. de Vries', 'Datum: 12-09-2026', 'Valutadatum: 12-09-2026', 'Referentie: X', 'Betalingskenmerk: 1', 'Kosten: 0,50', 'Kaartnummer: **3308', 'Land: NLD', 'Volgnummer: 012', 'Tegenrekening: NL1'])(
  'nothing from the field after it: %s',
  (next) => expect(bankFreeText(`SEPA Overboeking Naam: Jan de Boer Omschrijving: Huur september ${next}`)).toBe('Huur september'),
);

test('a structured line gives its /REMI/ field: ABN AMRO, ING and Rabobank', () => {
  expect(bankFreeText('/TRTP/SEPA OVERBOEKING/IBAN/NL91ABNA0417164300/BIC/ABNANL2A/NAME/J de Vries/REMI/Huur september/EREF/NOTPROVIDED')).toBe('Huur september');
  expect(bankFreeText('/EREF/Z-123//MARF/Z1//CNTP/NL20INGB0001234567/INGBNL2A/Ziggo Services BV///REMI/USTD//Factuur 123 mei 2026/')).toBe('Factuur 123 mei 2026');
  expect(bankFreeText('/EREF/NOTPROVIDED//ORDP//NAME/Werkgever B.V./ADDR/Straat 1 Veghel//REMI/Salaris, mei/2026')).toBe('Salaris, mei/2026');
});

test('a CAMT row holds the text and the structured part: the structured part is read', () => {
  expect(bankFreeText('SEPA OVERBOEKING · /TRTP/SEPA OVERBOEKING/IBAN/NL91ABNA0417164300/NAME/J de Vries/REMI/Huur september/EREF/X')).toBe('Huur september');
});

test('a payment request: the whole field, and the masking keeps the person and the account back', () => {
  const text = bankFreeText('/TRTP/iDEAL/IBAN/NL44ABNA0000000001/NAME/AAB INZ TIKKIE/REMI/Tikkie ID 000400000001, Boodschappen huis, Sanne de Boer, NL12INGB0001234567/EREF/X');
  expect(text).toBe('Tikkie ID 000400000001, Boodschappen huis, Sanne de Boer, NL12INGB0001234567');
  expect(prepare('tx_text', text).source).toBe('Tikkie ID ⟦1⟧, Boodschappen huis, ⟦2⟧, ⟦3⟧');
});

test('an empty field is empty, it does not become the next one', () => {
  expect(bankFreeText('Naam: Jan de Boer Omschrijving: Kenmerk: 12345 IBAN: NL91ABNA0417164300')).toBe('');
  expect(bankFreeText('Naam: Jan de Boer Omschrijving:')).toBe('');
});

test('a card line has none, nor a line without a label or without the field', () => {
  expect(bankFreeText('BEA, Betaalpas   VOORBEELDWINKEL 12 DORPSTAD,PAS001   NR:AAAA11, 01.01.26/10:00   DORPSTAD')).toBe('');
  expect(bankFreeText('BEA, Google Pay  Shop 12 City   NR:00000001, 01.01.26/10:00   CITY, LAND: NLD   KAARTNUMMER: **0000')).toBe('');
  expect(bankFreeText('Naam: Jan Jansen   IBAN: NL91ABNA0417164300')).toBe('');
  expect(bankFreeText('/TRTP/SEPA OVERBOEKING/IBAN/NL91ABNA0417164300/NAME/J de Vries/EREF/X')).toBe('');
  expect(bankFreeText('J de Vries huur september')).toBe(''); // no label: nobody has read such a row yet
  expect(bankFreeText('')).toBe('');
});

test('bankItem: the name in the text and the name of the row must both be a company’s; whose the text is goes with it', () => {
  const row = (over: Partial<BankRow>): BankRow => ({ descriptionRaw: 'SEPA Overboeking · Omschrijving: Huur januari', source: 'camt', counterpartyName: 'Winkel Noord B.V.', counterpartyIban: null, merchantKey: 'winkel noord', commitmentId: null, commitmentDetected: null, ...over });
  const T: [Partial<BankRow>, unknown][] = [
    [{}, { kind: 'tx_text', raw: 'Huur januari', known: ['Winkel Noord B.V.', 'Winkel Noord B.V.'], person: false }],
    [{ descriptionRaw: 'SEPA Overboeking · Naam: Winkel Noord B.V. · Omschrijving: Huur januari' }, { kind: 'tx_text', raw: 'Huur januari', known: ['Winkel Noord B.V.', 'Winkel Noord B.V.'], person: false }],
    [{ descriptionRaw: 'SEPA Overboeking · Naam: Kees Voorbeeld · Omschrijving: Huur januari' }, null],
    [{ counterpartyName: 'Kees Voorbeeld', descriptionRaw: 'SEPA Overboeking · Naam: Winkel Noord B.V. · Omschrijving: Huur januari' }, null],
    [{ counterpartyName: 'Kees Voorbeeld', commitmentId: 3 }, { kind: 'tx_text', raw: 'Huur januari', known: ['Kees Voorbeeld', 'Kees Voorbeeld'], person: true }],
    [{ counterpartyName: 'Kees Voorbeeld', commitmentId: 3, commitmentDetected: '{"seen":3}' }, null],
    [{ source: 'manual' }, null],
    [{ merchantKey: '' }, null], // not read yet: nobody knows whom it is with
  ];
  for (const [over, expected] of T) expect(bankItem(row(over))).toEqual(expected);
});
