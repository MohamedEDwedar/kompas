import { callsToday, shouldCall, recordCall } from '../throttle';

const now = new Date('2026-09-13T12:00:00+02:00');
test('3 h gap unless forced', () => {
  expect(shouldCall({ lastSuccess: '2026-09-13T10:30:00+02:00', force: false, now, log: {} })).toEqual({ ok: false, reason: 'throttled' });
  expect(shouldCall({ lastSuccess: '2026-09-13T10:30:00+02:00', force: true, now, log: {} })).toEqual({ ok: true });
  expect(shouldCall({ lastSuccess: '2026-09-13T08:30:00+02:00', force: false, now, log: {} })).toEqual({ ok: true });
  expect(shouldCall({ lastSuccess: null, force: false, now, log: {} })).toEqual({ ok: true });
});
test('hard cap of 4 per day even when forced; a new day starts at zero', () => {
  expect(shouldCall({ lastSuccess: null, force: true, now, log: { '2026-09-13': 4 } })).toEqual({ ok: false, reason: 'cap' });
  expect(callsToday({ '2026-09-12': 4, '2026-09-13': 1 }, now)).toBe(1);
  expect(shouldCall({ lastSuccess: null, force: false, now, log: { '2026-09-12': 4 } })).toEqual({ ok: true });
});
test('recordCall counts today and keeps only the last week', () => {
  expect(recordCall({ '2026-09-01': 3, '2026-09-12': 2, '2026-09-13': 1 }, now)).toEqual({ '2026-09-12': 2, '2026-09-13': 2 });
});
