import { log, safeErr } from '@/lib/log';
import config from '../../../config/images.json';
import type { ImageProcessor, ImageSource, ImageStore } from './types';
import { documents } from './providers/documents';
import { manipulator } from './providers/manipulator';
import { gallery } from './providers/gallery';
import { createMemoryImageStore } from './providers/memory';

// AGENTS.md §6: the one place that knows the adapters; config/images.json picks them.
const STORES: Record<string, ImageStore> = { documents, memory: createMemoryImageStore() };
const PROCESSORS: Record<string, ImageProcessor> = { manipulator };
const SOURCES: Record<string, ImageSource> = { gallery };

let storeOverride: ImageStore | null = null;
export const imageStore = (): ImageStore => storeOverride ?? STORES[config.store];
/** Tests only: replace the store; call with no argument to restore the configured one. */
export const __setImageStoreForTests = (s: ImageStore | null = null): void => void (storeOverride = s);
export const imageProcessor = (): ImageProcessor => PROCESSORS[config.processor];
export const imageSource = (): ImageSource => SOURCES[config.source];
/** Deletes every photo file of the receipts stored under these image paths; resolves once all settled
 *  (a missing file is fine, any other failure is logged), so callers can await it before a reload. */
export const deleteReceiptPhotos = async (...imagePaths: string[]): Promise<void> => {
  await Promise.all(imagePaths.flatMap(receiptImageFiles).map((uri) => imageStore().delete(uri).catch((e) => log.warn('photo delete failed', safeErr(e)))));
};
export const imageConfig = config;
import { receiptImageFiles } from './naming';
export { receiptPath, receiptImageFiles, targetLongestEdge, resizeFor } from './naming';
export { ImageStoreError } from './types';
export type { ImageStore, ImageProcessor, ImageSource } from './types';
