import { useOverlay } from '../overlay';

test('opening a sheet replaces the previous one; toast auto-hides after 2500 ms', () => {
  jest.useFakeTimers();
  useOverlay.getState().openSheet('check'); useOverlay.getState().openSheet('wish');
  expect(useOverlay.getState().sheet?.id).toBe('wish');
  useOverlay.getState().showToast('x'); expect(useOverlay.getState().toast?.text).toBe('x');
  jest.advanceTimersByTime(2500); expect(useOverlay.getState().toast).toBeNull();
});

test('a second showToast before the first hides replaces the text and restarts the timer', () => {
  jest.useFakeTimers();
  useOverlay.getState().showToast('x');
  jest.advanceTimersByTime(2000);
  useOverlay.getState().showToast('y');
  jest.advanceTimersByTime(2000);
  expect(useOverlay.getState().toast?.text).toBe('y');
  jest.advanceTimersByTime(500);
  expect(useOverlay.getState().toast).toBeNull();
});
