import type { Engine } from './types';

/**
 * Wire texts packed into requests within the vendor's limits, in order: `flat()` gives the texts back. A text over the
 * limit on its own goes alone; the adapter refuses it without sending it.
 */
export function packTexts(texts: readonly string[], limits: Pick<Engine, 'maxPerRequest' | 'maxCharsPerRequest'>): string[][] {
  const out: string[][] = [];
  let chars = 0;
  for (const text of texts) {
    const open = out[out.length - 1];
    if (open && open.length < limits.maxPerRequest && chars + text.length <= limits.maxCharsPerRequest) {
      open.push(text);
      chars += text.length;
    } else {
      out.push([text]);
      chars = text.length;
    }
  }
  return out;
}
