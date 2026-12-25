import { charsUsed } from '../compose';

test('the characters of the month read in the three languages, with the digits of each', () => {
  expect(charsUsed(12400, 450000, 'en')).toBe('12,400 of 450,000 characters used this month');
  expect(charsUsed(0, 450000, 'en')).toBe('0 of 450,000 characters used this month');
  expect(charsUsed(12400, 450000, 'nl')).toBe('12.400 van 450.000 tekens deze maand gebruikt');
  expect(charsUsed(12400, 450000, 'ar')).toBe('استُخدم ١٢٬٤٠٠ من ٤٥٠٬٠٠٠ حرف هذا الشهر');
});
