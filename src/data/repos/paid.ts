import { sql, type SQLWrapper } from 'drizzle-orm';
import { allDescriptors } from '@/integrations/receipts/descriptors';
import { addDays } from '@/lib/dateMath';
import { receiptItems, receipts } from '../schema';

// `paidCents` (match/receiptValidate) in SQL, for the readers that select or sum receipt lines: what a line cost.
const STORE_SOURCES = allDescriptors().filter((d) => d.kind === 'store').map((d) => d.id);

export const paidSql = (source: SQLWrapper, line: SQLWrapper, discount: SQLWrapper) =>
  sql<number>`case when ${source} in (${sql.join(STORE_SOURCES.map((s) => sql`${s}`), sql`, `)}) and ${discount} != -${line} then ${line} - ${discount} else ${line} end`;

/** For a query over `receiptItems` joined with `receipts`. */
export const paidItemCents = paidSql(receipts.source, receiptItems.lineTotalCents, receiptItems.discountCents);

/** An order that a mail struck before it was paid (receipts.ts, cancelWaitingOrder): the key is there as long as only that struck it. */
export const cancelledOrder = (receiptId: SQLWrapper) => sql`exists (select 1 from settings where key = 'receipt.cancelled.' || ${receiptId})`;

/**
 * A receipt line that Kompas does not doubt, for a statement that calls receipts `r` and receipt_items `ri`: its product is no guess
 * (needs_review), its receipt adds up and has a date that can be right (check_note), its day is not after `today` (yyyy-MM-dd), and it is no
 * order that was cancelled before it was paid (only a mail order can be; the other lines are not looked up). The one
 * condition under which a line is a price of now: on a shopping list (paidLines) and for "Cheapest now" on a product's page (productPrices).
 */
export const sureLine = (today: string) => sql`(ri.needs_review = 0 and r.check_note is null and r.purchased_at < ${addDays(today, 1)} and (r.source <> 'mail' or not ${cancelledOrder(sql`r.id`)}))`;
