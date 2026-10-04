import { amsterdamYearMonth } from '@/lib/dateMath';
import config from '../../../config/images.json';

// Receipt photos (build spec 27.3): stored as documentDirectory/receipts/<year>/<uuid>[-2].jpg;
// receipts.image_path keeps the relative path. The pure rules, moved verbatim from receipts/capture.ts.
export function receiptPath(now: Date, uuid: string, part?: number): string {
  return `receipts/${amsterdamYearMonth(now)[0]}/${uuid}${part && part > 1 ? `-${part}` : ''}.jpg`;
}

/** Every photo file of a receipt from the one it stores (receipts.image_path): the first and a long
 *  receipt's second part, `<uuid>-2.jpg`. */
export function receiptImageFiles(firstUri: string): string[] {
  return /\.jpg$/.test(firstUri) ? [firstUri, firstUri.replace(/\.jpg$/, '-2.jpg')] : [firstUri];
}

export function targetLongestEdge(estimatedLines: number | null): number {
  return estimatedLines != null && estimatedLines > 30 ? config.longestEdge.long : config.longestEdge.short;
}

// Resize the longest side to `edge`; a photo already smaller is left alone.
export function resizeFor(width: number, height: number, edge: number): { width: number } | { height: number } | null {
  if (Math.max(width, height) <= edge) return null;
  return width >= height ? { width: edge } : { height: edge };
}
