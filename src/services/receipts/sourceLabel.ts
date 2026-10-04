import { descriptorOf } from '@/integrations/receipts/descriptors';
import { tr } from '@/i18n';
import { emailSource, shopSource } from '@/i18n/compose';
import type { Lang } from '@/state/session';

/**
 * Where a receipt came from, for every receipt row and the detail header: "Email · <sender shop>" (source mail),
 * "Shop · <source name>" (a store source: Lidl Plus, Albert Heijn, Jumbo), "Scan" (a photo) or "Added by hand"
 * (a photo source without a printed total: the owner typed it, see insertManualReceipt).
 */
export function receiptSourceLabel(r: { source: string; merchant: string; manual: boolean }, lang?: Lang): string {
  const d = descriptorOf(r.source);
  if (d?.kind === 'mail') return emailSource(r.merchant, lang);
  if (d?.kind === 'store') return shopSource(d.name, lang);
  return tr(r.manual ? 'Added by hand' : 'Scan', lang);
}
