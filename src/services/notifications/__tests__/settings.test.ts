import { makeTestDb } from '@/data/__tests__/testDb';
import { setSetting } from '@/data/repos/settings';
import { DEFAULT_NOTIFICATION_SETTINGS, getNotificationSettings, groupOf, muteFor24h, setNotificationSettings } from '../settings';

test('every schedulable kind has a group; inbox-only kinds have none', () => {
  expect(['daily_allowance', 'stale_data'].map((k) => groupOf(k as never))).toEqual(['daily', 'daily']);
  expect(['commitment_due', 'commitment_risk', 'commitment_missing', 'liability_due'].map((k) => groupOf(k as never))).toEqual(['fixed', 'fixed', 'fixed', 'fixed']);
  expect(['payday_save', 'savings_not_moved', 'income_missing'].map((k) => groupOf(k as never))).toEqual(['payday', 'payday', 'payday']);
  expect(['wish_decide', 'weekly_review'].map((k) => groupOf(k as never))).toEqual(['wishes', 'wishes']);
  expect(groupOf('contract_expiring')).toBe('contracts');
  expect(groupOf('bank_session_expiring')).toBe('bank');
  expect(groupOf('leak_summary')).toBeNull();
});

test('defaults: every group on except contracts, quiet 22:00–07:00, not muted; stored keys override per key', async () => {
  const { db } = makeTestDb();
  expect(await getNotificationSettings(db)).toEqual(DEFAULT_NOTIFICATION_SETTINGS);
  expect(DEFAULT_NOTIFICATION_SETTINGS).toEqual({ groups: { daily: true, fixed: true, payday: true, wishes: true, contracts: false, bank: true }, quiet: { from: '22:00', to: '07:00' }, mutedUntil: null });
  await setSetting(db, 'notifications.kinds', { daily: false });
  await setNotificationSettings(db, { quiet: { from: '23:00', to: '06:30' } });
  const s = await getNotificationSettings(db);
  expect(s.groups).toEqual({ ...DEFAULT_NOTIFICATION_SETTINGS.groups, daily: false });
  expect(s.quiet).toEqual({ from: '23:00', to: '06:30' });
});

test('muteFor24h stores now + 24 h', async () => {
  const { db } = makeTestDb();
  const now = new Date('2026-09-13T12:02:00.000Z');
  expect(await muteFor24h(db, now)).toBe('2026-09-14T12:02:00.000Z');
  expect((await getNotificationSettings(db)).mutedUntil).toBe('2026-09-14T12:02:00.000Z');
});
