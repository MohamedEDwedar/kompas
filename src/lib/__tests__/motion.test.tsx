import { AccessibilityInfo } from 'react-native';
import { renderHook, waitFor } from '@testing-library/react-native';
import { useDur } from '../motion';

afterEach(() => jest.restoreAllMocks());

test('useDur returns the prototype --dur-* token in ms', async () => {
  jest.spyOn(AccessibilityInfo, 'isReduceMotionEnabled').mockResolvedValue(false);
  const { result } = await renderHook(() => [useDur('row'), useDur('sheet'), useDur('hero')]);
  expect(result.current).toEqual([180, 220, 300]);
});

test('useDur is 0 while the OS asks for reduced motion (prefers-reduced-motion block)', async () => {
  jest.spyOn(AccessibilityInfo, 'isReduceMotionEnabled').mockResolvedValue(true);
  const { result } = await renderHook(() => useDur('row'));
  await waitFor(() => expect(result.current).toBe(0));
});
