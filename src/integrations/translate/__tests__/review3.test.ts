import { leaks, prepare, restore } from '../mask';
import type { TextKind } from '../types';
import { inBankLists } from '../words';

// The third privacy review and the rulings S-17, S-18, S-21 to S-23 and S-26. The open part of a line is turned around: a
// word with a capital that is in no list is held back, so nobody has to know a sign for it. Every name is made up.

type Row = [raw: string, source: string | null, known?: readonly string[]];
/** `null`: the text is one private value from end to end, and not sendable. */
function gives(kind: TextKind, raw: string, source: string | null, known: readonly string[] = []) {
  const p = prepare(kind, raw, known);
  expect(restore(p.source, p.tokens, 'en')).toBe(raw.replace(/\s+/g, ' ').trim());
  expect(leaks(p.source, known, kind)).toBe(false);
  if (source === null) expect([p.source, p.sendable]).toEqual(['⟦1⟧', false]);
  else expect(p.source).toBe(source);
}
const lines = (rows: Row[]) => test.each(rows)('%s', (...[raw, source, known]) => { gives('order_line', raw, source, known); gives('receipt_line', raw, source, known); });
const bank = (rows: Row[]) => test.each(rows)('%s', (...[raw, source, known]) => gives('tx_text', raw, source, known));

describe('the 25 lines of the review', () => {
  lines([
    // L1: a colon behind a word that is not about the product
    ['Kaarthouder: Zofia Nowak', null], ['Cardholder: Emre Yildiz', null], ['Cursist: Fatma Yildiz', null], ['Cliënt: Yusuf Demir', null], ['Volwassene 1: Anna Kowalska', null], ['Bediening: Emre', null], ['Pasażer: Anna Kowalska', null], ['الراكب: فاطمة أحمد', null],
    // L2: a relation or a real title in front of small letters, a flight, a label of a person anywhere: the line stays here
    ['Mok juf marieke', null], ['Taart opa mehmet', null], ['Consult dr. jansen', null], ['Vlucht AMS-IST YILDIZ / EMRE MR', null], ['Treinkaart Anna Kowalska (reiziger)', null], ['Attentie Emre Kaya', null], ['Rouwkaart overledene Truus Jansen', null],
    // and where only the capitals show it, the name goes out of the line
    ['Fotoalbum Sanne de Vries', 'Fotoalbum ⟦1⟧'], ['Kussen Karim el Amrani', 'Kussen ⟦1⟧'], ['Fotoalbum van de Berg', 'Fotoalbum ⟦1⟧'], ['Kaart JP de Vries', 'Kaart ⟦1⟧'], ['Pasfoto Yildiz E.', 'Pasfoto ⟦1⟧.'],
    ['Geboekt door Fatma Yildiz', 'Geboekt door ⟦1⟧'], ['Gereserveerd voor Anna Kowalska', 'Gereserveerd voor ⟦1⟧'],
    // L3
    ['Pakket Istiklal Caddesi 5 Istanbul', null], ['Pakket Via Roma 12 Milano', null], ['Postbus 44 Boxtel', null],
  ]);
});

describe('S-21: a word with a capital that is in no list', () => {
  lines([
    ['Mok Lisa', 'Mok ⟦1⟧'], ['Hoes voor Samsung', 'Hoes voor ⟦1⟧'], ['Cadeau voor Lisa', 'Cadeau voor ⟦1⟧'], ['Kussen "Lisa & Tom"', 'Kussen "⟦1⟧ & ⟦2⟧"'], ['Koffer JANSEN/LISA', 'Koffer ⟦1⟧/⟦2⟧'],
    ['Mok Zoë', 'Mok ⟦1⟧'], ['Mok Çiğdem Şahin-Öz', 'Mok ⟦1⟧'], ['Mok LISA', 'Mok ⟦1⟧'], ['Mok van Lisa', 'Mok van ⟦1⟧'],
    ['Fotokalender Van den Heuvel', null], ['Bestelling J. de Boer', 'Bestelling ⟦1⟧'], ['Bestelling M Yildiz', 'Bestelling ⟦1⟧'], ['Pasfoto Jansen, L.', 'Pasfoto ⟦1⟧.'], ['Fotoboek Van de Berg', 'Fotoboek ⟦1⟧'],
    // the first word goes with a held word directly behind it, and only then
    ['Philips Hue lamp', '⟦1⟧ lamp'], ['Lisa en Tom mok', '⟦1⟧ en ⟦2⟧ mok'], ['Sanne de Vries mok', '⟦1⟧ mok'], ['2x Philips Hue lamp', '2x ⟦1⟧ lamp'], ['Zwarte lamp Philips', 'Zwarte lamp ⟦1⟧'],
    // a capital behind "de" or "van" is a name, in a list or not
    ['Mok Sanne de Wit', 'Mok ⟦1⟧'], ['Mok de Groot', 'Mok ⟦1⟧'],
    // a letter of a size or a type stays
    ['Trui maat M rood', 'Trui maat M rood'], ['USB C Kabel zwart', 'USB C Kabel zwart'], ['T-shirt wit', 'T-shirt wit'], ['Hoes voor iPhone 12', 'Hoes voor ⟦1⟧'],
  ]);
  test('a name with a capital, behind every sign and in every place of a line', () => {
    const left: string[] = [];
    for (const name of ['Lisa', 'Lisa Jansen', 'Fatma Yildiz-Kaya', 'Sanne de Vries', 'Karim el Amrani', 'S. de Boer', 'JP de Vries', 'Yildiz E.', 'Agnieszka', "O'Neill", 'McDaniel', 'Jan', 'Emma Groot'])
      for (const before of ['Mok ', 'mok ', 'Mok met ', 'Mok, ', 'Mok (', 'Mok - ', 'Mok/', 'Rode mok 2 ', 'Zwarte jas maat 52 '])
        for (const after of ['', ' rood', ', rood', ') rood', ' maat 52', ' 2x', ' en taart']) {
          const raw = before + name + after;
          const { source } = prepare('order_line', raw);
          if (/lisa|jansen|fatma|kaya|sanne|vries|karim|amrani|boer|yildiz|agnieszka|neill|daniel|jan\b|emma/i.test(source) || leaks(source, [], 'order_line')) left.push(`${raw} -> ${source}`);
        }
    expect({ count: left.length, first: left.slice(0, 20) }).toEqual({ count: 0, first: [] });
  });
});

describe('S-22: what keeps a line here', () => {
  lines([
    ['Kortingscode: ZOMER', null], ['Extra: Lisa', null], ['Kleur: zwart', 'Kleur: zwart'], ['Broodtrommel, inhoud: 2 L', 'Broodtrommel, inhoud: 2 L'], ['Kleur: Lisa', 'Kleur: ⟦1⟧'], ['Film 16:9', 'Film ⟦1⟧'],
    ['Mok tante fatma', null], ['Shirt meester emre', null], ['Taart voor oma', 'Taart voor oma'], ['Trui kind rood', 'Trui kind rood'], ['Houder voor telefoon', 'Houder voor telefoon'], ['MOK JUF MARIEKE', null], ['HOUDER EMRE', null],
    ['Kaarthouder zofia', null], ['TICKET VOLWASSENE (REIZIGER)', null], ['Boarding pass', null], ['BESTELLING J. DE BOER', null], ['TICKET J JANSEN', null], ['PASFOTO YILDIZ E.', null], ['KOFFER JANSEN/LISAMR', null],
    ['Pakket Ataturk Sokak 12', null], ['Pakket aleja Lipowa 8', null], ['PO Box 44', null],
  ]);
});

// A check that takes one rule away at a time found these without a text of their own.
describe('every sign on its own', () => {
  test.each([
    'Doos naamsticker noor', 'Doos locatie veghel', 'Doos filiaal veghel', 'Doos vestiging veghel', 'Doos afhaalpunt veghel',
    'Doos cardholder', 'Doos rekeninghouder', 'Doos attentie', 'TICKET LISA JANSEN DHR', 'TICKET LISA JANSEN MEVR', 'TICKET LISA JANSEN MEVROUW', 'TICKET LISA JANSEN MW', 'TICKET LISA JANSEN MEJ', 'TICKET LISA JANSEN MRS',
    'Doos vluchtnummer', 'Vliegticket bangkok', 'Flight to rome',
  ])('not sent: %s', (raw) => gives('order_line', raw, null));
  lines([
    ['CADEAUKAART XKQF-PLMW', 'CADEAUKAART ⟦1⟧'], ['ORDERNR XKQFPL LAMP', 'ORDERNR ⟦1⟧ LAMP'], // on a line in capitals a code is no strange word
    ['VITAMINE C BRUIS', 'VITAMINE C BRUIS'], ['USB C KABEL', 'USB C KABEL'],
    ['Het Grote Kookboek voor kinderen', 'Het Grote Kookboek voor kinderen'], ['2x Philips lamp', '2x Philips lamp'],
  ]);
  bank([['cadeau juf en koffie zaterdag', 'cadeau juf en koffie zaterdag']]);
});

// What an ordinary receipt or order gives Google. The brand comes back as it was printed. The last column says whether the
// translation is still of use: the word for the thing itself is among what is sent.
describe('30 ordinary product lines: what Google gets', () => {
  const T: [style: 'sentence' | 'title' | 'capitals', raw: string, source: string, useful: boolean][] = [
    ['sentence', 'Hoes voor Samsung Galaxy S24 zwart', 'Hoes voor ⟦1⟧ zwart', true],
    ['sentence', 'Set van 3 katoenen hemden wit', 'Set van 3 katoenen hemden wit', true],
    ['sentence', 'Philips Hue lamp E27 warm wit', '⟦1⟧ lamp ⟦2⟧ warm wit', true],
    ['sentence', 'Verlengsnoer 5 meter met schakelaar', 'Verlengsnoer 5 meter met schakelaar', true],
    ['sentence', 'Lego Duplo brandweerwagen', '⟦1⟧ brandweerwagen', true],
    ['sentence', 'Nivea dagcrème droge huid 50 ml', 'Nivea dagcrème droge huid 50 ml', true],
    ['sentence', 'Douwe Egberts koffiebonen aroma rood 1 kg', '⟦1⟧ koffiebonen aroma rood 1 kg', true],
    ['sentence', 'Kinderfiets 16 inch blauw', 'Kinderfiets 16 inch blauw', true],
    ['sentence', 'Kookboek Italiaanse keuken', 'Kookboek Italiaanse keuken', true],
    ['sentence', 'AH halfvolle melk 1 liter', 'AH halfvolle melk 1 liter', true],
    ['sentence', 'Regenjas dames maat M donkerblauw', 'Regenjas dames maat M donkerblauw', true],
    ['sentence', "Bosch accuboormachine 18V met 2 accu's", "Bosch accuboormachine 18V met 2 accu's", true],
    ['title', 'Heren Winterjas Zwart Maat L', 'Heren Winterjas Zwart Maat L', true],
    ['title', 'AH Biologische Halfvolle Melk 1L', 'AH Biologische Halfvolle Melk 1L', true],
    ['title', 'Oral-B Elektrische Tandenborstel Pro 3', 'Oral-B Elektrische Tandenborstel Pro 3', true],
    ['title', 'Dames Hardloopschoenen Roze Maat 39', 'Dames ⟦1⟧ Roze Maat 39', false],
    ['title', 'Katoenen Dekbedovertrek 140x200 Grijs', 'Katoenen Dekbedovertrek ⟦1⟧ Grijs', true],
    ['title', 'Ariel Vloeibaar Wasmiddel Color 40 Wasbeurten', '⟦1⟧ Wasmiddel Color 40 Wasbeurten', true],
    ['title', 'HEMA Kinder Regenlaarzen Geel', 'HEMA Kinder Regenlaarzen Geel', true],
    ['title', 'Samsung 55 Inch 4K Smart TV', 'Samsung 55 Inch ⟦1⟧ Smart TV', true],
    ['title', 'Wireless Bluetooth Headphones Black', 'Wireless Bluetooth Headphones Black', true],
    ['title', "Tony's Chocolonely Melk Karamel Zeezout", '⟦1⟧ Melk ⟦2⟧', false],
    ['capitals', 'HALFV MELK 1L', 'HALFV MELK 1L', true],
    ['capitals', 'AH KIPFILET 500G', 'AH KIPFILET 500G', true],
    ['capitals', 'BANANEN', 'BANANEN', true],
    ['capitals', 'VOLKOREN BROOD HEEL', 'VOLKOREN BROOD HEEL', true],
    ['capitals', 'COCA COLA ZERO 1,5L', 'COCA COLA ZERO 1,5L', true],
    ['capitals', 'TOILETPAPIER 3 LAAGS', 'TOILETPAPIER 3 LAAGS', true],
    ['capitals', 'LAYS PAPRIKA CHIPS', 'LAYS PAPRIKA CHIPS', true],
    ['capitals', 'SCHARRELEIEREN 10 ST', 'SCHARRELEIEREN 10 ST', true],
  ];
  test.each(T)('%s: %s', (_style, raw, source) => gives('order_line', raw, source));
});

// The same with lines that were written after the word list was finished, so the list does not know them.
describe('30 more, written after the list', () => {
  const T: [style: 'sentence' | 'title' | 'capitals', raw: string, source: string, useful: boolean][] = [
    ['sentence', 'Afwasborstel met houten steel', 'Afwasborstel met houten steel', true],
    ['sentence', 'Zaklamp oplaadbaar 500 lumen', 'Zaklamp oplaadbaar 500 lumen', true],
    ['sentence', 'Brita waterfilter navulling 4 stuks', 'Brita waterfilter navulling 4 stuks', true],
    ['sentence', 'Tuinstoel opklapbaar antraciet', 'Tuinstoel opklapbaar antraciet', true],
    ['sentence', 'Gourmetstel voor 8 personen', 'Gourmetstel voor ⟦1⟧ personen', true],
    ['sentence', 'Pampers luierbroekjes maat 5', 'Pampers luierbroekjes maat 5', true],
    ['sentence', 'Zwitserse chocolade met hazelnoot', 'Zwitserse chocolade met hazelnoot', true],
    ['sentence', 'Ikea opbergdoos met deksel', 'Ikea opbergdoos met deksel', true],
    ['sentence', 'Oplader voor Dyson stofzuiger', 'Oplader voor ⟦1⟧ stofzuiger', true],
    ['sentence', 'Elektrische deken eenpersoons', 'Elektrische deken eenpersoons', true],
    ['sentence', 'Wandklok hout rond 30 cm', 'Wandklok hout rond 30 cm', true],
    ['sentence', 'Losse thee Earl Grey 100 gram', 'Losse thee ⟦1⟧ Grey 100 gram', true],
    ['title', 'Page Toiletpapier Kussenzacht 24 Rollen', 'Page Toiletpapier ⟦1⟧ 24 Rollen', true],
    ['title', 'Dove Douchegel Deeply Nourishing 250 ml', 'Dove Douchegel ⟦1⟧ 250 ml', true],
    ['title', 'Kinder Sneakers Met Lichtjes Maat 28', 'Kinder Sneakers Met ⟦1⟧ Maat 28', true],
    ['title', 'Unox Rookworst Extra Mager', 'Unox Rookworst Extra ⟦1⟧', true],
    ['title', 'Tefal Koekenpan 28 cm Inductie', 'Tefal Koekenpan 28 cm ⟦1⟧', true],
    ['title', 'Gazelle Fietstas Zwart Waterdicht', '⟦1⟧ Zwart Waterdicht', false],
    ['title', 'Logitech Draadloze Muis M185 Grijs', 'Logitech Draadloze Muis ⟦1⟧ Grijs', true],
    ['title', 'Campina Halfvolle Yoghurt 1 Liter', 'Campina Halfvolle Yoghurt 1 Liter', true],
    ['title', 'Badhanddoek Katoen 70 x 140 Blauw', 'Badhanddoek Katoen 70 x 140 Blauw', true],
    ['title', 'Playmobil Politieauto Met Licht', '⟦1⟧ Met ⟦2⟧', false],
    ['capitals', 'AH ELSTAR APPEL', 'AH ELSTAR APPEL', true],
    ['capitals', 'JONG BELEGEN 48', 'JONG BELEGEN 48', true],
    ['capitals', 'UIEN NET 1KG', 'UIEN NET 1KG', true],
    ['capitals', 'ZAANSE HOEVE VLA', 'ZAANSE HOEVE VLA', true],
    ['capitals', 'PLASTIC TAS', 'PLASTIC TAS', true],
    ['capitals', 'ROBIJN WASMIDDEL', 'ROBIJN WASMIDDEL', true],
    ['capitals', 'KOFFIEBONEN 500 GR', 'KOFFIEBONEN 500 GR', true],
    ['capitals', 'BIO EIEREN 6 ST', 'BIO EIEREN 6 ST', true],
  ];
  test.each(T)('%s: %s', (_style, raw, source) => gives('order_line', raw, source));
});

describe('bank texts: S-17, S-18, S-23, S-26', () => {
  bank([
    // behind a profession, a relation or a role a listed word goes; a name, a day, a month or a feast does not
    ['Oppas uren juni', 'Oppas uren ⟦1⟧'], ['Tandarts controle', 'Tandarts controle'], ['Tandarts Zondag', 'Tandarts ⟦1⟧'], ['Declaratie huisarts kosten 2026', 'Declaratie huisarts kosten ⟦1⟧'], ['tandarts controle zaterdag', 'tandarts controle ⟦1⟧'],
    ['cadeau juf Door', 'cadeau juf ⟦1⟧'], ['Factuur notaris Huis', 'Factuur ⟦1⟧'], ['cadeau oma Kerst', 'cadeau oma ⟦1⟧'], ['bijles leraar Bank', 'bijles leraar ⟦1⟧'], ['zwemles dochter sophie', 'zwemles dochter ⟦1⟧'],
    // behind a real title, "t.n.v." or an initial every word is held
    ['Factuur dhr. Kosten', 'Factuur dhr. ⟦1⟧'], ['huur t.n.v. Contributie', 'huur t.n.v. ⟦1⟧'], ['HUUR K SCHOOL', 'HUUR ⟦1⟧'], ['huur fam. Week', 'huur fam. ⟦1⟧'],
    // a compound says what it is about only when its first half does
    ['zorgkosten oktober', 'zorgkosten oktober'], ['Reiskosten november', 'Reiskosten november'], ['Loonbelasting 2026', 'Loonbelasting ⟦1⟧'], ['administratiekosten', 'administratiekosten'], ['schoolgeld maandtermijn', 'schoolgeld maandtermijn'],
    ['sophiekosten september', '⟦1⟧ september'], ['noahgeld', null], ['huur vangeld', 'huur ⟦1⟧'], ['huur erkosten', 'huur ⟦1⟧'], ['huur junikosten', 'huur ⟦1⟧'], ['Loon oktober', '⟦1⟧ oktober'],
    // words that went out, and in
    ['HUUR SUNDAY OKAFOR OKT', 'HUUR ⟦1⟧ OKT'], ['betaling friday', 'betaling ⟦1⟧'], ['Huur Nguyen Le november', 'Huur ⟦1⟧ november'],
    ['Lidmaatschap bibliotheek 2026', 'Lidmaatschap bibliotheek ⟦1⟧'], ['Huur volkstuin 2026', 'Huur volkstuin ⟦1⟧'], ['Kinderopvang BSO oktober', 'Kinderopvang BSO oktober'], ['Abonnement krant november', 'Abonnement krant november'], ['Nieuwe huurprijs opslagruimte', 'Nieuwe huurprijs opslagruimte'], ['Contributie oudervereniging', 'Contributie oudervereniging'],
  ]);
  test('a stem does not count as a word', () => {
    for (const w of ['loon', 'reis', 'brand', 'opstal', 'spaar', 'honden', 'sunday', 'monday', 'friday']) expect([w, inBankLists(w)]).toEqual([w, false]);
  });
});

describe('agenda texts: A1', () => {
  test.each<Row>([
    ['Afspraak mevr. zondag', 'Afspraak mevr. ⟦1⟧'], ['gesprek mevr. de vries - jansen', 'gesprek mevr. ⟦1⟧'], ['gesprek mevr. jansen - controle', 'gesprek mevr. ⟦1⟧ - controle'],
    ['Tandarts controle zaterdag', 'Tandarts controle zaterdag'], ['Afspraak dr. Kosten', 'Afspraak dr. ⟦1⟧'],
  ])('%s', (...[raw, source]) => gives('agenda_text', raw, source));
});

test('a surname behind "v." or "’s-", and a foreign postcode: the capital shows them now', () => {
  gives('order_line', 'Fotoboek v. Dijk', 'Fotoboek v. ⟦1⟧');
  gives('order_line', "Fotoboek 's-Gravesande", "Fotoboek '⟦1⟧");
  gives('order_line', 'Pakket 30-702 Krakow', 'Pakket ⟦1⟧');
});
