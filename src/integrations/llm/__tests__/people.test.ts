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
