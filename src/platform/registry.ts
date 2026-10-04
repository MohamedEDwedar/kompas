import type { PlatformFacilities } from './types';

// Providers load on first use (the camera, updates and task modules are heavy); Metro picks the `.web.ts` variant.
const overrides: Partial<PlatformFacilities> = {};
const load = {
  clipboard: () => require('./providers/clipboard').clipboard,
  urlOpener: () => require('./providers/urlOpener').urlOpener,
  filePicker: () => require('./providers/filePicker').filePicker,
  fileReader: () => require('./providers/fileReader').fileReader,
  fileWriter: () => require('./providers/fileWriter').fileWriter,
  appReload: () => require('./providers/appReload').appReload,
  fileSharer: () => require('./providers/fileSharer').fileSharer,
  backgroundTasks: () => require('./providers/backgroundTasks').backgroundTasks,
  cameraAccess: () => require('./providers/camera').cameraAccess,
  logFiles: () => require('./providers/logFiles').logFiles,
  batteryShortcut: () => require('./providers/batteryShortcut').batteryShortcut,
  notifications: () => require('./providers/notifications').notifications,
  incomingShare: () => require('./providers/incomingShare').incomingShare,
};
const get = <K extends keyof PlatformFacilities>(k: K): PlatformFacilities[K] => (overrides[k] ?? load[k]()) as PlatformFacilities[K];

export const clipboard = () => get('clipboard');
export const urlOpener = () => get('urlOpener');
export const filePicker = () => get('filePicker');
export const fileReader = () => get('fileReader');
export const fileWriter = () => get('fileWriter');
export const appReload = () => get('appReload');
export const fileSharer = () => get('fileSharer');
export const backgroundTasks = () => get('backgroundTasks');
export const cameraAccess = () => get('cameraAccess');
export const logFiles = () => get('logFiles');
export const batteryShortcut = () => get('batteryShortcut');
export const notifications = () => get('notifications');
export const incomingShare = () => get('incomingShare');

/** Tests only: replace facilities; call with no argument to restore the real adapters. */
export function __setPlatformForTests(partial: Partial<PlatformFacilities> = {}): void {
  for (const k of Object.keys(overrides)) delete overrides[k as keyof PlatformFacilities];
  Object.assign(overrides, partial);
}
