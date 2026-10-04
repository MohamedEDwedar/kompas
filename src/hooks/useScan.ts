import { useEffect } from 'react';
import { capabilities } from '@/platform/capabilities';
import { cameraAccess } from '@/platform/registry';
import { useSession } from '@/state/session';

/**
 * Camera plumbing for the Scan flow. `mountCamera` says whether a real `CameraView` mounts (Android build,
 * outside demo mode); web and demo mode show the solid `color.camera` background instead. Phase 4: the
 * permission is requested once a camera actually mounts — never in demo or on web (final review #9).
 */
export function useScan() {
  const demo = useSession((s) => s.demo);
  const mountCamera = capabilities.camera && !demo;
  const { granted, canAsk, status, request } = cameraAccess().usePermission();
  // request is a fresh function every render: the effect runs when the camera mounts or the permission changes (after a refusal the OS may still allow a prompt).
  useEffect(() => {
    if (mountCamera && canAsk) void request();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [mountCamera, canAsk, status]);
  return { mountCamera, granted };
}
