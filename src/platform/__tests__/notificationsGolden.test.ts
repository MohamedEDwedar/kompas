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
    SchedulableTriggerInputTypes: { DATE: 'date' },
    setNotificationChannelAsync: async (id: string, o: unknown) => { calls.push(['channel', id, o]); },
    scheduleNotificationAsync: async (o: unknown) => { calls.push(['schedule', o]); return 'id1'; },
  }));
  jest.doMock('expo-secure-store', () => ({ getItemAsync: async () => null, setItemAsync: async () => {}, deleteItemAsync: async () => {} }));
  jest.doMock('react-native', () => ({ Platform: { OS: 'android' } }));
  const { useSession } = require('@/state/session');
  useSession.setState({ lang });
  const { run } = require('@/test-utils/notificationsGoldenRun');
  await run(SAMPLES);
  expect(calls).toMatchSnapshot('old-adapter');
});
