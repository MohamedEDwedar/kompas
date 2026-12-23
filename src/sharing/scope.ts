// src/sharing/scope.ts
import { sql, type SQL } from 'drizzle-orm';
import type { Db } from '@/data/db';

// Money's Mine / Shared / All (spec section 5). Today a transaction is shared when its fixed cost has a split window
// covering its booking date, or when it is the debit of a purchase with a split. C8 adds the switch on a transaction and a
// receipt: it extends SHARED_TX here and nothing else. Amounts stay full (your share is C8's arithmetic).
export type Scope = 'all' | 'mine' | 'shared';

/** A condition on a transaction aliased `t`. */
export const SHARED_TX: SQL = sql`(
  exists (select 1 from share_splits s where s.kind = 'commitment' and s.attached_id = t.commitment_id and s.since <= t.booking_date and (s.until is null or t.booking_date < s.until))
  or exists (select 1 from purchases p join share_splits s on s.kind = 'purchase' and s.attached_id = p.id where p.transaction_id = t.id))`;

export function scopeSql(scope: Scope): SQL {
  return scope === 'shared' ? sql`and ${SHARED_TX}` : scope === 'mine' ? sql`and not ${SHARED_TX}` : sql``;
}

/** The filter is shown only when this phone is in a household. */
export async function householdOn(db: Db): Promise<boolean> {
  const [r] = (await db.values<[number]>(sql`select exists(select 1 from share_household)`)) as unknown as [number][];
  return Number(r?.[0] ?? 0) === 1;
}
