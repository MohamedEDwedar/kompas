import { imageProcessor, imageSource, imageStore } from '../images/registry';
import { receiptPath, receiptImageFiles, targetLongestEdge, resizeFor } from '../images/naming';

// Receipt photos (build spec §27.3): resized to a longest edge of 1600 px (2000 for long receipts), JPEG 85,
// stored as documentDirectory/receipts/<year>/<uuid>[-2].jpg — receipts.image_path keeps the relative path.
// ponytail: no deskew / greyscale / contrast step — that needs a native OpenCV module; the receipt eval
// (tools/llm-eval.ts --task receipt) shows whether the vision model needs it.
export interface CapturedImage { uri: string; path: string; width: number; height: number }

export { receiptPath, receiptImageFiles, targetLongestEdge, resizeFor };

export async function preprocess(srcUri: string, opts: { longestEdge: 1600 | 2000; now: Date; uuid: string; part?: number; width: number; height: number }): Promise<CapturedImage> {
  const norm = await imageProcessor().normalise(srcUri, { resize: resizeFor(opts.width, opts.height, opts.longestEdge), quality: 0.85 });
  const saved = await imageStore().save(norm.uri, receiptPath(opts.now, opts.uuid, opts.part));
  return { uri: saved.uri, path: saved.path, width: norm.width, height: norm.height };
}

// The gallery (and the web file input): one image, or null when the owner closes the picker.
export const pickFromGallery = () => imageSource().pickFromGallery();
