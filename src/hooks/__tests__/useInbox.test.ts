import { alertTime, inboxRows, realAlertCopy } from '../useInbox';
import { arText } from '@/test-utils/arabic';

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
  const alert = { id: 1, kind: 'leak_summary', dedupeKey: 'leak_summary:2026-08-24', payloadJson: JSON.stringify({ label: 'Coffee Company', totalCents: 8100, count: 9, medianCents: 900, route: '/insights/leaks' }), createdAt: '2026-09-12T08:00:00.000Z', readAt: null, scheduledFor: null, tone: 'default' as const };
  expect(realAlertCopy(alert, 'nl')).toEqual({ title: 'Coffee Company: € 81 deze periode', body: '9 keer, mediaan € 9. Grootste lek.', link: '/insights/leaks' });
  expect(realAlertCopy(alert, 'en')).toEqual({ title: 'Coffee Company: €81 this period', body: '9 times, median €9. Biggest leak.', link: '/insights/leaks' });
  // The Arabic LTR isolate ends at the amount's last digit; the full stop stays with the sentence (Phase 8 fix,
  // prototype too).
  expect(realAlertCopy(alert, 'ar')?.body).toBe(arText('٩ مرات، الوسيط ⁦٩ يورو⁩. أكبر تسريب.'));
  expect(realAlertCopy({ ...alert, kind: 'something_else' }, 'en')).toBeUndefined();
});

// Phase 6a Task 9: real alerts read through alertCopy; a scheduled one shows once its time has come.
const row = (o: Partial<Parameters<typeof inboxRows>[0][number]>) => ({ id: 1, kind: 'leak_summary', dedupeKey: 'k', payloadJson: '{}', createdAt: '2026-09-13T08:00:00.000Z', readAt: null, scheduledFor: null, tone: 'default' as const, ...o });
test('outside demo: copy and route from the payload; future scheduled rows wait for their time', () => {
  const now = new Date('2026-09-13T12:00:00');
  const rows = inboxRows([
    row({ id: 1, kind: 'new_recurring', payloadJson: JSON.stringify({ label: 'Disney+', amountCents: 899, seen: 3, lastDate: '2026-09-11', route: '/plan/confirm' }) }),
    row({ id: 2, kind: 'daily_allowance', payloadJson: JSON.stringify({ perDayEuros: 23, daysLeft: 10, fixedCovered: true, route: '/' }), scheduledFor: '2026-09-14T07:30:00' }),
    row({ id: 3, kind: 'daily_allowance', payloadJson: JSON.stringify({ perDayEuros: 23, daysLeft: 11, fixedCovered: true, route: '/' }), scheduledFor: '2026-09-13T07:30:00' }),
  ], { now, lang: 'en', demo: false });
  expect(rows.map((r) => [r.id, r.title, r.link])).toEqual([
    [1, 'New fixed cost found: Disney+ €9', '/plan/confirm'],
    [3, '€23 today', '/'],
  ]);
  expect(rows[0].body).toBe('Seen 3×, last 11 Sep. Confirm in Plan.');
});

// Task 8b: the pay-later question carries Yes / No while it is open; once answered (read) it is a plain row.
test('an open paylater_question row has Yes and No actions; an answered one has none', () => {
  const now = new Date('2026-09-13T12:00:00');
  const payloadJson = JSON.stringify({ merchantKey: 'iban:NL12DEUT0265186420', payee: 'Klarna Bank AB', label: 'Klarna', route: null });
  const [open, answered] = inboxRows([
    row({ id: 1, kind: 'paylater_question', payloadJson }),
    row({ id: 2, kind: 'paylater_question', payloadJson, readAt: '2026-09-13T11:00:00.000Z' }),
  ], { now, lang: 'en', demo: false });
  expect([open.title, open.body, open.link]).toEqual(['Is Klarna Bank AB a pay-later provider?', 'If so, its payments go under Outstanding.', null]);
  expect(open.actions).toEqual([{ key: 'paylater-yes', label: 'Yes', yes: true }, { key: 'paylater-no', label: 'No', yes: false }]);
  expect(answered.actions).toEqual([]);
  const [nl] = inboxRows([row({ id: 1, kind: 'paylater_question', payloadJson })], { now, lang: 'nl', demo: false });
  expect(nl.actions.map((a) => a.label)).toEqual(['Ja', 'Nee']);
  const [ar] = inboxRows([row({ id: 1, kind: 'paylater_question', payloadJson })], { now, lang: 'ar', demo: false });
  expect(ar.actions.map((a) => a.label)).toEqual(['نعم', 'لا']);
  // Other kinds carry no actions.
  expect(inboxRows([row({ id: 3, kind: 'leak_summary', payloadJson: JSON.stringify({ label: 'Coffee', totalCents: 100, count: 1, medianCents: 100 }) })], { now, lang: 'en', demo: false })[0].actions).toEqual([]);
});

// Jev everywhere: the classifier's Inbox questions answer in the row the same way (Yes / No while open).
test('an open payment_method_question row has Paid now (no debt) and Pay later (the debt) actions', () => {
  const now = new Date('2026-09-13T12:00:00');
  const payloadJson = JSON.stringify({ purchaseId: 4, shop: 'Zalando', cents: 8995, debt: 'klarna', direct: 'card', plan: null, route: null });
  const [en] = inboxRows([row({ id: 1, kind: 'payment_method_question', payloadJson })], { now, lang: 'en', demo: false });
  expect(en.actions).toEqual([{ key: 'paid-now', label: 'Paid now', yes: false }, { key: 'pay-later', label: 'Pay later', yes: true }]);
  const [nl] = inboxRows([row({ id: 1, kind: 'payment_method_question', payloadJson })], { now, lang: 'nl', demo: false });
  expect(nl.actions.map((a) => a.label)).toEqual(['Direct betaald', 'Achteraf betalen']);
  const [ar] = inboxRows([row({ id: 1, kind: 'payment_method_question', payloadJson })], { now, lang: 'ar', demo: false });
  expect(ar.actions.map((a) => a.label)).toEqual(['دُفع الآن', 'الدفع لاحقًا']);
});

test.each(['invoice_match_question', 'refund_match_question', 'wish_match_question'])('an open %s row has Yes and No actions; an answered one has none', (kind) => {
  const now = new Date('2026-09-13T12:00:00');
  const payloadJson = JSON.stringify({ commitmentId: 3, label: 'Energie', fromCents: 8500, toCents: 9700, sender: 'Vattenfall', route: null });
  const [open, answered] = inboxRows([row({ id: 1, kind, payloadJson }), row({ id: 2, kind, payloadJson, readAt: '2026-09-13T11:00:00.000Z' })], { now, lang: 'nl', demo: false });
  expect(open.actions).toEqual([{ key: 'yes', label: 'Ja', yes: true }, { key: 'no', label: 'Nee', yes: false }]);
  expect(answered.actions).toEqual([]);
});
