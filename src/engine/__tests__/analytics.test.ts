import { median6, movers, trend, compareCycles, sparkline, variableTotal } from '../analytics';

const cyc = (start: string, byKey: Record<string, number>) => ({ start, end: start, byKey });
const hist = [48000, 50000, 54000, 52000, 56000, 60000, 48010].map((v, i) => cyc(`2026-0${i + 1}-24`, { boodschappen: v, uiteten: 9000 + i * 100 }));

test('median of the last 6 closed cycles, null below 2', () => {
  expect(median6(hist, 'boodschappen')).toBe(53000);
  expect(median6(hist.slice(0, 1), 'boodschappen')).toBeNull();
});
test('movers up and down vs the previous cycle', () => {
  const r = movers(cyc('b', { snacks: 5840, alcohol: 2210, klaar: 2900 }), cyc('a', { snacks: 3740, alcohol: 3710, klaar: 1700 }));
  expect(r.up.map((x) => x.key)).toEqual(['snacks', 'klaar']);
  expect(r.down[0]).toEqual({ key: 'alcohol', deltaCents: -1500 });
});
test('trend', () => {
  expect(trend([10, 12, 14, 16, 18, 20])).toBe('rising');
  expect(trend([20, 20, 21, 19, 20, 20])).toBe('stable');
  expect(trend([30, 26, 24, 20, 18, 15])).toBe('falling');
  expect(trend([0, 0])).toBe('stable');
});
test('compare lists every key present in either cycle', () => {
  expect(compareCycles(cyc('a', { x: 1, y: 2 }), cyc('b', { y: 3, z: 4 })).map((r) => [r.key, r.deltaCents])).toEqual([['x', 1], ['y', -1], ['z', -4]]);
});
test('sparkline and variable total', () => {
  expect(sparkline(hist, 'uiteten', 3)).toEqual([9400, 9500, 9600]);
  expect(variableTotal(cyc('a', { boodschappen: 100, wonen: 5000, uiteten: 50 }), ['boodschappen', 'uiteten'])).toBe(150);
});
