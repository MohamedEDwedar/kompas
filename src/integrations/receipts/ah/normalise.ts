import type { NormalisedReceipt } from '../source';
import type { AhReceiptDetail } from './client';

// An AH receipt's products: name, quantity, unit price and line amount — no barcodes (phone spec §9.3), so
// kinds are matched by name downstream. A line with a negative amount (a BONUS discount) lowers the product it
// names, else the one above it; it is never an item of its own.
const cents = (v: number | null | undefined) => Math.round((v ?? 0) * 100);
const bare = (name: string) => name.replace(/^BONUS\s+/i, '').trim().toLowerCase();

export function normaliseAh(raw: AhReceiptDetail, summary: { externalId: string; purchasedAt: string; totalCents: number | null }): NormalisedReceipt & { externalId: string } {
  const items: NormalisedReceipt['items'] = [];
  for (const p of raw.products) {
    const amount = cents(p.amount.amount);
    if (amount < 0) {
      const target = items.find((i) => i.name.toLowerCase() === bare(p.name)) ?? items[items.length - 1];
      if (target) target.discount_cents += -amount;
      continue;
    }
    const qty = Number(p.quantity) || 1;
    items.push({ name: p.name, qty, unit: null, unit_price_cents: p.price?.amount != null ? cents(p.price.amount) : null, line_total_cents: amount, discount_cents: 0 });
  }
  if (!items.length) throw new Error('ah: no products in the receipt');
  return {
    externalId: summary.externalId, merchant: 'Albert Heijn', store: null, purchased_at: summary.purchasedAt, currency: 'EUR',
    total_cents: summary.totalCents ?? items.reduce((a, i) => a + i.line_total_cents - i.discount_cents, 0), items, confidence: 1,
  };
}
