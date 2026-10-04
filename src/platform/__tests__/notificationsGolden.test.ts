const SAMPLES = [
  { alertId: 4, kind: 'commitment_due', severity: 'info', channel: 'kompas-info', route: '/plan', payload: { label: 'Rent', amountCents: 95000, dueDate: '2026-10-06', balanceAfterCents: 120000 } },
  { alertId: 5, kind: 'daily_allowance', severity: 'info', channel: 'kompas-info', route: '/', payload: { perDayEuros: 23, daysLeft: 10, fixedCovered: true } },
  { alertId: 6, kind: 'commitment_risk', severity: 'critical', channel: 'kompas-critical', route: '/plan', payload: { label: 'Rent', dueDate: '2026-10-06', shortCents: 5000 } },
] as const;

test.each(['en', 'nl', 'ar'] as const)('channels and scheduled messages exactly as the OS receives them today (%s)', async (lang) => {
  const calls: unknown[] = [];
  jest.resetModules();
  jest.doMock('expo-notifications', () => ({
    setNotificationHandler: () => {},
    AndroidImportance: { DEFAULT: 3, HIGH: 4, MAX: 5 },
    AndroidNotificationVisibility: { PRIVATE: 2 },
    SchedulableTriggerInputTypes: { DATE: 'date' },
    deleteNotificationChannelAsync: async (id: string) => { calls.push(['delete', id]); },
    setNotificationChannelAsync: async (id: string, o: unknown) => { calls.push(['channel', id, o]); },
    scheduleNotificationAsync: async (o: unknown) => { calls.push(['schedule', o]); return 'id1'; },
  }));
  jest.doMock('expo-secure-store', () => ({ getItemAsync: async () => null, setItemAsync: async () => {}, deleteItemAsync: async () => {} }));
  jest.doMock('react-native', () => ({ Platform: { OS: 'android' } }));
  const { useSession } = require('@/state/session');
  useSession.setState({ lang });
  const { run } = require('@/test-utils/notificationsGoldenRun');
  await run(SAMPLES);
  // S17: every channel hides the alert bodies (amounts, due items) on a locked screen.
  expect(calls.filter((c) => (c as unknown[])[0] === 'channel').every((c) => ((c as unknown[])[2] as { lockscreenVisibility: number }).lockscreenVisibility === 2)).toBe(true);
  // The channels live under new ids and the old ones are deleted; every schedule call points at a new id.
  const at = (k: string) => calls.filter((c) => (c as unknown[])[0] === k) as unknown[][];
  expect(at('delete').map((c) => c[1]).sort()).toEqual(['kompas-critical', 'kompas-info', 'kompas-warn']);
  expect(at('channel').map((c) => c[1]).sort()).toEqual(['kompas-critical-v2', 'kompas-info-v2', 'kompas-warn-v2']);
  expect(at('schedule').every((c) => /-v2$/.test(((c[1] as { trigger: { channelId: string } }).trigger.channelId)))).toBe(true);
  expect(calls).toMatchSnapshot('old-adapter');
});
