import { and, asc, eq, isNull, notLike, or } from 'drizzle-orm';
import type { Db } from '@/data/db';
import { categories, purchaseItems, purchases } from '@/data/schema';
import { bindLink, localIdOf } from '../repo';
import type { Adapter, AdapterCtx, ShareArea } from './index';
import { amsterdamDay } from '@/lib/dateMath';

const str = (v: unknown): string | undefined => (typeof v === 'string' ? v : undefined);
const num = (v: unknown): number | undefined => (typeof v === 'number' && Number.isFinite(v) ? Math.round(v) : undefined);
type Line = { name: string; qty: number; lineTotalCents: number };
const linesOf = (v: unknown): Line[] =>
  (Array.isArray(v) ? v : []).flatMap((i) => (i && typeof i.name === 'string' ? [{ name: i.name, qty: typeof i.qty === 'number' ? i.qty : 1, lineTotalCents: num(i.lineTotalCents) ?? 0 }] : []));

/** A received purchase (or the wire form of a member's receipt): stored with origin 'member', bound to its share id. */
export async function applyMemberPurchase(db: Db, shareId: string, f: Record<string, unknown>, ctx: AdapterCtx): Promise<{ localId: number; area: ShareArea }> {
  const set: Partial<typeof purchases.$inferInsert> = { updatedAt: ctx.now.toISOString() };
  if (str(f.merchant) !== undefined) set.merchant = f.merchant as string;
  if (str(f.purchasedAt) !== undefined) set.purchasedAt = f.purchasedAt as string;
  if (num(f.totalCents) !== undefined) set.totalCents = num(f.totalCents);
  if (str(f.currency) !== undefined) set.currency = f.currency as string;
  if ('categoryKey' in f) {
    const key = str(f.categoryKey);
    set.categoryId = key ? ((await db.select({ id: categories.id }).from(categories).where(eq(categories.key, key)).limit(1))[0]?.id ?? null) : null;
  }
  let localId = await localIdOf(db, 'purchase', shareId);
  if (localId != null && !(await db.select({ id: purchases.id }).from(purchases).where(eq(purchases.id, localId)))[0]) localId = null;
  if (localId != null) await db.update(purchases).set(set).where(eq(purchases.id, localId));
  else {
    localId = (await db.insert(purchases).values({
      merchant: '', purchasedAt: amsterdamDay(ctx.now), totalCents: 0, ...set, source: 'manual', merchantKey: `member:${shareId}`, status: 'pending',
      origin: 'member', memberId: ctx.createdBy ?? null, shareId, createdAt: ctx.now.toISOString(), // payer = the sender (`_created` clock), never this phone's member; no dedupeHash, no transactionId
    }).returning({ id: purchases.id }))[0].id;
    await bindLink(db, 'purchase', localId, shareId);
  }
  if ('items' in f) {
    await db.delete(purchaseItems).where(eq(purchaseItems.purchaseId, localId));
    const lines = linesOf(f.items);
    if (lines.length) await db.insert(purchaseItems).values(lines.map((i) => ({ purchaseId: localId!, ...i })));
  }
  return { localId, area: 'receipts' };
}


/**
 * Purchases: store, date, amount, category key and item lines only (R6, C2). Never the merchant key, order id, message
 * reference, raw mail, dedupe hash, bank/receipt/liability links, payment method or status. A received one is stored with
 * origin 'member', so no bank matching, pending total or store ledger ever sees it (`ownPurchases`).
 */
export const purchaseAdapter: Adapter = {
  type: 'purchase',
  async read(db, id) {
    const [p] = await db.select({ merchant: purchases.merchant, purchasedAt: purchases.purchasedAt, totalCents: purchases.totalCents, currency: purchases.currency, categoryKey: categories.key })
      .from(purchases).leftJoin(categories, eq(purchases.categoryId, categories.id)).where(eq(purchases.id, id));
    if (!p) return null;
    const items = (await db.select().from(purchaseItems).where(eq(purchaseItems.purchaseId, id)).orderBy(asc(purchaseItems.id))).map((i) => ({ name: i.name, qty: i.qty, lineTotalCents: i.lineTotalCents }));
    return { ...p, categoryKey: p.categoryKey ?? null, items };
  },
  isPrivate: async (db, id) => ((await db.select({ p: purchases.private }).from(purchases).where(eq(purchases.id, id)))[0]?.p ?? 0) === 1,
  apply: (db, shareId, f, ctx) => applyMemberPurchase(db, shareId, f, ctx),
  async remove(db, localId) {
    await db.delete(purchaseItems).where(eq(purchaseItems.purchaseId, localId));
    await db.delete(purchases).where(eq(purchases.id, localId));
    return { area: 'receipts' };
  },
  async *snapshot(db) {
    for (const r of await db.select({ id: purchases.id }).from(purchases).where(and(eq(purchases.origin, 'own'), eq(purchases.private, 0), or(isNull(purchases.dedupeHash), and(notLike(purchases.dedupeHash, 'split-tx:%'), notLike(purchases.dedupeHash, 'split-rc:%')))))) yield r.id; // the placeholder made for a split is no receipt (COR9)
  },
};
