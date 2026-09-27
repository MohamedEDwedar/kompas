import { buildHealthCards } from '../useHealth';

// Phase 8 Task 7: outside demo the four Health cards come from the stored rows, in every language.
const rows = [
  { cycleStart: '2026-05-24', savingsRateBps: 400, bufferMonthsX100: 30, fixedRatioBps: 7600, discretionaryRatioBps: 2200 },
  { cycleStart: '2026-06-24', savingsRateBps: 500, bufferMonthsX100: 30, fixedRatioBps: 7500, discretionaryRatioBps: 2100 },
  { cycleStart: '2026-07-24', savingsRateBps: 500, bufferMonthsX100: 35, fixedRatioBps: 7500, discretionaryRatioBps: 2000 },
  { cycleStart: '2026-08-24', savingsRateBps: 600, bufferMonthsX100: 40, fixedRatioBps: 7469, discretionaryRatioBps: 1800 },
];

test('four cards with the latest value, the series and the trend; falling fixed and discretionary shares read as good', () => {
  const cards = buildHealthCards(rows, 'nl');
  expect(cards.map((c) => [c.value, c.label, c.glyph, c.tone, c.colorKey])).toEqual([
    ['6 %', 'Spaarquote', 'up', 'up', 'inkomen'],
    ['0,4 mnd', 'Buffer', 'up', 'up', 'sparen'],
    ['75 %', 'Vaste lasten', 'flat', 'flat', 'wonen'],
    ['18 %', 'Discretionair', 'down', 'up', 'uiteten'],
  ]);
  expect(cards[0].series).toEqual([4, 5, 5, 6]);
  expect(cards[1].series).toEqual([0.3, 0.3, 0.35, 0.4]);
  expect(cards[0].meaning).toBe('deel van je inkomen dat naar sparen ging');
});

test('English and Arabic', () => {
  expect(buildHealthCards(rows, 'en').map((c) => [c.value, c.label])).toEqual([['6 %', 'Savings rate'], ['0,4 mo', 'Buffer'], ['75 %', 'Fixed costs'], ['18 %', 'Discretionary']]);
  expect(buildHealthCards([{ ...rows[3], bufferMonthsX100: 120 }], 'ar')[1].value).toBe('1,2 شهر');
});

test('no closed cycle yet: no cards', () => {
  expect(buildHealthCards([], 'nl')).toEqual([]);
});
