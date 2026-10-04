import { descriptorOf } from '@/integrations/receipts/descriptors';
import { tr } from '@/i18n';
import { emailSource, shopSource } from '@/i18n/compose';
import type { Lang } from '@/state/session';

export type SourceKind = 'store' | 'mail' | 'photo' | 'manual';

/**
 * The one producer of a receipt's source line: "Email · <sender shop>", "Shop · <the shop's name>" (Lidl, Albert Heijn,
 * Jumbo: the receipt's merchant, never the app's name), "Scan" (a photo) or "Added by hand" (typed in by the owner).
 */
export function sourceLabel(kind: SourceKind, merchant: string, lang?: Lang): string {
  if (kind === 'mail') return emailSource(merchant, lang);
  if (kind === 'store') return shopSource(merchant, lang);
  return tr(kind === 'manual' ? 'Added by hand' : 'Scan', lang);
}

export function receiptSourceLabel(r: { source: string; merchant: string; manual: boolean }, lang?: Lang): string {
  const k = descriptorOf(r.source)?.kind;
  return sourceLabel(k === 'mail' ? 'mail' : k === 'store' ? 'store' : r.manual ? 'manual' : 'photo', r.merchant, lang);
}
