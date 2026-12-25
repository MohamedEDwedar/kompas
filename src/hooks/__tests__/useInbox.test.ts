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
  const alert = { id: 1, kind: 'leak_summary', dedupeKey: 'leak_summary:2026-08-24', payloadJson: JSON.stringify({ label: 'Coffee Company', totalCents: 8100, count: 9, medianCents: 900, route: '/money/leaks' }), createdAt: '2026-09-12T08:00:00.000Z', readAt: null, scheduledFor: null, tone: 'default' as const };
  expect(realAlertCopy(alert, 'nl')).toEqual({ title: 'Coffee Company: € 81 deze periode', body: '9 keer, mediaan € 9. Grootste lek.', link: '/money/leaks' });
  expect(realAlertCopy(alert, 'en')).toEqual({ title: 'Coffee Company: €81 this period', body: '9 times, median €9. Biggest leak.', link: '/money/leaks' });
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
    row({ id: 1, kind: 'new_recurring', payloadJson: JSON.stringify({ label: 'Disney+', amountCents: 899, seen: 3, lastDate: '2026-09-11', route: '/plan/fixed/9' }) }),
    row({ id: 2, kind: 'daily_allowance', payloadJson: JSON.stringify({ perDayEuros: 23, daysLeft: 10, fixedCovered: true, route: '/' }), scheduledFor: '2026-09-14T07:30:00' }),
    row({ id: 3, kind: 'daily_allowance', payloadJson: JSON.stringify({ perDayEuros: 23, daysLeft: 11, fixedCovered: true, route: '/' }), scheduledFor: '2026-09-13T07:30:00' }),
  ], { now, lang: 'en', demo: false });
  expect(rows.map((r) => [r.id, r.title, r.link])).toEqual([
    [1, 'Added to your plan: Disney+ €8.99 per month', '/plan/fixed/9'],
    [3, '€23 today', '/'],
  ]);
  expect(rows[0].body).toBe('Seen 3×, last 11 Sep.');
});

// Clarity C1 decision 7.2: the pay-later and payment-method questions are gone. A row stored before still renders (read-only), with no buttons.
test.each(['paylater_question', 'payment_method_question'])('an open %s row stored before C1 renders with no actions', (kind) => {
  const now = new Date('2026-09-13T12:00:00');
  const payloadJson = JSON.stringify({ merchantKey: 'iban:NL12DEUT0265186420', payee: 'Klarna Bank AB', label: 'Klarna', purchaseId: 4, shop: 'Zalando', cents: 8995, debt: 'klarna', direct: 'card', plan: null, route: null });
  const [open] = inboxRows([row({ id: 1, kind, payloadJson })], { now, lang: 'en', demo: false });
  expect(open.title).not.toBe('');
  expect(open.actions).toEqual([]);
  // Other kinds carry no actions.
  expect(inboxRows([row({ id: 3, kind: 'leak_summary', payloadJson: JSON.stringify({ label: 'Coffee', totalCents: 100, count: 1, medianCents: 100 }) })], { now, lang: 'en', demo: false })[0].actions).toEqual([]);
});

test.each(['invoice_match_question', 'refund_match_question', 'wish_match_question', 'share_twice_question'])('an open %s row has Yes and No actions; an answered one has none', (kind) => {
  const now = new Date('2026-09-13T12:00:00');
  const payloadJson = JSON.stringify({ commitmentId: 3, label: 'Energie', fromCents: 8500, toCents: 9700, sender: 'Vattenfall', route: null });
  const [open, answered] = inboxRows([row({ id: 1, kind, payloadJson }), row({ id: 2, kind, payloadJson, readAt: '2026-09-13T11:00:00.000Z' })], { now, lang: 'nl', demo: false });
  expect(open.actions).toEqual([{ key: 'yes', label: 'Ja', yes: true }, { key: 'no', label: 'Nee', yes: false }]);
  expect(answered.actions).toEqual([]);
});

test('a shared cost: Yes and No when it was paid after all, Stop sharing and Keep when nobody saw its end, and nothing to answer when it ended', () => {
  const now = new Date('2026-10-15T12:00:00');
  const payloadJson = JSON.stringify({ commitmentId: 1, label: 'Netflix', cadence: 'monthly', day: '2026-10-12', endDate: '2026-08-31', route: '/plan/fixed/1' });
  const [again, end, ended] = inboxRows((['share_again_question', 'share_end_question', 'share_ended'] as const).map((kind, i) => row({ id: i + 1, kind, payloadJson })), { now, lang: 'en', demo: false });
  expect(again.actions).toEqual([{ key: 'yes', label: 'Yes', yes: true }, { key: 'no', label: 'No', yes: false }]);
  expect(end.actions).toEqual([{ key: 'stop-sharing', label: 'Stop sharing', yes: true }, { key: 'keep', label: 'Keep', yes: false }]);
  expect(ended.actions).toEqual([]);
});

test('money that may settle up: Yes, and whose it is not; another amount Yes and No; from either of two the row opens the page; what was recorded can be taken back, also once read', () => {
  const now = new Date('2026-10-15T12:00:00');
  const rows = (...of: [string, object, boolean?][]) => inboxRows(of.map(([kind, p, read], i) => row({ id: i + 1, kind, payloadJson: JSON.stringify({ name: 'Sara', cents: 8640, day: '2026-10-12', route: '/plan/shared', ...p }), readAt: read ? '2026-10-15T11:00:00.000Z' : null })), { now, lang: 'en', demo: false });
  const [exact, other, either, answered, recorded, seen] = rows(['settle_question', {}], ['settle_question', { owed: 5000 }], ['settle_question', { or: 'Cas' }], ['settle_question', {}, true], ['settle_recorded', {}], ['settle_recorded', {}, true]);
  const takeBack = { key: 'not-from', label: 'Not from ⁨Sara⁩', yes: false };
  expect(exact.actions).toEqual([{ key: 'yes', label: 'Yes', yes: true }, takeBack]);
  expect(other.actions).toEqual([{ key: 'yes', label: 'Yes', yes: true }, { key: 'no', label: 'No', yes: false }]);
  expect([either.actions, either.link]).toEqual([[], '/plan/shared']);
  expect(answered.actions).toEqual([]);
  expect([recorded.actions, seen.actions]).toEqual([[takeBack], [takeBack]]);
});

test('an open missing-payment row has Yes, end it and No, wait; one stored without commitmentId has none', () => {
  const now = new Date('2026-10-15T12:00:00');
  const stored = { label: 'Netflix', amountCents: 1399, expectedDate: '2026-10-10', route: null };
  const payloadJson = JSON.stringify({ ...stored, commitmentId: 1, pair: 'missing:1:2026-10-10' });
  const [open, answered, old] = inboxRows([row({ id: 1, kind: 'commitment_missing', payloadJson }), row({ id: 2, kind: 'commitment_missing', payloadJson, readAt: '2026-10-15T11:00:00.000Z' }), row({ id: 3, kind: 'commitment_missing', payloadJson: JSON.stringify(stored) })], { now, lang: 'en', demo: false });
  expect(open.actions).toEqual([{ key: 'end-it', label: 'Yes, end it', yes: true }, { key: 'wait', label: 'No, wait', yes: false }]);
  expect(answered.actions).toEqual([]);
  expect(old.actions).toEqual([]);
});

test('a price rise offers Update amount until it is read', () => {
  const now = new Date('2026-10-15T12:00:00');
  const payloadJson = JSON.stringify({ commitmentId: 1, label: 'Netflix', fromCents: 1399, toCents: 1599, route: '/plan/fixed/1' });
  const [open, read] = inboxRows([row({ id: 1, kind: 'commitment_price_rise', payloadJson }), row({ id: 2, kind: 'commitment_price_rise', payloadJson, readAt: '2026-10-15T11:00:00.000Z' })], { now, lang: 'en', demo: false });
  expect(open.actions).toEqual([{ key: 'update-amount', label: 'Update amount', yes: true }]);
  expect(read.actions).toEqual([]);
});
