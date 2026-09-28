import { deadlineText, parseDeadline } from '../GoalEdit';
import { useSession } from '@/state/session';

// GoalEdit's "Target date" field (English first, Task 4): the month name and digits follow the language, and whatever
// the field shows reads back as the same date.
afterEach(() => useSession.setState({ digits: 'auto' }));

test('the deadline shows in the language’s month name and digits', () => {
  expect(deadlineText('2027-06-01', 'en')).toBe('June 2027');
  expect(deadlineText('2027-06-01', 'nl')).toBe('juni 2027');
  expect(deadlineText('2027-06-01', 'ar')).toBe('يونيو ٢٠٢٧');
  useSession.setState({ digits: 'latn' });
  expect(deadlineText('2027-06-01', 'ar')).toBe('يونيو 2027');
  expect(deadlineText(null, 'en')).toBe('');
});

test('what the field shows in any language reads back as the same date', () => {
  for (const lang of ['en', 'nl', 'ar'] as const) {
    for (const m of [1, 3, 5, 6, 10, 12]) {
      const iso = `2027-${String(m).padStart(2, '0')}-01`;
      expect(parseDeadline(deadlineText(iso, lang))).toBe(iso);
    }
  }
  expect(parseDeadline('jun 2027')).toBe('2027-06-01');
  expect(parseDeadline('6-2027')).toBe('2027-06-01');
  expect(parseDeadline('٦-٢٠٢٧')).toBe('2027-06-01');
  expect(parseDeadline('someday')).toBeNull();
});
