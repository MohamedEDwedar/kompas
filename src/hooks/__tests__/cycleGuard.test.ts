import { readdirSync, readFileSync, statSync } from 'fs';
import { join } from 'path';

// Q2: every screen reads the same cycle as Today. A `cycleFor(` in a hook or screen must be given the salary dates
// (a variable named dates / salaryDates); the current cycle itself comes from currentCycle().
const files = (dir: string): string[] => readdirSync(dir).flatMap((f) => {
  const p = join(dir, f);
  return statSync(p).isDirectory() ? (f === '__tests__' ? [] : files(p)) : /\.tsx?$/.test(f) ? [p] : [];
});

test('no cycleFor( call in src/hooks or src/screens without salary dates', () => {
  const root = join(__dirname, '..', '..');
  const bad = [...files(join(root, 'hooks')), ...files(join(root, 'screens'))].flatMap((f) =>
    readFileSync(f, 'utf8').split(/\r?\n/).flatMap((l, i) => (l.includes('cycleFor(') && !l.trim().startsWith('//') && !/dates|salaryDates/i.test(l) ? [`${f}:${i + 1}: ${l.trim()}`] : [])));
  expect(bad).toEqual([]);
});
