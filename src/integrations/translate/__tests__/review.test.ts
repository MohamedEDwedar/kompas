import { leaks, prepare, restore, settle } from '../mask';
import type { TextKind } from '../types';

// The attack texts of the privacy review of 25 Dec 2026, by their number there (49, the call without a key, is in
// providers/__tests__/google.test.ts), and more on the same weak spots. Every name, number and address is made up.

function sound(kind: TextKind, raw: string, known: readonly string[] = []) {
  const p = prepare(kind, raw, known);
  expect(restore(p.source, p.tokens, 'en')).toBe(raw.replace(/\s+/g, ' ').trim());
  expect(leaks(p.source, known, kind)).toBe(false);
  return p;
}
type Row = [raw: string, source: string, known?: readonly string[]];

describe('bank texts of the review', () => {
  const ROWS: Row[] = [
    ['HUUR MEVR LISA JANSEN SEPTEMBER', 'HUUR MEVR ⟦1⟧ SEPTEMBER'], // 1
    ['HUUR TNV LISA JANSEN', 'HUUR TNV ⟦1⟧'], // 2
    ['LISA JANSEN', '⟦1⟧'], // 3
    ['HUUR SEPTEMBER JANSEN', 'HUUR SEPTEMBER ⟦1⟧'], // 4
    ['HUUR FAMILIE JANSEN', 'HUUR FAMILIE ⟦1⟧'], // 5
    ['huur familie jansen', 'huur familie ⟦1⟧'], // 6
    ['cadeau juf marieke', 'cadeau juf ⟦1⟧'], // 7
    ['huur t.n.v. lisa jansen', 'huur t.n.v. ⟦1⟧'], // 8
    ['betaling j. de vries', 'betaling ⟦1⟧'], // 9
    ['levering 5461 ab veghel', 'levering ⟦1⟧'], // 10
    ['boete kenteken ab 12 cd', 'boete kenteken ⟦1⟧'], // 11
    ['BOETE KENTEKEN AB 12 CD', 'BOETE KENTEKEN ⟦1⟧'], // 12
    ['huur oude gracht 12', 'huur ⟦1⟧'], // 13
    ['boete honderd euro', 'boete honderd euro'], // 14: a known miss, an amount in words
    ['wachtwoord zonnebloem', 'wachtwoord ⟦1⟧'], // 15
    ['cadeau lisajansen', 'cadeau ⟦1⟧', ['Lisa Jansen']], // 16
    ['cadeau ben', 'cadeau ⟦1⟧', ['Ben Jansen']], // 17
    ['هدية مُحمد', 'هدية ⟦1⟧', ['محمد']], // 18
    ['هدية للسيد أحمد علي حسن', 'هدية للسيد ⟦1⟧'], // 19
    ['موعد مع د/ أحمد علي', 'موعد مع د/ ⟦1⟧'], // 20
    ['12-09-2026 Lisa verjaardag', '⟦1⟧ ⟦2⟧ verjaardag'], // 21: the review allows the name to leave; it does not
    ['Lisa: huur september', '⟦1⟧: huur september'], // 22
  ];
  test.each(ROWS)('%s', (...[raw, source, known]) => expect(sound('tx_text', raw, known).source).toBe(source));
  test('3: a name alone is not sent', () => expect(prepare('tx_text', 'LISA JANSEN').sendable).toBe(false));
});

describe('order and receipt lines of the review', () => {
  const ROWS: Row[] = [
    ['Fotoboek familie Jansen', 'Fotoboek familie ⟦1⟧'], // 23
    ['FOTOBOEK FAMILIE DE BOER', 'FOTOBOEK FAMILIE ⟦1⟧'], // 24
    ['Verzending Kerkstraat 12, 5461 TE Veghel', 'Verzending ⟦1⟧ ⟦2⟧'], // 25
    ['Verzending naar 5461 TE Veghel', 'Verzending naar ⟦1⟧ ⟦2⟧'], // 26
    ['Bezorging 5461 BE Veghel', 'Bezorging ⟦1⟧ ⟦2⟧'], // 27
    ['Levering Kerkstraat 12 Veghel', 'Levering ⟦1⟧ ⟦2⟧'], // 28
    ['Adres: Kerkstraat 12, Veghel', 'Adres: ⟦1⟧'], // 29
    ['Reiziger: Lisa Jansen', 'Reiziger: ⟦1⟧'], // 30
    ['Naam kind: Noah', 'Naam kind: ⟦1⟧'], // 31
    ['Naam: Jansen, Lisa', 'Naam: ⟦1⟧'], // 32
    ['Ticket op naam van Lisa Jansen', 'Ticket op naam van ⟦1⟧'], // 33
    ['VERZENDING NAAR LISA JANSEN', 'VERZENDING NAAR ⟦1⟧'], // 34
    ['Pincode: 4 8 2 1', 'Pincode: ⟦1⟧'], // 35
    ['Cadeaukaart code 48 21', 'Cadeaukaart code ⟦1⟧'], // 36
    ['Cadeaukaart code: XKQF-PLMW', 'Cadeaukaart code: ⟦1⟧'], // 37
    ['Kentekenplaat AB 12 CD', 'Kentekenplaat ⟦1⟧'], // 38
    ['Cadeaubon t.w.v. 50', 'Cadeaubon t.w.v. ⟦1⟧'], // 39
    ['Cadeaubon van 25', 'Cadeaubon van ⟦1⟧'], // 40
    ['Bezorgkosten 4', 'Bezorgkosten ⟦1⟧'], // 41
    ['Fotoalbum album.pl/lisa-en-tom', 'Fotoalbum ⟦1⟧'], // 42
    ['Verzending Oude Gracht 12', 'Verzending ⟦1⟧'], // 43
  ];
  test.each(ROWS)('%s', (raw, source) => {
    expect(sound('order_line', raw).source).toBe(source);
    expect(sound('receipt_line', raw).source).toBe(source);
  });
});

describe('the second check and the way back', () => {
  test('44, 46: it finds an address in a text that never was masked', () => {
    expect(leaks('Kerkstraat 12', [], 'order_line')).toBe(true);
    expect(leaks('Verzending 5461 TE Veghel', [], 'order_line')).toBe(true);
  });
  test('45: the names and the kind cannot be left out', () => {
    // @ts-expect-error without them it would see less than the first check did
    expect(() => leaks('boete 1200')).toThrow();
  });
  test('47: an answer with a number the text did not have is refused', () => {
    expect(settle('Rent September € 950', 'Huur september')).toBeNull();
    expect(settle('إيجار ٩٥٠', 'Huur september')).toBeNull();
    expect(settle('Rent ⟦1⟧ 2026', 'Huur ⟦1⟧')).toBeNull();
    expect(settle('Milk 2L, 24 pieces', 'Melk 2L 24 stuks')).toBe('Milk 2L, 24 pieces');
    expect(settle('حليب ٢ لتر', 'Melk 2L')).toBe('حليب ٢ لتر');
  });
  test('48: two placeholders may change places, because word order must be free; the original under it is what protects', () => {
    expect(settle('⟦2⟧ pays for ⟦1⟧', '⟦1⟧ betaalt voor ⟦2⟧')).toBe('⟦2⟧ pays for ⟦1⟧');
  });
});

describe('more on the same weak spots', () => {
  const BANK: Row[] = [
    // a text without small letters: only words from the lists
    ['PREMIE ZORGVERZEKERING JANUARI 2026 DHR J JANSEN POLIS 123', 'PREMIE ZORGVERZEKERING JANUARI ⟦1⟧ DHR ⟦2⟧ POLIS ⟦3⟧'],
    ['HUUR JANSEN/PIETERSEN', 'HUUR ⟦1⟧/⟦2⟧'],
    ['HUUR BEN', 'HUUR ⟦1⟧'],
    ['JANSEN HUUR t/m SEPTEMBER', '⟦1⟧ HUUR t/m SEPTEMBER'],
    // behind a title, a role, a relation or a profession: every word up to a sign or an everyday word
    ['familie jansen en pietersen', 'familie ⟦1⟧'],
    ['cadeau oom karel van der berg september', 'cadeau oom ⟦1⟧ september'],
    ['zwemles dochter sophie', 'zwemles dochter ⟦1⟧'],
    ['oppas lisa 12-09', 'oppas ⟦1⟧ ⟦2⟧'],
    ['tandarts jansen', 'tandarts ⟦1⟧'],
    ['tandarts controle', 'tandarts controle'],
    ['huur tbv lisa', 'huur tbv ⟦1⟧'],
    ['bezorgd bij jansen', 'bezorgd bij ⟦1⟧'],
    ['mevr. Lisa jansen huur', 'mevr. ⟦1⟧ huur'],
    // initials
    ['betaling j jansen', 'betaling ⟦1⟧'],
    ['betaling S. de boer', 'betaling ⟦1⟧'],
    ['kosten i.v.m. verhuizing', 'kosten i.v.m. verhuizing'],
    ['a.u.b. betalen', 'a.u.b. betalen'],
    // the first word: it stays only in front of an ordinary word
    ['Jansen 2026-09 huur', '⟦1⟧ ⟦2⟧ huur'],
    ['Lisa (verjaardag)', '⟦1⟧ (verjaardag)'],
    ['Lisa - huur september', '⟦1⟧ - huur september'],
    // addresses
    ['levering 5461 te veghel', 'levering ⟦1⟧'],
    ['factuur 2026 te betalen', 'factuur ⟦1⟧ te betalen'],
    ['huur molen weg 3', 'huur ⟦1⟧'],
    ['huur lange kerkstraat 12 veghel', 'huur ⟦1⟧'],
    // known names
    ['huur jo', 'huur ⟦1⟧', ['Jo de Wit']],
    ['cadeau l i s a', 'cadeau ⟦1⟧', ['Lisa']],
    ['cadeau L.I.S.A.', 'cadeau ⟦1⟧.', ['Lisa']],
    ['cadeau l i s a', 'cadeau ⟦1⟧'],
    ['huur van september', 'huur van september', ['Van Dijk']],
    ['huur voor rekening van jansen', 'huur voor rekening van ⟦1⟧'],
    ['HUUR J.P.', 'HUUR ⟦1⟧.'],
    ['controle a.s. zaterdag', 'controle a.s. zaterdag'],
    ['mail jan (at) example', 'mail ⟦1⟧'],
    // Arabic: vowel signs, titles without the article
    ['هدية للسيّد أحمد', 'هدية للسيّد ⟦1⟧'],
    ['موعد دكتور أحمد علي', 'موعد دكتور ⟦1⟧'],
  ];
  test.each(BANK)('bank: %s', (...[raw, source, known]) => expect(sound('tx_text', raw, known).source).toBe(source));

  const LINES: Row[] = [
    ['Levering 5461 TE Bergen op Zoom', 'Levering ⟦1⟧ ⟦2⟧'],
    ['VERZENDING MOLENAKKER 12, 5461 TE VEGHEL', 'VERZENDING ⟦1⟧ ⟦2⟧'],
    ['Cadeaukaart XKQF-PLMW', 'Cadeaukaart ⟦1⟧'],
    ['Voucher: XKQF PLMW', 'Voucher: ⟦1⟧'],
    ['Kaart 12 * 34 * 56', 'Kaart ⟦1⟧'],
    ['Prijs per stuk 3', 'Prijs per stuk ⟦1⟧'],
    ['Passagier Lisa Jansen', 'Passagier ⟦1⟧'],
    ['Voor: Lisa', 'Voor: ⟦1⟧'],
    ['Mok j. de vries', 'Mok ⟦1⟧'],
    ['AH HALFV MELK 1000 ML BIO', 'AH HALFV MELK ⟦1⟧ BIO'],
    ['Hoes voor telefoon', 'Hoes voor telefoon'],
    ['Klant Lisa Jansen', 'Klant ⟦1⟧'],
    ['Attn: Lisa Jansen', 'Attn: ⟦1⟧'],
    ['Sold to Lisa Jansen', 'Sold to ⟦1⟧'],
    ['Geadresseerde: Jansen, Lisa', 'Geadresseerde: ⟦1⟧'],
    ['Cadeaubon 2 x 25', 'Cadeaubon ⟦1⟧'],
    ['Ordernr XKQFPL', 'Ordernr ⟦1⟧'],
    ['Fotoalbum lisa-en-tom.family', 'Fotoalbum ⟦1⟧'],
    ['Levering Kerkstraat 12 bis Veghel', 'Levering ⟦1⟧ ⟦2⟧'],
    ['Levering Kerkstraat 12 in Veghel', 'Levering ⟦1⟧'],
    ['Levering Amsterdam 1012 AB', 'Levering ⟦1⟧'],
    ['Leeftijd 8', 'Leeftijd ⟦1⟧'],
    ['Levering Baker Street 221', 'Levering ⟦1⟧'],
  ];
  test.each(LINES)('line: %s', (raw, source) => expect(sound('order_line', raw).source).toBe(source));

  test('a link with an ending nobody knows, on a receipt line', () => {
    expect(sound('receipt_line', 'Fotoalbum lisa-en-tom.family/x').source).toBe('Fotoalbum ⟦1⟧');
    expect(sound('receipt_line', 'Kipfil.geh. 500g').source).toBe('Kipfil.geh. 500g'); // the till shortens words with a dot
  });

  // Every pair of capitals behind four digits is a postcode, whatever word it is, with the town behind it.
  test('postcodes with common letter pairs, in every kind', () => {
    const left: string[] = [];
    for (const kind of ['tx_text', 'agenda_text', 'order_line', 'receipt_line'] as const)
      for (const pair of ['AB', 'TE', 'BE', 'AN', 'AM', 'AS', 'AT', 'EN', 'HE', 'ME', 'WE', 'OM', 'OP', 'IN', 'IS', 'OF', 'DE'])
        for (const before of ['levering ', 'levering naar ', 'levering Kerkstraat 12, ', 'levering Kerkstraat 12 ', 'LEVERING '])
          for (const code of [`5461 ${pair}`, `5461${pair}`]) for (const town of [' Veghel', ', Veghel', ' VEGHEL', ' Den Haag']) {
            const { source } = prepare(kind, before + code + town);
            if (new RegExp(`\\b(?:${pair}|veghel|haag|kerkstraat)\\b|\\d(?!\\d*⟧)`, 'i').test(source) || leaks(source, [], kind)) left.push(`${kind} | ${before}${code}${town} -> ${source}`);
          }
    expect({ count: left.length, first: left.slice(0, 20) }).toEqual({ count: 0, first: [] });
  });
  test('a person on a line, behind every word that says so, in every case', () => {
    const left: string[] = [];
    for (const before of ['Fotoboek familie ', 'Reiziger: ', 'Reiziger ', 'Naam: ', 'Naam reiziger: ', 'Ticket op naam van ', 'Verzending naar ', 'Bezorgd bij ', 'T.n.v. ', 'T.a.v. mevr. ', 'Dhr. ', 'Gravure: ', 'Voor: ', 'Deelnemer: '])
      for (const name of ['Lisa Jansen', 'S. de Boer', 'Karim el Amrani', 'Sanne van den Berg', 'Lisa']) for (const after of ['', ', maat 52', ' maat 52'])
        for (const raw of [before + name + after, (before + name + after).toUpperCase(), (before + name + after).toLowerCase()]) {
          const { source } = prepare('order_line', raw);
          if (/lisa|jansen|boer|karim|amrani|sanne|berg/i.test(source) || leaks(source, [], 'order_line')) left.push(`${raw} -> ${source}`);
        }
    expect({ count: left.length, first: left.slice(0, 20) }).toEqual({ count: 0, first: [] });
  });
});

describe('S-6: whether every word that remains is in the lists', () => {
  test.each<[string, boolean]>([
    ['Huur september', true], ['HUUR MEVR LISA JANSEN SEPTEMBER', true], ['Huur september 12-09-2026 S. de Boer', true], ['Tikkie ID 000400000001, NL12ABNA0123456789', true],
    ['alimentatie lisa', false], ['Lisa verjaardag', false], ['zakgeld noah', false], ['Huur l', false], ['إيجار سبتمبر', false], ['huur ben', false],
  ])('%s: %s', (raw, listed) => expect(prepare('tx_text', raw).listed).toBe(listed));
});
