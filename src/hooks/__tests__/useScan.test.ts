import { renderHook } from '@testing-library/react-native';
import { useScan } from '../useScan';
import { useSession } from '@/state/session';
import { __setPlatformForTests } from '@/platform/registry';

const mockRequest = jest.fn();
const mockCaps = { camera: true };
jest.mock('@/platform/capabilities', () => ({ capabilities: { get camera() { return mockCaps.camera; } } }));

async function run(camera: boolean, demo: boolean) {
  mockCaps.camera = camera;
  useSession.setState({ demo });
  mockRequest.mockClear();
  return (await renderHook(() => useScan())).result.current;
}

beforeEach(() => __setPlatformForTests({
  cameraAccess: { usePermission: () => ({ granted: false, canAsk: true, status: 'undetermined' as const, request: mockRequest }), Camera: () => null },
}));
afterEach(() => __setPlatformForTests());

// Phase 4: the camera mounts on Android outside demo, so that is the one place the permission is asked for.
test('asks for the camera on Android outside demo mode', async () => {
  expect(await run(true, false)).toEqual({ mountCamera: true, granted: false });
  expect(mockRequest).toHaveBeenCalledTimes(1);
});

// Final review #9 still holds where no camera mounts: a prompt there would be for nothing.
test('never asks in demo mode or on web', async () => {
  await run(true, true);
  expect(mockRequest).not.toHaveBeenCalled();
  expect(await run(false, false)).toEqual({ mountCamera: false, granted: false });
  expect(mockRequest).not.toHaveBeenCalled();
});

// The OS can refuse once and still allow a second prompt (canAsk stays true): the permission changing re-asks, as before the adapter.
test('asks again after a first denial while the OS still allows a prompt', async () => {
  let status: 'undetermined' | 'denied' = 'undetermined';
  __setPlatformForTests({ cameraAccess: { usePermission: () => ({ granted: false, canAsk: true, status, request: mockRequest }), Camera: () => null } });
  mockCaps.camera = true;
  useSession.setState({ demo: false });
  mockRequest.mockClear();
  const { rerender } = await renderHook(() => useScan());
  expect(mockRequest).toHaveBeenCalledTimes(1);
  status = 'denied';
  await rerender(undefined);
  expect(mockRequest).toHaveBeenCalledTimes(2);
});
