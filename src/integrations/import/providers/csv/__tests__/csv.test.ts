import { ImportError } from '../../../types';
import { decodeStatement } from '../../../decode';
import { importerFor } from '../../../registry';
import { csvRows, parseCsv } from '..';

// Synthetic exports in each bank's documented layout; example IBANs with valid check digits, no real data.
const ING = [
  '\uFEFF"Datum","Naam / Omschrijving","Rekening","Tegenrekening","Code","Af Bij","Bedrag (EUR)","Mutatiesoort","Mededelingen","Saldo na mutatie","Tag"',
  '"20260530","Albert Heijn 1234","NL69INGB0123456789","","BA","Af","23,45","Betaalautomaat","Pasvolgnr: 001 30-05-2026 14:10 Transactie: 12A3B4 Term: AB123C Valutadatum: 30-05-2026","1.476,55",""',
  '"20260529","Werkgever B.V.","NL69INGB0123456789","NL91ABNA0417164300","OV","Bij","2.450,00","Overschrijving","Naam: Werkgever B.V. Omschrijving: Salaris mei, 2026 IBAN: NL91ABNA0417164300 Valutadatum: 29-05-2026","1.500,00",""',
  '"20260528","Ziggo Services BV","NL69INGB0123456789","NL39RABO0300065264","IC","Af","52,00","Incasso","Naam: Ziggo Services BV Omschrijving: ""Factuur"" 123 Kenmerk: 123 Machtiging ID: Z1 Valutadatum: 27-05-2026","-950,00",""',
  '',
].join('\r\n');

test('ING: Af/Bij gives the sign, the value date comes from Mededelingen, the newest row (first) gives the balance', () => {
  expect(importerFor(ING)?.id).toBe('csv');
  const [s] = parseCsv(ING);
  expect([s.iban, s.currency, s.namespace, s.closingBalanceCents, s.closingBalanceDate]).toEqual(['NL69INGB0123456789', 'EUR', 'csv:ing', 147655, '2026-05-30']);
  expect(s.entries).toHaveLength(3);
  expect(s.entries[0]).toEqual({
    iban: 'NL69INGB0123456789', bookingDate: '2026-05-30', valueDate: '2026-05-30', amountCents: -2345, currency: 'EUR', counterpartyName: 'Albert Heijn 1234', counterpartyIban: null,
    descriptionRaw: 'Betaalautomaat · Pasvolgnr: 001 30-05-2026 14:10 Transactie: 12A3B4 Term: AB123C Valutadatum: 30-05-2026', externalRef: null, needsReview: false,
  });
  expect(s.entries[1]).toMatchObject({ amountCents: 245000, counterpartyName: 'Werkgever B.V.', counterpartyIban: 'NL91ABNA0417164300' });
  expect(s.entries[1].descriptionRaw).toContain('Salaris mei, 2026');
  expect(s.entries[2]).toMatchObject({ bookingDate: '2026-05-28', valueDate: '2026-05-27', amountCents: -5200, counterpartyIban: 'NL39RABO0300065264' });
  expect(s.entries[2].descriptionRaw).toContain('Omschrijving: "Factuur" 123');
});

test('ING semicolon export without the balance column', () => {
  const csv = '"Datum";"Naam / Omschrijving";"Rekening";"Tegenrekening";"Code";"Af Bij";"Bedrag (EUR)";"Mutatiesoort";"Mededelingen"\n"20260530";"Shop; Veghel";"NL69INGB0123456789";"";"BA";"Af";"1234,50";"Betaalautomaat";""\n';
  const [s] = parseCsv(csv);
  expect(s.entries[0]).toMatchObject({ amountCents: -123450, counterpartyName: 'Shop; Veghel', valueDate: '2026-05-30', descriptionRaw: 'Betaalautomaat' });
  expect(s.closingBalanceCents).toBeNull();
});

const RABO_HEAD = '"IBAN/BBAN","Munt","BIC","Volgnr","Datum","Rentedatum","Bedrag","Saldo na trn","Tegenrekening IBAN/BBAN","Naam tegenpartij","Naam uiteindelijke partij","Naam initiërende partij","BIC tegenpartij","Code","Batch ID","Transactiereferentie","Machtigingskenmerk","Incassant ID","Betalingskenmerk","Omschrijving-1","Omschrijving-2","Omschrijving-3","Reden retour","Oorspr bedrag","Oorspr munt","Koers"';
const RABO = [
  RABO_HEAD,
  '"NL44RABO0123456789","EUR","RABONL2U","000000000000012345","2026-05-28","2026-05-27","-52,00","+948,00","NL20INGB0001234567","Ziggo Services BV","","","INGBNL2A","ei","","","Z1","NL12ZZZ123456780000","","Factuur 123","mei 2026","","","","",""',
  '"NL44RABO0123456789","EUR","RABONL2U","000000000000012346","2026-05-29","2026-05-29","+2450,00","+3398,00","NL91ABNA0417164300","Werkgever B.V.","","","ABNANL2A","cb","","","","","","Salaris, mei","","","","","",""',
  '"NL44RABO0123456789","EUR","RABONL2U","000000000000012347","2026-05-30","2026-05-30","-1.023,45","+2374,55","","Mediamarkt Veghel","","","","bc","","","","","","Betaalautomaat 14:10 pasnr. 001","","","","","",""',
].join('\n');

test('Rabobank: signed comma amounts, Volgnr as the reference, Omschrijving-1..3 joined, the last row gives the balance', () => {
  expect(importerFor(RABO)?.id).toBe('csv');
  const [s] = parseCsv(RABO);
  expect([s.iban, s.namespace, s.closingBalanceCents, s.closingBalanceDate]).toEqual(['NL44RABO0123456789', 'csv:rabobank', 237455, '2026-05-30']);
  expect(s.entries[0]).toEqual({
    iban: 'NL44RABO0123456789', bookingDate: '2026-05-28', valueDate: '2026-05-27', amountCents: -5200, currency: 'EUR', counterpartyName: 'Ziggo Services BV', counterpartyIban: 'NL20INGB0001234567',
    descriptionRaw: 'Factuur 123 mei 2026', externalRef: '000000000000012345', needsReview: false,
  });
  expect(s.entries[1]).toMatchObject({ amountCents: 245000, counterpartyName: 'Werkgever B.V.', descriptionRaw: 'Salaris, mei', externalRef: '000000000000012346' });
  expect(s.entries[2]).toMatchObject({ amountCents: -102345, counterpartyIban: null, counterpartyName: 'Mediamarkt Veghel' });
});

test('decodeStatement: UTF-8 as is, a latin-1 Rabobank file byte by byte', () => {
  const text = `${RABO_HEAD}\n"NL44RABO0123456789","EUR","RABONL2U","1","2026-05-30","2026-05-30","-3,50","+10,00","","Café de Kroon","","","","bc","","","","","","Koffie","","","","","",""\n`;
  expect(decodeStatement(new Uint8Array(Buffer.from(text, 'utf8')))).toBe(text);
  const latin1 = new Uint8Array(Buffer.from(text, 'latin1'));
  expect(new TextDecoder().decode(latin1)).toContain('\uFFFD');
  const decoded = decodeStatement(latin1);
  expect(decoded).toBe(text);
  expect(parseCsv(decoded)[0].entries[0]).toMatchObject({ counterpartyName: 'Café de Kroon', amountCents: -350 });
});

test('bunq: a decimal comma or a decimal dot, decided per file', () => {
  const comma = [
    '"Date";"Interest Date";"Amount";"Account";"Counterparty";"Name";"Description"',
    '"2026-05-30";"2026-05-30";"-12,34";"NL23BUNQ0123456789";"";"Albert Heijn";"Card payment; Albert Heijn 1234 Veghel"',
    '"2026-05-29";"2026-05-29";"1.250,00";"NL23BUNQ0123456789";"NL91ABNA0417164300";"Werkgever B.V.";"Salaris"',
    '"2026-05-28";"2026-05-27";"-52,00";"NL23BUNQ0123456789";"NL39RABO0300065264";"Ziggo Services BV";"SEPA direct debit Factuur 123"',
  ].join('\n');
  expect(importerFor(comma)?.id).toBe('csv');
  const [s] = parseCsv(comma);
  expect([s.iban, s.namespace, s.closingBalanceCents]).toEqual(['NL23BUNQ0123456789', 'csv:bunq', null]);
  expect(s.entries.map((e) => e.amountCents)).toEqual([-1234, 125000, -5200]);
  expect(s.entries[0]).toMatchObject({ counterpartyName: 'Albert Heijn', counterpartyIban: null, descriptionRaw: 'Card payment; Albert Heijn 1234 Veghel', externalRef: null });
  expect(s.entries[2]).toMatchObject({ bookingDate: '2026-05-28', valueDate: '2026-05-27', counterpartyIban: 'NL39RABO0300065264', counterpartyName: 'Ziggo Services BV' });
  const dot = '"Date","Interest Date","Amount","Account","Counterparty","Name","Description"\n"2026-05-30","2026-05-30","-12.34","NL23BUNQ0123456789","","Shop, Veghel","x"\n"2026-05-29","2026-05-29","100","NL23BUNQ0123456789","","Y","y"\n';
  expect(parseCsv(dot)[0].entries.map((e) => [e.amountCents, e.counterpartyName])).toEqual([[-1234, 'Shop, Veghel'], [10000, 'Y']]);
});

test('Revolut: completed rows only, the fee on top, one statement per currency', () => {
  const csv = [
    'Type,Product,Started Date,Completed Date,Description,Amount,Fee,Currency,State,Balance',
    'TOPUP,Current,2026-05-01 09:00:00,2026-05-01 09:00:05,Top-up by *1234,100.00,0.00,EUR,COMPLETED,100.00',
    'CARD_PAYMENT,Current,2026-05-02 12:00:00,2026-05-03 08:00:00,"Bakkerij Jansen, Veghel",-4.50,0.00,EUR,COMPLETED,95.50',
    'ATM,Current,2026-05-04 10:00:00,2026-05-04 10:00:01,Cash at Euronet,-50.00,1.75,EUR,COMPLETED,43.75',
    'CARD_PAYMENT,Current,2026-05-05 10:00:00,,Pending shop,-9.99,0.00,EUR,PENDING,',
    'TRANSFER,Current,2026-05-06 10:00:00,2026-05-06 10:00:00,To J Smith,-20.00,0.00,GBP,COMPLETED,30.00',
  ].join('\n');
  expect(importerFor(csv)?.id).toBe('csv');
  const [eur, gbp] = parseCsv(csv);
  expect([eur.iban, eur.currency, eur.namespace, eur.closingBalanceCents, eur.closingBalanceDate]).toEqual(['REVOLUT-EUR', 'EUR', 'csv:revolut', 4375, '2026-05-04']);
  expect(eur.entries.map((e) => [e.bookingDate, e.amountCents, e.counterpartyName])).toEqual([
    ['2026-05-01', 10000, 'Top-up by *1234'], ['2026-05-03', -450, 'Bakkerij Jansen, Veghel'], ['2026-05-04', -5175, 'Cash at Euronet'],
  ]);
  expect(eur.entries[1]).toMatchObject({ valueDate: '2026-05-03', counterpartyIban: null, descriptionRaw: 'CARD_PAYMENT · Bakkerij Jansen, Veghel', externalRef: null });
  expect([gbp.iban, gbp.currency, gbp.closingBalanceCents, gbp.entries[0].amountCents]).toEqual(['REVOLUT-GBP', 'GBP', 3000, -2000]);
});

test('Triodos: headerless, Debet/Credit gives the sign', () => {
  const csv = [
    '"30-05-2026","NL70TRIO0123456789","23,45","Debet","Albert Heijn 1234","","BA","Betaalautomaat 14:10 pasnr. 001","1.476,55"',
    '"29-05-2026","NL70TRIO0123456789","2.450,00","Credit","Werkgever B.V.","NL91ABNA0417164300","OV","Salaris mei, 2026","1.500,00"',
    '"28-05-2026","NL70TRIO0123456789","52,00","Debet","Ziggo Services BV","NL39RABO0300065264","IC","Incasso ""Factuur 123""","-950,00"',
  ].join('\n');
  expect(importerFor(csv)?.id).toBe('csv');
  const [s] = parseCsv(csv);
  expect([s.iban, s.namespace, s.closingBalanceCents, s.closingBalanceDate]).toEqual(['NL70TRIO0123456789', 'csv:triodos', 147655, '2026-05-30']);
  expect(s.entries.map((e) => [e.bookingDate, e.amountCents, e.counterpartyName, e.counterpartyIban, e.descriptionRaw])).toEqual([
    ['2026-05-30', -2345, 'Albert Heijn 1234', null, 'Betaalautomaat 14:10 pasnr. 001'],
    ['2026-05-29', 245000, 'Werkgever B.V.', 'NL91ABNA0417164300', 'Salaris mei, 2026'],
    ['2026-05-28', -5200, 'Ziggo Services BV', 'NL39RABO0300065264', 'Incasso "Factuur 123"'],
  ]);
});

test('ASN Bank: headerless 19 columns, balance before the row, an unquoted comma in the description put back', () => {
  const csv = [
    "28-05-2026,NL57ASNB0123456789,NL39RABO0300065264,Ziggo Services BV,,,,EUR,1000.00,EUR,-52.00,28-05-2026,27-05-2026,8810,INC,12345678,,'Factuur 123 mei',1",
    "29-05-2026,NL57ASNB0123456789,NL91ABNA0417164300,Werkgever B.V.,Straat 1,1234AB,Veghel,EUR,948.00,EUR,2450.00,29-05-2026,29-05-2026,8840,OVB,12345679,,'Salaris mei, 2026',1",
    `30-05-2026,NL57ASNB0123456789,,,,,,EUR,3398.00,EUR,-23.45,30-05-2026,30-05-2026,8888,BEA,12345680,,"'Albert Heijn 1234>VEGHEL, 30.05.26 14:10'",1`,
  ].join('\r\n');
  expect(importerFor(csv)?.id).toBe('csv');
  const [s] = parseCsv(csv);
  expect([s.iban, s.namespace, s.closingBalanceCents, s.closingBalanceDate]).toEqual(['NL57ASNB0123456789', 'csv:asn', 337455, '2026-05-30']);
  expect(s.entries[0]).toEqual({
    iban: 'NL57ASNB0123456789', bookingDate: '2026-05-28', valueDate: '2026-05-27', amountCents: -5200, currency: 'EUR', counterpartyName: 'Ziggo Services BV', counterpartyIban: 'NL39RABO0300065264',
    descriptionRaw: 'INC · Factuur 123 mei', externalRef: '12345678', needsReview: false,
  });
  expect(s.entries[1]).toMatchObject({ amountCents: 245000, descriptionRaw: 'OVB · Salaris mei, 2026', externalRef: '12345679' });
  expect(s.entries[2]).toMatchObject({ amountCents: -2345, counterpartyName: null, counterpartyIban: null, descriptionRaw: 'BEA · Albert Heijn 1234>VEGHEL, 30.05.26 14:10' });
});

test('an unknown CSV is not sniffed; a malformed amount, sign or date throws', () => {
  expect(importerFor('"Foo","Bar"\n"1","2"\n')).toBeNull();
  expect(importerFor('Date,Amount\n2026-05-30,1.00\n')).toBeNull();
  expect(() => parseCsv('"Foo","Bar"\n"1","2"\n')).toThrow(ImportError);
  const ing = (amount: string, afBij = 'Af', datum = '20260530') => `"Datum","Naam / Omschrijving","Rekening","Tegenrekening","Code","Af Bij","Bedrag (EUR)","Mutatiesoort","Mededelingen"\n"${datum}","X","NL69INGB0123456789","","BA","${afBij}","${amount}","",""\n`;
  expect(parseCsv(ing('0,05'))[0].entries[0].amountCents).toBe(-5);
  expect(parseCsv(ing('0,00'))[0].entries[0].amountCents).toBe(0); // not -0
  for (const bad of ['12.34', '12,345', '-12,34', '1,2,3', 'abc', '']) expect(() => parseCsv(ing(bad))).toThrow(/malformed: amount/);
  expect(() => parseCsv(ing('1,00', 'Plus'))).toThrow(/malformed/);
  expect(() => parseCsv(ing('1,00', 'Af', '20261332'))).toThrow(/malformed: date/);
  // A row cut short (one column missing) is refused, not half-read.
  expect(() => parseCsv(`${ing('1,00')}"20260530","X","NL69INGB0123456789","","BA","Af","1,00",""\n`)).toThrow(/malformed: row/);
  expect(() => parseCsv('Type,Product,Started Date,Completed Date,Description,Amount,Fee,Currency,State,Balance\nTOPUP,Current,2026-05-01,2026-05-01,x,1.234,0,EUR,COMPLETED,1\n')).toThrow(/malformed: amount/);
});

test('csvRows: quotes, doubled quotes, separators and newlines inside quotes, CRLF, BOM, trailing blank line', () => {
  expect(csvRows('\uFEFFa,"b,c","d ""e"""\r\n"f\ng",,h\r\n\r\n', ',')).toEqual([['a', 'b,c', 'd "e"'], ['f\ng', '', 'h']]);
  expect(() => csvRows('"a,b', ',')).toThrow(ImportError);
});
