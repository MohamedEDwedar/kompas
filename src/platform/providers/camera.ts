import { createElement, forwardRef, useImperativeHandle, useRef } from 'react';
import { CameraView, useCameraPermissions } from 'expo-camera';
import type { CameraAccess, CameraHandle, CameraProps } from '../types';

const Camera = forwardRef<CameraHandle, CameraProps>(function Camera({ style, torch, onBarcode }, ref) {
  const inner = useRef<CameraView>(null);
  useImperativeHandle(ref, () => ({
    async takePicture() {
      const pic = await inner.current?.takePictureAsync({ quality: 1 });
      return pic && { uri: pic.uri, width: pic.width, height: pic.height };
    },
  }));
  return createElement(CameraView, {
    ref: inner, style, facing: 'back', enableTorch: torch,
    ...(onBarcode && { barcodeScannerSettings: { barcodeTypes: ['qr'] }, onBarcodeScanned: ({ data }: { data: string }) => onBarcode(data) }),
  });
});

export const cameraAccess: CameraAccess = {
  usePermission() {
    const [permission, request] = useCameraPermissions();
    return { granted: !!permission?.granted, status: permission?.status ?? 'undetermined', canAsk: !!permission && !permission.granted && permission.canAskAgain, request: async () => (await request()).granted };
  },
  Camera,
};
