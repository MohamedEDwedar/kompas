import { t, tr, dirOf } from '../index';
import { toConfirm } from '../compose';

test('t returns the language text by id', () => {
  expect(t('vandaag', 'en')).toBe('Today');
  expect(t('vandaag', 'nl')).toBe('Vandaag');
  expect(t('vandaag', 'ar')).not.toBe('Vandaag');
});
test('t falls back to Dutch, then to the id', () => {
  expect(t('no-such-id', 'en')).toBe('no-such-id');
});
test('tr translates a composed sentence through patterns', () => {
  expect(tr('3 te bevestigen', 'en')).toBe('3 to confirm');
  expect(tr('3 te bevestigen', 'nl')).toBe('3 te bevestigen');
  expect(tr('gezien 3×, laatste 11 sep', 'en')).toBe('seen 3×, last 11 Sep');
});
test('tr translates an exact dictionary value', () => {
  expect(tr('Vrij te besteden', 'en')).toBe('Safe to spend');
});
test('composers are thin', () => {
  expect(toConfirm(3, 'en')).toBe('3 to confirm');
});
test('direction', () => { expect(dirOf('ar')).toBe('rtl'); expect(dirOf('nl')).toBe('ltr'); });
