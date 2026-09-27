import { descriptionParsers, parserFor } from '../index';

test('ABN AMRO card payment: merchant from the BEA line', () => {
  const p = parserFor('ABN AMRO').parse({ remittance: ['BEA, Betaalpas', 'ALBERT HEIJN 1633 VEGHEL,PAS123', 'NR:8H2K3L 12.09.26/14:31'], counterpartyName: null, counterpartyIban: null, bankCode: null });
  expect(p.merchantHint).toBe('ALBERT HEIJN 1633 VEGHEL');
  expect(p.counterpartyName).toBeNull();
  expect(p.descriptionRaw).toBe('BEA, Betaalpas ALBERT HEIJN 1633 VEGHEL,PAS123 NR:8H2K3L 12.09.26/14:31');
});
test('ABN AMRO SEPA incasso: the Naam field wins, IBAN is read', () => {
  const p = parserFor('ABN AMRO').parse({ remittance: ['SEPA Incasso algemeen doorlopend', 'Incassant: NL12ZZZ123', 'Naam: Ziggo Services BV', 'IBAN: NL00INGB0000012345', 'Omschrijving: Factuur 2026-09'], counterpartyName: null, counterpartyIban: null, bankCode: null });
  expect(p.counterpartyName).toBe('Ziggo Services BV');
  expect(p.counterpartyIban).toBe('NL00INGB0000012345');
  expect(p.merchantHint).toBe('Ziggo Services BV');
});
test('structured fields from the bank win over the text', () => {
  const p = parserFor('ABN AMRO').parse({ remittance: ['SEPA Overboeking Naam: WERKGEVER'], counterpartyName: 'Werkgever B.V.', counterpartyIban: 'NL00RABO0000077777', bankCode: null });
  expect([p.counterpartyName, p.counterpartyIban]).toEqual(['Werkgever B.V.', 'NL00RABO0000077777']);
});
test('generic parser uses structured fields; ABN AMRO is matched by name, generic matches everything', () => {
  const p = parserFor('bunq').parse({ remittance: ['Coffee'], counterpartyName: 'Coffee Company', counterpartyIban: 'NL00BUNQ0000000001', bankCode: null });
  expect(p.merchantHint).toBe('Coffee Company');
  expect(p.descriptionRaw).toBe('Coffee');
  expect(parserFor('ABN AMRO Bank').id).toBe('abnamro');
  expect(parserFor('Some Bank').id).toBe('generic');
  expect(descriptionParsers.map((d) => d.id)).toEqual(['abnamro', 'generic']);
  expect(parserFor('bunq').parse({ remittance: [], counterpartyName: null, counterpartyIban: null, bankCode: 'Card payment' }).descriptionRaw).toBe('Card payment');
});
