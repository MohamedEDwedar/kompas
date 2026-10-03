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
  expect(statementImporters.map((i) => i.id)).toEqual(['camt053', 'mt940']);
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
