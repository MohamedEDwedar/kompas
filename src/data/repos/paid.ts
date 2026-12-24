import { sql, type SQLWrapper } from 'drizzle-orm';
import { allDescriptors } from '@/integrations/receipts/descriptors';
import { receiptItems, receipts } from '../schema';

// `paidCents` (match/receiptValidate) in SQL, for the readers that select or sum receipt lines: what a line cost.
const STORE_SOURCES = allDescriptors().filter((d) => d.kind === 'store').map((d) => d.id);

export const paidSql = (source: SQLWrapper, line: SQLWrapper, discount: SQLWrapper) =>
  sql<number>`case when ${source} in (${sql.join(STORE_SOURCES.map((s) => sql`${s}`), sql`, `)}) and ${discount} != -${line} then ${line} - ${discount} else ${line} end`;

/** For a query over `receiptItems` joined with `receipts`. */
export const paidItemCents = paidSql(receipts.source, receiptItems.lineTotalCents, receiptItems.discountCents);
