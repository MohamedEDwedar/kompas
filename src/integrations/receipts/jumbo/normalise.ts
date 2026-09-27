import type { NormalisedReceipt } from '../source';
import { orderDay, type JumboOrder } from './client';

// A Jumbo order's products: name, quantity, unit price and line total (price × quantity). The paid total includes
// delivery and discounts the order does not attribute to a product, so it is the receipt's total as-is.
export function normaliseJumbo(o: JumboOrder): NormalisedReceipt & { externalId: string } {
  const items: NormalisedReceipt['items'] = (o.orderProducts ?? []).map((p) => {
    const qty = p.quantity.amount || 1;
    const price = p.product.prices?.price?.amount ?? null;
    return { name: p.product.title, qty, unit: null, unit_price_cents: price, line_total_cents: price != null ? Math.round(price * qty) : 0, discount_cents: 0 };
  });
  if (!items.length) throw new Error('jumbo: no products in the order');
  return {
    externalId: String(o.id), merchant: 'Jumbo', store: 'online', purchased_at: orderDay(o), currency: 'EUR',
    total_cents: o.prices?.total?.amount ?? items.reduce((a, i) => a + i.line_total_cents, 0), items, confidence: 1,
  };
}
