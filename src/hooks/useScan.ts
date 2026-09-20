import { useEffect } from 'react';
import { Platform } from 'react-native';
import { useCameraPermissions } from 'expo-camera';
import { useSession } from '@/state/session';

/**
 * Camera permission plumbing for the Scan flow (task-10-brief.md, Controller ruling #2). The real
 * `CameraView` only ever mounts on a native build outside demo mode — web and demo mode both show the
 * solid `color.camera` background instead, so screenshots and local dev never trigger an OS permission
 * prompt. `mountCamera` gates the actual *request*: `requestPermission()` only ever runs inside this
 * effect, and only when `mountCamera` is true, never in demo and never on web.
 */
export function useScan() {
  const demo = useSession((s) => s.demo);
  const mountCamera = Platform.OS !== 'web' && !demo;
  const [permission, requestPermission] = useCameraPermissions();

  useEffect(() => {
    if (mountCamera && permission && !permission.granted && permission.canAskAgain) {
      requestPermission();
    }
  }, [mountCamera, permission, requestPermission]);

  return { mountCamera, granted: permission?.granted ?? false };
}
