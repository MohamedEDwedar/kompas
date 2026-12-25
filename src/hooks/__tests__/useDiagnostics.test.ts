import { rtlParts } from '@/test-utils/arabic';
import { buildDiagnostics, jobLabel } from '../useDiagnostics';

test('a sync job is labelled by its source descriptor; bank, import and mail as before', () => {
  expect(jobLabel('lidl', 'en')).toBe('Lidl Plus');
  expect(jobLabel('ah', 'en')).toBe('Albert Heijn');
  expect(jobLabel('bank:NL91ABNA0417164300', 'en')).toBe('Bank');
  expect(jobLabel('mail', 'en')).toBe('E-mail');
  expect(jobLabel('teststore', 'en')).toBe('teststore');
});

// The error is a technical text in English: in Arabic its line is right to left all the same, or the dot would stand beside the time.
test('a failed run: its time and its error, in Arabic one right-to-left line', () => {
  const sub = (lang: 'en' | 'ar') => buildDiagnostics([{ id: 1, job: 'mail', startedAt: '2026-11-20T10:00:00Z', finishedAt: null, status: 'error', inserted: 0, skipped: 0, error: 'timeout' }], 0, lang).runs[0].sub;
  expect(sub('en')).toBe('11:00 · timeout');
  expect(rtlParts(sub('ar'))).toEqual(['١١:٠٠', 'timeout']);
});
