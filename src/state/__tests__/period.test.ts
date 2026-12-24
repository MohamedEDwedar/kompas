import { THIS_PERIOD } from '@/engine/period';
import { usePeriod } from '../period';

// The clock is pinned: "today" is what a picked range is capped at.
beforeAll(() => { jest.useFakeTimers(); jest.setSystemTime(new Date('2026-09-13T12:00:00+02:00')); });
afterAll(() => { jest.useRealTimers(); });
beforeEach(() => usePeriod.getState().reset());

test('one choice for every Money section, this period and All by default', () => {
  expect(usePeriod.getState()).toMatchObject({ sel: THIS_PERIOD, scope: 'all' });
  usePeriod.getState().set({ kind: 'cycle', offset: -2 });
  usePeriod.getState().setScope('shared');
  expect(usePeriod.getState()).toMatchObject({ sel: { kind: 'cycle', offset: -2 }, scope: 'shared' });
  usePeriod.getState().reset();
  expect(usePeriod.getState()).toMatchObject({ sel: THIS_PERIOD, scope: 'all' });
});

test('a custom range is stored in order, and its start is never after today', () => {
  const stored = (from: string, to: string) => {
    usePeriod.getState().set({ kind: 'range', from, to });
    return usePeriod.getState().sel;
  };
  expect(stored('2026-09-01', '2026-08-01')).toEqual({ kind: 'range', from: '2026-08-01', to: '2026-09-01' });
  expect(stored('2026-09-20', '2026-09-30')).toEqual({ kind: 'range', from: '2026-09-13', to: '2026-09-30' });
  expect(stored('2026-09-30', '2026-09-20')).toEqual({ kind: 'range', from: '2026-09-13', to: '2026-09-30' });
  expect(stored('2026-09-01', '2026-09-30')).toEqual({ kind: 'range', from: '2026-09-01', to: '2026-09-30' });
});
