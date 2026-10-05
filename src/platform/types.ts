import type { ComponentType, Ref } from 'react';
import type { StyleProp, ViewStyle } from 'react-native';
import type { LogFileFs } from '@/lib/logFile';
import type { NotificationsAdapter } from './notificationsTypes';

export interface PickedFile { uri: string; name: string }
export interface Clipboard { setText(text: string): Promise<void>; getText(): Promise<string> }
export interface UrlOpener { open(url: string): Promise<void>; canOpen(url: string): Promise<boolean> }
// pickMany: the CAMT import picks several statements at once (useImport.ts), a backup restore one.
export interface FilePicker { pick(o: { types?: string[] }): Promise<PickedFile | null>; pickMany(o: { types?: string[] }): Promise<PickedFile[]> }
export interface FileReader { readText(uri: string): Promise<string>; readBytes(uri: string): Promise<Uint8Array> }
// writeCache: a file under the cache directory (subfolders made), its uri; the share file is written this way.
// copyToCache: copies the file at `uri` (a content:// uri included) into the cache; returns the copy's uri and the source's name.
export interface FileWriter { writeCache(dir: string, name: string, bytes: Uint8Array): string; copyToCache(dir: string, name: string, uri: string): Promise<{ uri: string; name: string }> }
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
export interface CameraProps { style?: StyleProp<ViewStyle>; torch?: boolean; ref?: Ref<CameraHandle>; /** QR codes only: called with each code read (the pairing scanner). */ onBarcode?: (data: string) => void }
export interface CameraAccess {
  /** canAsk: the permission is known, not granted and the OS will still show its prompt. status changes with each answer,
   *  so an effect keyed on it asks again after a first refusal while canAsk holds. */
  usePermission(): { granted: boolean; canAsk: boolean; status: 'undetermined' | 'denied' | 'granted'; request(): Promise<boolean> };
  Camera: ComponentType<CameraProps>;
}

// The phone's rolling log files. Native only: src/lib/logStore.web.ts never touches this facility, so it has no .web adapter.
export interface LogFiles { fs: LogFileFs; uri(name: string): string | null }

// Android's battery-optimisation list (the background update may be held back); false/unavailable elsewhere.
export interface BatteryShortcut { available(): boolean; open(): Promise<boolean> }
// Text shared into the app (Android SEND text/plain). A hook: the web build has no share target.
export interface IncomingShare { useText(): { text: string | null; clear: () => void } }

export interface PlatformFacilities {
  clipboard: Clipboard; urlOpener: UrlOpener; filePicker: FilePicker; fileReader: FileReader; fileWriter: FileWriter;
  appReload: AppReload; fileSharer: FileSharer; backgroundTasks: BackgroundTasks; cameraAccess: CameraAccess; logFiles: LogFiles;
  batteryShortcut: BatteryShortcut; notifications: NotificationsAdapter; incomingShare: IncomingShare;
}
