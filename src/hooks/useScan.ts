import { Platform } from 'react-native';
import { useCameraPermissions } from 'expo-camera';
import { useSession } from '@/state/session';

/**
 * Camera plumbing for the Scan flow (task-10-brief.md, Controller ruling #2). `mountCamera` says whether a
 * real `CameraView` would mount (native build, outside demo mode); web and demo mode show the solid
 * `color.camera` background instead. The permission is only READ here (useCameraPermissions' default
 * `get`, which never prompts). Requesting it waits for Phase 4, when a CameraView actually mounts: asking
 * now would show an OS prompt for a camera the screen never opens (final review #9).
 */
export function useScan() {
  const demo = useSession((s) => s.demo);
  const mountCamera = Platform.OS !== 'web' && !demo;
  const [permission] = useCameraPermissions();
  return { mountCamera, granted: permission?.granted ?? false };
}
