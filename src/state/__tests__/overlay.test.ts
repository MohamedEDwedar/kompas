import { useOverlay } from '../overlay';

test('opening a sheet replaces the previous one; toast auto-hides after 2500 ms', () => {
  jest.useFakeTimers();
  useOverlay.getState().openSheet('check'); useOverlay.getState().openSheet('wish');
  expect(useOverlay.getState().sheet?.id).toBe('wish');
  useOverlay.getState().toast('x'); expect(useOverlay.getState().toast?.text).toBe('x');
  jest.advanceTimersByTime(2500); expect(useOverlay.getState().toast).toBeNull();
});
