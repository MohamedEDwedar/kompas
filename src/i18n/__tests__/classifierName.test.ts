import { verbatim } from '@/i18n/compose';
import { classifierName } from '@/integrations/classifier';

// Settings → AI names the classifier from config/classifier.json `displayName`.
test('the configured classifier name is the prototype\'s', () => {
  expect(classifierName()).toBe('TypeSafe Jev');
});

// A provider's name goes into a VALUE sentence as it is, so another provider needs no new string.
test.each(['en', 'nl', 'ar'] as const)('%s: the classifier name is put into a sentence verbatim', (lang) => {
  expect(verbatim('Compared with your usual shop, VALUE', 'Acme Sort', lang)).toContain('Acme Sort');
  expect(verbatim('Compared with your usual shop, VALUE', classifierName(), lang)).toContain('TypeSafe Jev');
});
