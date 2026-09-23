import { act, renderHook } from '@testing-library/react-native';
import { useActionToast } from '../useActionToast';
import { useSession } from '@/state/session';
import { useOverlay } from '@/state/overlay';

// Closeout C: an action that stores nothing yet never claims a result outside demo.
beforeEach(() => { jest.useFakeTimers(); useOverlay.setState({ toast: null }); });
afterEach(() => { jest.useRealTimers(); act(() => useSession.setState({ demo: false, lang: 'en' })); });

test('demo shows the prototype toast; outside demo "Not available yet" in the session language', async () => {
  useSession.setState({ demo: true, lang: 'en' });
  const demo = (await renderHook(() => useActionToast())).result.current;
  await act(() => demo('Saved'));
  expect(useOverlay.getState().toast?.text).toBe('Saved');

  await act(() => useSession.setState({ demo: false, lang: 'ar' }));
  const real = (await renderHook(() => useActionToast())).result.current;
  await act(() => real('Saved'));
  expect(useOverlay.getState().toast).toEqual({ text: 'غير متاح بعد' });
});
