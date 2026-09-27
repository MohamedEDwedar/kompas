import { renderHook } from '@testing-library/react-native';
import { Platform } from 'react-native';
import { useScan } from '../useScan';
import { useSession } from '@/state/session';

const mockRequest = jest.fn();
jest.mock('expo-camera', () => ({ useCameraPermissions: () => [{ granted: false, canAskAgain: true }, mockRequest] }));

async function run(os: typeof Platform.OS, demo: boolean) {
  const was = Platform.OS;
  Platform.OS = os;
  useSession.setState({ demo });
  mockRequest.mockClear();
  try {
    return (await renderHook(() => useScan())).result.current;
  } finally {
    Platform.OS = was;
  }
}

// Phase 4: the camera mounts on Android outside demo, so that is the one place the permission is asked for.
test('asks for the camera on Android outside demo mode', async () => {
  expect(await run('android', false)).toEqual({ mountCamera: true, granted: false });
  expect(mockRequest).toHaveBeenCalledTimes(1);
});

// Final review #9 still holds where no camera mounts: a prompt there would be for nothing.
test('never asks in demo mode or on web', async () => {
  await run('android', true);
  expect(mockRequest).not.toHaveBeenCalled();
  await run('web', false);
  expect(mockRequest).not.toHaveBeenCalled();
});
