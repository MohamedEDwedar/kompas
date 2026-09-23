import { alertTime } from '../useInbox';

// alertTime buckets by the Europe/Amsterdam day (formatTime's zone), never the host's. The instants
// straddle Amsterdam midnight but not UTC midnight, so the old host-local `toDateString()` bucket fails
// them on a UTC host — and every jest run is UTC (src/test-utils/globalSetup.js), locally as on CI.
test('jest runs in UTC, so these cases discriminate on every machine', () => {
  expect(new Date('2026-09-13T22:30:00.000Z').getHours()).toBe(22);
});
test('an alert from 23:50 yesterday (Amsterdam) reads "yesterday" just after Amsterdam midnight', () => {
  // now = 14 Sep 00:30 Amsterdam (22:30Z on 13 Sep); alert = 13 Sep 23:50 Amsterdam (21:50Z).
  expect(alertTime('2026-09-13T21:50:00.000Z', new Date('2026-09-13T22:30:00.000Z'), 'en')).toBe('yesterday');
});

test('an alert from 00:10 today (Amsterdam) shows its Amsterdam time', () => {
  expect(alertTime('2026-09-13T22:10:00.000Z', new Date('2026-09-13T22:30:00.000Z'), 'en')).toBe('00:10');
});

test('older alerts show their Amsterdam day', () => {
  expect(alertTime('2026-08-27T08:00:00.000Z', new Date('2026-09-13T12:10:00.000Z'), 'nl')).toBe('27 aug');
});
