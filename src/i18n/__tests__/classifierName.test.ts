import { t } from '@/i18n';
import { fastSorting } from '@/i18n/compose';
import { classifierName } from '@/integrations/classifier';

// Settings → AI names the classifier from config/classifier.json `displayName`, put into the sentence verbatim
// (the VALUE placeholder): today it reads exactly as the prototype's "Fast sorting (TypeSafe Jev)".

test.each(['en', 'nl', 'ar'] as const)('%s: the section title reads as the prototype, with the configured name', (lang) => {
  expect(classifierName()).toBe('TypeSafe Jev');
  expect(fastSorting(classifierName(), lang)).toBe(t('fast-sorting-typesafe-jev', lang));
});

test('another classifier needs no new string: its name goes in as it is', () => {
  expect(fastSorting('Acme Sort 2', 'en')).toBe('Fast sorting (Acme Sort 2)');
  expect(fastSorting('Acme Sort', 'nl')).toBe('Snel sorteren (Acme Sort)');
  expect(fastSorting('Acme Sort', 'ar')).toBe('فرز سريع (Acme Sort)');
});
