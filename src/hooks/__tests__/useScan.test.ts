import { renderHook } from '@testing-library/react-native';
import { Platform } from 'react-native';
import { useScan } from '../useScan';
import { useSession } from '@/state/session';

const mockRequest = jest.fn();
jest.mock('expo-camera', () => ({ useCameraPermissions: () => [{ granted: false, canAskAgain: true }, mockRequest] }));

// Final review #9: no CameraView mounts yet, so asking for the camera would be a prompt for nothing.
test('never requests camera permission, even on native outside demo mode', async () => {
  const os = Platform.OS;
  Platform.OS = 'android';
  useSession.setState({ demo: false });
  try {
    await renderHook(() => useScan());
    expect(mockRequest).not.toHaveBeenCalled();
  } finally {
    Platform.OS = os;
  }
});
