import type { ComponentType, Ref } from 'react';
import type { StyleProp, ViewStyle } from 'react-native';

export interface PickedFile { uri: string; name: string }
export interface Clipboard { setText(text: string): Promise<void>; getText(): Promise<string> }
export interface UrlOpener { open(url: string): Promise<void>; canOpen(url: string): Promise<boolean> }
// pickMany: the CAMT import picks several statements at once (useImport.ts), a backup restore one.
export interface FilePicker { pick(o: { types?: string[] }): Promise<PickedFile | null>; pickMany(o: { types?: string[] }): Promise<PickedFile[]> }
export interface FileReader { readText(uri: string): Promise<string>; readBytes(uri: string): Promise<Uint8Array> }
export interface AppReload { reload(): Promise<void> }
// isAvailable: the log export returns false instead of sharing when the OS has no share sheet (logStore.ts:45).
export interface FileSharer { isAvailable(): Promise<boolean>; share(uri: string, o: { mime: string; title?: string }): Promise<void> }
export interface BackgroundStatus { registered: boolean; available: boolean }
export interface BackgroundTasks {
  /** Defines the task body at import time so the OS can start it headless. `failed` maps to the OS failure result. */
  define(run: () => Promise<'success' | 'failed'>): void;
  register(): Promise<BackgroundStatus>;
  unregister(): Promise<void>;
  status(): Promise<BackgroundStatus>;
}
export interface CameraHandle { takePicture(): Promise<{ uri: string; width: number; height: number } | undefined> }
export interface CameraProps { style?: StyleProp<ViewStyle>; torch?: boolean; ref?: Ref<CameraHandle> }
export interface CameraAccess {
  /** canAsk: the permission is known, not granted and the OS will still show its prompt. */
  usePermission(): { granted: boolean; canAsk: boolean; request(): Promise<boolean> };
  Camera: ComponentType<CameraProps>;
}

export interface PlatformFacilities {
  clipboard: Clipboard; urlOpener: UrlOpener; filePicker: FilePicker; fileReader: FileReader;
  appReload: AppReload; fileSharer: FileSharer; backgroundTasks: BackgroundTasks; cameraAccess: CameraAccess;
}
