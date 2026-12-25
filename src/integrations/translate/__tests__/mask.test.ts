import { decodeEntities, fromWire, leaks, PLACEHOLDER, placeholders, prepare, remask, restore, toWire } from '../mask';
import type { TextKind } from '../types';

// The privacy contract of the incoming texts: what of a received text may leave the phone. Every name, number and address
// here is made up. A character that is not in `source` is not sent; `tokens` stay on the phone.

/** What the reader of a request sees: the source without its placeholders, in small letters. */
const seen = (source: string) => source.replace(PLACEHOLDER, ' ').toLowerCase();
/** The received text without what nobody sees (zero-width and direction characters), with single spaces. */
const plain = (raw: string) => raw.replace(/[\u00AD\u200B-\u200F\u202A-\u202E\u2060-\u206F\uFE0F\uFEFF]/g, '').normalize('NFC').replace(/[⟦⟧\s]+/g, ' ').trim();
const ANY_DIGIT = /[0-9\u0660-\u0669\u06F0-\u06F9\uFF10-\uFF19]/;
const free = (kind: TextKind) => kind === 'tx_text' || kind === 'agenda_text';

function sound(kind: TextKind, raw: string, known: readonly string[] = []) {
  const p = prepare(kind, raw, known);
  expect(restore(p.source, p.tokens, 'en')).toBe(plain(raw)); // whole again
  expect(placeholders(p.source)).toEqual(p.tokens.map((_t, i) => `⟦${i + 1}⟧`)); // numbered from left to right
  if (free(kind)) expect(seen(p.source)).not.toMatch(ANY_DIGIT);
  expect(leaks(p.source, known, kind)).toBe(false); // the second check agrees with the first
  return p;
}

const SARA = ['Sara'];
const SAM = ['Sam'];
type Row = [kind: TextKind, raw: string, source: string, known?: readonly string[]];

describe('the contract: exactly this leaves the phone', () => {
  const TABLE: Row[] = [
    ['tx_text', 'Huur september', 'Huur september', SARA],
    ['tx_text', 'Huur september 12-09-2026', 'Huur september ⟦1⟧', SARA],
    ['tx_text', 'Huur van September 2026', 'Huur van September ⟦1⟧', SARA],
    ['tx_text', '12 september 2026 om 10:30', '⟦1⟧ september ⟦2⟧ om ⟦3⟧', SARA],
    ['tx_text', 'Salaris mei 2026', 'Salaris mei ⟦1⟧', SARA],
    ['tx_text', 'Termijn 3 van 6 - Van der Berg', 'Termijn ⟦1⟧ van ⟦2⟧ - ⟦3⟧', SARA],
    ['tx_text', 'Factuur 2024-001 klant 48213', 'Factuur ⟦1⟧ klant ⟦2⟧', SARA],
    ['tx_text', 'order #88213', 'order ⟦1⟧', SARA],
    ['tx_text', 'polis Z12345', 'polis ⟦1⟧', SARA],
    ['tx_text', 'kenteken 12-ABC-3 boete', 'kenteken ⟦1⟧ boete', SARA],
    ['tx_text', 'boete 1200', 'boete ⟦1⟧', SARA],
    ['tx_text', '25,- terug', '⟦1⟧ terug', SARA],
    ['tx_text', 'pin 4821', 'pin ⟦1⟧', SARA],
    ['tx_text', 'code 482 193', 'code ⟦1⟧ ⟦2⟧', SARA],
    ['tx_text', 'bel 06-12 34 56 78', 'bel ⟦1⟧', SARA],
    ['tx_text', '+31 6 1234 5678 terugbellen', '⟦1⟧ terugbellen', SARA],
    ['tx_text', 'levering Kerkstraat 12, 5461 AB Veghel', 'levering ⟦1⟧ ⟦2⟧', SARA],
    ['tx_text', 'Machtiging NL12ZZZ123456780000', 'Machtiging ⟦1⟧', SARA],
    ['tx_text', 'www.site.nl/x?token=abc123 betaling', '⟦1⟧ betaling', SARA],
    ['tx_text', 'Factuur 2024-001 € 12,50 NL91ABNA0417164300 op 12-09-2026 naar jan@example.com', 'Factuur ⟦1⟧ € ⟦2⟧ ⟦3⟧ op ⟦4⟧ naar ⟦5⟧', SARA],
    ['tx_text', 'Tikkie ID 000412345678, Boodschappen, S. de Boer, NL12ABNA0123456789', 'Tikkie ID ⟦1⟧, ⟦2⟧, ⟦3⟧, ⟦4⟧', SARA],
    ['tx_text', 'Boodschappen huis, Sanne de Boer, NL12INGB0001234567', 'Boodschappen huis, ⟦1⟧, ⟦2⟧', SARA],
    ['tx_text', 'verjaardag Lisa', 'verjaardag ⟦1⟧', SARA],
    ['tx_text', 'cadeau voor Lisa en Sam', 'cadeau voor ⟦1⟧ en ⟦2⟧', SARA],
    ['tx_text', 'T.a.v. mevr. Jansen huur', 'T.a.v. mevr. ⟦1⟧ huur', SARA],
    ['tx_text', 'Betaling aan Sara voor AT&T', 'Betaling aan ⟦1⟧ voor AT&T', SARA],
    ['tx_text', '⟦1⟧ Huur 123456', '⟦1⟧ Huur ⟦2⟧', SARA], // brackets that came with the text are not ours
    ['tx_text', 'دفعة ١٢٫٥٠ € بتاريخ ١٢-٠٩-٢٠٢٦ رقم ١٢٣٤٥٦٧٨', 'دفعة ⟦1⟧ € بتاريخ ⟦2⟧ رقم ⟦3⟧', SARA],
    ['tx_text', '€ 12,50', '€ ⟦1⟧', SARA],
    ['tx_text', 'HUUR SEPTEMBER JANSEN', 'HUUR SEPTEMBER ⟦1⟧', SARA], // ruling S-4: without small letters only words from the lists go
    ['tx_text', 'Ziggo abonnement september', '⟦1⟧ abonnement september', ['Ziggo Services B.V.', 'Ziggo']],
    ['agenda_text', 'Tandarts — controle', 'Tandarts — controle', SAM],
    ['agenda_text', 'Gesprek met juf Marieke over Sam', 'Gesprek met juf ⟦1⟧ over ⟦2⟧', SAM],
    ['agenda_text', 'Afspraak met dr. Jansen', 'Afspraak met dr. ⟦1⟧', SAM],
    ['agenda_text', 'Informatieavond 8 oktober', 'Informatieavond ⟦1⟧ oktober', SAM],
    ['agenda_text', 'Paspoort verlengen — afspraak maken', 'Paspoort verlengen — afspraak maken', SAM],
    ['agenda_text', 'Halfjaarlijkse controle; neem je zorgpas mee.', 'Halfjaarlijkse controle; neem je zorgpas mee.', SAM],
    ['order_line', 'Batterijen AA 8 stuks', 'Batterijen AA 8 stuks'],
    ['order_line', 'AH Kipfilet 500g', 'AH Kipfilet 500g'],
    ['order_line', 'Melk halfvol 2L', 'Melk halfvol 2L'],
    ['order_line', 'Zwarte Leren Jas maat 52', 'Zwarte Leren Jas maat 52'],
    ['order_line', 'Philips Hue E27 1100lm', 'Philips Hue ⟦1⟧ ⟦2⟧'],
    // The whole order number, its short last group too.
    ['order_line', 'Bestelnr 1027 4331 02 lamp', 'Bestelnr ⟦1⟧ lamp'],
    ['order_line', 'Simkaart 0612345678', 'Simkaart ⟦1⟧'],
  ];
  test.each(TABLE)('%s: %s', (...[kind, raw, source, known]) => { // a rest parameter: Jest would pass `done` for a missing one
    expect(sound(kind, raw, known).source).toBe(source);
  });
});

// KNOWN MISSES. The masking is not complete: these names leave the phone, because nothing in the text says that they are
// names. They stand here so nobody reads the masking as "names are removed". The flow has to limit them: transfers with
// people are not sent at all, agenda texts never go to Google.
describe('known misses: a name nothing gives away', () => {
  const MISSES: Row[] = [
    ['tx_text', 'Lisa verjaardag', 'Lisa verjaardag'], // the first word of the text
    ['tx_text', 'betaling aan lisa', 'betaling aan lisa'], // a name in small letters
    ['order_line', 'Mok met naam Lisa', 'Mok met naam Lisa'], // a name on a product
    ['tx_text', 'هدية إلى أحمد', 'هدية إلى أحمد'], // a name in Arabic script without a title
    ['tx_text', 'cadeau Mei', 'cadeau Mei'], // a name that is a month and no other word
    ['tx_text', 'mail jan apenstaartje example punt com', 'mail jan apenstaartje example punt com'], // a mail address in words
    ['order_line', 'Kaas 4 voor 5', 'Kaas 4 voor 5'], // a small number nothing labels
    ['order_line', 'Folie AB 12 CD', 'Folie AB 12 CD'], // a plate with spaces nothing labels
    ['tx_text', 'boete honderd euro', 'boete honderd euro'], // an amount in words
    ['order_line', 'Veghel', 'Veghel'], // a town alone
  ];
  test.each(MISSES)('%s: %s', (...[kind, raw, source, known]) => {
    expect(sound(kind, raw, known).source).toBe(source);
  });
});

describe('attacks on a bank text', () => {
  const T: [raw: string, source: string, known?: readonly string[]][] = [
    // a name after any sign or number, not only after a letter
    ['Huur Lisa & Tom', 'Huur ⟦1⟧ & ⟦2⟧'],
    ['Huur 2 Lisa', 'Huur ⟦1⟧ ⟦2⟧'],
    ['Betaald. Lisa komt later', 'Betaald. ⟦1⟧ komt later'],
    ['zwemles Noah 2x per week', 'zwemles ⟦1⟧ ⟦2⟧ per week'],
    ['0612345678 Lisa betaalt', '⟦1⟧ ⟦2⟧ betaalt'],
    ['NL91ABNA0417164300 Lisa', '⟦1⟧ ⟦2⟧'],
    ['Kerkstraat 12, 5461 AB Lisa betaalt', '⟦1⟧ ⟦2⟧ betaalt'],
    ['5461 AB Lisa betaalt', '⟦1⟧ ⟦2⟧ betaalt'],
    ['Lisa Kerkstraat 12', '⟦1⟧'],
    // letters outside Latin-1, a month that is a first name, a particle that is a first name
    ['Betaling aan Şahin', 'Betaling aan ⟦1⟧'],
    ['Betaling aan Łukasz Żółkowska', 'Betaling aan ⟦1⟧'],
    ['cadeau Zoë', 'cadeau ⟦1⟧'],
    ['cadeau Zoe\u0308', 'cadeau ⟦1⟧'],
    ['Betaling aan Jan', 'Betaling aan ⟦1⟧'],
    ['Betaling aan Ben', 'Betaling aan ⟦1⟧'],
    // capitals between small letters, initials, joined names
    ['Betaling JANSEN huur', 'Betaling ⟦1⟧ huur'],
    ['JANSEN huur september', '⟦1⟧ huur september'],
    ['Betaling aan J Jansen', 'Betaling aan ⟦1⟧'],
    ['Huur J.P. de Vries', 'Huur ⟦1⟧'],
    ["Huur O'Neill", 'Huur ⟦1⟧'],
    ['cadeau Anne-Fleur', 'cadeau ⟦1⟧'],
    ['LisaJansen huur', '⟦1⟧ huur'],
    // a title or a role in front gives a name away, small letters or not
    ['dhr jansen huur', 'dhr ⟦1⟧ huur'],
    ['betaling mevr. de boer', 'betaling mevr. ⟦1⟧'],
    ['mevr.Jansen huur', '⟦1⟧ huur'],
    ['huur t.n.v. jansen', 'huur t.n.v. ⟦1⟧'],
    ['huur namens lisa', 'huur namens ⟦1⟧'],
    ['Naam: lisa jansen, huur', 'Naam: ⟦1⟧, huur'],
    ['HUUR DHR JANSEN SEPTEMBER', 'HUUR DHR ⟦1⟧ SEPTEMBER'],
    ['HUUR J. DE VRIES', 'HUUR ⟦1⟧'],
    ['HUUR VAN DER BERG', 'HUUR ⟦1⟧'],
    ['Tikkie, pizza, sanne de boer, NL12INGB0001234567', 'Tikkie, pizza, ⟦1⟧, ⟦2⟧'],
    // the first word, when what follows shows that it is a name
    ['Sanne de Boer', '⟦1⟧'],
    ['Lisa Jansen verjaardag', '⟦1⟧ verjaardag'],
    ["Lisa's verjaardag", '⟦1⟧ verjaardag'],
    ['Lisa en Tom huur', '⟦1⟧ en ⟦2⟧ huur'],
    ['Lisa, huur september', '⟦1⟧, huur september'],
    // a name shown once is a name everywhere in the text, and a text of one unknown word is not sent
    ['Lisa betaalt huur, groeten Lisa', '⟦1⟧ betaalt huur, groeten ⟦2⟧'],
    ['cadeau van lisa aan mevr. Lisa Boersma', 'cadeau van ⟦1⟧ aan mevr. ⟦2⟧'],
    ['Jansen', '⟦1⟧'],
    ['JANSEN 2026-09', '⟦1⟧ ⟦2⟧'],
    ['Huur', 'Huur'],
    // addresses
    ['Kerkstraat 12 huur', '⟦1⟧ huur'],
    ['huur kerkstraat 12', 'huur ⟦1⟧'],
    ['lekkage kerkstraat', 'lekkage ⟦1⟧'],
    ['huur Laan van Meerdervoort 12a', 'huur ⟦1⟧'],
    ['rent 12 High Street', 'rent ⟦1⟧'],
    ['levering kerkstraat 12, 5461 ab veghel', 'levering ⟦1⟧'],
    // links, mail addresses and account names that are not written by the book
    ['bol.com/x/lisa betaling', '⟦1⟧ betaling'],
    ['tikkie.me/pay/abcdef betaling', '⟦1⟧ betaling'],
    ['HTTPS://BETAAL.EXAMPLE/abc huur', '⟦1⟧ huur'],
    ['lisa_jansen huur', '⟦1⟧ huur'],
    ['lisa.jansen huur', '⟦1⟧ huur'],
    ['mail jan @ example.com', 'mail ⟦1⟧'],
    ['josé@example.com betaald', '⟦1⟧ betaald'],
    ['jan(at)example.com betaald', '⟦1⟧ betaald'],
    ['@lisa huur', '⟦1⟧ huur'],
    // zero-width characters, odd spaces, full-width, raised, circled and drawn digits, a look-alike letter, an emoji
    ['NL91\u200BABNA\u200B0417\u200B164300 huur', '⟦1⟧ huur'],
    ['Huur Li\u200Bsa', 'Huur ⟦1⟧'],
    ['bel 06\u00A012\u200934\u202F56\u300078', 'bel ⟦1⟧'],
    ['bel \uFF10\uFF16\uFF11\uFF12\uFF13\uFF14\uFF15\uFF16\uFF17\uFF18', 'bel ⟦1⟧'],
    ['huur \uFF2C\uFF49\uFF53\uFF41', 'huur ⟦1⟧'],
    ['mail lisa\uFF20example.com', 'mail ⟦1⟧'],
    ['code ①②③④', 'code ⟦1⟧'],
    ['pin ⁴⁸²¹', 'pin ⟦1⟧'],
    ['pin 𝟒𝟖𝟐𝟏', 'pin ⟦1⟧'],
    ['betaling \u0408ansen', 'betaling ⟦1⟧'],
    ['huur 🏠 Lisa', 'huur ⟦1⟧ ⟦2⟧'],
    // Arabic and mixed
    ['دفعة إلى Lisa', 'دفعة إلى ⟦1⟧'],
    ['هدية للسيد أحمد علي', 'هدية للسيد ⟦1⟧'],
    ['موعد مع الدكتور أحمد', 'موعد مع الدكتور ⟦1⟧'],
    ['إيجار شارع الملك فيصل ١٢', 'إيجار ⟦1⟧'],
    ['اتصل ٠٦ ١٢٣٤ ٥٦٧٨', 'اتصل ⟦1⟧'],
    ['رقم ۱۲۳۴', 'رقم ⟦1⟧'],
    // the names Kompas knows, however the bank wrote them
    ['ZOE verjaardag', '⟦1⟧ verjaardag', ['Zoë']],
    ['zoe verjaardag', '⟦1⟧ verjaardag', ['Zoë']],
    ['Saras verjaardag', '⟦1⟧ verjaardag', SARA],
    ['testa huur', '⟦1⟧ huur', ['Nora Testa via Tikkie']],
    ['abonnement ziggo', 'abonnement ⟦1⟧', ['Ziggo Services B.V.']],
    ['huur سارة', 'huur ⟦1⟧', ['سارة']],
    // what must still go, or nothing gets translated
    ['12-09-2026 Huur september', '⟦1⟧ Huur september'],
    ['Huur en servicekosten', 'Huur en servicekosten'],
    ['Boodschappen supermarkt 12-09-2026', 'Boodschappen supermarkt ⟦1⟧'],
    ['Kaartjes kerstmarkt 2026', 'Kaartjes kerstmarkt ⟦1⟧'],
    ['Abonnement sportschool maandag en woensdag', 'Abonnement sportschool maandag en woensdag'],
    ['Huur van de woning', 'Huur van de woning', ['Vereniging Van De Eigenaren']],
  ];
  test.each(T)('%s', (...[raw, source, known]) => {
    expect(sound('tx_text', raw, known).source).toBe(source);
  });
  test('everything at once', () => {
    const { source } = sound('tx_text', 'Huur sept. + servicekosten Kerkstraat 12-A t.n.v. S. de Boer NL12 INGB 0001 2345 67 ref ABCD-EFGH');
    for (const part of ['kerkstraat', 'boer', 'ingb', 'abcd', 'efgh']) expect(seen(source)).not.toContain(part);
    expect(source).toMatch(/^Huur sept\. \+ servicekosten /);
  });
});

describe('attacks on an agenda text', () => {
  const T: [raw: string, source: string][] = [
    ['Kinderfeestje Noah bij Monkey Town', 'Kinderfeestje ⟦1⟧ bij ⟦2⟧'],
    ['Bellen met oma Jansen', 'Bellen met oma ⟦1⟧'],
    ['Afspraak prof. Van den Berg om 14:15 in kamer B12', 'Afspraak prof. ⟦1⟧ om ⟦2⟧ in kamer ⟦3⟧'],
    ['Beste Lisa, tot dinsdag', 'Beste ⟦1⟧, tot dinsdag'],
    ['Vriendelijke groet, Sanne', 'Vriendelijke groet, ⟦1⟧'],
    ['Breng je pasje mee. Kom op tijd.', 'Breng je pasje mee. Kom op tijd.'],
  ];
  test.each(T)('%s', (raw, source) => {
    expect(sound('agenda_text', raw).source).toBe(source);
  });
});

describe('attacks on an order or receipt line', () => {
  const T: [raw: string, source: string][] = [
    // amounts: a small number is a quantity only when nothing says otherwise
    ['Giftcard € 50', 'Giftcard ⟦1⟧'],
    ['Cadeaubon 25 euro', 'Cadeaubon ⟦1⟧'],
    ['Korting 10', 'Korting ⟦1⟧'],
    ['Statiegeld 0,25', 'Statiegeld ⟦1⟧'],
    ['TEGOED 15,-', 'TEGOED ⟦1⟧'],
    ['بطاقة هدية ٥٠ يورو', 'بطاقة هدية ⟦1⟧'],
    // customer, order, card and phone numbers
    ['Klant 482', 'Klant ⟦1⟧'],
    ['Pin: 482', 'Pin: ⟦1⟧'],
    ['Bestelnr. 123 lamp', 'Bestelnr. ⟦1⟧ lamp'],
    ['order nr 12 lamp', 'order nr ⟦1⟧ lamp'],
    ['Kaart 1234 567 89', 'Kaart ⟦1⟧'],
    ['Tel 06-12 34 56 78', 'Tel ⟦1⟧'],
    ['Klantenservice (0413) 12 34 56', 'Klantenservice (⟦1⟧'],
    ['IBAN NL 91 ABNA 0417 1643 00', 'IBAN ⟦1⟧'],
    ['Kenteken AB-123-C folie', 'Kenteken ⟦1⟧ folie'],
    ['Kenteken AB 12 CD', 'Kenteken ⟦1⟧'],
    ['Concert vak 124 rij 12 stoel 8', 'Concert vak ⟦1⟧ rij ⟦2⟧ stoel ⟦3⟧'],
    ['Cadeaubon voor lisa@example.com', 'Cadeaubon voor ⟦1⟧'],
    // days
    ['Levering 12 september 2026', 'Levering ⟦1⟧ september ⟦2⟧'],
    ['Tickets 3 mei', 'Tickets ⟦1⟧ mei'],
    // people and addresses
    ['Verzending Kerkstraat 12', 'Verzending ⟦1⟧'],
    ['Verzending naar Lisa Jansen, Lange Kerkstraat 12, 5461 AB Veghel', 'Verzending naar ⟦1⟧, ⟦2⟧ ⟦3⟧'],
    ['T.n.v. Lisa Jansen', 'T.n.v. ⟦1⟧'],
    ['Bestelling J. de Boer', 'Bestelling ⟦1⟧'],
    ['Fotoboek familie de Boer', 'Fotoboek familie ⟦1⟧'],
    ['Naam: Lisa', 'Naam: ⟦1⟧'],
    ['Mok, gravure: Lisa & Tom', 'Mok, gravure: ⟦1⟧'],
    ['Mok met tekst "Voor Lisa"', 'Mok met tekst "⟦1⟧"'],
    // what must still go
    ['Biologische halfvolle melk 1L', 'Biologische halfvolle melk 1L'],
    ['Toiletpapier 24 rollen', 'Toiletpapier 24 rollen'],
    ['2x Tandpasta 75 ml', '2x Tandpasta 75 ml'],
    ['Kids Sneaker maat 31', 'Kids Sneaker maat 31'],
  ];
  test.each(T)('%s', (raw, source) => {
    expect(sound('order_line', raw).source).toBe(source);
    expect(prepare('receipt_line', raw).source).toBe(source);
  });
});

// Every private value behind every sign, in every kind of text: no part of it may be left.
test('a private value is kept back whatever stands in front of it or behind it', () => {
  const VALUES: [value: string, parts: string[], name?: boolean][] = [
    ['NL91ABNA0417164300', ['nl91', 'abna', '0417', '4300']], ['NL91 ABNA 0417 1643 00', ['nl91', 'abna', '0417', '1643']], ['nl91abna0417164300', ['nl91', 'abna', '0417']],
    ['GB29 NWBK 6016 1331 9268 19', ['gb29', 'nwbk', '6016', '9268']], ['DE12ZZZ00000012345', ['de12', 'zzz', '12345']],
    ['0612345678', ['0612', '5678']], ['06-12345678', ['12345678']], ['06 1234 5678', ['1234', '5678']], ['+31612345678', ['3161']], ['+31 (0)6 1234 5678', ['1234', '5678']], ['0031 6 12345678', ['0031', '12345678']],
    ['4111 1111 1111 1111', ['1111']], ['•••• 98765', ['98765']], ['123456782', ['1234']],
    ['€12,50', ['12', '50']], ['12,50', ['12', '50']], ['1.250,00 EUR', ['250', '00']], ['€ 1250', ['1250']], ['-12,50', ['50']],
    ['12-09-2026', ['09', '2026']], ['12/9', ['12/', '/9']], ['2026-09-12', ['2026', '-09']], ['10:30', ['10', '30']],
    ['AB-12345-X', ['ab-', '12345']], ['Z12345', ['z1', '2345']], ['lisa@example.com', ['lisa', 'example']], ['https://example.com/a?b=c', ['example', 'a?b']], ['www.example.com/x', ['example']],
    ['5461 AB', ['5461', 'ab']], ['Kerkstraat 12', ['kerkstraat', '12']], ['Kerkstraat 12, 5461 AB Veghel', ['kerkstraat', '12', '5461', 'veghel']], ['S. de Boer', ['boer']], ['Van den Berg', ['berg']],
    ['Lisa Jansen', ['lisa', 'jansen'], true], ['Łukasz', ['ukasz'], true], ['Lisa', ['lisa'], true], ['Jansen-de Vries', ['jansen', 'vries'], true],
  ];
  const BEFORE = ['huur ', 'huur: ', 'huur, ', 'huur; ', 'huur - ', 'huur – ', 'huur/', 'huur (', 'huur & ', 'huur + ', 'huur. ', 'huur "', 'huur ‘', 'huur\u00A0', 'huur\u200B ', 'HUUR: ', 'إيجار ', 'huur 2 '];
  const AFTER = ['', ' betaald', ', betaald', ') betaald', '. Betaald', '/betaald', '" betaald', ' 2026'];
  const left: string[] = [];
  for (const kind of ['tx_text', 'agenda_text', 'order_line', 'receipt_line'] as const) {
    for (const [value, parts, name] of VALUES) {
      if (name && !free(kind)) continue; // a name on a product: a known miss
      for (const b of BEFORE) for (const a of AFTER) {
        const raw = b + value + a;
        const p = prepare(kind, raw);
        const out = seen(p.source);
        if (parts.some((x) => out.includes(x)) || leaks(p.source, [], kind) || restore(p.source, p.tokens, 'en') !== plain(raw)) left.push(`${kind} | ${raw} -> ${p.source}`);
      }
    }
  }
  expect({ count: left.length, first: left.slice(0, 40) }).toEqual({ count: 0, first: [] });
});

describe('what is sendable and what the cache sees', () => {
  test('only placeholders, no word of three letters, or too long: not sent', () => {
    for (const raw of ['', '   ', '€ 12,50', '12-09-2026 NL91ABNA0417164300', 'op 12-09-2026', 'mevr. Jansen', 'x'.repeat(501), `huur ${'1 '.repeat(1200)}`]) expect([raw.slice(0, 30), prepare('tx_text', raw).sendable]).toEqual([raw.slice(0, 30), false]);
    expect(prepare('tx_text', 'Huur september').sendable).toBe(true);
    expect(prepare('tx_text', 'دفعة ١٢').sendable).toBe(true);
  });
  test('the same words with another date, number or name give the same source', () => {
    const of = (raw: string) => prepare('tx_text', raw).source;
    expect(of('Huur september 12-09-2026')).toBe(of('Huur september 12-10-2027'));
    expect(of('verjaardag Lisa 12')).toBe(of('verjaardag Tom 3'));
  });
});

describe('leaks: the second check, on texts that never were masked', () => {
  test.each<[what: string, kind: TextKind, text: string]>([
    ['five digits in a row', 'order_line', 'lamp 48213'], ['digits with other signs between', 'order_line', 'lamp 48 * 21 * 33'], ['Arabic-Indic digits', 'order_line', 'مصباح ٤٨٢١٣'], ['full-width digits', 'order_line', 'lamp \uFF14\uFF18\uFF12\uFF11\uFF13'],
    ['zero-width characters between digits', 'order_line', 'lamp 4\u200B8\u200B2\u200B1\u200B3'], ['a number in our brackets', 'order_line', 'lamp ⟦48213⟧'],
    ['an IBAN with odd spaces', 'order_line', 'lamp NL 91 ABNA 0417 1643 00'], ['an IBAN in small letters', 'tx_text', 'naar nl91 abna 0417 1643 00'],
    ['a mail address', 'order_line', 'lamp jan@example.com'], ['a mail address with spaces', 'order_line', 'lamp jan @ example'], ['a handle', 'order_line', 'lamp @jan'],
    ['a link', 'order_line', 'zie https://intern/x'], ['a link without a scheme', 'order_line', 'zie album.pl/lisa'], ['a street', 'order_line', 'lamp Kerkstraat 12'], ['a postcode', 'order_line', 'lamp 5461 BE'],
    ['an amount', 'order_line', 'lamp € 50'], ['an amount with its currency behind it', 'order_line', 'lamp 25 euro'], ['a short number behind a label', 'order_line', 'klant 482'], ['a code without a digit', 'order_line', 'code: XKQF'], ['a plate', 'order_line', 'kenteken AB 12 CD'],
    ['a name behind a title', 'order_line', 'mok mevr. jansen'], ['a name behind a label', 'order_line', 'naam: lisa'], ['initials', 'tx_text', 'betaling j. de vries'], ['a capitalised word', 'tx_text', 'betaling Jansen'], ['a word in capitals', 'tx_text', 'HUUR JANSEN'],
    ['any digit in a bank text', 'tx_text', 'boete 12'], ['any digit in an agenda text', 'agenda_text', 'om 9 uur'], ['another script', 'tx_text', 'betaling \u0408ansen'],
  ])('%s', (_what, kind, text) => expect(leaks(text, [], kind)).toBe(true));
  test('a known name, whatever its case, accents, spaces or ending', () => {
    for (const text of ['cadeau lisa', 'cadeau LISA', "Lisa's cadeau", 'lisas cadeau', 'cadeau l i s a']) expect([text, leaks(text, ['Lisa'], 'order_line')]).toEqual([text, true]);
    expect(leaks('cadeau zoe', ['Zoë'], 'order_line')).toBe(true);
    expect(leaks('jansen huur', ['Lisa Jansen'], 'order_line')).toBe(true);
    expect(leaks('mok lisajansen', ['Lisa Jansen'], 'order_line')).toBe(true);
    expect(leaks('elisabeth huur', ['Lisa'], 'order_line')).toBe(false);
  });
  test('an ordinary masked text passes', () => {
    for (const text of ['Huur september ⟦1⟧', '⟦1⟧ ⟦2⟧ ⟦3⟧ ⟦4⟧ ⟦5⟧ ⟦6⟧ huur', 'T.a.v. mevr. ⟦1⟧ huur', 'Naam: ⟦1⟧, huur', '⟦1⟧ september ⟦2⟧ om ⟦3⟧']) expect([text, leaks(text, ['Lisa'], 'tx_text')]).toEqual([text, false]);
    for (const text of ['Melk halfvol 2L', 'Batterijen AA 8 stuks', 'Bestelnr ⟦1⟧ lamp', 'Verzending naar ⟦1⟧, ⟦2⟧ ⟦3⟧']) expect([text, leaks(text, ['Lisa'], 'order_line')]).toEqual([text, false]);
  });
});

describe('a text built to be slow', () => {
  /** The quickest of a few runs, so a busy machine does not decide. */
  const quickest = (piece: string, chars: number): number => {
    const raw = piece.repeat(Math.ceil(chars / piece.length));
    let ms = Infinity;
    for (let run = 0; run < 6; run++) {
      const t0 = performance.now();
      for (let i = 0; i < 10; i++) for (const kind of ['tx_text', 'order_line'] as const) prepare(kind, raw, ['Lisa Jansen']);
      ms = Math.min(ms, performance.now() - t0);
    }
    return ms;
  };
  // A pattern that starts again at every hyphen (START instead of START_WORD in mask.ts) takes sixteen times as long.
  test.each([['a-'], ["'-"], ["o'"], ['a'], ['A'], ['1'], ['a@'], ['a.'], ['A. '], ['de '], ['Aa '], ['1 '], ['klant'], ['naam ']])('%s: four times the text costs no more than eight times the time', (piece) => {
    quickest(piece, 500); // the first runs also compile the patterns
    expect(quickest(piece, 2000) / quickest(piece, 500)).toBeLessThan(8);
  });
  test('only the first 2,000 characters are looked at, and such a text is not sent', () => {
    const p = prepare('tx_text', 'huur '.repeat(1000));
    expect([p.source.length <= 2000, p.sendable]).toEqual([true, false]);
  });
});


describe('the wire form', () => {
  test('placeholders are wrapped translate="no" and the text is escaped', () => {
    expect(toWire('Betaling voor AT&T <3 ⟦1⟧')).toBe('Betaling voor AT&amp;T &lt;3 <span translate="no">⟦1⟧</span>');
  });
  test('decodeEntities reads named, decimal and hexadecimal entities and leaves an unknown one', () => {
    expect(decodeEntities('a&nbsp;b &#39;c&#x27; &quot;d&quot; &foo; &constructor; &#99999999;')).toBe("a b 'c' \"d\" &foo; &constructor; &#99999999;");
    expect(decodeEntities('&amp;lt;')).toBe('&lt;');
  });
});

describe('a translation comes back whole or not at all', () => {
  const source = 'Huur van ⟦1⟧ tot ⟦2⟧';
  const span = (n: string) => `<span translate="no">⟦${n}⟧</span>`;
  test.each<[string, string, string | null]>([
    ['as asked', `Rent from ${span('1')} to ${span('2')}`, 'Rent from ⟦1⟧ to ⟦2⟧'],
    ['moved', `To ${span('2')}, from ${span('1')}: rent`, 'To ⟦2⟧, from ⟦1⟧: rent'],
    ['the span is gone', 'Rent from ⟦1⟧ to ⟦2⟧', 'Rent from ⟦1⟧ to ⟦2⟧'],
    ['spaces inside', 'Rent from ⟦ 1 ⟧ to ⟦2 ⟧', 'Rent from ⟦1⟧ to ⟦2⟧'],
    ['Arabic-Indic digits', 'إيجار من ⟦١⟧ إلى ⟦٢⟧', 'إيجار من ⟦1⟧ إلى ⟦2⟧'],
    ['direction marks inside', 'إيجار من ⟦\u200F1\u200F⟧ إلى ⟦2⟧', 'إيجار من ⟦1⟧ إلى ⟦2⟧'],
    ['brackets as entities', 'Rent from &#10214;1&#10215; to ⟦2⟧', 'Rent from ⟦1⟧ to ⟦2⟧'],
    ['the space next to a span is gone', `Rent from${span('1')}to${span('2')}`, 'Rent from ⟦1⟧ to ⟦2⟧'],
    ['an entity', `Rent &amp; water ${span('1')} ${span('2')}`, 'Rent & water ⟦1⟧ ⟦2⟧'],
    ['dropped', `Rent from ${span('1')}`, null],
    ['doubled', `Rent ${span('1')} ${span('1')} ${span('2')}`, null],
    ['changed to another number', `Rent ${span('1')} ${span('3')}`, null],
    ['one too many', `Rent ${span('1')} ${span('2')} ${span('3')}`, null],
    ['other brackets', 'Rent from [1] to ⟦2⟧', null],
    ['a broken bracket', 'Rent from ⟦1 to ⟦2⟧ and ⟦1⟧', null],
    ['nothing', '', null],
  ])('%s', (_what, out, expected) => expect(fromWire(out, source)).toBe(expected));

  test('every text of the tables survives a round trip, also backwards', () => {
    for (const [kind, raw] of [['tx_text', 'Factuur 2024-001 € 12,50 NL91ABNA0417164300 op 12-09-2026 naar jan@example.com'], ['order_line', 'Giftcard € 50 AT&T <b>'], ['agenda_text', 'Gesprek met juf Marieke om 10:30 & lunch']] as const) {
      const p = prepare(kind, raw);
      expect(restore(fromWire(toWire(p.source), p.source)!, p.tokens, 'en')).toBe(plain(raw));
      const turned = p.source.split(' ').reverse().join(' ');
      expect(restore(fromWire(toWire(turned), p.source)!, p.tokens, 'en')).toBe(restore(turned, p.tokens, 'en'));
    }
  });
});

describe('restore and remask', () => {
  test('restore puts the values of this text back, isolated in Arabic, and drops a placeholder it has no value for', () => {
    expect(restore('Rent September ⟦1⟧', ['12-09-2026'], 'en')).toBe('Rent September 12-09-2026');
    expect(restore('إيجار ⟦1⟧ ⟦2⟧', ['12-09-2026', 'Lisa'], 'ar')).toBe('إيجار \u206812-09-2026\u2069 \u2068Lisa\u2069');
    expect(restore('Rent ⟦2⟧', ['x'], 'en')).toBe('Rent');
    expect(restore('Rent ⟦1⟧', ['$& $1'], 'en')).toBe('Rent $& $1');
  });
  test('remask turns the kept values in an edit back into placeholders, every occurrence', () => {
    expect(remask('Rent for September 12-09-2026', ['12-09-2026'])).toBe('Rent for September ⟦1⟧');
    expect(remask('12-09-2026: rent 12-09-2026', ['12-09-2026'])).toBe('⟦1⟧: rent ⟦1⟧');
    expect(remask('إيجار \u206812-09-2026\u2069', ['12-09-2026'])).toBe('إيجار ⟦1⟧');
    expect(remask('Rent for September', ['12-09-2026'])).toBe('Rent for September');
  });
  test('whole words only, longest value first, and never a value of one or two characters', () => {
    expect(remask('Lisa and Lisanne', ['Lisa'])).toBe('⟦1⟧ and Lisanne');
    expect(remask('Lisa Jansen', ['Lisa', 'Lisa Jansen'])).toBe('⟦2⟧');
    expect(remask('Rent 5', ['5'])).toBe('Rent 5');
  });
  test('two equal values each keep their own placeholder', () => {
    expect(remask('from 12-09 to 12-09', ['12-09', '12-09'])).toBe('from ⟦1⟧ to ⟦2⟧');
  });
});
