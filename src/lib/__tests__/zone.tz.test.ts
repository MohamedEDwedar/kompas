// Run by tools/run-tests.mjs in its own pass with TZ=Pacific/Honolulu (UTC-10, ten hours behind Amsterdam), and kept out of the main run
// (package.json testPathIgnorePatterns): the device zone is fixed at process start, so a zone-sensitive guard needs its own process.
// Each case is a moment where the device's calendar day differs from Amsterdam's.
import { nextOccurrence } from '@/data/repos/calendar';
import { periodOptions } from '@/components/sheets/TxFilter';
import { cycleFor } from '@/engine/cycle';
import { switchWindow } from '@/engine/fixedContract';
import { receiptPath } from '@/integrations/images/naming';
import { dayKey } from '@/services/sync/throttle';
import { nextFirstOfMonth } from '../dateMath';

test('the device really is ten hours behind Amsterdam (the pass is set up)', () => {
  expect(new Date('2026-11-01T06:00:00Z').getMonth()).toBe(9); // 31 Oct on the device
});

const NOV1 = new Date('2026-11-01T06:00:00Z'); // 20:00 on 31 Oct on the device, 1 Nov in Amsterdam

test('month: the Period month chips start at the Amsterdam month', () => {
  expect(periodOptions(25, NOV1, 'en', { months: 2 }).filter((o) => o.key.startsWith('month:')).map((o) => o.key)).toEqual(['month:2026-11', 'month:2026-10']);
});

test('month: calendar events and the provision due date', () => {
  expect(nextOccurrence(11, NOV1)).toBe('2026-11-01');
  expect(nextFirstOfMonth(10, NOV1)).toBe('2027-10-01');
  expect(nextFirstOfMonth(11, new Date('2026-10-31T12:00:00Z'))).toBe('2026-11-01');
});

test('year: 31 Dec 13:30 local is already 2027 in Amsterdam (health-insurance window, receipt folder)', () => {
  const t = new Date('2026-12-31T23:30:00Z');
  expect(switchWindow('health_insurance', t)?.to).toBe('2027-12-31');
  expect(receiptPath(t, 'u')).toBe('receipts/2027/u.jpg');
});

test('00:30 Amsterdam on payday starts the new cycle and the bank cap day', () => {
  expect(cycleFor(25, new Date('2026-09-24T22:30:00Z')).start).toBe('2026-09-25'); // 00:30 on the 25th, a day behind on the device
  expect(cycleFor(25, new Date('2026-09-24T21:30:00Z')).start).toBe('2026-08-25');
  expect(dayKey(new Date('2026-10-04T22:30:00Z'))).toBe('2026-10-05');
});
