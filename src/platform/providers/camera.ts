import { createElement, forwardRef, useImperativeHandle, useRef } from 'react';
import { CameraView, useCameraPermissions } from 'expo-camera';
import type { CameraAccess, CameraHandle, CameraProps } from '../types';

const Camera = forwardRef<CameraHandle, CameraProps>(function Camera({ style, torch }, ref) {
  const inner = useRef<CameraView>(null);
  useImperativeHandle(ref, () => ({
    async takePicture() {
      const pic = await inner.current?.takePictureAsync({ quality: 1 });
      return pic && { uri: pic.uri };
    },
  }));
  return createElement(CameraView, { ref: inner, style, facing: 'back', enableTorch: torch });
});

export const cameraAccess: CameraAccess = {
  usePermission() {
    const [permission, request] = useCameraPermissions();
    return { granted: !!permission?.granted, request: async () => (await request()).granted };
  },
  Camera,
};
