// Review M2 (AGENTS.md §7): a day label is built straight from the months table, never through tr() — tr() missed on every
// day label and scanned every pattern rule, once per transaction row. It reads exactly as tr() of the English label did.
import * as i18n from '@/i18n';
import { formatDay, rawDayMonth, relativeDay } from '../dates';
import { addDays } from '../dateMath';
import { useSession } from '@/state/session';

afterEach(() => { jest.restoreAllMocks(); useSession.setState({ lang: 'en', digits: 'auto' }); });

const DAYS = Array.from({ length: 366 }, (_, i) => addDays('2026-01-01', i));

test.each([['en', 'latn'], ['nl', 'latn'], ['ar', 'arab'], ['ar', 'latn']] as const)('every day of a year reads as tr() of its English label (%s, %s)', (lang, digits) => {
  for (const iso of DAYS) {
    expect(formatDay(iso, lang, { digits })).toBe(i18n.tr(rawDayMonth(iso), lang, digits));
    expect(formatDay(iso, lang, { digits, year: true })).toBe(i18n.tr(`${rawDayMonth(iso)} ${iso.slice(0, 4)}`, lang, digits));
  }
});

test('the owner’s digits choice applies when none is passed', () => {
  useSession.setState({ digits: 'latn' });
  expect(formatDay('2026-09-24', 'ar')).toBe('24 سبتمبر');
  useSession.setState({ digits: 'auto' });
  expect(formatDay('2026-09-24', 'ar')).toBe('٢٤ سبتمبر');
});

test('formatDay and relativeDay never go through tr()', () => {
  const spy = jest.spyOn(i18n, 'tr');
  for (const lang of ['en', 'nl', 'ar'] as const) {
    formatDay('2026-09-24', lang);
    formatDay('2026-09-24', lang, { year: true });
    relativeDay('2026-09-20', new Date('2026-09-24T10:00:00Z'), lang);
  }
  expect(spy).not.toHaveBeenCalled();
});
