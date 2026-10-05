import { descriptorOf } from '@/integrations/receipts/descriptors';
import { tr } from '@/i18n';
import { emailSource, shopSource } from '@/i18n/compose';
import type { Lang } from '@/state/session';

/**
 * The one producer of a receipt's source line: "Email · <sender shop>", "Shop · <the shop's name>" (Lidl, Albert Heijn,
 * Jumbo: the descriptor's chain label, never the app's name "Lidl Plus"), "Scan" (a photo) or "Added by hand" (typed in by the owner).
 */
export function receiptSourceLabel(r: { source: string; merchant: string; manual: boolean }, lang?: Lang): string {
  const d = descriptorOf(r.source);
  if (d?.kind === 'mail') return emailSource(r.merchant, lang);
  if (d?.kind === 'store') return shopSource(d.chain?.label ?? d.name, lang);
  return tr(r.manual ? 'Added by hand' : 'Scan', lang);
}
