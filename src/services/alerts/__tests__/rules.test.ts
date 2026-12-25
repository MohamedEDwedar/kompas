import { rules, runRules, at } from '../rules';
import { base } from '@/test-utils/alertContext';

test('daily_allowance: 7 mornings at 07:30 with the projected allowance', () => {
  const d = rules.daily_allowance(base({ perDayEuros: 23, safeCents: 41230 }));
  expect(d).toHaveLength(7);
  expect(d[0]).toMatchObject({ dedupeKey: 'daily_allowance:2026-09-14', scheduleAt: '2026-09-14T07:30:00', severity: 'info', route: '/' });
  expect(d[6].dedupeKey).toBe('daily_allowance:2026-09-20');
});
test('daily_allowance: none without a payday or below zero', () => {
  expect(rules.daily_allowance(base({ payday: null }))).toEqual([]);
  expect(rules.daily_allowance(base({ safeCents: -8410 }))).toEqual([]);
});
test('commitment_due: 19:00 two days before, only when due in ≤ 3 days and unpaid', () => {
  const d = rules.commitment_due(base({ commitments: [{ id: 1, label: 'Huur', amountCents: 115000, dueDate: '2026-09-15', paidThisCycle: false, riskShortCents: null }, { id: 2, label: 'Odido', amountCents: 2700, dueDate: '2026-09-20', paidThisCycle: false, riskShortCents: null }] }));
  expect(d).toEqual([expect.objectContaining({ dedupeKey: 'commitment_due:1:2026-09-15', scheduleAt: '2026-09-13T19:00:00', route: '/plan/fixed/1' })]);
});
test('commitment_risk: critical, scheduled now (app open) with the shortfall', () => {
  const d = rules.commitment_risk(base({ commitments: [{ id: 1, label: 'Huur', amountCents: 115000, dueDate: '2026-09-17', paidThisCycle: false, riskShortCents: 21000 }] }));
  expect(d[0]).toMatchObject({ severity: 'critical', payload: { shortCents: 21000, label: 'Huur', dueDate: '2026-09-17' } });
});
// Due the 26th, paid the 22nd, payday the 24th: the new period has no debit for it, but the bill is paid.
test('commitment_risk: not for a cost paid near its day', () => {
  expect(rules.commitment_risk(base({ commitments: [{ id: 1, label: 'Huur', amountCents: 115000, dueDate: '2026-09-17', paidThisCycle: true, riskShortCents: 21000 }] }))).toEqual([]);
});
test('payday_save: 08:00 on payday when it is within 7 days', () => {
  const d = rules.payday_save(base({ goal: { label: 'Buffer', monthlyCents: 25000, accountId: 2, transferredSincePaydayCents: 0 }, cycle: { start: '2026-08-24', end: '2026-09-23', days: 31, elapsed: 21, left: 11, nextPayday: '2026-09-24' } }));
  expect(d).toEqual([]); // 11 days away
  const d2 = rules.payday_save(base({ now: new Date('2026-09-20T12:00:00+02:00'), today: '2026-09-20', goal: { label: 'Buffer', monthlyCents: 25000, accountId: 2, transferredSincePaydayCents: 0 } }));
  expect(d2[0]).toMatchObject({ scheduleAt: '2026-09-24T08:00:00', route: '/plan/savings', payload: { saveCents: 25000 } });
});
test('savings_not_moved: 3 days after payday with nothing transferred', () => {
  const ctx = base({ now: new Date('2026-08-27T12:00:00+02:00'), today: '2026-08-27', goal: { label: 'Buffer', monthlyCents: 25000, accountId: 2, transferredSincePaydayCents: 0 } });
  expect(rules.savings_not_moved(ctx)[0]?.dedupeKey).toBe('savings_not_moved:2026-08-24');
  expect(rules.savings_not_moved(ctx)[0]?.route).toBe('/plan/savings');
  expect(rules.savings_not_moved({ ...ctx, goal: { ...ctx.goal!, transferredSincePaydayCents: 25000 } })).toEqual([]);
});
test('income_missing: day 3 of the cycle without the primary credit', () => {
  const ctx = base({ now: new Date('2026-08-26T12:00:00+02:00'), today: '2026-08-26', primaryIncome: { expectedDay: 24, expectedCents: 245000, receivedThisCycle: false, receivedDate: null } });
  expect(rules.income_missing(ctx)[0]).toMatchObject({ severity: 'critical', dedupeKey: 'income_missing:2026-08-24' });
});
const pace = (spentCents: number, limitCents = 40000) => ({ categoryKey: 'boodschappen', label: 'Groceries', spentCents, limitCents });
test('budget_alert: the highest threshold crossed, once per category and period', () => {
  expect(rules.budget_alert(base({ pace: [pace(31999)] }))).toEqual([]);
  expect(rules.budget_alert(base({ pace: [pace(32000)] }))[0]).toMatchObject({ dedupeKey: 'budget_alert:boodschappen:2026-08-24:40000:80', severity: 'info', scheduleAt: null, route: '/money/category/boodschappen' });
  expect(rules.budget_alert(base({ pace: [pace(32000)] }))[0].payload).toEqual({ label: 'Groceries', spentCents: 32000, limitCents: 40000, percent: 80 });
  expect(rules.budget_alert(base({ pace: [pace(38000)] }))[0]).toMatchObject({ dedupeKey: 'budget_alert:boodschappen:2026-08-24:40000:95', severity: 'info' });
  const over = rules.budget_alert(base({ pace: [pace(40000)] }));
  expect(over).toHaveLength(1);
  expect(over[0]).toMatchObject({ dedupeKey: 'budget_alert:boodschappen:2026-08-24:40000:100', severity: 'warn' });
  expect(rules.budget_alert(base({ pace: [pace(90000)] }))[0].payload.percent).toBe(100); // far over is still one line, at 100
});
test('budget_alert: no limit, a zero limit or no cycle gives nothing; the old pace rules are retired', () => {
  expect(rules.budget_alert(base({ pace: [pace(5000, 0)] }))).toEqual([]);
  expect(rules.budget_alert(base({ pace: [pace(40000)], cycle: null }))).toEqual([]);
  expect(rules.pace_warn(base({ pace: [pace(30000)] }))).toEqual([]);
  expect(rules.over_budget(base({ pace: [pace(50000)] }))).toEqual([]);
});
test('leak_summary: mid-cycle when the top leak exceeds € 75', () => {
  expect(rules.leak_summary(base({ leaks: [{ label: 'Coffee Company', totalCents: 3800, count: 9, medianCents: 420 }] }))).toEqual([]);
  expect(rules.leak_summary(base({ leaks: [{ label: 'Thuisbezorgd', totalCents: 8200, count: 5, medianCents: 1640 }] }))[0].payload.label).toBe('Thuisbezorgd');
});
test('new_recurring is raised by detection (planWrite), not by a rule; commitment_missing', () => {
  expect(rules.new_recurring(base({}))).toEqual([]);
  expect(rules.commitment_missing(base({ missingCommitments: [{ id: 5, label: 'Ziggo', amountCents: 5200, expectedDate: '2026-09-10' }] }))[0]).toMatchObject({ dedupeKey: 'commitment_missing:5:2026-09-10', route: '/plan/fixed/5', payload: { commitmentId: 5, pair: 'missing:5:2026-09-10' } });
});
test('unusual_transaction (> 2× median and > € 50) and large_transaction (> € 250, no commitment)', () => {
  const ctx = base({ newTransactions: [{ id: 1, label: 'Albert Heijn', amountCents: -12000, merchantMedianCents: 4500, commitmentId: null }, { id: 2, label: 'Garage', amountCents: -30000, merchantMedianCents: null, commitmentId: null }, { id: 3, label: 'Huur', amountCents: -115000, merchantMedianCents: 115000, commitmentId: 1 }] });
  expect(rules.unusual_transaction(ctx).map((d) => d.dedupeKey)).toEqual(['unusual_transaction:1']);
  expect(rules.large_transaction(ctx).map((d) => d.dedupeKey)).toEqual(['large_transaction:2']);
});
test('wish_decide at decide_after 18:00', () => {
  expect(rules.wish_decide(base({ wishes: [{ id: 1, label: 'Sneakers', amountCents: 8000, decideAfter: '2026-09-19', fits: true }] }))[0]).toMatchObject({ scheduleAt: '2026-09-19T18:00:00', route: '/plan/wishlist', dedupeKey: 'wish_decide:1:2026-09-19' }); // Phase 6b: keyed by date, so "Nog 7 dagen" reminds again
});
test('contract_expiring: 14 days before the notice deadline and on the deadline', () => {
  const d = rules.contract_expiring(base({ contracts: [{ id: 1, label: 'Energie · Eneco', endDate: '2027-03-01', noticeDays: 30, type: 'energy' }] }));
  expect(d.map((x) => x.scheduleAt)).toEqual(['2027-01-16T09:00:00', '2027-01-30T09:00:00']);
});
test('liability_due, calendar_upcoming, bank_session_expiring', () => {
  expect(rules.liability_due(base({ liabilities: [{ id: 1, label: 'Klarna', nextInstalment: { date: '2026-09-15', amountCents: 3433 }, projectedShort: true }] }))[0]).toMatchObject({ severity: 'critical', scheduleAt: '2026-09-15T07:30:00' });
  expect(rules.calendar_upcoming(base({ calendar: [{ id: 1, label: 'APK', date: '2026-10-07', amountCents: 40000 }] }))[0]).toMatchObject({ dedupeKey: 'calendar_upcoming:c1:2026-10-07', route: '/plan/fixed/1' }); // c: a fixed cost, not a calendar event
  const b = rules.bank_session_expiring(base({ bankSessions: [{ id: 1, provider: 'abnamro', validUntil: '2026-09-16', expired: false }] }));
  expect(b.map((x) => x.dedupeKey)).toEqual(['bank_session_expiring:1:2026-09-16:3']); // 3 days away → the 3-day warning only
});
test('cycle_summary opens What changed on the period that closed', () => {
  expect(rules.cycle_summary(base({ closedCycle: { start: '2026-07-24', end: '2026-08-23', incomeCents: 1, spentCents: 1, savedCents: 1 } }))[0].route).toBe('/money/changed?period=2026-07-24');
});

test('receipt_source_failing, cycle_summary, stale_data', () => {
  expect(Object.keys(rules)).not.toContain('receipt_needs_review'); // auto-record: a receipt is never raised for review
  expect(rules.receipt_source_failing(base({ failingSources: [{ source: 'lidl', consecutiveFailures: 3 }] }))[0].severity).toBe('warn');
  expect(rules.cycle_summary(base({ closedCycle: { start: '2026-07-24', end: '2026-08-23', incomeCents: 245000, spentCents: 230000, savedCents: 15000 } }))[0].dedupeKey).toBe('cycle_summary:2026-07-24');
  expect(rules.stale_data(base({ lastBankSyncAt: '2026-09-09T14:00:00.000Z' }))[0]).toMatchObject({ scheduleAt: '2026-09-14T09:00:00', dedupeKey: 'stale_data:2026-09-09' });
  expect(rules.stale_data(base({ lastBankSyncAt: '2026-09-12T14:00:00.000Z' }))).toEqual([]);
});
test('runRules concatenates in kind order and never throws on an empty context', () => {
  expect(runRules(base({}))).toEqual(expect.any(Array));
});

test('an expired bank connection is the critical 0-step even before its date', () => {
  expect(rules.bank_session_expiring(base({ bankSessions: [{ id: 2, provider: 'bunq', validUntil: '2026-12-01', expired: true }] }))[0]).toMatchObject({ dedupeKey: 'bank_session_expiring:2:2026-12-01:0', severity: 'critical' });
});
test("every kind of §12.2 (and §25.7's mail kinds, the mail triage's task kinds, Task 8b's pay-later question) has a rule", () => {
  expect(Object.keys(rules).sort()).toEqual(['agenda_alert', 'appointment_soon', 'bank_session_expiring', 'budget_alert', 'calendar_upcoming', 'commitment_amount_changed', 'commitment_due', 'commitment_missing', 'commitment_price_rise', 'commitment_risk', 'contract_expiring', 'cycle_summary', 'daily_allowance', 'decide_after', 'income_missing', 'invoice_match_question', 'large_transaction', 'leak_summary', 'liability_due', 'mail_account_expired', 'new_recurring', 'over_budget', 'pace_warn', 'payday_save', 'paylater_question', 'payment_method_question', 'purchase_pending_stale', 'receipt_source_failing', 'refund_match_question', 'refund_received', 'savings_not_moved', 'settle_question', 'settle_recorded', 'share_again_question', 'share_end_question', 'share_ended', 'share_twice_question', 'stale_data', 'task_urgent', 'unusual_transaction', 'valid_until', 'weekly_review', 'wish_decide', 'wish_match_question']);
});
