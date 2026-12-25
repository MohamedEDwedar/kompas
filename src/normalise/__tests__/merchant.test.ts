import { cardLine, paymentMethod, merchantKey, displayNameFrom, isBusinessName, isCardPayment, isDirectDebit, storeKeyForName, stripPii } from '../merchant';
const own = ['NL00ABNA0000001234', 'NL00ABNA0000005678'];
const mk = (descriptionRaw: string, extra: Partial<Parameters<typeof merchantKey>[0]> = {}) => merchantKey({ counterpartyIban: null, counterpartyName: null, descriptionRaw, ownIbans: own, ...extra });

test('BEA: text between Betaalpas and ,PAS; store number and city stripped', () => {
  expect(mk('BEA, Betaalpas   ALBERT HEIJN 1633 VEGHEL,PAS123   NR:8H2K3L, 12.09.26/14:31   VEGHEL')).toBe('name:ALBERT HEIJN');
  expect(mk('BEA, Betaalpas   LIDL 512 VEGHEL,PAS123   NR:1A2B3C, 12.09.26/12:01   VEGHEL')).toBe('name:LIDL');
});
test('Apple Pay prefix stripped', () => { expect(mk('BEA, Apple Pay   COFFEE COMPANY,PAS123   NR:X, 12.09.26/09:12   VEGHEL')).toBe('name:COFFEE COMPANY'); });
test('GEA → atm', () => { expect(mk('GEA, Betaalpas   GELDMAAT VEGHEL,PAS123   NR:X, 12.09.26/09:12')).toBe('atm'); });
// ABN AMRO's current card line (2026): no ",PAS…", the shop runs up to "NR:", the city follows the time.
test('BEA/ECOM (NR: … KAARTNUMMER): the shop, without the method, the terminal, the date or the city', () => {
  expect(mk('BEA, Google Pay                 Lidl 109 Veghel                 NR:87105686, 30.05.26/14:10     VEGHEL                          KAARTNUMMER: **3308')).toBe('name:LIDL');
  expect(mk('BEA, Google Pay                 Jumbo Veghel Station            NR:2K31J0, 01.06.26/17:53       VEGHEL                          KAARTNUMMER: **3308')).toBe('name:JUMBO VEGHEL STATION');
  expect(mk('BEA,BETAALPAS                   AH - JAN LINDERS 4155\nNR:41S713    ,01.05.26/14:44   VEGHEL, LAND: NLD\nKAARTNUMMER:**3308   TERUGBOEKING BEA-TRANSACTIE')).toBe('name:AH - JAN LINDERS');
  expect(mk('ECOM, BETAALPAS                 GIVLI, LLC NR:INUJPHLM, 21.05.26/13:00     NEWARK, LAND: USA KAARTNUMMER: **3308')).toBe('name:GIVLI LLC');
  expect(mk('GEA, BETAALPAS                  GELDMAAT STADHUISPLE 6 NR:921695, 26.05.26/19:10       VEGHEL KAARTNUMMER: **3308')).toBe('atm');
  expect(displayNameFrom({ counterpartyIban: null, counterpartyName: null, descriptionRaw: 'BEA, Google Pay   Lidl 109 Veghel   NR:87105686, 30.05.26/14:10   VEGHEL   KAARTNUMMER: **3308', ownIbans: own })).toBe('Lidl');
});
// The payment terminal's provider prefixes the shop on some lines (CCV's BCK, Lightspeed's LS, "NEU*", "GOOGLE*").
test('terminal prefixes are not part of the shop', () => {
  expect(mk('BEA, Google Pay   BCK AH to go Rtda   NR:BS1, 02.07.26/08:01   ROTTERDAM   KAARTNUMMER: **3308')).toBe('name:AH TO GO RTDA');
  expect(mk('BEA,BETAALPAS   NEU*Madurodam BV   NR:EC010788,27.07.26/13:28   Den Haag, LAND: NLD')).toBe('name:MADURODAM BV');
  expect(mk('ECOM,BETAALPAS GOOGLE*GOOGLE ONE NR:WPGTID01,26.05.26/08:55 DUBLIN, LAND: IRL KAARTNUMMER:**3308')).toBe('name:GOOGLE ONE');
  expect(mk('BEA, Betaalpas   LS Dolcetto   NR:1, 02.07.26/08:01   EINDHOVEN')).toBe('name:DOLCETTO');
  expect(mk('BEA, Betaalpas   CCV Pinky   NR:1, 02.07.26/08:01   VEGHEL')).toBe('name:PINKY');
});
// A line with no counterparty and no card (the bank's own fees): its first column, not the amounts after it.
test('no counterparty, no card: the first column of the bank line', () => {
  expect(mk('ABN AMRO Bank N.V.               BASISPAKKET BETALEN         4,30 BETAALPAS                   1,50')).toBe('name:ABN AMRO BANK N.V.');
  expect(mk('ABN AMRO Bank N.V.               Debit card                  1,50')).toBe('name:ABN AMRO BANK N.V.');
});
test('cardLine: method, place and the moment of the payment', () => {
  expect(cardLine('BEA, Google Pay   Lidl 109 Veghel   NR:87105686, 30.05.26/14:10   VEGHEL   KAARTNUMMER: **3308')).toEqual({ kind: 'BEA', method: 'Google Pay', merchant: 'Lidl 109', city: 'VEGHEL', country: null, at: '2026-05-30T14:10', ref: '87105686' });
  expect(cardLine('ECOM,BETAALPAS GOOGLE*GOOGLE ONE NR:WPGTID01,26.05.26/08:55 DUBLIN, LAND: IRL KAARTNUMMER:**3308 KOSTEN 0,15EUR ACHTERAF BEREKEND')).toMatchObject({ kind: 'ECOM', method: 'Betaalpas', merchant: 'GOOGLE ONE', city: 'DUBLIN', country: 'IRL' });
  expect(cardLine('BEA, Betaalpas   ALBERT HEIJN 1633 VEGHEL,PAS123   NR:8H2K3L, 12.09.26/14:31   VEGHEL')).toMatchObject({ merchant: 'ALBERT HEIJN 1633', at: '2026-09-12T14:31' });
  expect(cardLine('SEPA Overboeking   Naam: Woningstichting')).toBeNull();
});
// A payment service's account collects for many payees: Tikkie, Adyen, MultiSafepay… The payee names the store.
test('a collecting payment service: the payee before "via", or the name on an Adyen account, keys the row', () => {
  expect(mk('', { counterpartyIban: 'NL13ABNA0506417344', counterpartyName: 'Kees Voorbeeld via Tikkie' })).toBe('name:KEES VOORBEELD');
  expect(mk('', { counterpartyIban: 'NL17DEUT0265262879', counterpartyName: 'Zwembadstore.com via MultiSafepay' })).toBe('name:ZWEMBADSTORE.COM');
  expect(mk('', { counterpartyIban: 'NL04ADYB2017400157', counterpartyName: 'Taptap Send EU' })).toBe('name:TAPTAP SEND EU');
  expect(mk('', { counterpartyIban: 'NL04ADYB2017400157', counterpartyName: 'Wise' })).toBe('name:WISE');
  expect(mk('', { counterpartyIban: 'NL83INGB0000325513', counterpartyName: 'KPN - Mobiel' })).toBe('iban:NL83INGB0000325513');
  expect(displayNameFrom({ counterpartyIban: 'NL31ABNA0494688556', counterpartyName: 'Oost en West via Takeaway.com', descriptionRaw: '', ownIbans: own })).toBe('Oost en West');
});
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
test('isCardPayment: a card line, or the type another bank puts in front; never what somebody typed', () => {
  expect(isCardPayment('SEPA Overboeking   Naam: J. de Vries   Omschrijving: fiets')).toBe(false);
  expect(isCardPayment('SEPA Incasso algemeen doorlopend   Incassant: NL12ZZZ1   Naam: Ziggo Services BV   Machtiging: 1')).toBe(false);
  expect(isCardPayment('BEA, Betaalpas   AH TO GO 4412,PAS1   NR:X, 1.1.26/1:00')).toBe(true);
  expect(isCardPayment('GEA, Betaalpas   GELDMAAT VEGHEL,PAS123   NR:X, 12.09.26/09:12')).toBe(true);
  expect(isCardPayment('/TRTP/iDEAL/WERO/IBAN/NL13ABNA0506417344/BIC/ABNANL2A/NAME/Kees Voorbeeld via Tikkie/REMI/x')).toBe(false);
  expect(isCardPayment('ECOM, BETAALPAS GIVLI, LLC NR:INUJPHLM, 21.05.26/13:00 NEWARK')).toBe(true);
  for (const typed of ['', 'Bea, bedankt voor de fiets', 'Betaalautomaat voorgeschoten', 'Pinpas BEA', 'TRANSFER · To Bram Els', 'Overschrijving · Naam: Lisa Anker Omschrijving: huur']) expect(isCardPayment(typed)).toBe(false);
});
test('storeKeyForName keys a receipt or purchase name like a bank row', () => {
  expect(storeKeyForName('Lidl')).toBe('name:LIDL');
  expect(storeKeyForName('  Albert Heijn 1427 ')).toBe('name:ALBERT HEIJN');
});
test('stripPii removes IBANs and person names', () => {
  expect(stripPii('SEPA Overboeking   IBAN: NL99BANK0000009876   Naam: J. de Vries   Omschrijving: Huur')).toBe('SEPA Overboeking IBAN: IBAN Naam: [naam] Omschrijving: Huur');
});

test('S6: stripPii masks the whole name and foreign or spaced IBANs', () => {
  expect(stripPii('Tikkie   Naam: Jan de Boer   Omschrijving: Pizza')).toBe('Tikkie Naam: [naam] Omschrijving: Pizza');
  expect(stripPii('Naam: Mohamed Dwedar')).toBe('Naam: [naam]');
  expect(stripPii('IBAN: DE89370400440532013000 en BE68 5390 0754 7034 en NL91 ABNA 0417 1643 00 Naam: Jan Jansen Kenmerk: 12')).toBe('IBAN: IBAN en IBAN en IBAN Naam: [naam] Kenmerk: 12');
  expect(stripPii('nl91abna0417164300')).toBe('IBAN');
});

// Imported ABN AMRO statements write the name in a field of its own; a name can hold a slash.
test.each([
  ['/TRTP/SEPA OVERBOEKING/IBAN/NL91ABNA0417164300/BIC/ABNANL2A/NAME/L JANSEN/REMI/huur/EREF/NOTPROVIDED', '/TRTP/SEPA OVERBOEKING/IBAN/IBAN/BIC/ABNANL2A/NAME/[naam]/REMI/huur/EREF/NOTPROVIDED'],
  ['/TRTP/SEPA OVERBOEKING/NAME/L JANSEN E/O P BAKKER/REMI/huur', '/TRTP/SEPA OVERBOEKING/NAME/[naam]/REMI/huur'],
  ['/TRTP/SEPA OVERBOEKING/NAME/L JANSEN', '/TRTP/SEPA OVERBOEKING/NAME/[naam]'],
])('stripPii masks the /NAME/ field: %s', (raw, masked) => { expect(stripPii(raw)).toBe(masked); });

// A counterparty name leaves the phone only when it is surely a business's: it ends in a legal form. In doubt it is a person's (known problems, part two).
test.each([
  'Klarna Bank AB', 'KLARNA BANK AB', 'Ziggo Services BV', 'Ziggo Services B.V.', 'ziggo services b.v.', 'Eneco b.v', 'Shell Nederland N.V.', 'Bakkerij Jansen V.O.F.', 'Stichting Woonzorg',
  'STICHTING WOONZORG', 'Vereniging Eigen Huis', 'Coöperatie VGZ U.A.', 'Cooperatie Rabobank', 'Riverty GmbH', 'Muster GmbH & Co. KG', 'Foo S.A.R.L.', 'Foo SARL', 'Acme Ltd',
  'Acme Limited', 'Acme LLC', 'Acme PLC', 'Van Dijk C.V.', 'Voorbeeld Payments AS', 'Voorbeeld Holding SA', 'Voorbeeld Versicherung AG', 'Voorbeeld Group SE',
  'Winkel Noord b.v. via Mollie', 'Winkel Noord B.V. via Stichting Mollie Payments', 'Stichting Mollie Payments inz. Winkel Noord B.V.', 'Voorbeeld Holding B.V. t/a Winkel Noord B.V.',
  // The payees of the translation's review (S-20)
  'Jansen B.V.', 'De Vries C.V.', 'Vereniging De Boog', 'Coöperatie De Hoek U.A.', 'Praktijk Jansen B.V.', 'Bakkerij Jansen VOF', 'Voorbeeld Holding B.V.',
])('%s is a business name', (name) => { expect(isBusinessName(name)).toBe(true); });

// Made-up people. A surname, a first name or initials that read as a legal form made each of the first group a company.
test.each([
  // Dutch
  'J. van As', 'J VAN AS', 'j. van as', 'Ab de Vries', 'AB DE VRIES', 'ab de vries', 'Ab', 'Hr B.V. Jansen', 'HR B.V. JANSEN', 'B.V. de Boer', 'Mw N.V. Bakker', 'C.V. Smit', 'BV Jansen', 'V.O.F. de Wit',
  'Dhr J. van As', 'Mevr. S. van As-de Vries', 'J. van As en/of M. Bank', 'J. Bank van As', 'Fam. Jansen B.V.',
  // Turkish
  'Mehmet As', 'MEHMET AS', 'Ayşe Ağ', 'AYSE AG', 'Aydın Oy', 'Mustafa İnç',
  // Portuguese
  'Maria de Sá', 'MARIA DE SA', 'maria de sa', 'João Sá', 'Sá Pereira, João',
  // Swedish, Danish
  'Åsa As', 'Ab Lindqvist', 'Anna Se', 'Lars Aps',
  // Arabic
  'محمد السيد', 'سارة آس', 'Fatima As', 'ABU SA',
  // Through somebody else, or for somebody else
  'Kees Voorbeeld via Tikkie', 'Kees Voorbeeld via Tikkie B.V.', 'J. van As via Mollie', 'J. de Vries inz. Voorbeeld B.V.', 'J. de Vries namens Stichting Wonen', 'J. Jansen t/a Bakker B.V.', 'Penningmeester J. de Vries Stichting X',
  // As before
  'J. de Vries', 'Jan de Vries', 'Abeba', 'A.B. Jansen', 'Woningstichting Zuid', 'Sabine Kas', 'Inge Vos', '', 'Bas', 'B.V.', 'Stichting',
])('%s is not', (name) => { expect(isBusinessName(name)).toBe(false); });

// Who holds the account is not who gets the money: an account that collects for others says nothing about the payee (the translation's review, I-2).
test.each([
  'bunq B.V. inz. L. Jansen', 'BUNQ B.V. INZ. L. JANSEN', 'Stichting Mollie Payments inz. Lisa Jansen', 'Voorbeeld B.V. inzake Lisa Jansen', 'Voorbeeld B.V. namens L. Jansen',
  'Tikkie B.V.', 'AAB INZ TIKKIE', 'Betaalverzoek Voorbeeld B.V.', 'Online Payment Platform B.V.', 'Stichting Online Betaalplatform', 'Stichting Derdengelden Buckaroo', 'Stichting Mollie Payments', 'Mollie B.V.', 'Adyen N.V.', 'bunq B.V.',
  'Remitly Europe Limited', 'Western Union Payment Services Ltd', 'TransferWise Ltd', 'PayPal (Europe) S.à r.l. et Cie, S.C.A.',
  'J. Bakker/As', 'J. Bakker e/o A. Jansen', 'Lisa Jansen via Tikkie', 'S. de Boer', 'Kees Bloemen', 'Belastingdienst', 'Gemeente Boxtel', 'Autobedrijf Jansen',
])('%s is not either', (name) => { expect(isBusinessName(name)).toBe(false); });

// The privacy review's (I-1): a surname a bank writes as INC, initials behind a comma, and a person beside the company or the body.
test.each([
  'MUSTAFA INC', 'Mustafa Inc', 'Mustafa Inc.', 'Jansen, B.V.', 'JANSEN, B.V.', 'Jansen, N.V', 'Jansen , C.V.',
  'Stichting De Hoek t.a.v. Lisa Jansen', 'Stichting De Hoek tav Lisa Jansen', 'STICHTING DE HOEK T.A.V. L JANSEN', 'Vereniging De Boog penningmeester S. de Boer', 'Vereniging De Boog p/a S. de Boer',
  'J. Jansen - Bakkerij De Hoek B.V.', 'J. Jansen – Bakkerij De Hoek B.V.', 'Kees Voorbeeld (Voorbeeld Advies B.V.)', 'Kees Voorbeeld(Voorbeeld Advies B.V.)', 'J. Jansen p/a De Hoek B.V.',
])('%s is a person, or names one', (name) => { expect(isBusinessName(name)).toBe(false); });

// Real companies that are withheld since then: the price of the doubt. Their form is a name too, or it does not stand at the end.
test.each([
  'Allianz SE', 'Acme, Inc', 'KPN - Zakelijk B.V.', 'Voorbeeld (Nederland) B.V.', 'Voorbeeld Advies, B.V.', 'Zalando SE', 'Nestlé SA', 'Siemens AG', 'Norwegian AS', 'Spotify AB', 'Wolt Oy', 'Pleo ApS', 'VOF De Hoek', 'N.V. Nederlandse Spoorwegen', 'Shell Nederland B.V. Rotterdam', 'Nederlandse Vereniging van Huiseigenaren',
])('%s is withheld with them', (name) => { expect(isBusinessName(name)).toBe(false); });

// Only the bank's own words say that a payment is a direct debit, never what the owner or a friend typed.
test.each([
  ['SEPA Incasso algemeen doorlopend   Incassant: NL12ZZZ1   Naam: Ziggo Services BV   Machtiging: 1', true], ['SEPA Incasso Naam: Netflix International B.V. Omschrijving: Netflix Monthly', true],
  ['/TRTP/SEPA Incasso algemeen doorlopend/CSID/NL1/NAME/Vattenfall/REMI/x', true], ['SEPA INCASSO ALGEMEEN · /TRTP/SEPA INCASSO ALGEMEEN DOORLOPEND/NAME/X', true], ['Incasso · Naam: Odido Omschrijving: factuur', true],
  ['Naam: Odido Omschrijving: factuur Incassant ID: NL34ZZZ111111111111', true], ['/EREF/1/CSID/NL12ZZZ000000000000/NAME/Vattenfall', true],
  ['INC · Factuur 123 mei', true], // ASN Bank's own column
  // A file without labels starts with what somebody typed.
  ['Incasso huur oktober', false], ['incasso', false], ['Incasso "Factuur 123"', false],
  ['SEPA Overboeking   Naam: Q. Zwartkruis   Omschrijving: incasso huur', false], ['/TRTP/iDEAL/NAME/Kees Voorbeeld via Tikkie/REMI/incasso', false], ['SEPA Overboeking Naam: K Omschrijving: Incassant: ja', false],
  ['BEA, Betaalpas   INCASSO CAFE,PAS1   NR:1, 01.01.26/10:00', false], ['', false],
])('%s: a direct debit is %s', (description, is) => { expect(isDirectDebit(description)).toBe(is); });

// The transaction detail's "source": how the row was paid, apart from the shop's name.
test('paymentMethod: card method, the collecting service, iDEAL, direct debit or transfer', () => {
  expect(paymentMethod('BEA, Google Pay   Lidl 109 Veghel   NR:87105686, 30.05.26/14:10   VEGHEL', null)).toBe('Google Pay');
  expect(paymentMethod('BEA, Betaalpas   ALBERT HEIJN 1633 VEGHEL,PAS123   NR:8H2K3L, 12.09.26/14:31', null)).toBe('Debit card');
  expect(paymentMethod('ECOM, Creditcard   SHOP NR:1, 01.01.26/10:00 X', null)).toBe('Credit card');
  expect(paymentMethod('GEA, Betaalpas   GELDMAAT NR:1, 01.01.26/10:00 VEGHEL', null)).toBeNull();
  expect(paymentMethod('/TRTP/iDEAL/Wero/IBAN/NL13ABNA0506417344/NAME/Kees Voorbeeld via Tikkie/REMI/x', 'Kees Voorbeeld via Tikkie')).toBe('Tikkie');
  expect(paymentMethod('/TRTP/iDEAL/Wero/IBAN/NL04ADYB2017400157/NAME/Wise/REMI/x', 'Wise')).toBe('iDEAL');
  expect(paymentMethod('/TRTP/SEPA Incasso algemeen doorlopend/CSID/NL1/NAME/Vattenfall/REMI/x', 'Vattenfall')).toBe('Direct debit');
  expect(paymentMethod('SEPA Overboeking   IBAN: NL99BANK0000009876   Naam: Woningstichting', null)).toBe('Transfer');
  expect(paymentMethod('ABN AMRO Bank N.V.   BASISPAKKET BETALEN   4,30', null)).toBeNull();
});
