import { jobLabel } from '../useDiagnostics';

test('a sync job is labelled by its source descriptor; bank, import and mail as before', () => {
  expect(jobLabel('lidl', 'en')).toBe('Lidl Plus');
  expect(jobLabel('ah', 'en')).toBe('Albert Heijn');
  expect(jobLabel('bank:NL91ABNA0417164300', 'en')).toBe('Bank');
  expect(jobLabel('mail', 'en')).toBe('E-mail');
  expect(jobLabel('teststore', 'en')).toBe('teststore');
});
