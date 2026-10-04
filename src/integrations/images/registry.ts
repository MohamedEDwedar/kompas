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

export const imageStore = (): ImageStore => STORES[config.store];
export const imageProcessor = (): ImageProcessor => PROCESSORS[config.processor];
export const imageSource = (): ImageSource => SOURCES[config.source];
export const imageConfig = config;
export { receiptPath, receiptImageFiles, targetLongestEdge, resizeFor } from './naming';
export { ImageStoreError } from './types';
export type { ImageStore, ImageProcessor, ImageSource } from './types';
