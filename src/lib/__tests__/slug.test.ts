import { slugify, resolveBySlug, titleFromSlug } from '../slug';

test('slugify matches every groceries subcategory and product name used by the routes', () => {
  expect(slugify('Fruit')).toBe('fruit');
  expect(slugify('Zuivel & eieren')).toBe('zuivel-eieren');
  expect(slugify('Snacks & zoet')).toBe('snacks-zoet');
  expect(slugify('Vlees & vis')).toBe('vlees-vis');
  expect(slugify('Kant-en-klaar')).toBe('kant-en-klaar');
  expect(slugify('Banaan')).toBe('banaan');
});

test('resolveBySlug finds the row whose name slugifies to the given slug', () => {
  const rows = [{ name: 'Fruit', cents: 1 }, { name: 'Brood', cents: 2 }];
  expect(resolveBySlug(rows, 'brood')).toEqual({ name: 'Brood', cents: 2 });
  expect(resolveBySlug(rows, 'unknown')).toBeUndefined();
});

test('titleFromSlug is a last-resort capitalised guess', () => {
  expect(titleFromSlug('kant-en-klaar')).toBe('Kant En Klaar');
  expect(titleFromSlug('fruit')).toBe('Fruit');
});
