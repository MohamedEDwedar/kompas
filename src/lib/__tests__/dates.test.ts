import { amsterdamDay, amsterdamInstant, amsterdamStamp, formatDay, formatDayWithWeekday, formatWeekdayDay, relativeDay, addDays } from '../dates';
test('day formatting per language', () => {
  expect(formatDay('2026-09-12', 'nl')).toBe('12 sep');
  expect(formatDay('2026-09-12', 'en')).toBe('12 Sep');
  expect(formatDay('2026-03-01', 'nl')).toBe('1 mrt');
});
test('relative days', () => {
  const now = new Date('2026-09-13T12:00:00+02:00');
  expect(relativeDay('2026-09-13', now, 'nl')).toBe('vandaag');
  expect(relativeDay('2026-09-12', now, 'en')).toBe('yesterday');
  expect(relativeDay('2026-09-10', now, 'nl')).toBe('10 sep');
});
test('addDays crosses months', () => { expect(addDays('2026-08-24', 30)).toBe('2026-09-23'); });
test('formatDayWithWeekday (ReceiptReview\'s "ma 12 sep")', () => {
  expect(formatDayWithWeekday('2026-09-12', 'nl')).toBe('ma 12 sep');
  expect(formatDayWithWeekday('2026-09-12', 'en')).toBe('Mon 12 Sep');
  expect(formatDayWithWeekday('2026-09-12', 'ar')).not.toBe('ma 12 sep');
});

test('amsterdamDay is the Europe/Amsterdam calendar day of an instant', () => {
  expect(amsterdamDay(new Date('2026-09-13T21:59:00.000Z'))).toBe('2026-09-13'); // 23:59 CEST
  expect(amsterdamDay(new Date('2026-09-13T22:00:00.000Z'))).toBe('2026-09-14'); // 00:00 CEST
  expect(amsterdamDay(new Date('2026-01-05T23:30:00.000Z'))).toBe('2026-01-06'); // 00:30 CET
});

// Task 7: tasks.starts_at is Amsterdam wall-clock time; the alerts compare it with an instant across DST.
test('amsterdamStamp and amsterdamInstant convert between an instant and Amsterdam wall-clock time', () => {
  expect(amsterdamStamp(new Date('2026-10-24T18:00:00.000Z'))).toBe('2026-10-24T20:00'); // CEST
  expect(amsterdamStamp(new Date('2026-10-26T18:30:00.000Z'))).toBe('2026-10-26T19:30'); // CET
  expect(amsterdamStamp(new Date('2026-01-05T23:30:00.000Z'))).toBe('2026-01-06T00:30');
  expect(amsterdamInstant('2026-10-24T20:00').toISOString()).toBe('2026-10-24T18:00:00.000Z');
  expect(amsterdamInstant('2026-10-26T19:30').toISOString()).toBe('2026-10-26T18:30:00.000Z');
  expect(amsterdamInstant('2026-03-29T01:30').toISOString()).toBe('2026-03-29T00:30:00.000Z'); // the hour before spring forward
  expect(amsterdamInstant('2026-10-25T01:30').toISOString()).toBe('2026-10-24T23:30:00.000Z');
  expect(amsterdamInstant('2026-03-29T02:30').toISOString()).toBe('2026-03-29T01:30:00.000Z'); // skipped: 03:30 CEST
  expect(amsterdamInstant('2026-10-25T02:30').toISOString()).toBe('2026-10-25T01:30:00.000Z'); // repeated: the CET one
});

test('formatWeekdayDay: the real weekday, per language', () => {
  expect(formatWeekdayDay('2026-10-08', 'en')).toBe('Thu 8 Oct');
  expect(formatWeekdayDay('2026-10-12', 'nl')).toBe('ma 12 okt');
  expect(formatWeekdayDay('2026-10-08', 'ar', 'arab')).toBe('الخميس ٨ أكتوبر');
  expect(formatWeekdayDay('2026-10-08', 'ar', 'latn')).toBe('الخميس 8 أكتوبر');
});
