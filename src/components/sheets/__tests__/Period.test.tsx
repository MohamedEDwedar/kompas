import type { ReactNode } from 'react';
import { act, fireEvent, render } from '@testing-library/react-native';
import { Period } from '../Period';
import { Sheet } from '../../Sheet';
import { useOverlay } from '@/state/overlay';
import { usePeriod } from '@/state/period';
import { useSession } from '@/state/session';
import { useResolvedPeriod } from '@/hooks/useResolvedPeriod';
import { withSafeArea } from '@/test-utils/safeArea';

jest.mock('@/hooks/useResolvedPeriod', () => ({ useResolvedPeriod: jest.fn() }));
const mockNow = new Date('2026-09-13T12:00:00+02:00');
jest.mock('@/lib/clock', () => ({ ...jest.requireActual('@/lib/clock'), useClock: () => mockNow, getClock: () => () => mockNow }));
const mockPeriod = useResolvedPeriod as unknown as jest.Mock;

const periods = ['24 Aug – 23 Sep', '24 Jul – 23 Aug', '24 Jun – 23 Jul', '24 May – 23 Jun'].map((label, i) => ({ sel: { kind: 'cycle' as const, offset: -i || 0 }, label }));

async function show(list = periods) {
  mockPeriod.mockImplementation(() => ({ periods: list, sel: usePeriod.getState().sel, set: usePeriod.getState().set }));
  useOverlay.setState({ sheet: { id: 'period' } });
  const wrap = (c: ReactNode) => withSafeArea(<Sheet onClose={() => {}} instant>{c}</Sheet>);
  return render(wrap(<Period />));
}
const press = (el: Parameters<typeof fireEvent.press>[0]) => act(async () => { fireEvent.press(el); });
const blur = (el: Parameters<typeof fireEvent>[0]) => act(async () => { fireEvent(el, 'blur'); });
const type = (el: Parameters<typeof fireEvent.changeText>[0], v: string) => act(async () => { fireEvent.changeText(el, v); });

beforeEach(() => { useSession.setState({ lang: 'en', demo: false }); usePeriod.getState().reset(); useOverlay.setState({ sheet: null }); });

test('this and last period with their days, the earlier ones as chips; one choice closes the sheet', async () => {
  const r = await show();
  for (const text of ['Choose a period', 'This period', '24 Aug – 23 Sep', 'Last period', '24 Jul – 23 Aug', 'Earlier periods', '24 Jun – 23 Jul', '24 May – 23 Jun', 'Custom range', 'From']) expect(r.getByText(text)).toBeTruthy();
  await press(r.getByText('24 May – 23 Jun'));
  expect(usePeriod.getState().sel).toEqual({ kind: 'cycle', offset: -3 });
  expect(useOverlay.getState().sheet).toBeNull();
});

test('with only this period there is no "Last period" and no "Earlier periods"', async () => {
  const r = await show(periods.slice(0, 1));
  expect(r.queryByText('Last period')).toBeNull();
  expect(r.queryByText('Earlier periods')).toBeNull();
});

test('Apply is off until both are dates; it takes the two days in order', async () => {
  const r = await show();
  await press(r.getByText('Apply'));
  expect(usePeriod.getState().sel).toEqual({ kind: 'cycle', offset: 0 });
  await type(r.getByLabelText('From'), '10-9-2026');
  await press(r.getByText('Apply'));
  expect(useOverlay.getState().sheet).not.toBeNull();
  await type(r.getByLabelText('To'), '٢-٩-٢٠٢٦');
  await press(r.getByText('Apply'));
  expect(usePeriod.getState().sel).toEqual({ kind: 'range', from: '2026-09-02', to: '2026-09-10' });
  expect(useOverlay.getState().sheet).toBeNull();
});

test('the end of a custom range is never after today', async () => {
  const r = await show();
  await type(r.getByLabelText('From'), '1-9-2026');
  await type(r.getByLabelText('To'), '1-12-2026');
  await press(r.getByText('Apply'));
  expect(usePeriod.getState().sel).toEqual({ kind: 'range', from: '2026-09-01', to: '2026-09-13' });
});

test('the fields hold the chosen range; in demo, the frame\'s two days', async () => {
  usePeriod.getState().set({ kind: 'range', from: '2026-08-01', to: '2026-08-31' });
  const r = await show();
  expect(r.getByLabelText('From').props.value).toBe('1-8-2026');
  expect(r.getByLabelText('To').props.value).toBe('31-8-2026');
  usePeriod.getState().reset();
  useSession.setState({ demo: true });
  const d = await show();
  expect(d.getByLabelText('From').props.value).toBe('1-9-2026');
  expect(d.getByLabelText('To').props.value).toBe('12-9-2026');
});

test('a field that is not a date says what to type; an empty one says nothing', async () => {
  const r = await show();
  const hint = 'Enter a date like 1-3-2027.';
  expect(r.getByLabelText('From').props.placeholder).toBe('Pick a date');
  expect(r.getByLabelText('To').props.placeholder).toBe('Pick a date');
  expect(r.queryByText(hint)).toBeNull();
  // Not while it is typed ("1" is no date yet), only once the field is left.
  for (const text of ['3', '31-2', '31-2-2026']) {
    await type(r.getByLabelText('From'), text);
    expect(r.queryByText(hint)).toBeNull();
  }
  await blur(r.getByLabelText('From'));
  expect(r.getByText(hint)).toBeTruthy();
  await type(r.getByLabelText('From'), '1-9-2026');
  await blur(r.getByLabelText('From'));
  expect(r.queryByText(hint)).toBeNull();
  await blur(r.getByLabelText('To')); // left empty
  expect(r.queryByText(hint)).toBeNull();
  await type(r.getByLabelText('To'), 'soon');
  await blur(r.getByLabelText('To'));
  expect(r.getByText(hint)).toBeTruthy();
});
