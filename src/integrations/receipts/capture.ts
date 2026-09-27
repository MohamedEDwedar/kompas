import { Directory, File, Paths } from 'expo-file-system';
import { ImageManipulator, SaveFormat } from 'expo-image-manipulator';
import * as ImagePicker from 'expo-image-picker';

// Receipt photos (build spec §27.3): resized to a longest edge of 1600 px (2000 for long receipts), JPEG 85,
// stored as documentDirectory/receipts/<year>/<uuid>[-2].jpg — receipts.image_path keeps the relative path.
// ponytail: no deskew / greyscale / contrast step — that needs a native OpenCV module; the receipt eval
// (tools/llm-eval.ts --task receipt) shows whether the vision model needs it.
export interface CapturedImage { uri: string; path: string; width: number; height: number }

export function receiptPath(now: Date, uuid: string, part?: number): string {
  return `receipts/${now.getFullYear()}/${uuid}${part && part > 1 ? `-${part}` : ''}.jpg`;
}

/** Every photo file of a receipt from the one it stores (receipts.image_path): the first and a long
 *  receipt's second part, `<uuid>-2.jpg`. */
export function receiptImageFiles(firstUri: string): string[] {
  return /\.jpg$/.test(firstUri) ? [firstUri, firstUri.replace(/\.jpg$/, '-2.jpg')] : [firstUri];
}

export function targetLongestEdge(estimatedLines: number | null): 1600 | 2000 {
  return estimatedLines != null && estimatedLines > 30 ? 2000 : 1600;
}

// Resize the longest side to `edge`; a photo already smaller is left alone.
export function resizeFor(width: number, height: number, edge: number): { width: number } | { height: number } | null {
  if (Math.max(width, height) <= edge) return null;
  return width >= height ? { width: edge } : { height: edge };
}

export async function preprocess(srcUri: string, opts: { longestEdge: 1600 | 2000; now: Date; uuid: string; part?: number; width: number; height: number }): Promise<CapturedImage> {
  const ctx = ImageManipulator.manipulate(srcUri); // EXIF orientation is applied on load
  const size = resizeFor(opts.width, opts.height, opts.longestEdge);
  if (size) ctx.resize(size);
  const image = await ctx.renderAsync();
  const saved = await image.saveAsync({ compress: 0.85, format: SaveFormat.JPEG });
  const path = receiptPath(opts.now, opts.uuid, opts.part);
  const dir = new Directory(Paths.document, 'receipts', String(opts.now.getFullYear()));
  if (!dir.exists) dir.create({ intermediates: true });
  const target = new File(Paths.document, path);
  if (target.exists) target.delete();
  new File(saved.uri).move(target);
  return { uri: target.uri, path, width: saved.width, height: saved.height };
}

// The gallery (and the web file input): one image, or null when the owner closes the picker.
export async function pickFromGallery(): Promise<{ uri: string; width: number; height: number } | null> {
  const res = await ImagePicker.launchImageLibraryAsync({ mediaTypes: ['images'], quality: 1 });
  if (res.canceled || !res.assets.length) return null;
  const a = res.assets[0];
  return { uri: a.uri, width: a.width, height: a.height };
}
