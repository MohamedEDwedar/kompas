import { merchantKey, displayNameFrom, isBusinessName, isTransferNamed, storeKeyForName, stripPii } from '../merchant';
const own = ['NL00ABNA0000001234', 'NL00ABNA0000005678'];
const mk = (descriptionRaw: string, extra: Partial<Parameters<typeof merchantKey>[0]> = {}) => merchantKey({ counterpartyIban: null, counterpartyName: null, descriptionRaw, ownIbans: own, ...extra });

test('BEA: text between Betaalpas and ,PAS; store number and city stripped', () => {
  expect(mk('BEA, Betaalpas   ALBERT HEIJN 1633 VEGHEL,PAS123   NR:8H2K3L, 12.09.26/14:31   VEGHEL')).toBe('name:ALBERT HEIJN');
  expect(mk('BEA, Betaalpas   LIDL 512 VEGHEL,PAS123   NR:1A2B3C, 12.09.26/12:01   VEGHEL')).toBe('name:LIDL');
});
test('Apple Pay prefix stripped', () => { expect(mk('BEA, Apple Pay   COFFEE COMPANY,PAS123   NR:X, 12.09.26/09:12   VEGHEL')).toBe('name:COFFEE COMPANY'); });
test('GEA → atm', () => { expect(mk('GEA, Betaalpas   GELDMAAT VEGHEL,PAS123   NR:X, 12.09.26/09:12')).toBe('atm'); });
test('SEPA incasso: Naam:', () => { expect(mk('SEPA Incasso algemeen doorlopend   Incassant: NL12ZZZ1   Naam: Ziggo Services BV   Machtiging: 1')).toBe('name:ZIGGO SERVICES BV'); });
test('counterparty IBAN wins over the description; own IBAN → transfer', () => {
  expect(mk('SEPA Overboeking   Naam: Woningstichting', { counterpartyIban: 'NL99BANK0000009876' })).toBe('iban:NL99BANK0000009876');
  expect(mk('SEPA Overboeking   Naam: M. Dwedar', { counterpartyIban: 'NL00ABNA0000005678' })).toBe('transfer:own');
});
// Winkels Task 2 (stores spec §2.1): no preset spellings — a new store is named by the title case of its own
// spelling until the owner's model or Jev picks a better one from the owner's own data.
test('display name: title case of the bank\'s own spelling, no preset list', () => {
  expect(displayNameFrom({ counterpartyIban: null, counterpartyName: null, descriptionRaw: 'BEA, Betaalpas   AH TO GO 4412,PAS1   NR:X, 1.1.26/1:00', ownIbans: own })).toBe('Ah To Go');
  expect(displayNameFrom({ counterpartyIban: null, counterpartyName: null, descriptionRaw: 'BEA, Betaalpas   BOL.COM,PAS1   NR:X, 1.1.26/1:00', ownIbans: own })).toBe('Bol.com');
  expect(displayNameFrom({ counterpartyIban: null, counterpartyName: 'Ziggo Services BV', descriptionRaw: '', ownIbans: own })).toBe('Ziggo Services BV');
  expect(displayNameFrom({ counterpartyIban: null, counterpartyName: null, descriptionRaw: 'GEA, Betaalpas   GELDMAAT VEGHEL,PAS123   NR:X, 12.09.26/09:12', ownIbans: own })).toBe('Geldautomaat');
});
test('isTransferNamed: a SEPA "Naam:" line is a transfer name; a card payment or a cash withdrawal is not', () => {
  expect(isTransferNamed('SEPA Overboeking   Naam: J. de Vries   Omschrijving: fiets')).toBe(true);
  expect(isTransferNamed('SEPA Incasso algemeen doorlopend   Incassant: NL12ZZZ1   Naam: Ziggo Services BV   Machtiging: 1')).toBe(true);
  expect(isTransferNamed('BEA, Betaalpas   AH TO GO 4412,PAS1   NR:X, 1.1.26/1:00')).toBe(false);
  expect(isTransferNamed('GEA, Betaalpas   GELDMAAT VEGHEL,PAS123   NR:X, 12.09.26/09:12')).toBe(false);
});
test('storeKeyForName keys a receipt or purchase name like a bank row', () => {
  expect(storeKeyForName('Lidl')).toBe('name:LIDL');
  expect(storeKeyForName('  Albert Heijn 1427 ')).toBe('name:ALBERT HEIJN');
});
test('stripPii removes IBANs and person names', () => {
  expect(stripPii('SEPA Overboeking   IBAN: NL99BANK0000009876   Naam: J. de Vries   Omschrijving: Huur')).toBe('SEPA Overboeking IBAN: IBAN Naam: [naam] Omschrijving: Huur');
});

// A counterparty name goes to TypeSafe only when it is clearly a business: a legal-form token as a whole word.
test.each([
  'Klarna Bank AB', 'Ziggo Services BV', 'Ziggo Services B.V.', 'Eneco b.v', 'Shell Nederland N.V.', 'Bakkerij Jansen V.O.F.', 'Stichting Woonzorg',
  'Vereniging Eigen Huis', 'Coöperatie VGZ U.A.', 'Cooperatie Rabobank', 'Riverty GmbH', 'Adyen N.V.', 'Allianz SE', 'Foo S.A.R.L.', 'Foo SARL', 'Acme Ltd',
  'Acme Limited', 'Acme LLC', 'Acme, Inc', 'Acme PLC', 'Wolt Oy', 'Norwegian AS', 'Pleo ApS', 'Nestlé SA', 'Siemens AG', 'Van Dijk C.V.', 'VOF De Hoek',
])('%s is a business name', (name) => { expect(isBusinessName(name)).toBe(true); });
test.each(['J. de Vries', 'Jan de Vries', 'Abeba', 'A.B. Jansen', 'Woningstichting Zuid', 'Sabine Kas', 'Inge Vos', '', 'Bas'])('%s is not', (name) => {
  expect(isBusinessName(name)).toBe(false);
});
