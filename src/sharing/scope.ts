// src/sharing/scope.ts
import { sql, type SQL } from 'drizzle-orm';
import type { Db } from '@/data/db';

// Money's Mine / Shared / All (spec section 5). Today a transaction is shared when its fixed cost has a split window
// covering its booking date (the window ends on `until` or the day the payer was removed, as in yourShare.ts), or when it
// is the bank row of a purchase with a split: its own debit, or the one its receipt is linked to. Amounts stay full here;
// your share of them is in data/repos/myShare.ts.
export type Scope = 'all' | 'mine' | 'shared';

// The Amsterdam day of `m.removed_at` (a UTC instant), as amsterdamDay gives it: UTC+2 from the last Sunday of March 01:00 UTC to the
// last Sunday of October 01:00 UTC, else UTC+1. 'weekday 0' moves on to a Sunday, so from the 25th it finds the last one of the month.
const REMOVED_DAY: SQL = sql.raw(`date(m.removed_at, case
  when datetime(m.removed_at) >= datetime(m.removed_at, 'start of year', '+2 months', '+24 days', 'weekday 0', '+1 hour')
    and datetime(m.removed_at) < datetime(m.removed_at, 'start of year', '+9 months', '+24 days', 'weekday 0', '+1 hour')
  then '+2 hours' else '+1 hour' end)`);

/**
 * The bank row of the purchase `p`: its own, else the debit its receipt is linked to. Worked out when it is read, so a debit that comes after the
 * receipt was shared, and a link the owner moves, need no write. The one place that says it, for Money's Shared below and for
 * your share (data/repos/myShare.ts); getPurchaseByTransaction (data/repos/purchases.ts) is the way back.
 */
export const BANK_ROW = sql`coalesce(p.transaction_id, (select r.transaction_id from receipts r where r.id = p.receipt_id))`;

// The purchases of this phone that somebody shares now, their corrections counted in: not one that was shared and is no longer, or that came back in
// full. Read once per statement: every split is added up in one pass.
export const SHARED_NOW = sql`(select c.attached_id as pid from share_splits c left join json_each(case when json_valid(c.shares_json) then c.shares_json else '{}' end) j
    where c.kind in ('purchase', 'correction') and c.attached_id is not null group by c.attached_id having coalesce(sum(case when j.key <> c.payer_id then j.value end), 1) > 0)`;

/** A condition on a transaction aliased `t`. */
export const SHARED_TX: SQL = sql`(
  exists (select 1 from share_splits s where s.kind = 'commitment' and s.attached_id = t.commitment_id and s.since <= t.booking_date and (s.until is null or t.booking_date < s.until)
    and not exists (select 1 from share_members m where m.id = s.payer_id and m.removed_at is not null and t.booking_date >= ${REMOVED_DAY}))
  or t.id in (select ${BANK_ROW} from ${SHARED_NOW} x join purchases p on p.id = x.pid where ${BANK_ROW} is not null))`; // a null in the list would empty Mine

/** The same for a receipt aliased `r`: its debit is shared, or it was shared itself and has no debit yet. */
export const SHARED_RECEIPT: SQL = sql`(exists (select 1 from transactions t where t.id = r.transaction_id and ${SHARED_TX})
  or r.id in (select p.receipt_id from ${SHARED_NOW} x join purchases p on p.id = x.pid where p.transaction_id is null and p.receipt_id is not null))`;

export function scopeSql(scope: Scope): SQL {
  return scope === 'shared' ? sql`and ${SHARED_TX}` : scope === 'mine' ? sql`and not ${SHARED_TX}` : sql``;
}

/** The filter is shown only when this phone is in a household. */
export async function householdOn(db: Db): Promise<boolean> {
  const [r] = (await db.values<[number]>(sql`select exists(select 1 from share_household)`)) as unknown as [number][];
  return Number(r?.[0] ?? 0) === 1;
}
