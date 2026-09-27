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
  expect(s.entries[2].descriptionRaw).toContain('Naam: Ziggo Services BV');
  expect(s.entries[3]).toMatchObject({ amountCents: 245000, counterpartyName: 'Werkgever B.V.', bookingDate: '2026-09-24' });
});

test('a :61: with a reversal (RD) and a year-crossing entry date', () => {
  const [s] = parseMt940(':20:X\n:25:NL91ABNA0417161234\n:60F:C261231EUR0,00\n:61:2612310102RD5,00N426NONREF\n:86:terugboeking\n:62F:C261231EUR5,00\n');
  expect(s.entries[0]).toMatchObject({ amountCents: 500, bookingDate: '2027-01-02', valueDate: '2026-12-31' });
});
