import { leakMeta, leakKindsMeta, leaksRule } from '../compose';
import { t } from '..';
import { HABIT_CATEGORIES } from '@/engine/categorySets';
import { MIN_HABIT_VISITS, MIN_LEAK_VISITS, SMALL_TREAT_CENTS } from '@/engine/leaks';
import { CATEGORY_KEY } from '@/lib/categoryKeys';

test('leak row text per kind and language', () => {
  expect(leakKindsMeta(12, 'en')).toBe('Snacks and drinks from 12 receipts');
  expect(leakKindsMeta(12, 'nl')).toBe('Snacks en drankjes van 12 bonnen');
  expect(leakKindsMeta(12, 'ar')).toBe('وجبات خفيفة ومشروبات من ١٢ إيصالات');
  expect(leakMeta(9, 420, 'en')).toBe('9 visits · usually €4.20');
  expect(leakMeta(9, 420, 'nl')).toBe('9 bezoeken · meestal € 4,20');
  expect(leakMeta(9, 420, 'ar')).toContain('٩ زيارات · عادةً');
});

const rule = (lang: 'en' | 'nl' | 'ar') => leaksRule(MIN_LEAK_VISITS, SMALL_TREAT_CENTS, MIN_HABIT_VISITS, lang);

test('the rule line reads the engine thresholds, per language', () => {
  expect(rule('en')).toBe('Small, frequent spending at one shop (6+ visits, usually €15 or less), or 3+ visits for Coffee & snacks, Delivery or Eating out. Snacks, drinks, alcohol and ready meals come from your receipts.');
  expect(rule('nl')).toBe('Kleine, vaak terugkerende uitgaven bij één winkel (6+ bezoeken, meestal € 15 of minder), of 3+ bezoeken voor Koffie & snacks, Bezorgd of Uit eten. Snacks, drankjes, alcohol en kant-en-klaarmaaltijden komen van je bonnen.');
  expect(rule('ar')).toContain('(٦+ زيارات، عادةً');
  expect(rule('ar')).toContain('أو ٣+ زيارات ضمن');
  // The receipt kinds the engine counts (repos/leaks.ts LEAK_KINDS), all four.
  expect(rule('ar')).toContain('الوجبات الخفيفة والمشروبات والكحول والوجبات الجاهزة مأخوذة من إيصالاتك.');
});

test('the rule line names exactly the habit categories, by the app\'s own names', () => {
  const NAME_ID: Record<string, string> = { [CATEGORY_KEY.coffee]: 'coffee-snacks', [CATEGORY_KEY.delivery]: 'delivery', [CATEGORY_KEY.eatingOut]: 'eating-out' };
  expect([...HABIT_CATEGORIES].sort()).toEqual(Object.keys(NAME_ID).sort());
  for (const lang of ['en', 'nl', 'ar'] as const) for (const id of Object.values(NAME_ID)) expect(rule(lang)).toContain(t(id, lang));
});
