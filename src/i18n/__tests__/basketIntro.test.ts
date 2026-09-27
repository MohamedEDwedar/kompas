import { basketIntro } from '../compose';

// Deferred item 6: "Mandje vergelijken" names the real number of staples, in all three languages.
test('the staple count in the basket intro', () => {
  expect(basketIntro(30, 'nl')).toBe('Je 30 vaste boodschappen tegen de laatste prijs per winkel.');
  expect(basketIntro(12, 'nl')).toBe('Je 12 vaste boodschappen tegen de laatste prijs per winkel.');
  expect(basketIntro(12, 'en')).toBe('Your 12 staple groceries at the latest price per store.');
  expect(basketIntro(12, 'ar')).toBe('مشترياتك الثابتة الـ 12 بآخر سعر لكل متجر.');
  expect(basketIntro(1, 'nl')).toBe('Je 1 vaste boodschap tegen de laatste prijs per winkel.');
  expect(basketIntro(1, 'en')).toBe('Your 1 staple grocery at the latest price per store.');
  expect(basketIntro(1, 'ar')).toBe('مشترياتك الثابتة الوحيدة بآخر سعر لكل متجر.');
});
