import fs from 'node:fs';
import { importerFor, statementImporters } from '../index';
import { parseMt940 } from '../mt940';

const sta = fs.readFileSync('tests/fixtures/mt940/abnamro.sta', 'utf8');

test('sniffs CAMT by its namespace and MT940 by the :20: tag; anything else is refused', () => {
  expect(importerFor('<?xml version="1.0"?><Document xmlns="urn:iso:std:iso:20022:tech:xsd:camt.053.001.02">')?.id).toBe('camt053');
  expect(importerFor(':20:ABN AMRO BANK NV\n:25:NL91ABNA0417161234')?.id).toBe('mt940');
  expect(importerFor(sta)?.id).toBe('mt940');
  expect(importerFor('hello')).toBeNull();
  expect(importerFor('hello', 'mt940')?.id).toBe('mt940');
  expect(statementImporters.map((i) => i.id)).toEqual(['camt053', 'mt940', 'csv']);
});

test('parses the ABN AMRO MT940 fixture into statements like the CAMT parser', () => {
  const [s] = parseMt940(sta);
  expect([s.iban, s.currency, s.closingBalanceCents, s.closingBalanceDate]).toEqual(['NL91ABNA0417161234', 'EUR', 284230, '2026-09-24']);
  expect(s.entries).toHaveLength(6);
  expect(s.entries[0]).toMatchObject({ iban: 'NL91ABNA0417161234', bookingDate: '2026-09-12', valueDate: '2026-09-12', amountCents: -6742, externalRef: null, descriptionRaw: 'BEA, Betaalpas ALBERT HEIJN 1633 VEGHEL,PAS123 NR:8H2K3L, 12.09.26/14:31' });
  expect(s.entries[2]).toMatchObject({ amountCents: -5200, externalRef: '2609100000001', counterpartyName: 'Ziggo Services BV', counterpartyIban: 'NL00INGB0000012345' });
  expect(s.entries[2].descriptionRaw).toContain('/NAME/Ziggo Services BV/');
  expect(s.entries[3]).toMatchObject({ amountCents: 245000, counterpartyName: 'Werkgever B.V.', bookingDate: '2026-09-24' });
});

test('a :61: with a reversal (RD) and a year-crossing entry date', () => {
  const [s] = parseMt940(':20:X\n:25:NL91ABNA0417161234\n:60F:C261231EUR0,00\n:61:2612310102RD5,00N426NONREF\n:86:terugboeking\n:62F:C261231EUR5,00\n');
  expect(s.entries[0]).toMatchObject({ amountCents: 500, bookingDate: '2027-01-02', valueDate: '2026-12-31' });
});

test('a :61: whose entry date is in the year before its value date', () => {
  const [s] = parseMt940(':20:X\n:25:NL91ABNA0417161234\n:61:2701021231D5,00N426NONREF\n:86:x\n');
  expect(s.entries[0]).toMatchObject({ bookingDate: '2026-12-31', valueDate: '2027-01-02' });
});

// ABN AMRO's own MT940 download (2026): the account as a bare number, statements separated by "-" and a repeated
// "ABNANL2A / 940" header, and two :86: styles — column text ("NAAM: …") and the structured /TRTP/ fields.
const ABN = [
  'ABNANL2A', '940', 'ABNANL2A', ':20:ABN AMRO BANK NV', ':25:417164300', ':28:12601/1', ':60F:D260505EUR2,37',
  ':61:2605060506C3,N658NONREF',
  ':86:SEPA IDEAL/WERO                 IBAN: NL04ADYB2017400157', 'BIC: ADYBNL2A                    NAAM: DIERGAARDE.BLIJDORP', 'OMSCHRIJVING: J37FGHF3 KENMERK: 01-05-2026 16:08',
  ':61:2605060506D87,34N526NONREF',
  ':86:BEA, Google Pay                 Lidl 109 Veghel', 'NR:87105686, 30.05.26/14:10     VEGHEL', 'KAARTNUMMER: **3308',
  ':62F:C260506EUR0,63', '-', 'ABNANL2A', '940', 'ABNANL2A', ':20:ABN AMRO BANK NV', ':25:417164300', ':60F:C260506EUR0,63',
  ':61:2605290529D300,N658NONREF',
  ':86:/TRTP/iDEAL/WERO/IBAN/NL13ABNA0506417344/BIC/ABNANL2A/NAME/ELZAYA', 'T VIA TIKKIE/REMI/001254342961 PERSONAL/EREF/01-07-2026 10:44',
  ':62F:D260529EUR299,37', '-', '',
].join('\r\n');

test('ABN AMRO MT940: the bare account number becomes its IBAN, both :86: styles name the counterparty', () => {
  const ss = parseMt940(ABN);
  expect(ss.map((s) => s.iban)).toEqual(['NL91ABNA0417164300', 'NL91ABNA0417164300']);
  const [a, b, c] = ss.flatMap((s) => s.entries);
  expect(a).toMatchObject({ amountCents: 300, counterpartyName: 'DIERGAARDE.BLIJDORP', counterpartyIban: 'NL04ADYB2017400157' });
  expect(b).toMatchObject({ amountCents: -8734, counterpartyName: null, counterpartyIban: null });
  expect(b.descriptionRaw).toMatch(/^BEA, Google Pay\s+Lidl 109 Veghel NR:87105686, 30\.05\.26\/14:10\s+VEGHEL KAARTNUMMER: \*\*3308$/);
  expect(c).toMatchObject({ amountCents: -30000, counterpartyName: 'ELZAYAT VIA TIKKIE', counterpartyIban: 'NL13ABNA0506417344' });
  expect(ss[1].closingBalanceCents).toBe(-29937);
  expect(ss.flatMap((s) => s.entries).some((e) => /ABNANL2A\s+940/.test(e.descriptionRaw))).toBe(false);
});

// ING's MT940: the currency after the IBAN in :25:, /CNTP/<IBAN>/<BIC>/<name>/<city>/ and /REMI/USTD//<text>/, lines
// wrapped at 65 characters mid-text (a space at a wrap is part of the text).
const ING940 = [
  ':20:INGEB', ':25:NL69INGB0123456789EUR', ':28C:1', ':60F:C260527EUR1000,00',
  ':61:260528D52,00NDDTEREF//00000000001005', '/TRCD/01028/',
  ':86:/EREF/ZIGGO-123//MARF/Z1//CSID/NL12ZZZ123456780000//CNTP/NL20INGB', '0001234567/INGBNL2A/Ziggo Services BV///REMI/USTD//Factuur 123 mei', ' 2026/',
  ':61:260530C2450,00NTRFNONREF//00000000001006', '/TRCD/00100/',
  ':86:/CNTP/NL91ABNA0417164300/ABNANL2A/Werkgever B.V./VEGHEL//REMI/USTD//Salaris mei 2026/',
  ':62F:C260530EUR3398,00', '-',
].join('\r\n');

test('ING MT940: the IBAN without its currency, the counterparty from /CNTP/, the text from /REMI/', () => {
  expect(importerFor(ING940)?.id).toBe('mt940');
  const [s] = parseMt940(ING940);
  expect([s.iban, s.currency, s.closingBalanceCents, s.closingBalanceDate]).toEqual(['NL69INGB0123456789', 'EUR', 339800, '2026-05-30']);
  expect(s.entries[0]).toMatchObject({ amountCents: -5200, counterpartyName: 'Ziggo Services BV', counterpartyIban: 'NL20INGB0001234567', descriptionRaw: 'Factuur 123 mei 2026', externalRef: '00000000001005' });
  expect(s.entries[1]).toMatchObject({ amountCents: 245000, counterpartyName: 'Werkgever B.V.', counterpartyIban: 'NL91ABNA0417164300', descriptionRaw: 'Salaris mei 2026' });
});

// Rabobank's MT940: a ":940:" first line, the counterparty IBAN on the :61:'s second line, /BENM/ or /ORDP/ then /NAME/.
const RABO940 = [
  ':940:', ':20:940S260530', ':25:NL44RABO0123456789EUR', ':28C:26103', ':60F:C260527EUR000000001000,00',
  ':61:260528D000000000052,00N544NONREF', 'NL20INGB0001234567',
  ':86:/EREF/ZIGGO-123//MARF/Z1//CSID/NL12ZZZ123456780000//BENM//NAME/Zig', 'go Services BV//REMI/Factuur 123 mei 2026//ISDT/2026-05-28',
  ':61:260529C000000002450,00N541NONREF', 'NL91ABNA0417164300',
  ':86:/EREF/NOTPROVIDED//ORDP//NAME/Werkgever B.V./ADDR/Straat 1 Veghel//REMI/Salaris, mei/2026',
  ':62F:C260529EUR000000003398,00',
].join('\n');

test('Rabobank MT940: /NAME/ after /BENM/ or /ORDP/, the IBAN from the :61:, the text from /REMI/', () => {
  const [s] = parseMt940(RABO940);
  expect([s.iban, s.closingBalanceCents]).toEqual(['NL44RABO0123456789', 339800]);
  expect(s.entries[0]).toMatchObject({ bookingDate: '2026-05-28', amountCents: -5200, counterpartyName: 'Ziggo Services BV', counterpartyIban: 'NL20INGB0001234567', descriptionRaw: 'Factuur 123 mei 2026', externalRef: null });
  expect(s.entries[1]).toMatchObject({ amountCents: 245000, counterpartyName: 'Werkgever B.V.', counterpartyIban: 'NL91ABNA0417164300', descriptionRaw: 'Salaris, mei/2026' });
});

test('every CSV layout is sniffed as csv, after CAMT and MT940', () => {
  const heads = [
    '"Datum";"Naam / Omschrijving";"Rekening";"Tegenrekening";"Code";"Af Bij";"Bedrag (EUR)";"Mutatiesoort";"Mededelingen"',
    '"IBAN/BBAN","Munt","BIC","Volgnr","Datum","Rentedatum","Bedrag","Saldo na trn","Tegenrekening IBAN/BBAN","Naam tegenpartij","Naam uiteindelijke partij","Naam initi\uFFFDrende partij","BIC tegenpartij","Code","Batch ID","Transactiereferentie","Machtigingskenmerk","Incassant ID","Betalingskenmerk","Omschrijving-1","Omschrijving-2","Omschrijving-3"',
    '"Date","Interest Date","Amount","Account","Counterparty","Name","Description"',
    'Type,Product,Started Date,Completed Date,Description,Amount,Fee,Currency,State,Balance',
    '"30-05-2026","NL70TRIO0123456789","23,45","Debet","X","","BA","x","1,00"',
    "30-05-2026,NL57ASNB0123456789,,,,,,EUR,1.00,EUR,-1.00,30-05-2026,30-05-2026,8888,BEA,1,,'x',1",
  ];
  for (const h of heads) expect(importerFor(`${h}\n`)?.id).toBe('csv');
  // A Debet/Credit row from another bank's account is not Triodos.
  expect(importerFor('"30-05-2026","NL69INGB0123456789","23,45","Debet","X","","BA","x"\n')).toBeNull();
});

