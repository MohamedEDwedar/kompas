import { useEffect } from 'react';
import { Platform } from 'react-native';
import { useCameraPermissions } from 'expo-camera';
import { useSession } from '@/state/session';

/**
 * Camera plumbing for the Scan flow. `mountCamera` says whether a real `CameraView` mounts (Android build,
 * outside demo mode); web and demo mode show the solid `color.camera` background instead. Phase 4: the
 * permission is requested once a camera actually mounts — never in demo or on web (final review #9).
 */
export function useScan() {
  const demo = useSession((s) => s.demo);
  const mountCamera = Platform.OS !== 'web' && !demo;
  const [permission, request] = useCameraPermissions();
  useEffect(() => {
    if (mountCamera && permission && !permission.granted && permission.canAskAgain) void request();
  }, [mountCamera, permission, request]);
  return { mountCamera, granted: permission?.granted ?? false };
}
