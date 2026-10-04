// Ports for receipt photos (spec 3.9): where they live, how a picked photo is normalised, where one is picked.
export interface ImageStore {
  /** Moves a temporary file into storage under a relative path (replacing what is there). */
  save(tmpUri: string, path: string): Promise<{ uri: string; path: string }>;
  /** For the vision call; throws ImageStoreError('not-found') when the image is gone. */
  base64(pathOrUri: string): Promise<string>;
  /** A missing image is fine. */
  delete(pathOrUri: string): Promise<void>;
  exists(pathOrUri: string): Promise<boolean>;
  /** Every stored photo, for backups. */
  readAll(): Promise<{ path: string; bytes: Uint8Array }[]>;
  writeAll(files: { path: string; bytes: Uint8Array }[]): Promise<void>;
}

export type ImageResize = { width: number } | { height: number } | null;

export interface ImageProcessor {
  /** EXIF orientation applied, optional resize, JPEG at `quality`. */
  normalise(srcUri: string, o: { resize: ImageResize; quality: number }): Promise<{ uri: string; width: number; height: number }>;
}

export interface ImageSource {
  /** One image, or null when the owner closes the picker. */
  pickFromGallery(): Promise<{ uri: string; width: number; height: number } | null>;
}

export class ImageStoreError extends Error {
  constructor(public kind: 'not-found' | 'no-space' | 'failed') {
    super(`images: ${kind}`);
    this.name = 'ImageStoreError';
  }
}
