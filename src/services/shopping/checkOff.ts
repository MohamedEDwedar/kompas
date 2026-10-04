import { and, asc, inArray, isNotNull, isNull, sql } from 'drizzle-orm';
import type { Db } from '@/data/db';
import { receiptItems, receipts, shoppingItems, shoppingLists } from '@/data/schema';
import { recordLocalChanges } from '@/sharing/record';
import { getHousehold } from '@/sharing/repo';

const CHUNK = 500;
const DAY = 86_400_000;
const chunks = <T,>(xs: T[]) => Array.from({ length: Math.ceil(xs.length / CHUNK) }, (_, i) => xs.slice(i * CHUNK, i * CHUNK + CHUNK));

/**
 * Checks the open or just-closed (last 3 days) list items whose product is on these receipts; sets checked, checkedAt,
 * paidCents and receiptItemId. Idempotent, per receipt and product: an item already pointing at a receipt line is left; one whose line was
 * re-written by a repair (receipt_item_id cleared, tick kept) is re-pointed once classifyPending has given the new
 * lines their products, and its amount is recomputed from the current lines, never added to. One pass: two reads, then
 * the changes as one batched UPDATE per chunk. Returns the items changed.
 */
export async function checkListsFromReceipts(db: Db, receiptIds: number[], now: Date): Promise<number> {
  if (!receiptIds.length) return 0;
  // linked*: the shopping item already pointing at a line of the same receipt and product (null = the product is free on this receipt).
  const lines: { id: number; receiptId: number; productId: number; cents: number; day: string; linkedId: number | null; linkedPaid: number | null }[] = [];
  const linkedOf = (col: string) => sql<number | null>`(SELECT s.${sql.raw(col)} FROM shopping_items s JOIN receipt_items r2 ON r2.id = s.receipt_item_id WHERE r2.receipt_id = ${receiptItems.receiptId} AND r2.product_id = ${receiptItems.productId} LIMIT 1)`;
  for (const p of chunks(receiptIds)) {
    const rows = await db.select({ id: receiptItems.id, receiptId: receiptItems.receiptId, productId: receiptItems.productId, total: receiptItems.lineTotalCents, discount: receiptItems.discountCents, at: receipts.purchasedAt,
      linkedId: linkedOf('id'), linkedPaid: linkedOf('paid_cents') })
      .from(receiptItems).innerJoin(receipts, sql`${receipts.id} = ${receiptItems.receiptId}`)
      .where(and(inArray(receiptItems.receiptId, p), isNotNull(receiptItems.productId)))
      .orderBy(asc(receiptItems.id));
    for (const r of rows) lines.push({ id: r.id, receiptId: r.receiptId, productId: r.productId!, cents: r.total - r.discount, day: r.at.slice(0, 10), linkedId: r.linkedId, linkedPaid: r.linkedPaid });
  }
  if (!lines.length) return 0;

  // A product on a receipt that an item already took: the item's amount is recomputed from all its lines (a line classified later joins it).
  const recompute: [number, number][] = [];
  const done = new Set<number>();
  for (const l of lines) {
    if (l.linkedId == null || done.has(l.linkedId)) continue;
    done.add(l.linkedId);
    const total = lines.filter((x) => x.receiptId === l.receiptId && x.productId === l.productId).reduce((a, x) => a + x.cents, 0);
    if (total !== l.linkedPaid) recompute.push([l.linkedId, total]);
  }
  const free = lines.filter((l) => l.linkedId == null);

  const since = new Date(now.getTime() - 3 * DAY).toISOString();
  const items: { id: number; productId: number | null; startsOn: string }[] = [];
  for (const p of chunks([...new Set(free.map((l) => l.productId))])) {
    items.push(...await db.select({ id: shoppingItems.id, productId: shoppingItems.productId, startsOn: shoppingLists.startsOn })
      .from(shoppingItems).innerJoin(shoppingLists, sql`${shoppingLists.id} = ${shoppingItems.listId}`)
      .where(and(inArray(shoppingItems.productId, p), isNull(shoppingItems.receiptItemId), sql`(${shoppingLists.status} = 'open' OR ${shoppingLists.closedAt} >= ${since})`))
      .orderBy(asc(shoppingItems.id)));
  }

  // An item takes the free lines of its product on ONE receipt (the first its date allows); a line feeds one item.
  const used = new Set<number>();
  const changes: [number, number, number][] = [];
  for (const it of items) {
    const ok = free.filter((l) => l.productId === it.productId && l.day >= it.startsOn && !used.has(l.id));
    if (!ok.length) continue;
    const mine = ok.filter((l) => l.receiptId === ok[0].receiptId);
    mine.forEach((l) => used.add(l.id));
    changes.push([it.id, mine.reduce((a, l) => a + l.cents, 0), mine[0].id]);
  }
  for (const p of chunks(changes)) {
    await db.run(sql`UPDATE shopping_items SET checked = 1, checked_at = COALESCE(checked_at, ${now.toISOString()}), updated_at = ${now.toISOString()},
      paid_cents = json_extract(j.value, '$[1]'), receipt_item_id = json_extract(j.value, '$[2]')
      FROM json_each(${JSON.stringify(p)}) j WHERE shopping_items.id = json_extract(j.value, '$[0]')`);
  }
  // A tick from a receipt is a shared change like a tap (checked, checkedAt); the price and receipt link stay local.
  if (changes.length && await getHousehold(db)) {
    const at = new Map<number, string | null>();
    for (const p of chunks(changes.map(([id]) => id))) {
      for (const r of await db.select({ id: shoppingItems.id, c: shoppingItems.checkedAt }).from(shoppingItems).where(inArray(shoppingItems.id, p))) at.set(r.id, r.c);
    }
    await recordLocalChanges(db, 'listItem', changes.map(([id]) => [id, { checked: 1, checkedAt: at.get(id) ?? now.toISOString() }] as const), now);
  }
  for (const p of chunks(recompute)) {
    await db.run(sql`UPDATE shopping_items SET paid_cents = json_extract(j.value, '$[1]'), updated_at = ${now.toISOString()}
      FROM json_each(${JSON.stringify(p)}) j WHERE shopping_items.id = json_extract(j.value, '$[0]')`);
  }
  return changes.length + recompute.length;

}
