import { codesFor, PersonName } from '../people';

// The codes themselves; chatNames.test.ts has them in the Assistant. The people are made up.
const known = {
  people: ['Lisa Anker', 'Lisa Mus', 'Jansen', 'Hr. Zwartkruis', 'Kees Voorbeeld via Tikkie', 'Kees Voorbeeld', 'Albert Sluis', 'Ayşe Ağ', 'Gemeente Boxtel', 'محمد السيد', 'Huur', 'Bo Smit', 'Al Sayed', 'J. de Wit'],
  companies: ['Albert Heijn 1427', 'Bakkerij Jansen', 'Lisa Anker Fotografie B.V.'],
  words: ['Huur/Hypotheek'],
};

test.each<[text: string, own: boolean, sent: string]>([
  ['Huur Lisa Anker', false, 'Huur [p-1]'],
  ['LISA  ANKER e/o K. Mus', false, '[p-1] e/o K. Mus'],
  ['Lening van Kees', false, 'Lening van [p-1]'],
  ['lening van kees', false, 'lening van kees'],
  ['lening van kees', true, 'lening van [p-1]'],
  ['Kees en Kees Voorbeeld', false, '[p-1] en [p-2]'],
  ['Lisa, Lisa Mus en Lisa Anker', false, '[p-1], [p-2] en [p-3]'],
  ['Albert Heijn, Bakkerij Jansen, Lisa Anker Fotografie', false, 'Albert Heijn, Bakkerij Jansen, [p-1] Fotografie'],
  ['albert heijn en Lisa Anker Fotografie B.V.', true, 'albert heijn en Lisa Anker Fotografie B.V.'],
  ['Lisa-Marie, Lisanne, Kees’ fiets', false, 'Lisa-Marie, Lisanne, [p-1]’ fiets'],
  ['ayse kreeg niets', true, '[p-1] kreeg niets'],
  ['wat kreeg bo, en al het andere?', true, 'wat kreeg [p-1], en al het andere?'],
  ['J. de Wit, J. en De Wit', false, '[p-1], J. en De Wit'],
  ['دفع محمد', false, 'دفع [p-1]'],
  ['mijn huur en de gemeente', true, 'mijn huur en de gemeente'],
  ['Zwartkruis en Anker', false, 'Zwartkruis en Anker'], // a surname on its own
  ['zie [p-1] en [Person 2]', false, 'zie [p-1] en [p-2]'], // it was text, so it has codes of its own
  ['', false, ''],
])('%s (own question: %s)', (text, own, sent) => {
  const codes = codesFor(known);
  const hidden = codes.hide(text, own);
  expect(hidden).toBe(sent);
  expect(codes.show(hidden).toLowerCase()).toBe(text.toLowerCase().replace(/ {2}/g, ' '));
});

test('a result: the name of a payment as a whole, other text word by word, the keys of the app as they are', () => {
  const codes = codesFor(known);
  const result = { rows: [{ merchant: new PersonName('Jansen'), category: 'Kees', link: '/shops/Kees' }, { merchant: 'Bakkerij Jansen' }, { store: 'jansen' }, { label: 'Kees', cents: 5, none: null }], suggestions: ['Albert Heijn', 'Kees Voorbeeld'] };
  const sent = codes.hideIn(result);
  expect(sent).toEqual({ rows: [{ merchant: '[p-1]', category: 'Kees', link: '/shops/Kees' }, { merchant: 'Bakkerij Jansen' }, { store: '[p-1]' }, { label: '[p-2]', cents: 5, none: null }], suggestions: ['Albert Heijn', '[p-3]'] });
  expect(codes.showIn(sent)).toEqual({ value: { ...result, rows: [{ merchant: 'Jansen', category: 'Kees', link: '/shops/Kees' }, result.rows[1], { store: 'Jansen' }, result.rows[3]] }, unknown: [] });
});

test('a name that is marked and gets no code is withheld, not sent', () => {
  expect(JSON.stringify({ merchant: new PersonName('Lisa Anker') })).toBe('{"merchant":"(name withheld)"}');
});

test('codes that were never given out', () => {
  const codes = codesFor(known);
  codes.hide('Lisa Anker');
  expect(codes.showIn({ a: ['[p-1]', '[p-2]'], b: { c: 'p-0' } })).toEqual({ value: { a: ['Lisa Anker', ''], b: { c: '' } }, unknown: ['[p-2]', 'p-0'] });
  expect(codes.show('- [p-1]: € 5\n- [p-7]: € 6\n[p-8]  , [p-1].')).toBe('- Lisa Anker: € 5\n-: € 6\n, Lisa Anker.');
  expect(codes.show('Geen namen, op-1 en p1.')).toBe('Geen namen, op-1 en p1.');
});

// The privacy review of the codes (K-22, K-23). Every text on codes of its own.
describe('what is a name here', () => {
  const everyday = {
    people: ['Jan de Boer', 'Mei Lin Mus', 'Ben Smit', 'Can Anker', 'Wil Bos', 'Toon Mol', 'Will Bos', 'May Mol', 'June Bos', 'Mark Smit', 'Max Mol', 'Per Bos', 'Spaarrekening', 'مايو السيد', 'Lisa Anker', 'Anne Mol', 'J. van As', 'Smit-de Wit'],
    companies: ['Albert Heijn 1427'], words: ['Huur/Hypotheek'],
  };
  test.each<[text: string, own: boolean, sent: string]>([
    // An everyday word stays one: in small letters anywhere, and at the start of the question.
    ['wat gaf ik uit in jan?', true, 'wat gaf ik uit in jan?'],
    ['en in mei?', true, 'en in mei?'],
    ['Ben ik over budget?', true, 'Ben ik over budget?'],
    ['Can I afford € 249?', true, 'Can I afford € 249?'],
    ['ik wil dat je mijn uitgaven toont: toon max 5 per winkel', true, 'ik wil dat je mijn uitgaven toont: toon max 5 per winkel'],
    ['will it fit in june, or may i mark it?', true, 'will it fit in june, or may i mark it?'],
    ['Spaarrekening: hoeveel staat er op mijn spaarrekening?', true, 'Spaarrekening: hoeveel staat er op mijn spaarrekening?'],
    ['كم أنفقت في مايو؟', true, 'كم أنفقت في مايو؟'],
    // A month in capitals too, where the words around it say that it is one.
    ['Uitgaven in Jan, sinds Mei en tot June', true, 'Uitgaven in Jan, sinds Mei en tot June'],
    ['Wat was het in May 2026 en op 5 Mei?', true, 'Wat was het in May 2026 en op 5 Mei?'],
    ['WAT GAF IK UIT IN JAN', true, 'WAT GAF IK UIT IN JAN'],
    ['Reservering Jan 2027', false, 'Reservering Jan 2027'],
    // Else it is somebody's name.
    ['wat kreeg Jan in jan?', true, 'wat kreeg [p-1] in jan?'],
    ['een cadeau voor Jan, van Mei', true, 'een cadeau voor [p-1], van [p-2]'],
    ['hoeveel gaf ik Mark en Max?', true, 'hoeveel gaf ik [p-1] en [p-2]?'],
    ['Les van Jan', false, 'Les van [p-1]'],
    ['jan de boer en ben smit', true, '[p-1] en [p-2]'],
    ['Ben Smit kreeg niets', true, '[p-1] kreeg niets'],
    // What the review tried by hand.
    ['LISA ANKER, Lisa’s fiets', false, '[p-1], [p-2]’s fiets'],
    ['J. van As en Smit-de Wit', false, '[p-1] en [p-2]'],
    ['L. Anker', false, 'L. Anker'], // K-17: only "Lisa Anker" is on the list
    ['Albert Heijn', true, 'Albert Heijn'],
    // Dutch adds the s without an apostrophe.
    ['Annes verjaardag, Lisas fiets', false, '[p-1]s verjaardag, [p-2]s fiets'],
    ['annes verjaardag', true, '[p-1]s verjaardag'],
  ])('%s (own question: %s)', (text, own, sent) => {
    const codes = codesFor(everyday);
    const hidden = codes.hide(text, own);
    expect(hidden).toBe(sent);
    expect(codes.show(hidden).toLowerCase()).toBe(text.toLowerCase());
  });

  test('a first name that has a code counts in small letters too, wherever it comes next (C-1); an everyday word never does (K-23)', () => {
    const codes = codesFor(everyday);
    expect(codes.hide('unknown fixed cost lisa')).toBe('unknown fixed cost lisa'); // no code yet, and not the owner's question
    expect(codes.hide('wat betaalde ik aan lisa en Jan in jan?', true)).toBe('wat betaalde ik aan [p-1] en [p-2] in jan?');
    expect(codes.hide('Aan lisa betaalde je € 45, en aan Jan € 5 in jan.')).toBe('Aan [p-1] betaalde je € 45, en aan [p-2] € 5 in jan.');
    expect(codes.hide('unknown fixed cost lisa; use a label')).toBe('unknown fixed cost [p-1]; use a label');
    codes.hideIn({ merchant: new PersonName('Spaarrekening') });
    expect(codes.hide('je spaarrekening')).toBe('je spaarrekening');
  });

  // The second privacy review (K-26). A list, a date or an amount beside a name does not make it a month (N-2).
  test.each<[text: string, sent: string]>([
    ['1. Jan: € 45\n2. Mei: € 5', '1. [p-1]: € 45\n2. [p-2]: € 5'],
    ['2026-09-12 Jan € 45', '2026-09-12 [p-1] € 45'],
    ['12/9 Jan, 12.9 Jan', '12/9 [p-1], 12.9 [p-1]'],
    ['Jan, 2026-09-12: € 45', '[p-1], 2026-09-12: € 45'],
    ['Lisa: € 5\nJan: € 6', '[p-1]: € 5\n[p-2]: € 6'],
    ['Lisa € 12 Jan € 13,20 Jan', '[p-1] € 12 [p-2] € 13,20 [p-2]'],
    ['5 Mei, May 2026, in Jan, 31 May. Jan. 2027.', '5 Mei, May 2026, in Jan, 31 May. Jan. 2027.'],
  ])('a month, or somebody: %s', (text, sent) => {
    const codes = codesFor(everyday);
    expect(codes.hide(text)).toBe(sent);
    expect(codes.show(sent)).toBe(text);
  });

  test.each([[['J. Smit', 'J. Smits']], [['J. Smits', 'J. Smit']]])('%j: each name is itself, and only then one with the Dutch s behind it (N-3)', (people) => {
    const codes = codesFor({ ...everyday, people: [...people, 'J. Smit Mol'] });
    expect(codes.hide('wat betaalde ik aan J. Smits?', true)).toBe('wat betaalde ik aan [p-1]?');
    expect(codes.showIn({ merchant: '[p-1]' })).toEqual({ value: { merchant: 'J. Smits' }, unknown: [] });
    expect(codes.hide('J. Smit, j. smits, J. Smit Mols fiets')).toBe('[p-2], [p-1], [p-3]s fiets');
  });

  test('a label that as a whole is a payee\'s name is a code, in small letters too; the word of a category is none (K-28)', () => {
    const codes = codesFor({ ...everyday, people: [...everyday.people, 'mama', 'Huur'] });
    const sent = codes.hideIn({ commitments: [{ label: 'mama', frequency: 'monthly' }, { label: 'Huur' }, { label: 'huur' }, { label: 'cadeau van oma' }] });
    expect(sent).toEqual({ commitments: [{ label: '[p-1]', frequency: 'monthly' }, { label: 'Huur' }, { label: 'huur' }, { label: 'cadeau van oma' }] });
    expect(codes.show('[p-1]')).toBe('mama');
    expect(codes.hideIn({ amounts_not_known: ['mama', 'Huur'] })).toEqual({ amounts_not_known: ['[p-1]', 'Huur'] }); // check_purchase names bills too
  });

  test('a payee of one word that a tool gave today counts in small letters too, in what was answered (N-1); in Arabic also when it is an everyday word (K-27)', () => {
    const codes = codesFor({ ...everyday, people: [...everyday.people, 'mama', 'oma', 'حسن', 'مايو', 'ben'], earlier: ['mama', 'حسن', 'مايو', 'ben', 'Huur', 'Albert Heijn'] });
    expect(codes.hide('Aan mama betaalde je € 45, mamas fiets, en aan oma.')).toBe('Aan [p-1] betaalde je € 45, [p-1]s fiets, en aan oma.');
    expect(codes.hide('ben je klaar met de huur?')).toBe('ben je klaar met de huur?'); // K-23
    expect(codes.hide('دفعت إلى حسن و مايو في مايو')).toBe('دفعت إلى [p-2] و [p-3] في مايو');
    expect(codes.hide('كم دفعت إلى حسن؟', true)).toBe('كم دفعت إلى حسن؟');
  });

  test('a name over two lines is one name', () => {
    expect(codesFor(everyday).hide('Lisa Anker,\nLisa\nAnker')).toBe('[p-1],\n[p-1]');
  });

  test('a payee of one word too', () => {
    const codes = codesFor(known);
    expect(codes.hideIn({ merchant: new PersonName('Jansen') })).toEqual({ merchant: '[p-1]' });
    expect(codes.hide('jansen')).toBe('[p-1]');
  });
});

test('a shop with something like a code in its name: that has a code of its own, and is never read as somebody (I-2)', () => {
  const codes = codesFor({ ...known, companies: [...known.companies, 'Parkeergarage P-1'] });
  expect(codes.hide('Lisa Anker')).toBe('[p-1]');
  const sent = codes.hideIn({ rows: [{ merchant: 'Parkeergarage P-1' }], suggestions: ['Garage [P 1]'] });
  expect(sent).toEqual({ rows: [{ merchant: 'Parkeergarage [p-2]' }], suggestions: ['Garage [p-3]'] });
  expect(codes.show('Je betaalde Parkeergarage [p-2] en [p-1].')).toBe('Je betaalde Parkeergarage P-1 en Lisa Anker.');
  expect(codes.showIn({ merchant: 'Parkeergarage [p-2]' })).toEqual({ value: { merchant: 'Parkeergarage P-1' }, unknown: [] });
});

test('a name that a tool gave earlier today and that is on no list any more is a person\'s; that of a company is not (M-6)', () => {
  const codes = codesFor({ ...known, earlier: ['Mama', 'ALBERT HEIJN', 'Lisa Anker'] });
  expect(codes.hide('Mama, Albert Heijn en Lisa Anker')).toBe('[p-1], Albert Heijn en [p-2]');
});

test('codes as a model may write them: an Arabic prefix joined to one, and brackets with a backslash (M-4)', () => {
  const codes = codesFor(known);
  codes.hide('Lisa Anker');
  expect(codes.show('دفعت لp-1 و[p-1]')).toBe('دفعت لLisa Anker وLisa Anker');
  expect(codes.show('Aan \\[p-1\\] en \\[p-9\\].')).toBe('Aan Lisa Anker en.');
  expect(codes.show('op-1, Kop-1 en p-12e')).toBe('op-1, Kop-1 en p-12e');
});
