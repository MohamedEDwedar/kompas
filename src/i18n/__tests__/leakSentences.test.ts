import { leakMeta, leakKindsMeta, leaksRule } from '../compose';
import { MIN_LEAK_VISITS, SMALL_TREAT_CENTS } from '@/engine/leaks';

test('leak row text per kind and language', () => {
  expect(leakKindsMeta(12, 'en')).toBe('Snacks and drinks from 12 receipts');
  expect(leakKindsMeta(12, 'nl')).toBe('Snacks en drankjes van 12 bonnen');
  expect(leakKindsMeta(12, 'ar')).toBe('وجبات خفيفة ومشروبات من ١٢ إيصالات');
  expect(leakMeta('Coffee Company', 9, 420, 'en')).toBe('Coffee Company · 9 visits · usually €4.20');
  expect(leakMeta('Coffee Company', 9, 420, 'nl')).toBe('Coffee Company · 9 bezoeken · meestal € 4,20');
  expect(leakMeta('Coffee Company', 9, 420, 'ar')).toContain('٩ زيارات · عادةً');
});

test('the rule line reads the engine thresholds, per language', () => {
  expect(leaksRule(MIN_LEAK_VISITS, SMALL_TREAT_CENTS, 'en')).toBe('Small, frequent spending at one shop (6+ visits this period, usually €15 or less each), plus snacks, drinks, alcohol and ready meals from your receipts.');
  expect(leaksRule(MIN_LEAK_VISITS, SMALL_TREAT_CENTS, 'nl')).toContain('($1+'.replace('$1', '6') + ' bezoeken deze periode, meestal € 15 of minder per keer)');
  expect(leaksRule(MIN_LEAK_VISITS, SMALL_TREAT_CENTS, 'ar')).toContain('إنفاق صغير ومتكرر في متجر واحد (٦+ زيارات هذه الفترة');
});
