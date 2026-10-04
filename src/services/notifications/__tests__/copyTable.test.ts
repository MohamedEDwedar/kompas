import { alertCopy } from '@/services/alerts/copy';
import type { Planned } from '../plan';
import { channelSpecs, scheduleAll } from '../Scheduler';
import { createMemoryNotifications } from '@/test-utils/memoryNotifications';

const base = { severity: 'info', channel: 'kompas-info', route: '/', fireAt: new Date('2026-10-05T07:00:00Z') } as const;
const SAMPLES: Planned[] = [
  { ...base, alertId: 1, kind: 'commitment_due', payload: { label: 'Rent', amountCents: 95000, dueDate: '2026-10-06', balanceAfterCents: 120000 } },
  { ...base, alertId: 2, kind: 'daily_allowance', payload: { perDayEuros: 23, daysLeft: 10, fixedCovered: true } },
  { ...base, alertId: 3, kind: 'commitment_risk', severity: 'critical', channel: 'kompas-critical', payload: { label: 'Rent', dueDate: '2026-10-06', shortCents: 5000 } },
  { ...base, alertId: 4, kind: 'weekly_review', channel: 'kompas-warn', payload: { minutes: 2, todo: 3 } },
];

test.each(['en', 'nl', 'ar'] as const)('every alert kind reaches the adapter with its %s title and body', async (lang) => {
  const mem = createMemoryNotifications();
  await scheduleAll(mem, SAMPLES, lang);
  for (const [i, s] of SAMPLES.entries()) {
    const c = alertCopy(s.kind, s.payload, lang);
    expect(mem.scheduled[i]).toMatchObject({ title: c.title, body: c.body, channel: s.channel });
  }
});

test('channel specs keep the ids and importances the devices already hold', () => {
  expect(channelSpecs('en').map((c) => [c.id, c.importance, !!c.bypassDnd])).toEqual([['kompas-info', 'default', false], ['kompas-warn', 'high', false], ['kompas-critical', 'max', true]]);
});
