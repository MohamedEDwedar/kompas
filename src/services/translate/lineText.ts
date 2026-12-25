import type { FlowItem } from '@/integrations/translate';

export interface LineRow {
  raw: string;
  /** `receipts.source`. */
  source: string;
  productId: number | null;
  totalCents: number;
  /** The owner changed the receipt, or a line of it: what stands there may be the owner's own words. */
  typed: boolean;
}
/**
 * What of a receipt line may be offered for translation: null for one with a product (that has a name in each language), a
 * discount, and every line of a receipt the owner changed. Every caller asks this, the step and a page alike.
 */
export const lineItem = (r: LineRow): FlowItem | null =>
  (r.productId !== null || r.totalCents < 0 || r.typed ? null : { kind: r.source === 'mail' ? 'order_line' : 'receipt_line', raw: r.raw, known: [] });
