import { decodeEntities, fromWire, leaks, PLACEHOLDER, placeholders, prepare, remask, restore, toWire } from '../mask';
import type { TextKind } from '../types';

// The privacy contract of the incoming texts: what of a received text may leave the phone. Every name, number and address
// here is made up. A character that is not in `source` is not sent; `tokens` stay on the phone.
//   - A bank text: only words of the lists in words.ts, in every case (ruling S-10).
//   - An order or receipt line: with any sign of a person or a place it is not sent at all (S-12, S-22), `null` in the tables.
//     Otherwise it goes without its prices, numbers and codes, and without the words with a capital no list has (S-21).
//   - An agenda text: the owner's own model only, without the names that show themselves.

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
/** `null`: the text is one private value from end to end, and not sendable. */
function gives(kind: TextKind, raw: string, source: string | null, known?: readonly string[]) {
  const p = sound(kind, raw, known);
  if (source === null) expect([p.source, p.sendable]).toEqual(['⟦1⟧', false]);
  else expect(p.source).toBe(source);
}

const SARA = ['Sara'];
const SAM = ['Sam'];
type Row = [kind: TextKind, raw: string, source: string | null, known?: readonly string[]];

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
    ['tx_text', 'pin 4821', null, SARA], // "Pin" and "Bel" are names too, so they are in no list
    ['tx_text', 'bel 06-12 34 56 78', null, SARA],
    ['tx_text', 'code 482 193', 'code ⟦1⟧', SARA], // neighbours that are held back are one value
    ['tx_text', '+31 6 1234 5678 terugbellen', '⟦1⟧ terugbellen', SARA],
    ['tx_text', 'levering Kerkstraat 12, 5461 AB Veghel', 'levering ⟦1⟧, ⟦2⟧', SARA],
    ['tx_text', 'Machtiging NL12ZZZ123456780000', 'Machtiging ⟦1⟧', SARA],
    ['tx_text', 'www.site.nl/x?token=abc123 betaling', '⟦1⟧ betaling', SARA],
    ['tx_text', 'Factuur 2024-001 € 12,50 NL91ABNA0417164300 op 12-09-2026 naar jan@example.com', 'Factuur ⟦1⟧ € ⟦2⟧ op ⟦3⟧ naar ⟦4⟧', SARA],
    ['tx_text', 'Tikkie ID 000412345678, Boodschappen, S. de Boer, NL12ABNA0123456789', 'Tikkie ID ⟦1⟧, Boodschappen, ⟦2⟧, ⟦3⟧', SARA], // S-11: a listed word with a capital
    ['tx_text', 'Boodschappen huis, Sanne de Boer, NL12INGB0001234567', 'Boodschappen huis, ⟦1⟧, ⟦2⟧', SARA],
    ['tx_text', 'verjaardag Lisa', 'verjaardag ⟦1⟧', SARA],
    ['tx_text', 'cadeau voor Lisa en Sam', 'cadeau voor ⟦1⟧ en ⟦2⟧', SARA],
    ['tx_text', 'T.a.v. mevr. Jansen huur', 'T.a.v. mevr. ⟦1⟧ huur', SARA],
    ['tx_text', 'Betaling aan Sara voor AT&T', 'Betaling aan ⟦1⟧ voor ⟦2⟧', SARA],
    ['tx_text', '⟦1⟧ Huur 123456', '⟦1⟧ Huur ⟦2⟧', SARA], // brackets that came with the text are not ours
    ['tx_text', 'دفعة ١٢٫٥٠ € بتاريخ ١٢-٠٩-٢٠٢٦ رقم ١٢٣٤٥٦٧٨', '⟦1⟧ € ⟦2⟧', SARA], // the lists hold no Arabic words
    ['tx_text', '€ 12,50', '€ ⟦1⟧', SARA],
    ['tx_text', 'HUUR SEPTEMBER JANSEN', 'HUUR SEPTEMBER ⟦1⟧', SARA],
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
    ['order_line', 'Philips Hue E27 1100lm', null], // a brand and its codes: nothing is left to translate
    // The whole order number, its short last group too.
    ['order_line', 'Bestelnr 1027 4331 02 lamp', 'Bestelnr ⟦1⟧ lamp'],
    ['order_line', 'Simkaart 0612345678', 'Simkaart ⟦1⟧'],
    ['order_line', 'Verzending naar Lisa Jansen', null],
    ['order_line', 'Hoes voor Samsung', 'Hoes voor ⟦1⟧'], // S-21: a word with a capital that no list has
  ];
  test.each(TABLE)('%s: %s', (...[kind, raw, source, known]) => gives(kind, raw, source, known)); // a rest parameter: Jest would pass `done` for a missing one
});

// KNOWN MISSES. The masking is not complete: these names and places leave the phone. They stand here so nobody reads the
// masking as "names are removed". In a bank text only a name that is also a word of the lists is left; on a line a name
// that nothing marks as one.
describe('known misses', () => {
  const MISSES: Row[] = [
    ['tx_text', 'cadeau Mei', 'cadeau Mei'], // names that are a word of the lists: Mei, Juli, Sep, Door, To, Om, Er
    ['tx_text', 'cadeau Sep', 'cadeau Sep'],
    ['tx_text', 'betaling aan Door', 'betaling aan Door'],
    ['tx_text', 'cadeau voor Om en To', 'cadeau voor Om en To'],
    ['tx_text', 'huur Er', 'huur Er'],
    ['tx_text', 'huur lisa zondag', 'huur ⟦1⟧ zondag'], // a surname that is one, behind a first name
    ['tx_text', 'Betaling Emma Huis oktober', 'Betaling ⟦1⟧ Huis oktober'],
    ['tx_text', 'huur okt a.m. kowalska', 'huur okt a.m. ⟦1⟧'], // two initials that read as an abbreviation
    ['order_line', 'MOK LISA', 'MOK LISA'], // a line without small letters: only the signs of line.ts
    ['order_line', 'FOTOALBUM SANNE DE VRIES', 'FOTOALBUM SANNE DE VRIES'],
    ['order_line', 'mok lisa', 'mok lisa'], // a name in small letters
    ['order_line', 'Lisa mok', 'Lisa mok'], // the first word in front of an ordinary one
    ['order_line', 'Mok Lisa Groen', 'Mok ⟦1⟧ Groen'], // a surname that is a word of a product
    ['order_line', 'Mok Zak en Emma', 'Mok Zak en ⟦1⟧'], // first names a product line cannot do without: jas, zak, slim, rok
    ['order_line', 'Slabbetje Jas roze', 'Slabbetje Jas roze'],
    ['order_line', 'Mok Slim en Rok', 'Mok Slim en Rok'],
    ['order_line', 'Mok Mei en Juli', 'Mok Mei en Juli'], // and the same words as in a bank text
    ['order_line', 'Mok Sep en Door', 'Mok Sep en Door'],
    ['order_line', 'Mok To en Om', 'Mok To en Om'],
    ['order_line', 'Kussen m. jansen', 'Kussen m. jansen'], // an initial that reads like "z. suiker"
    ['order_line', 'كيك أحمد', 'كيك أحمد'], // a name in Arabic script without a title
    ['order_line', 'Kaas 4 voor 5', 'Kaas 4 voor 5'], // a small number nothing labels
    ['order_line', 'FOLIE AB 12 CD', 'FOLIE AB 12 CD'], // a plate with spaces nothing labels
    ['order_line', 'Veghel', 'Veghel'], // a town alone
  ];
  test.each(MISSES)('%s: %s', (...[kind, raw, source, known]) => gives(kind, raw, source, known));
});

describe('attacks on a bank text', () => {
  const T: [raw: string, source: string | null, known?: readonly string[]][] = [
    // a name after any sign or number, not only after a letter
    ['Huur Lisa & Tom', 'Huur ⟦1⟧ & ⟦2⟧'],
    ['Huur 2 Lisa', 'Huur ⟦1⟧'],
    ['Betaald. Lisa komt later', 'Betaald. ⟦1⟧'],
    ['zwemles Noah 2x per week', 'zwemles ⟦1⟧ week'],
    ['0612345678 Lisa betaalt', '⟦1⟧ betaalt'],
    ['NL91ABNA0417164300 Lisa', null],
    ['Kerkstraat 12, 5461 AB Lisa betaalt', '⟦1⟧, ⟦2⟧ betaalt'],
    ['5461 AB Lisa betaalt', '⟦1⟧ betaalt'],
    ['Lisa Kerkstraat 12', null],
    // letters outside Latin-1, a month that is a first name, a particle that is a first name
    ['Betaling aan Şahin', 'Betaling aan ⟦1⟧'],
    ['Betaling aan Łukasz Żółkowska', 'Betaling aan ⟦1⟧'],
    ['cadeau Zoë', 'cadeau ⟦1⟧'],
    ['cadeau Zoe\u0308', 'cadeau ⟦1⟧'],
    ['Betaling aan Jan', 'Betaling aan ⟦1⟧'],
    ['Betaling aan Ben', 'Betaling aan ⟦1⟧'],
    // small letters, capitals between small letters, initials, joined names
    ['betaling aan lisa', 'betaling aan ⟦1⟧'],
    ['Lisa verjaardag', '⟦1⟧ verjaardag'],
    ['Betaling JANSEN huur', 'Betaling ⟦1⟧ huur'],
    ['JANSEN huur september', '⟦1⟧ huur september'],
    ['Betaling aan J Jansen', 'Betaling aan ⟦1⟧'],
    ['Huur J.P. de Vries', 'Huur ⟦1⟧'],
    ["Huur O'Neill", 'Huur ⟦1⟧'],
    ['cadeau Anne-Fleur', 'cadeau ⟦1⟧'],
    ['LisaJansen huur', '⟦1⟧ huur'],
    // the word that gives a name away is sent, the name is not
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
    ['Tikkie, pizza, karin zondag, NL12INGB0001234567', 'Tikkie, pizza, ⟦1⟧, ⟦2⟧'], // the field in front of the account is a person, whatever its words
    ['Sanne de Boer', null],
    ['Lisa Jansen verjaardag', '⟦1⟧ verjaardag'],
    ["Lisa's verjaardag", '⟦1⟧ verjaardag'],
    ['Lisa en Tom huur', '⟦1⟧ en ⟦2⟧ huur'],
    ['Lisa, huur september', '⟦1⟧, huur september'],
    ['Lisa betaalt huur, groeten Lisa', '⟦1⟧ betaalt huur, ⟦2⟧'],
    ['cadeau van lisa aan mevr. Lisa Boersma', 'cadeau van ⟦1⟧ aan mevr. ⟦2⟧'],
    ['Jansen', null],
    ['JANSEN 2026-09', null],
    ['Huur', 'Huur'],
    // addresses
    ['Kerkstraat 12 huur', '⟦1⟧ huur'],
    ['huur kerkstraat 12', 'huur ⟦1⟧'],
    ['lekkage kerkstraat', 'lekkage ⟦1⟧'],
    ['huur Laan van Meerdervoort 12a', 'huur ⟦1⟧'],
    ['rent 12 High Street', 'rent ⟦1⟧'],
    ['levering kerkstraat 12, 5461 ab veghel', 'levering ⟦1⟧, ⟦2⟧'],
    // links, mail addresses and account names that are not written by the book
    ['bol.com/x/lisa betaling', '⟦1⟧ betaling'],
    ['tikkie.me/pay/abcdef betaling', '⟦1⟧ betaling'],
    ['HTTPS://BETAAL.EXAMPLE/abc huur', '⟦1⟧ huur'],
    ['lisa_jansen huur', '⟦1⟧ huur'],
    ['lisa.jansen huur', '⟦1⟧ huur'],
    ['mail jan @ example.com', 'mail ⟦1⟧'],
    ['mail jan apenstaartje example punt com', 'mail ⟦1⟧'],
    ['josé@example.com betaald', '⟦1⟧ betaald'],
    ['jan(at)example.com betaald', '⟦1⟧ betaald'],
    ['@lisa huur', '⟦1⟧ huur'],
    // zero-width characters, odd spaces, full-width, raised, circled and drawn digits, a look-alike letter, an emoji
    ['NL91\u200BABNA\u200B0417\u200B164300 huur', '⟦1⟧ huur'],
    ['Huur Li\u200Bsa', 'Huur ⟦1⟧'],
    ['betaling 06\u00A012\u200934\u202F56\u300078', 'betaling ⟦1⟧'],
    ['betaling \uFF10\uFF16\uFF11\uFF12\uFF13\uFF14\uFF15\uFF16\uFF17\uFF18', 'betaling ⟦1⟧'],
    ['huur \uFF2C\uFF49\uFF53\uFF41', 'huur ⟦1⟧'],
    ['mail lisa\uFF20example.com', 'mail ⟦1⟧'],
    ['code ①②③④', 'code ⟦1⟧'],
    ['code ⁴⁸²¹', 'code ⟦1⟧'],
    ['code 𝟒𝟖𝟐𝟏', 'code ⟦1⟧'],
    ['betaling \u0408ansen', 'betaling ⟦1⟧'],
    ['huur 🏠 Lisa', 'huur ⟦1⟧'],
    // Arabic: in no list, so nothing of it is sent
    ['دفعة إلى Lisa', null],
    ['هدية إلى أحمد', null],
    ['huur إيجار شارع الملك فيصل ١٢', 'huur ⟦1⟧'],
    // the names Kompas knows, however the bank wrote them
    ['ZOE verjaardag', '⟦1⟧ verjaardag', ['Zoë']],
    ['Saras verjaardag', '⟦1⟧ verjaardag', SARA],
    ['testa huur', '⟦1⟧ huur', ['Nora Testa via Tikkie']],
    ['abonnement ziggo', 'abonnement ⟦1⟧', ['Ziggo Services B.V.']],
    ['huur سارة', 'huur ⟦1⟧', ['سارة']],
    // words that say how much: in no list
    ['boete honderd euro', 'boete ⟦1⟧ euro'],
    // what must still go, or nothing gets translated
    ['12-09-2026 Huur september', '⟦1⟧ Huur september'],
    ['Huur en servicekosten', 'Huur en servicekosten'],
    ['Boodschappen supermarkt 12-09-2026', 'Boodschappen supermarkt ⟦1⟧'],
    ['Kaartjes kerstmarkt 2026', 'Kaartjes kerstmarkt ⟦1⟧'],
    ['Abonnement sportschool maandag en woensdag', 'Abonnement sportschool maandag en woensdag'],
    ['Huur van de woning', 'Huur van de woning', ['Vereniging Van De Eigenaren']],
  ];
  test.each(T)('%s', (...[raw, source, known]) => gives('tx_text', raw, source, known));
  test('everything at once', () => {
    const { source } = sound('tx_text', 'Huur sept. + servicekosten Kerkstraat 12-A t.n.v. S. de Boer NL12 INGB 0001 2345 67 ref ABCD-EFGH');
    expect(source).toBe('Huur sept. + servicekosten ⟦1⟧ t.n.v. ⟦2⟧');
  });
});

describe('attacks on an agenda text', () => {
  const T: [raw: string, source: string, known?: readonly string[]][] = [
    ['Kinderfeestje Noah bij Monkey Town', 'Kinderfeestje ⟦1⟧ bij ⟦2⟧'],
    ['Bellen met oma Jansen', 'Bellen met oma ⟦1⟧'],
    ['Afspraak prof. Van den Berg om 14:15 in kamer B12', 'Afspraak prof. ⟦1⟧ om ⟦2⟧ in kamer ⟦3⟧'],
    ['Beste Lisa, tot dinsdag', '⟦1⟧, tot dinsdag'], // "Beste" is a surname too (S-13)
    ['Vriendelijke groet, Sanne', 'Vriendelijke groet, ⟦1⟧'],
    ['Breng je pasje mee. Kom op tijd.', 'Breng je pasje mee. Kom op tijd.'],
    // small letters: a title, a label or initials give the name away
    ['gesprek juf marieke over de klas', 'gesprek juf ⟦1⟧ over de klas'],
    ['controle bij j. de vries', 'controle bij ⟦1⟧'],
    ['Naam: lisa jansen, controle', 'Naam: ⟦1⟧, controle'],
    ['bezorgd bij jansen', 'bezorgd bij ⟦1⟧'],
    ['gesprek v.d. berg', 'gesprek ⟦1⟧'],
    ['INFORMATIEAVOND LISA JANSEN', 'INFORMATIEAVOND ⟦1⟧'],
    // addresses, with the words of the street and the town
    ['bezichtiging lange kerkstraat 12, 5461 ab veghel', 'bezichtiging ⟦1⟧'],
    ['Bezichtiging Laan van Meerdervoort 12a', 'Bezichtiging ⟦1⟧'],
    ['afspraak molen weg 3', 'afspraak ⟦1⟧'],
    ['keuring kerkstraat', 'keuring ⟦1⟧'],
    // Arabic: a title gives the name away, with vowel signs and behind a Latin title as well
    ['موعد مع الدكتور أحمد', 'موعد مع الدكتور ⟦1⟧'],
    ['هدية للسيّد أحمد', 'هدية للسيّد ⟦1⟧'],
    ['موعد مع د/ أحمد علي', 'موعد مع د/ ⟦1⟧'],
    ['موعد شارع الملك فيصل ١٢', 'موعد ⟦1⟧'],
    ['controle t.n.v. أحمد حسن', 'controle t.n.v. ⟦1⟧'],
    ['هدية مُحمد', 'هدية ⟦1⟧', ['محمد']],
    ['controle zoe', 'controle ⟦1⟧', ['Zoë']],
  ];
  test.each(T)('%s', (...[raw, source, known]) => gives('agenda_text', raw, source, known));
});

describe('attacks on an order or receipt line', () => {
  const T: [raw: string, source: string | null][] = [
    // amounts: a small number is a quantity only when nothing says otherwise
    ['Giftcard € 50', 'Giftcard ⟦1⟧'],
    ['Cadeaubon 25 euro', 'Cadeaubon ⟦1⟧'],
    ['Korting 10', 'Korting ⟦1⟧'],
    ['Statiegeld 0,25', 'Statiegeld ⟦1⟧'],
    ['TEGOED 15,-', 'TEGOED ⟦1⟧'],
    ['بطاقة هدية ٥٠ يورو', 'بطاقة هدية ⟦1⟧'],
    // customer, order, card and phone numbers
    ['Pin: 482', null], // S-22: a colon behind a word that is not about the product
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
    ['Tickets 12 september 2026', 'Tickets ⟦1⟧ september ⟦2⟧'],
    ['Tickets 3 mei', 'Tickets ⟦1⟧ mei'],
    // a person or a place: not sent
    ['Klant 482', null],
    ['Levering 12 september 2026', null],
    ['Verzending Kerkstraat 12', null],
    ['Verzending naar Lisa Jansen, Lange Kerkstraat 12, 5461 AB Veghel', null],
    ['T.n.v. Lisa Jansen', null],
    ['Bestelling J. de Boer', 'Bestelling ⟦1⟧'],
    ['Fotoboek familie de Boer', null],
    ['Naam: Lisa', null],
    ['Mok met naam Lisa', null],
    ['Mok, gravure: Lisa & Tom', null],
    ['Mok met tekst "Voor Lisa"', null],
    // what must still go
    ['Biologische halfvolle melk 1L', 'Biologische halfvolle melk 1L'],
    ['Toiletpapier 24 rollen', 'Toiletpapier 24 rollen'],
    ['2x Tandpasta 75 ml', '2x Tandpasta 75 ml'],
    ['Kids Sneaker maat 31', 'Kids Sneaker maat 31'],
  ];
  test.each(T)('%s', (raw, source) => {
    gives('order_line', raw, source);
    gives('receipt_line', raw, source);
  });
  test('a known name on a line: not sent, in any case', () => {
    for (const raw of ['Mok noor', 'MOK NOOR', "Noor's mok", 'mok n o o r']) gives('order_line', raw, null, ['Noor Jansen']);
  });
});

// Every private value behind every sign, in every kind of text: no part of it may be left.
test('a private value is kept back whatever stands in front of it or behind it', () => {
  const VALUES: [value: string, parts: string[]][] = [
    ['NL91ABNA0417164300', ['nl91', 'abna', '0417', '4300']], ['NL91 ABNA 0417 1643 00', ['nl91', 'abna', '0417', '1643']], ['nl91abna0417164300', ['nl91', 'abna', '0417']],
    ['GB29 NWBK 6016 1331 9268 19', ['gb29', 'nwbk', '6016', '9268']], ['DE12ZZZ00000012345', ['de12', 'zzz', '12345']],
    ['0612345678', ['0612', '5678']], ['06-12345678', ['12345678']], ['06 1234 5678', ['1234', '5678']], ['+31612345678', ['3161']], ['+31 (0)6 1234 5678', ['1234', '5678']], ['0031 6 12345678', ['0031', '12345678']],
    ['4111 1111 1111 1111', ['1111']], ['•••• 98765', ['98765']], ['123456782', ['1234']],
    ['€12,50', ['12', '50']], ['12,50', ['12', '50']], ['1.250,00 EUR', ['250', '00']], ['€ 1250', ['1250']], ['-12,50', ['50']],
    ['12-09-2026', ['09', '2026']], ['12/9', ['12/', '/9']], ['2026-09-12', ['2026', '-09']], ['10:30', ['10', '30']],
    ['AB-12345-X', ['ab-', '12345']], ['Z12345', ['z1', '2345']], ['lisa@example.com', ['lisa', 'example']], ['https://example.com/a?b=c', ['example', 'a?b']], ['www.example.com/x', ['example']],
    ['5461 AB', ['5461', 'ab']], ['Kerkstraat 12', ['kerkstraat', '12']], ['Kerkstraat 12, 5461 AB Veghel', ['kerkstraat', '12', '5461', 'veghel']], ['S. de Boer', ['boer']], ['Van den Berg', ['berg']],
    ['Lisa Jansen', ['lisa', 'jansen']], ['Łukasz', ['ukasz']], ['Lisa', ['lisa']], ['Jansen-de Vries', ['jansen', 'vries']],
  ];
  const BEFORE = ['huur ', 'huur: ', 'huur, ', 'huur; ', 'huur - ', 'huur – ', 'huur/', 'huur (', 'huur & ', 'huur + ', 'huur. ', 'huur "', 'huur ‘', 'huur\u00A0', 'huur\u200B ', 'HUUR: ', 'إيجار ', 'huur 2 '];
  const AFTER = ['', ' betaald', ', betaald', ') betaald', '. Betaald', '/betaald', '" betaald', ' 2026'];
  const left: string[] = [];
  for (const kind of ['tx_text', 'agenda_text', 'order_line', 'receipt_line'] as const) {
    for (const [value, parts] of VALUES) {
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
    for (const raw of ['', '   ', '€ 12,50', '12-09-2026 NL91ABNA0417164300', 'op 12-09-2026', 'mevr. Jansen', 'هدية لأحمد', 'x'.repeat(501), 'huur '.repeat(101), `huur ${'1 '.repeat(1200)}`]) expect([raw.slice(0, 30), prepare('tx_text', raw).sendable]).toEqual([raw.slice(0, 30), false]);
    expect(prepare('tx_text', 'Huur september').sendable).toBe(true);
    expect(prepare('agenda_text', 'دفعة ١٢').sendable).toBe(true);
  });
  test('only the first 2,000 characters are looked at, and such a text is not sent', () => {
    const p = prepare('tx_text', 'huur '.repeat(1000));
    expect([p.source.length <= 2000, p.sendable]).toEqual([true, false]);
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
    ['a name behind a title', 'order_line', 'mok mevr. jansen'], ['a name behind a label', 'order_line', 'naam: lisa'], ['initials', 'tx_text', 'betaling j. de vries'], ['a capitalised word', 'tx_text', 'betaling Jansen'], ['a word in capitals', 'tx_text', 'HUUR JANSEN'], ['a word that is in no list', 'tx_text', 'betaling aan lisa'], ['a label on a line with its value taken out', 'order_line', 'Verzending naar ⟦1⟧'],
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
    for (const text of ['Melk halfvol 2L', 'Batterijen AA 8 stuks', 'Bestelnr ⟦1⟧ lamp', 'Tickets ⟦1⟧ september ⟦2⟧']) expect([text, leaks(text, ['Lisa'], 'order_line')]).toEqual([text, false]);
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
