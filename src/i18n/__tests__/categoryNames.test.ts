import taxonomy from '@/data/seed/taxonomy.json';
import { t, trName, trStored } from '@/i18n';

// Found on an emulator: the transfer category showed its stored Dutch name "Eigen overboeking" in the English UI. Every seeded
// category name (stored in Dutch) must read in the app language.
const DUTCH_ONLY = new Set(['Water', 'Hobby']); // the same word in Dutch and English
test.each((taxonomy as { key: string; name: string }[]).map((c) => [c.key, c.name]))('category %s renders in en, nl and ar', (_key, name) => {
  expect(trStored(name, 'nl')).toBe(name);
  if (!DUTCH_ONLY.has(name)) expect(trStored(name, 'en')).not.toBe(name);
  expect(trStored(name, 'ar')).not.toBe(name);
  expect(trStored(name, 'ar')).toMatch(/[؀-ۿ]/);
});
test('the transfer category in English, Dutch and Arabic', () => {
  expect(trStored('Eigen overboeking', 'en')).toBe('Own transfer');
  expect(trStored('Eigen overboeking', 'nl')).toBe('Eigen overboeking');
});

test('a stored "Huishouden" is the goods Household (منزلي) through trStored and trName; the idea Household keeps its own id (الأسرة)', () => {
  expect([trStored('Huishouden', 'en'), trStored('Huishouden', 'ar'), trName('Huishouden', 'ar')]).toEqual(['Household', 'منزلي', 'منزلي']);
  expect(t('household-2', 'ar')).toBe('الأسرة');
});
