import { planNotifications, inQuietHours, shiftOutOfQuiet, CAP } from '../plan';
import { DEFAULT_NOTIFICATION_SETTINGS as S } from '../settings';
const now = new Date('2026-09-13T12:00:00+02:00');
const c = (id: number, kind: any, scheduleAt: string, severity: any = 'info'): any => ({ id, kind, severity, scheduleAt, route: '/', payload: {} });

test('quiet hours 22:00–07:00 wrap midnight', () => {
  expect(inQuietHours(new Date('2026-09-13T23:30:00'), S.quiet)).toBe(true);
  expect(inQuietHours(new Date('2026-09-14T06:59:00'), S.quiet)).toBe(true);
  expect(inQuietHours(new Date('2026-09-14T07:30:00'), S.quiet)).toBe(false);
  expect(shiftOutOfQuiet(new Date('2026-09-13T23:30:00'), S.quiet).toISOString()).toBe(new Date('2026-09-14T07:00:00').toISOString());
});
test('tomorrow 07:30 allowance is planned on the info channel', () => {
  const p = planNotifications([c(1, 'daily_allowance', '2026-09-14T07:30:00')], { now, settings: S });
  expect(p).toHaveLength(1); expect(p[0].channel).toBe('kompas-info'); expect(p[0].fireAt.getHours()).toBe(7);
});
test('past, disabled-group and muted candidates are dropped; critical survives mute and quiet hours', () => {
  const settings = { ...S, groups: { ...S.groups, contracts: false }, mutedUntil: '2026-09-14T12:00:00.000Z' };
  const p = planNotifications([
    c(1, 'daily_allowance', '2026-09-13T07:30:00'),                 // past
    c(2, 'contract_expiring', '2026-10-01T09:00:00', 'warn'),       // group off
    c(3, 'daily_allowance', '2026-09-14T07:30:00'),                 // muted
    c(4, 'commitment_risk', '2026-09-13T23:00:00', 'critical'),     // critical, quiet hours, muted → kept as is
  ], { now, settings });
  expect(p.map((x) => x.alertId)).toEqual([4]); expect(p[0].fireAt.getHours()).toBe(23); expect(p[0].channel).toBe('kompas-critical');
});
test('non-critical inside quiet hours moves to 07:00', () => {
  const p = planNotifications([c(1, 'wish_decide', '2026-09-13T22:30:00')], { now, settings: S });
  expect(p[0].fireAt.getHours()).toBe(7); expect(p[0].fireAt.getDate()).toBe(14);
});
test('an agenda alert is a time the owner chose: quiet hours do not move it', () => {
  const p = planNotifications([c(1, 'agenda_alert', '2026-09-13T22:00:00')], { now, settings: S });
  expect(p[0].fireAt.getHours()).toBe(22); expect(p[0].fireAt.getDate()).toBe(13);
});
test('rolling kinds beyond 7 days are dropped, dated kinds are kept', () => {
  const p = planNotifications([c(1, 'daily_allowance', '2026-09-25T07:30:00'), c(2, 'contract_expiring', '2027-01-16T09:00:00', 'warn')], { now, settings: { ...S, groups: { ...S.groups, contracts: true } } });
  expect(p.map((x) => x.alertId)).toEqual([2]);
});
test('a synthetic week of 90 candidates is capped at 56, critical first', () => {
  const cands = [...Array(80)].map((_, i) => c(i + 1, 'commitment_due', `2026-09-${14 + (i % 6)}T19:00:00`)).concat([...Array(10)].map((_, i) => c(100 + i, 'commitment_risk', '2026-09-14T07:30:00', 'critical')));
  const p = planNotifications(cands, { now, settings: S });
  expect(p).toHaveLength(CAP); expect(p.slice(0, 10).every((x) => x.severity === 'critical')).toBe(true);
});

// Phase 6b Task 9: the behavioural loop's reminders reach the schedule once each (6a's rules, 6b's inputs).
test('wish_decide 18:00, weekly_review Sunday 18:00 and payday_save 08:00 are each planned once', () => {
  const p = planNotifications([
    c(1, 'wish_decide', '2026-09-13T18:00:00'),
    c(2, 'weekly_review', '2026-09-13T18:00:00'),
    c(3, 'payday_save', '2026-09-18T08:00:00'),
    c(1, 'wish_decide', '2026-09-13T18:00:00'),
  ], { now, settings: S });
  expect(p.map((x) => [x.kind, x.fireAt.getHours()]).sort()).toEqual([['payday_save', 8], ['weekly_review', 18], ['wish_decide', 18]]);
});
