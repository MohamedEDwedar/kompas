import { leaks, PLACEHOLDER, prepare, restore } from '../mask';
import type { TextKind } from '../types';
import { ALSO_SURNAMES, CALENDAR, EVERYDAY, JOINERS, PARTICLES, TITLES } from '../words';

// The second privacy review (70 new texts, 40 of them let something out) and the rulings S-10 to S-13 and S-16 that answer
// it: a bank text is an allowlist, a line with any sign of a person or a place is not sent. Every name is made up.

type Row = [raw: string, source: string | null, known?: readonly string[]];
const MONEY = /^[a-z]{0,40}(?:premie|kosten|bedrag|termijn|geld|nota|verzekering|belasting|vergunning|rekening)$/;
const LISTS = [EVERYDAY, CALENDAR, JOINERS, PARTICLES, TITLES, ALSO_SURNAMES];
/** The words a request would hold that no list has; a single letter only inside "i.v.m." and the like. */
const unlisted = (source: string) =>
  (source.replace(PLACEHOLDER, ' ').replace(/(?:[A-Za-z]\.){2,}|\bt\/m\b/g, ' ').toLowerCase().match(/[a-z\u0621-\u06D3]+/g) ?? []).filter((w) => !LISTS.some((l) => l.has(w)) && !(w.length >= 7 && MONEY.test(w)));

/** `null`: the text is one private value from end to end, and not sendable. */
function gives(kind: TextKind, raw: string, source: string | null, known: readonly string[] = []) {
  const p = prepare(kind, raw, known);
  expect(restore(p.source, p.tokens, 'en')).toBe(raw.replace(/\s+/g, ' ').trim());
  expect(leaks(p.source, known, kind)).toBe(false);
  if (kind === 'tx_text') expect(unlisted(p.source)).toEqual([]);
  if (source === null) expect([p.source, p.sendable]).toEqual(['⟦1⟧', false]);
  else expect(p.source).toBe(source);
}
const bank = (rows: Row[]) => test.each(rows)('%s', (...[raw, source, known]) => gives('tx_text', raw, source, known));
const line = (rows: string[]) => test.each(rows)('not sent: %s', (raw) => { gives('order_line', raw, null); gives('receipt_line', raw, null); });

describe('the texts of the second review', () => {
  // I1 to I5, I7, M1, M5 to M7: a line with any of these signs stays here
  line([
    'Reiziger 1: Lisa Jansen', 'Passagier 2 - Tom Jansen', 'Reizigers: Lisa Jansen, Tom Jansen', 'Namen: Lisa, Tom en Noah', 'Naam: Lisa Jansen; Tom Jansen', 'Aan: de Vries',
    'Levering Lisa Jansen, Dorpsstraat 5, 5280 AB Boxtel', 'Bezorgadres Lisa Jansen, Dorpsstraat 5', 'Klantnaam Lisa Jansen',
    'Sieraad, graveertekst: Lisa en Tom', 'Shirt opdruk achterkant: JANSEN 10',
    'Fotoboek familie De Vries - Jansen', 'Reiziger Mevr. Jansen e/v De Groot',
    'Fotoalbum v.d. Berg',
    'Vlucht AMS-IST JANSEN/LISA MRS',
    "Levering Dorpsstraat 5, 5211 AB 's-Hertogenbosch", "Fotoboek familie 's-Gravesande",
    'Geholpen door Lisa',
    'Levering 12 rue des Lilas, 59000 Lille', 'Levering ul. Długa 5, 00-238 Warszawa', 'Levering Kerkstraat 12, 2800 Mechelen',
    'Bezorgd bij أحمد حسن', 't.n.v. أحمد حسن',
  ]);
  // I4 to I6, M2 to M5
  bank([
    ['factuur mevr. de vries - jansen', 'factuur mevr. ⟦1⟧ - ⟦2⟧'],
    ['betaling vd berg', 'betaling ⟦1⟧'],
    ['huur v/d berg', 'huur ⟦1⟧'],
    ['HUUR MEVR K BLOEMEN SEPT', 'HUUR MEVR ⟦1⟧ SEPT'],
    ['HUUR K BLOEMEN', 'HUUR ⟦1⟧'],
    ['Factuur dhr. J. Zondag', 'Factuur dhr. ⟦1⟧'],
    ['HUUR BLOEMEN SEPTEMBER', 'HUUR ⟦1⟧ SEPTEMBER', ['Karin Bloemen']],
    ['cadeau fee', 'cadeau ⟦1⟧', ['Fee Jansen']],
    ['huur a jansen', 'huur ⟦1⟧'],
    ['betaling n de vries', 'betaling ⟦1⟧'],
    ['Huur J ansen', 'Huur ⟦1⟧'],
    ['Tikkie ID 000400000003, uitje, lisa jansen, NL12ABN', 'Tikkie ID ⟦1⟧, uitje, ⟦2⟧, ⟦3⟧'],
    ['gastouder marieke oktober', 'gastouder ⟦1⟧ oktober'],
    ['fysiotherapeut de wit', 'fysiotherapeut ⟦1⟧'],
    ['logopedist jansen', 'logopedist ⟦1⟧'],
    ['درس مستر أحمد', null],
  ]);
  // The texts that were emptied: useful again
  bank([
    ['Zorgpremie 09-2026', 'Zorgpremie ⟦1⟧'],
    ['Parkeervergunning 2026', 'Parkeervergunning ⟦1⟧'],
    ['WATERVERBRUIK 2025', 'WATERVERBRUIK ⟦1⟧'],
    ['Factuur Energie Januari 2026', 'Factuur Energie Januari ⟦1⟧'],
    ['Maandelijkse Bijdrage Sportschool', 'Maandelijkse Bijdrage Sportschool'],
    ['SEPA Incasso: Contributie Voetbalvereniging lid Noah de Groot', 'SEPA Incasso: Contributie Voetbalvereniging lid ⟦1⟧'],
    ['Oppas uren juni', 'Oppas ⟦1⟧ juni'], // S-13: the word behind a role is held, whatever list it is in
  ]);
  test('a line about a child’s coat is a product', () => gives('order_line', 'Kind trui blauw maat 104', 'Kind trui blauw maat 104'));
  test('M7, M8: an agenda text', () => {
    gives('agenda_text', 'درس مستر أحمد', 'درس مستر ⟦1⟧');
    gives('agenda_text', 'wachtwoord voor het portaal: kersentuin', 'wachtwoord ⟦1⟧ het portaal: ⟦2⟧');
    gives('agenda_text', 'het wachtwoord van de app is kersentuin', 'het wachtwoord ⟦1⟧ de app is ⟦2⟧');
  });
});

describe('S-10, S-11: a bank text sends the words of the lists and nothing else', () => {
  bank([
    // double surnames, Dutch, Arabic, Turkish and Polish names, small letters and capitals
    ['huur okt fatma yildiz kaya', 'huur okt ⟦1⟧'],
    ['Huur Van Loon oktober', 'Huur ⟦1⟧ oktober'],
    ['alimentatie zoon yusuf demir', null],
    ['kosten kamer agnieszka wojcik-nowak', 'kosten ⟦1⟧'],
    ['TERUGBETALING ETENTJE MOHAMMED EL AMRANI', 'TERUGBETALING ETENTJE ⟦1⟧'],
    ['huur mevr. jansen-van den berg', 'huur mevr. ⟦1⟧'],
    ['Contributie De Vries - Van Dam oktober', 'Contributie ⟦1⟧ - ⟦2⟧ oktober'],
    ['bijles emine öztürk en kind', 'bijles ⟦1⟧ en kind'],
    ['zakgeld Zofia Kowalska-Lis nov', 'zakgeld ⟦1⟧ nov'],
    ['Huur v.d. Heuvel - de Bruin', 'Huur ⟦1⟧ - ⟦2⟧'],
    ['cadeau voor mama van ismail', 'cadeau voor mama van ⟦1⟧'],
    ['إيجار أحمد ياسين', null],
    ['Huur Achmed Yassin-El Idrissi en Çiğdem Şahin-Öz', 'Huur ⟦1⟧ en ⟦2⟧'],
    ['rente małgorzata dąbrowska van der wal', 'rente ⟦1⟧'],
    // a word of the lists that is a name: behind a letter or a title, known, or touching a held word
    ['BETALING FACTUUR H SCHOOL', 'BETALING FACTUUR ⟦1⟧'],
    ['Huur dokter Zondag', 'Huur ⟦1⟧'],
    ['HUUR MEVR DE WEEK MEI', 'HUUR MEVR ⟦1⟧ MEI'],
    ['HUUR MEVR LE', 'HUUR MEVR ⟦1⟧'],
    ['huur van der bank', 'huur ⟦1⟧'],
    ['betaling aan bank', 'betaling aan ⟦1⟧', ['Karel Bank']],
    ['oktober lisageld', 'oktober ⟦1⟧', ['Lisa']],
    ['dhr. kleingeld huur', 'dhr. ⟦1⟧ huur'],
    ['HUUR LISA ARTS', 'HUUR ⟦1⟧'],
    ['HUUR J KOPER', 'HUUR ⟦1⟧'],
    ['cadeau yildiz son', 'cadeau ⟦1⟧'],
    ['huur loan', 'huur ⟦1⟧'],
    ['tandarts controle', 'tandarts ⟦1⟧'], // the price of S-13
  ]);
  test('every name in small letters, behind every sign, in every place', () => {
    const left: string[] = [];
    for (const name of ['lisa', 'lisa jansen', 'fatma yildiz-kaya', 'j. de vries', 'van den heuvel', 'el amrani', 'agnieszka', 'احمد', 'vd berg', 'jansen e/v de groot'])
      for (const before of ['', 'huur ', 'huur: ', 'huur, ', 'huur/', 'huur (', 'huur en ', 'huur 12 ', 'factuur van ', 'betaald door ', 'zoon ', 'mevr ', '12-09 '])
        for (const after of ['', ' huur', ', huur', '/huur', ' 12', ' en huur', ' september', '.'])
          for (const raw of [before + name + after, (before + name + after).toUpperCase()]) {
            const { source } = prepare('tx_text', raw);
            if (unlisted(source).length || /lisa|jansen|fatma|kaya|vries|heuvel|amrani|agnieszka|berg|groot/i.test(source) || leaks(source, [], 'tx_text')) left.push(`${raw} -> ${source}`);
          }
    expect({ count: left.length, first: left.slice(0, 20) }).toEqual({ count: 0, first: [] });
  });
  test('no list holds a word the second review, or a later look, found to be a name', () => {
    for (const w of ['bloemen', 'beste', 'trip', 'fee', 'loan', 'jan', 'april', 'august', 'june', 'loon', 'water', 'per', 'bel', 'pin', 'bill', 'dekking', 'tuin', 'korting', 'eten', 'boeken', 'loten', 'erven', 'lenzen', 'date', 'purchase']) expect([w, EVERYDAY.has(w) || CALENDAR.has(w) || TITLES.has(w)]).toEqual([w, false]);
    expect(ALSO_SURNAMES.has('son')).toBe(true);
  });
});

describe('ordinary texts of companies and authorities stay useful', () => {
  bank([
    ['Factuur 2026-1234 Energielevering oktober', 'Factuur ⟦1⟧ Energielevering oktober'],
    ['Premie autoverzekering november 2026', 'Premie autoverzekering november ⟦1⟧'],
    ['Voorlopige aanslag inkomstenbelasting 2026 termijn 3', 'Voorlopige aanslag inkomstenbelasting ⟦1⟧ termijn ⟦2⟧'],
    ['Contributie seizoen 2026-2027', 'Contributie seizoen ⟦1⟧'],
    ['Termijnbedrag stroom en gas oktober 2026', 'Termijnbedrag stroom en gas oktober ⟦1⟧'],
    ['Huurtoeslag november', 'Huurtoeslag november'],
    ['Kinderbijslag 4e kwartaal', 'Kinderbijslag ⟦1⟧ kwartaal'],
    ['Gemeentelijke belastingen 2026 termijn 8 van 10', 'Gemeentelijke belastingen ⟦1⟧ termijn ⟦2⟧ van ⟦3⟧'],
    ['Salaris oktober 2026 incl. vakantiegeld', 'Salaris oktober ⟦1⟧ incl. vakantiegeld'],
    ['Aflossing hypotheek en rente 10-2026', 'Aflossing hypotheek en rente ⟦1⟧'],
    ['Abonnementskosten internet en televisie', 'Abonnementskosten internet en televisie'],
    ['Maandpremie Zorgverzekering Basis en Aanvullend', 'Maandpremie Zorgverzekering Basis en Aanvullend'],
    ['Eindafrekening servicekosten 2025', 'Eindafrekening servicekosten ⟦1⟧'],
    ['RIOOLHEFFING EN AFVALSTOFFENHEFFING 2026', 'RIOOLHEFFING EN AFVALSTOFFENHEFFING ⟦1⟧'],
    ['Restitutie bestelling 48213', 'Restitutie bestelling ⟦1⟧'],
    ['Ouderbijdrage schooljaar 2026/2027', 'Ouderbijdrage schooljaar ⟦1⟧'],
    ['Kosten Betaalpakket september', 'Kosten Betaalpakket september'],
    ['Parkeerbelasting 12-10-2026 kenteken 12-ABC-3', 'Parkeerbelasting ⟦1⟧ kenteken ⟦2⟧'],
    ['Kinderopvang oktober 2026 factuurnummer 2026-77', 'Kinderopvang oktober ⟦1⟧ factuurnummer ⟦2⟧'],
    ['Declaratie fysiotherapie 3 behandelingen', 'Declaratie fysiotherapie ⟦1⟧ behandelingen'],
    ['Huur Appartement November 2026', 'Huur Appartement November ⟦1⟧'],
    ['Collegegeld 2026-2027 termijn 2', 'Collegegeld ⟦1⟧ termijn ⟦2⟧'],
    ['Omzetbelasting 3e kwartaal 2026', 'Omzetbelasting ⟦1⟧ kwartaal ⟦2⟧'],
    ['Uitkering oktober 2026', 'Uitkering oktober ⟦1⟧'],
    ['Pensioen oktober 2026', 'Pensioen oktober ⟦1⟧'],
    ['Reiskostenvergoeding september', 'Reiskostenvergoeding september'],
    ['Incassokosten openstaande factuur 88213', 'Incassokosten openstaande factuur ⟦1⟧'],
    ['Donatie maandelijks', 'Donatie maandelijks'],
    ['Boete verkeersovertreding kenmerk 1234 5678', 'Boete verkeersovertreding kenmerk ⟦1⟧'],
    ['VvE bijdrage oktober', 'VvE bijdrage oktober'],
    ['Uw betaling van 12 september is ontvangen', 'Uw betaling van ⟦1⟧ september is ontvangen'],
  ]);
});

describe('S-12: any sign of a person or a place keeps a line here', () => {
  line([
    'Vlucht AMS-WAW KOWALSKI/ANNA MRS', 'Vlucht EIN-AYT YILDIZ/MEHMETMR', 'Vlucht AMS-RAK EL AMRANI/KARIM', 'Reizigers (2): Fatma Yildiz; Emre Kaya', 'Traveller 2 Zofia Nowak', 'passagiers fatma en emre',
    'Fotokalender Van den Berg - De Wit', 'Naamstickers Zofia', 'Naambordje fam. Yildiz-Kaya', 'Rompertje geborduurd Yusuf', 'Sjaal met initialen J.d.V.', 'Trouwkaart tekst Fatima en Karim', 'Shirt bedrukt YILDIZ 9', 'Ring gegraveerd فاطمة',
    'Pakket voor: Agnieszka Nowak', 'Slinger kinderen: Noah, Sophie', 'Bestelling H. el Amrani', 'Bestelling M Yildiz', 'Bestelling vd Heuvel', 'Afleveradres buren: De Groot', 'Verzendadressen (2) Boxtel en Veghel',
    'Pakket ul. Lipowa 8', 'Pakket 30-702 Krakow', 'Pakket 12 rue des Lilas', 'Pakket Lange Dreef 8', 'Pakket 5461 AB', 'Lamp Molenstraat',
    'هدية للسيد أحمد حسن', 'هدية والدة ياسين', 'Cadeau juf Marieke', 'Mok Oma Truus', 'Mok mevr jansen', 'Kinderopvang kind 2', 'Kassa bediend door Emre', 'Besteld door fatma',
  ]);
  test.each<[raw: string, source: string]>([
    ['Volkoren brood heel', 'Volkoren brood heel'], ['Halfvolle yoghurt 1 liter', 'Halfvolle yoghurt 1 liter'], ['Kinder Regenlaarzen Blauw maat 28', 'Kinder Regenlaarzen Blauw maat 28'],
    ['Heren Overhemd Slim Fit Wit', 'Heren Overhemd Slim Fit Wit'], ['Dames Winterjas Groen maat 40', 'Dames Winterjas Groen maat 40'], ['USB C Kabel 2 m', 'USB C Kabel 2 m'], ['Vitamine D 75 stuks', 'Vitamine D 75 stuks'],
    ['LED Lamp E27', 'LED Lamp ⟦1⟧'], ['Muurverf Mat Wit 5L', 'Muurverf Mat Wit 5L'], ['Latexverf 10 liter wit', 'Latexverf 10 liter wit'], ['Laptophoes ThinkPad 14 inch', 'Laptophoes ThinkPad 14 inch'], ['Telefoonhouder auto zwart', 'Telefoonhouder auto zwart'], ['Houder voor telefoon', 'Houder voor telefoon'],
    ['Hondenvoer kip en rijst 12 kg', 'Hondenvoer kip en rijst 12 kg'], ['Fles water 6 x 50cl', 'Fles water 6 x 50cl'], ['Dekbedovertrek 140 x 200 cm', 'Dekbedovertrek 140 x 200 cm'], ['Boek Nederlands voor beginners', 'Boek Nederlands voor beginners'],
    ['Thee Groen 20 zakjes', 'Thee Groen 20 zakjes'], ['Wasmiddel Color 40 wasbeurten', 'Wasmiddel Color 40 wasbeurten'], ['Kaarsen wit, set van 6', 'Kaarsen wit, set van 6'], ['Speelgoedauto rood', 'Speelgoedauto rood'], ['Gratis verzending', 'Gratis verzending'],
    ['Verzendkosten 4,95', 'Verzendkosten ⟦1⟧'], ['Shipping costs', 'Shipping costs'], ['Retour Zwarte Schoenen maat 43', 'Retour Zwarte Schoenen maat 43'], ['Notitieboek A5 gelinieerd', 'Notitieboek ⟦1⟧ gelinieerd'], ['Statiegeld fles 0,15', 'Statiegeld fles ⟦1⟧'],
    ['KIPFILET 500G', 'KIPFILET 500G'], ['AH SCHARRELEI 10 ST', 'AH SCHARRELEI 10 ST'], ['BANANEN 1,2 KG', 'BANANEN ⟦1⟧ KG'], ['Paracetamol 500 mg 20 tabletten', 'Paracetamol 500 mg 20 tabletten'], ['Gordijn Linnen 140 x 260', 'Gordijn Linnen 140 x 260'], ['Boodschappentas van katoen', 'Boodschappentas van katoen'],
  ])('a product goes: %s', (raw, source) => { gives('order_line', raw, source); gives('receipt_line', raw, source); });
  test('what a careful rule costs: these products stay as received', () => {
    for (const raw of ['Dr. Oetker Pizza', 'KIND TRUI BLAUW', 'Sesamstraat knuffel', 'Geschikt voor: tablet', 'Levering aan huis']) gives('order_line', raw, null);
  });
});

describe('a second look at the lines, after the first green run', () => {
  line([
    // a line in small letters shows no capital, so any word behind a title or initials counts
    'mok juf marieke', 'cadeau oma truus', 'consult dr. jansen', 'ketting dochter sophie', 'kussen j. jansen', 'Kussen j. jansen', 'Mok de heer jansen',
    // more labels of people and places
    'Bezoeker: Fatma', 'Spelers: noah en emre', 'Gebruiker 2: lisa', 'School: De Regenboog', 'Filiaal Veghel', 'Afhaalpunt Boxtel', 'Vestiging Den Haag', 'Locatie: Veghel',
    'Pasfoto Jansen, L.',
  ]);
  // every label on its own, in front of a name in small letters that nothing else shows
  line([
    'Doos voorletters noor', 'Doos adreslabel noor', 'Doos postcode noor', 'Doos woonplaats noor', 'Doos plaats noor', 'Doos location noor', 'Doos filialen noor', 'Doos reiziger noor', 'Doos passagiers noor',
    'Doos passenger noor', 'Doos travellers noor', 'Doos deelnemer noor', 'Doos deelneemster noor', 'Doos participants noor', 'Doos inzittenden noor', 'Doos gasten noor',
    'Doos guests noor', 'Doos family noor', 'Doos erven noor', 'Doos attn noor', 'Doos t.a.v. noor', 'Doos c/o noor', 'Doos p/a noor', 'Doos on behalf of noor', 'Doos in opdracht van noor',
    'Doos ter attentie van noor', 'Doos ten behoeve van noor', 'Doos bezorging noor', 'Doos geleverd noor', 'Doos leveren noor', 'Doos aflevering noor', 'Doos afgeleverd noor', 'Doos verzonden noor',
    'Doos verzenden noor', 'Doos verstuurd noor', 'Doos opgestuurd noor', 'Doos afhalen noor', 'Doos afgehaald noor', 'Doos ophalen noor', 'Doos opgehaald noor', 'Doos shipped noor',
    'Doos delivered noor', 'Doos deliver noor', 'Doos gepersonaliseerd noor', 'Doos personalisatie noor',
    'Koffer JANSEN/LISAMR', 'Koffer الاسم احمد', 'Fotoboek v. Dijk', 'Fotoboek Van de Berg', "Fotoboek 's-Gravesande", 'Pakket Molenweg 8',
  ]);
  test('a day behind its month', () => gives('receipt_line', 'Tickets mei 3', 'Tickets mei ⟦1⟧'));
  test.each(['Halfv. melk z. suiker', 'kipfilet m. kruiden 500 g', '1 l. halfvolle melk', 'Oma’s appeltaart', 'Kaart voor opa', 'telefoonhouder auto', 'Shirt met naam'])('a product goes: %s', (raw) => gives('receipt_line', raw, raw));
});
