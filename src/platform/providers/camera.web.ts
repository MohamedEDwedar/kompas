import type { CameraAccess } from '../types';

// No camera in the web build (the scan screen shows its demo stand-in); the permission is never granted.
export const cameraAccess: CameraAccess = {
  usePermission: () => ({ granted: false, canAsk: false, request: async () => false }),
  Camera: () => null,
};
