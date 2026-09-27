import { alertTime, realAlertCopy } from '../useInbox';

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

// §5.22 / §12 item 17: a real leak_summary alert reads like the prototype's inbox row and opens Lekken.
test('a real leak alert: "<leak>: € X deze periode" and "N keer, mediaan € Y. Grootste lek."', () => {
  const alert = { id: 1, kind: 'leak_summary', dedupeKey: 'leak_summary:2026-08-24', payloadJson: JSON.stringify({ name: 'Coffee Company', totalCents: 8100, count: 9, medianCents: 900 }), createdAt: '2026-09-12T08:00:00.000Z', readAt: null, tone: 'default' as const };
  expect(realAlertCopy(alert, 'nl')).toEqual({ title: 'Coffee Company: € 81 deze periode', body: '9 keer, mediaan € 9. Grootste lek.', link: '/insights/leaks' });
  expect(realAlertCopy(alert, 'en')).toEqual({ title: 'Coffee Company: € 81 this period', body: '9 times, median € 9. Biggest leak.', link: '/insights/leaks' });
  // The Arabic LTR isolate takes the full stop with the amount, as the prototype's own t() does.
  expect(realAlertCopy(alert, 'ar')?.body).toBe('9 مرات، الوسيط ⁦€ 9.⁩ أكبر تسريب.');
  expect(realAlertCopy({ ...alert, kind: 'something_else' }, 'en')).toBeUndefined();
});
