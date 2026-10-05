import type { Db } from '@/data/db';
import { purchaseItems, purchases } from '@/data/schema';
import { recordLocalChange } from '@/sharing/record';

/** An own `purchases` row as an older version stored it (an order e-mail is a receipt now; only split anchors are written today). Tests only. */
export interface OwnPurchaseInput {
  source: 'mail' | 'manual' | 'store';
  merchant: string; merchantKey: string; orderId: string | null; purchasedAt: string; totalCents: number; paymentMethod: string;
  categoryId: number | null; messageRef: string | null; rawJson: string | null; dedupeHash: string | null;
  items: { name: string; qty: number; lineTotalCents: number }[];
  status?: 'pending' | 'matched' | 'refunded' | 'needs_review' | 'dismissed';
}

export async function insertOwnPurchase(db: Db, p: OwnPurchaseInput, now: Date): Promise<number> {
  const [row] = await db.insert(purchases).values({
    source: p.source, merchant: p.merchant, merchantKey: p.merchantKey, orderId: p.orderId, purchasedAt: p.purchasedAt, totalCents: p.totalCents,
    paymentMethod: p.paymentMethod, categoryId: p.categoryId, status: p.status ?? 'matched', messageRef: p.messageRef, rawJson: p.rawJson,
    dedupeHash: p.dedupeHash, createdAt: now.toISOString(),
  }).returning({ id: purchases.id });
  if (p.items.length) await db.insert(purchaseItems).values(p.items.map((i) => ({ purchaseId: row.id, ...i })));
  await recordLocalChange(db, 'purchase', row.id, 'created', now);
  return row.id;
}
