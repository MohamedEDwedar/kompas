import { readFileSync } from 'fs';
import { join } from 'path';
import { parseJumboTill, tillLines } from '../providers/jumbo/till';

const fixture = readFileSync(join(__dirname, '../../../../tests/fixtures/jumbo/receipt-4003.txt'), 'utf8').split(/\r?\n/);
const HEAD = ['OMSCHRIJVING                 BEDRAG IN EUR', '=========='];

describe('parseJumboTill', () => {
  const { items, total_cents } = parseJumboTill(fixture);
  const by = (n: string) => items.find((i) => i.name === n)!;

  it('reads the 15 products of the 3 Oct receipt', () => {
    expect(items.map((i) => [i.name, i.line_total_cents])).toEqual([
      ['CROKY PAPRIKA', 129], ['JO BOER TIJGER VOL H', 100], ['PLAK JONG BELEG GVP', 389], ['TADIM ZONPIT GEZ 270', 249],
      ['BOLLETJE PEPSEL ZOUT', 129], ['WIT PUNTJE 12ST', 239], ['RADIJS ZAKJES', 190], ['JUMBO ERWT WORT 450G', 99],
      ['ROOMB ONGEZOUT 250G', 238], ['KOOPM AARDAPELZETMEE', 159], ['VOLLE MELK 1.0 L', 278], ['JUMBO CACAOPOEDER', 379],
      ['SCHARRELEI M/L30', 815], ['ZESPRI KIWI SUNG VP', 659], ['JUMBO CRACKER OLIJF', 149],
    ]);
  });
  it('reads quantities, unit prices and discounts', () => {
    expect([by('RADIJS ZAKJES').qty, by('RADIJS ZAKJES').unit_price_cents, by('RADIJS ZAKJES').discount_cents]).toEqual([2, 95, 38]);
    expect([by('ROOMB ONGEZOUT 250G').qty, by('ROOMB ONGEZOUT 250G').unit_price_cents]).toEqual([2, 119]);
    expect([by('VOLLE MELK 1.0 L').qty, by('VOLLE MELK 1.0 L').unit_price_cents]).toEqual([2, 139]);
    expect(by('ZESPRI KIWI SUNG VP').discount_cents).toBe(160);
    expect(by('CROKY PAPRIKA')).toMatchObject({ qty: 1, unit: null, unit_price_cents: null, discount_cents: 0 });
  });
  it('totals 4003 and the lines add up', () => {
    expect(total_cents).toBe(4003);
    expect(items.reduce((s, i) => s + i.line_total_cents - i.discount_cents, 0)).toBe(4003);
  });
  it('weighed, statiegeld and emballage lines', () => {
    const r = parseJumboTill([...HEAD, 'BANANEN', '  1,234 kg X 1,99   2,46', 'STATIEGELD 0,15', 'EMBALLAGE -0,25', 'Totaal 2,36', 'LATER 9,99']);
    expect(r.items).toEqual([
      { name: 'BANANEN', qty: 1.234, unit: 'kg', unit_price_cents: 199, line_total_cents: 246, discount_cents: 0 },
      { name: 'STATIEGELD', qty: 1, unit: null, unit_price_cents: null, line_total_cents: 15, discount_cents: 0 },
      { name: 'EMBALLAGE', qty: 1, unit: null, unit_price_cents: null, line_total_cents: -25, discount_cents: 0 },
    ]);
    expect(r.total_cents).toBe(236);
  });
  it('drops name-only lines that no "N X price" line follows', () => {
    const r = parseJumboTill([...HEAD, 'KAAS 2,00', 'ACTIE WEEK 40', 'MELK 1,00', 'Persoonlijke Aanb -0,10', 'Totaal 2,90']);
    expect(r.items.map((i) => [i.name, i.line_total_cents, i.discount_cents])).toEqual([['KAAS', 200, 0], ['MELK', 100, 10]]);
    const s = parseJumboTill([...HEAD, 'KOEK', 'MELK 1,00', 'Totaal 1,00']);
    expect(s.items.map((i) => i.name)).toEqual(['MELK']);
    const t = parseJumboTill([...HEAD, 'ACTIE WEEK 40', 'Persoonlijke Aanb -0,10', 'Totaal 0,00']);
    expect(t.items).toEqual([]);
  });
  it('throws without the header', () => {
    expect(() => parseJumboTill(['CROKY PAPRIKA 1,29', 'Totaal 1,29'])).toThrow('jumbo: no receipt lines');
  });
});

describe('tillLines', () => {
  it('walks nested documents and joins the texts of a line', () => {
    const image = { documents: [{ documents: [{ printSections: [{ textObjects: [{ textLines: [{ texts: [{ text: 'A' }, { text: 'B' }] }, { texts: [{ text: 'C' }] }] }] }] }] }] };
    expect(tillLines(image)).toEqual(['AB', 'C']);
  });
});
