import { leaks, prepare, restore } from '../mask';
import type { TextKind } from '../types';

// The last scoped review and ruling S-31: the lists are asked for a word as it is written, accents included. "Taş" is not
// "tas" and "Vân" is not "van". Every name is made up.

type Row = [raw: string, source: string];
function gives(kind: TextKind, raw: string, source: string) {
  const p = prepare(kind, raw);
  expect([p.source, restore(p.source, p.tokens, 'en')]).toEqual([source, raw]);
  expect(leaks(p.source, [], kind)).toBe(false);
  if (source !== raw) expect([raw, leaks(raw, [], kind)]).toEqual([raw, true]);
}
const lines = (rows: Row[]) => test.each(rows)('%s', (...[raw, source]) => { gives('order_line', raw, source); gives('receipt_line', raw, source); });
const bank = (rows: Row[]) => test.each(rows)('%s', (...[raw, source]) => gives('tx_text', raw, source));

describe('a letter Dutch does not use: held on a line, in every case and every place', () => {
  lines([
    ['Mok Emre Taş', 'Mok ⟦1⟧'], ['Mok Anna Żak', 'Mok ⟦1⟧'], ['Shirt Jaś lichtblauw', 'Shirt ⟦1⟧ lichtblauw'],
    ['mok emre taş', 'mok emre ⟦1⟧'], ['MOK EMRE TAŞ', 'MOK EMRE ⟦1⟧'], ['Żak mok', '⟦1⟧ mok'], ['taş mok', '⟦1⟧ mok'], ['Mok Taş-Groen', 'Mok ⟦1⟧'], ['Mok Ş', 'Mok ⟦1⟧'],
    ['Slabbetje Jaś lichtblauw', '⟦1⟧ lichtblauw'], // "slabbetje" is in no list, and goes with the held word behind it (S-21)
    ['Mok Pakkeń', 'Mok ⟦1⟧'], ['Mok Lång', 'Mok ⟦1⟧'], ['jalapeño chips', '⟦1⟧ chips'],
  ]);
});
describe('an accent Dutch does use: a word with a capital goes only when a list has it with the accent', () => {
  lines([
    ['Mok Vân', 'Mok ⟦1⟧'], ['Mok Bál rood', 'Mok ⟦1⟧ rood'], ['Mok Köp', 'Mok ⟦1⟧'],
    ['Tube Dagcrème zacht', 'Tube Dagcrème zacht'], ['Tube Dagcreme zacht', 'Tube Dagcreme zacht'], ['Potje Crème', 'Potje Crème'], ['Potje Nachtcrème en Handcrème', 'Potje Nachtcrème en Handcrème'], ['Zwarte Föhn', 'Zwarte Föhn'], ['Cadeaubon Café', 'Cadeaubon Café'],
    ['verse ragoût', 'verse ragoût'], ['één paar sokken', 'één paar sokken'], ["Foto's van 10 × 15 cm", "Foto's van 10 × 15 cm"],
  ]);
});
describe('bank texts: every word as it is written', () => {
  bank([
    ['Huur Vân oktober', 'Huur ⟦1⟧ oktober'], ['huur bańk oktober', 'huur ⟦1⟧ oktober'], ['Huur Đỗ november', 'Huur ⟦1⟧ november'], ['HUUR ŞEP', 'HUUR ⟦1⟧'], ['betaling hüis', 'betaling ⟦1⟧'],
    ['declaratie diëtist', 'declaratie diëtist'], ['eigen risico patiënt', 'eigen risico patiënt'], ['één termijn vóór oktober', 'één termijn vóór oktober'],
  ]);
  test('such a word is in no list, so a payment to a person with it is not sent', () => {
    expect([prepare('tx_text', 'huur bańk').listed, prepare('tx_text', 'huur bank').listed]).toEqual([false, true]);
  });
});

describe('six words that are first names as well are out of the product list', () => {
  lines([
    ['Beker Dik blauw', 'Beker ⟦1⟧ blauw'], ['Kussen Mais geel', 'Kussen ⟦1⟧ geel'], ['Mok Tea en Emma', 'Mok ⟦1⟧ en ⟦2⟧'], ['Mok Deo rood', 'Mok ⟦1⟧ rood'], ['Shirt Case maat 52', 'Shirt ⟦1⟧ maat 52'], ['Handdoek Mini roze', 'Handdoek ⟦1⟧ roze'],
    // on a line with small letters they go as before
    ['Handdoek mini roze', 'Handdoek mini roze'], ['Blik mais 300 g', 'Blik mais 300 g'],
  ]);
});
