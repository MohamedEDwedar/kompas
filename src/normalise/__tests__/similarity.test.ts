import { jaroWinkler } from '../similarity';

// Winkels Task 5 (stores spec §2.5.1): Jaro-Winkler for name-match candidates (≥ 0.85).
test('the textbook pairs', () => {
  expect(jaroWinkler('MARTHA', 'MARHTA')).toBeCloseTo(0.961, 3);
  expect(jaroWinkler('DWAYNE', 'DUANE')).toBeCloseTo(0.84, 2);
  expect(jaroWinkler('DIXON', 'DICKSONX')).toBeCloseTo(0.813, 3);
});
test('identical strings give 1, empty gives 0, nothing in common gives 0', () => {
  expect(jaroWinkler('ALBERT HEIJN', 'ALBERT HEIJN')).toBe(1);
  expect(jaroWinkler('', 'LIDL')).toBe(0);
  expect(jaroWinkler('', '')).toBe(0);
  expect(jaroWinkler('ABC', 'XYZ')).toBe(0);
});
test('symmetric', () => {
  expect(jaroWinkler('KRUIDVAT 7412', 'KRUIDVAT')).toBeCloseTo(jaroWinkler('KRUIDVAT', 'KRUIDVAT 7412'), 10);
  expect(jaroWinkler('KRUIDVAT 7412', 'KRUIDVAT')).toBeGreaterThanOrEqual(0.85);
});
