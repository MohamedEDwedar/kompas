import { log, safeErr } from '@/lib/log';
import config from '../../../config/images.json';
import type { ImageProcessor, ImageSource, ImageStore } from './types';

// AGENTS.md §6: the one place that knows the adapters; config/images.json picks them.
// Adapters load on first use (expo-file-system, expo-image-manipulator and expo-image-picker are native modules).
const STORES: Record<string, () => ImageStore> = { documents: () => require('./providers/documents').documents, memory: () => memoryStore ??= require('./providers/memory').createMemoryImageStore() };
const PROCESSORS: Record<string, () => ImageProcessor> = { manipulator: () => require('./providers/manipulator').manipulator };
const SOURCES: Record<string, () => ImageSource> = { gallery: () => require('./providers/gallery').gallery };
let memoryStore: ImageStore | undefined;

let storeOverride: ImageStore | null = null;
export const imageStore = (): ImageStore => storeOverride ?? STORES[config.store]();
/** Tests only: replace the store; call with no argument to restore the configured one. */
export const __setImageStoreForTests = (s: ImageStore | null = null): void => void (storeOverride = s);
export const imageProcessor = (): ImageProcessor => PROCESSORS[config.processor]();
export const imageSource = (): ImageSource => SOURCES[config.source]();
/** Deletes every photo file of the receipts stored under these image paths; resolves once all settled
 *  (a missing file is fine, any other failure is logged), so callers can await it before a reload. */
export const deleteReceiptPhotos = async (...imagePaths: string[]): Promise<void> => {
  await Promise.all(imagePaths.flatMap(receiptImageFiles).map((uri) => imageStore().delete(uri).catch((e) => log.warn('photo delete failed', safeErr(e)))));
};
import { receiptImageFiles } from './naming';
export type { ImageStore, ImageProcessor, ImageSource } from './types';
