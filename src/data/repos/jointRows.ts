import { sql, type SQL } from 'drizzle-orm';
import type { Db } from '../db';

// The rows of a joint account (C8), as conditions for the statements that have to leave them out. What is paid from it is nobody's debt, and what goes onto it settles nothing
// between the members. This file loads nothing of the app, so that every reader and writer can load it.
const JOINT = sql`(select id from accounts where joint_since is not null)`;
type Alias = 't' | 'newest' | 'transactions';
const col = (alias: Alias, name: string): SQL => sql.raw(`${alias}.${name}`);

/** A row of the bank on a joint account. Never a row that the app books itself (an order paid later): those hang on the first account, whichever that is. */
export const onJoint = (alias: Alias = 't'): SQL => sql`(${col(alias, 'account_id')} in ${JOINT} and ${col(alias, 'source')} <> 'manual')`;
/** A row on any account that goes to a joint one or comes from it, by its number. */
export const withJoint = (alias: Alias = 't'): SQL => sql`(${col(alias, 'counterparty_iban')} is not null and ${col(alias, 'counterparty_iban')} in (select iban from accounts where joint_since is not null and iban is not null))`;
/** The newest bank row of the fixed cost or the income with this id meets `is` (a condition on `transactions newest`). */
export const newestRow = (link: 'commitment_id' | 'income_source_id', id: SQL, is: SQL): SQL =>
  sql`exists (select 1 from transactions newest where newest.id = (select linked.id from transactions linked where ${sql.raw(`linked.${link}`)} = ${id} and linked.source <> 'manual' order by linked.booking_date desc, linked.id desc limit 1) and ${is})`;

/** Of these ids: the bank rows that are on a joint account, and the fixed costs that are one of it: the owner said so, it paid them the last time, or they are what the owner puts on it. One statement. */
export async function jointAmong(db: Db, of: { transactions: readonly number[]; commitments: readonly number[] }): Promise<{ transactions: Set<number>; commitments: Set<number> }> {
  const rows = (await db.values<[string, number]>(sql`select 't', t.id from transactions t where t.id in (select value from json_each(${JSON.stringify(of.transactions)})) and ${onJoint()}
    union all select 'c', c.id from commitments c where c.id in (select value from json_each(${JSON.stringify(of.commitments)})) and (c.on_joint = 1 or exists (select 1 from accounts a where a.joint_since is not null and c.merchant_key = 'iban:' || a.iban)
      or ${newestRow('commitment_id', sql`c.id`, sql`(${onJoint('newest')} or ${withJoint('newest')})`)})`)) as unknown as [string, number][];
  const kind = (k: string) => new Set(rows.filter((r) => r[0] === k).map((r) => Number(r[1])));
  return { transactions: kind('t'), commitments: kind('c') };
}
