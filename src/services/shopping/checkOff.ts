import { and, asc, inArray, isNotNull, isNull, sql } from 'drizzle-orm';
import type { Db } from '@/data/db';
import { receiptItems, receipts, shoppingItems, shoppingLists } from '@/data/schema';
import { recordLocalChange } from '@/sharing/record';
import { getHousehold } from '@/sharing/repo';

const CHUNK = 500;
const DAY = 86_400_000;
const chunks = <T,>(xs: T[]) => Array.from({ length: Math.ceil(xs.length / CHUNK) }, (_, i) => xs.slice(i * CHUNK, i * CHUNK + CHUNK));

/**
 * Checks the open or just-closed (last 3 days) list items whose product is on these receipts; sets checked, checkedAt,
 * paidCents and receiptItemId. Idempotent: an item already pointing at a receipt line is left; one whose line was
 * re-written by a repair (receipt_item_id cleared, tick kept) is re-pointed once classifyPending has given the new
 * lines their products, and its amount is recomputed from the current lines, never added to. One pass: two reads, then
 * the changes as one batched UPDATE per chunk. Returns the items changed.
 */
export async function checkListsFromReceipts(db: Db, receiptIds: number[], now: Date): Promise<number> {
  if (!receiptIds.length) return 0;
  const lines: { id: number; productId: number; cents: number; day: string }[] = [];
  for (const p of chunks(receiptIds)) {
    const rows = await db.select({ id: receiptItems.id, productId: receiptItems.productId, total: receiptItems.lineTotalCents, discount: receiptItems.discountCents, at: receipts.purchasedAt })
      .from(receiptItems).innerJoin(receipts, sql`${receipts.id} = ${receiptItems.receiptId}`)
      .where(and(inArray(receiptItems.receiptId, p), isNotNull(receiptItems.productId), sql`NOT EXISTS (SELECT 1 FROM shopping_items s WHERE s.receipt_item_id = ${receiptItems.id})`))
      .orderBy(asc(receiptItems.id));
    for (const r of rows) lines.push({ id: r.id, productId: r.productId!, cents: r.total - r.discount, day: r.at.slice(0, 10) });
  }
  if (!lines.length) return 0;

  const since = new Date(now.getTime() - 3 * DAY).toISOString();
  const items: { id: number; productId: number | null; startsOn: string }[] = [];
  for (const p of chunks([...new Set(lines.map((l) => l.productId))])) {
    items.push(...await db.select({ id: shoppingItems.id, productId: shoppingItems.productId, startsOn: shoppingLists.startsOn })
      .from(shoppingItems).innerJoin(shoppingLists, sql`${shoppingLists.id} = ${shoppingItems.listId}`)
      .where(and(inArray(shoppingItems.productId, p), isNull(shoppingItems.receiptItemId), sql`(${shoppingLists.status} = 'open' OR ${shoppingLists.closedAt} >= ${since})`))
      .orderBy(asc(shoppingItems.id)));
  }

  // A line feeds one item (the first, by id, that its date allows); an item takes all free lines of its product.
  const used = new Set<number>();
  const changes: [number, number, number][] = [];
  for (const it of items) {
    const mine = lines.filter((l) => l.productId === it.productId && l.day >= it.startsOn && !used.has(l.id));
    if (!mine.length) continue;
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
    for (const [id] of changes) {
      const at = (await db.select({ c: shoppingItems.checkedAt }).from(shoppingItems).where(sql`${shoppingItems.id} = ${id}`))[0]?.c ?? now.toISOString();
      await recordLocalChange(db, 'listItem', id, { checked: 1, checkedAt: at }, now);
    }
  }
  return changes.length;
}
