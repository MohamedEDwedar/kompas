import { sql, type SQL } from 'drizzle-orm';
import type { Db } from '../db';

// The rows of a joint account (C8), as conditions for the statements that have to leave them out. What is paid from it is nobody's debt, and what goes onto it settles nothing
// between the members. This file loads nothing of the app, so that every reader and writer can load it.
const JOINT = sql`(select id from accounts where joint_since is not null)`;
type Alias = 't' | 'x' | 'y' | 'transactions';
const col = (alias: Alias, name: string): SQL => sql.raw(`${alias}.${name}`);

/** A row of the bank on a joint account. Never a row that the app books itself (an order paid later): those hang on the first account, whichever that is. */
export const onJoint = (alias: Alias = 't'): SQL => sql`(${col(alias, 'source')} <> 'manual' and ${col(alias, 'account_id')} in ${JOINT})`;
/** A row on any account that goes to a joint one or comes from it, by its number. */
export const withJoint = (alias: Alias = 't'): SQL => sql`(${col(alias, 'counterparty_iban')} is not null and ${col(alias, 'counterparty_iban')} in (select iban from accounts where joint_since is not null and iban is not null))`;
/** The newest bank row of the fixed cost or the income with this id meets `is` (a condition on `transactions y`). */
export const newestRow = (link: 'commitment_id' | 'income_source_id', id: SQL, is: SQL): SQL =>
  sql`exists (select 1 from transactions y where y.id = (select x.id from transactions x where ${col('x', link)} = ${id} and x.source <> 'manual' order by x.booking_date desc, x.id desc limit 1) and ${is})`;

/**
 * Whether a fixed cost is one of the joint account: the owner said so, or the account paid it the last time, or it is itself what the owner puts on that account. Half of any of
 * these is nobody's debt. One statement.
 */
export async function isJointCost(db: Db, commitmentId: number): Promise<boolean> {
  const [r] = (await db.values<[number]>(sql`select c.on_joint = 1 or exists (select 1 from accounts a where a.joint_since is not null and c.merchant_key = 'iban:' || a.iban)
      or ${newestRow('commitment_id', sql`c.id`, sql`(${onJoint('y')} or ${withJoint('y')})`)} from commitments c where c.id = ${commitmentId}`)) as unknown as [number][];
  return !!r?.[0];
}
