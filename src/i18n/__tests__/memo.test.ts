// Review M2 (AGENTS.md §7): tr(), trStored() and trName() remember their answers in a bounded LRU keyed by language, digits
// and text, so a list of repeated merchants and labels translates each once; the memo is cleared when the language or the
// digits change (a new answer is due), and holds at most MEMO_MAX entries.
import { tr, trStored, trName, memoSize, MEMO_MAX, engineMisses } from '../index';
import { useSession } from '@/state/session';

afterEach(() => useSession.setState({ lang: 'en', digits: 'auto' }));

test('a repeated text is translated once', () => {
  useSession.setState({ lang: 'nl' });
  const before = engineMisses();
  for (let i = 0; i < 50; i++) { tr('Step 2 of 4', 'nl'); trStored('Energie · Vattenfall', 'nl'); trName('Albert Heijn 12', 'ar'); }
  expect(engineMisses() - before).toBeLessThanOrEqual(2);
});

test('the digits choice is part of the key and clears the memo', () => {
  useSession.setState({ lang: 'ar', digits: 'auto' });
  expect(tr('Step 2 of 4', 'ar')).toContain('٢');
  expect(memoSize()).toBeGreaterThan(0);
  useSession.setState({ digits: 'latn' });
  expect(memoSize()).toBe(0);
  expect(tr('Step 2 of 4', 'ar')).toContain('2');
  expect(tr('Step 2 of 4', 'ar', 'arab')).toContain('٢');
});

test('a language change clears the memo', () => {
  useSession.setState({ lang: 'nl' });
  tr('Step 2 of 4', 'nl');
  expect(memoSize()).toBeGreaterThan(0);
  useSession.setState({ lang: 'ar' });
  expect(memoSize()).toBe(0);
});

test('the memo is bounded', () => {
  useSession.setState({ lang: 'nl' });
  for (let i = 0; i < MEMO_MAX + 500; i++) tr(`Step ${i} of 4`, 'nl');
  expect(memoSize()).toBe(MEMO_MAX);
});

test('a text without digits skips sourceNotation', () => {
  expect(tr('Groceries', 'nl')).toBe('Boodschappen');
});
