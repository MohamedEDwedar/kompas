import { sql, type SQL } from 'drizzle-orm';
import type { Db } from '../db';

// The rows of a joint account (C8), as conditions for the statements that have to leave them out. What is paid from it is nobody's debt, and what goes onto it settles nothing
// between the members. An account that became the owner's alone keeps the day of that: a row booked before it is a joint one for good (J-14), so that nobody is asked to pay back what both
// had paid. This file loads nothing of the app, so that every reader and writer can load it.
const JOINT = sql`(select id from accounts where joint_since is not null)`;
const JOINT_NOW = sql`(select id from accounts where joint_since is not null and joint_until is null)`;
const NUMBERS_NOW = sql`(select iban from accounts where joint_since is not null and joint_until is null and iban is not null)`;
type Alias = 't' | 'newest' | 'transactions';
const col = (alias: Alias, name: string): SQL => sql.raw(`${alias}.${name}`);

/** Marked, and not the owner's alone again. */
export const isJoint = (a: { jointSince: string | null; jointUntil: string | null }): boolean => a.jointSince != null && a.jointUntil == null;
/** There is a joint account now. A condition that names no table. */
export const ANY_JOINT: SQL = sql`exists ${JOINT_NOW}`;

/** A row of the bank on an account that was joint when it was booked, or was marked later. Never a row that the app books itself (an order paid later): those hang on the first account, whichever that is. */
export const onJoint = (alias: Alias = 't'): SQL => sql`(${col(alias, 'account_id')} in ${JOINT} and ${col(alias, 'source')} <> 'manual'
  and not exists (select 1 from accounts ended where ended.id = ${col(alias, 'account_id')} and ended.joint_until <= ${col(alias, 'booking_date')}))`;
/** A row on any account that goes to such an account or comes from it, by its number. */
export const withJoint = (alias: Alias = 't'): SQL => sql`(${col(alias, 'counterparty_iban')} is not null and ${col(alias, 'counterparty_iban')} in (select iban from accounts where joint_since is not null and iban is not null)
  and not exists (select 1 from accounts ended where ended.iban = ${col(alias, 'counterparty_iban')} and ended.joint_until <= ${col(alias, 'booking_date')}))`;
/** A row of the bank on an account that is joint now: the plan goes by it, for that is about what comes. */
export const onJointNow = (alias: Alias = 't'): SQL => sql`(${col(alias, 'account_id')} in ${JOINT_NOW} and ${col(alias, 'source')} <> 'manual')`;
/** The joint accounts count in Left to spend: one switch for all of them, but not for a joint savings account. A condition that names no table. */
export const JOINT_COUNTS: SQL = sql`exists (select 1 from accounts where joint_since is not null and joint_until is null and role <> 'savings' and in_budget = 1)`;
/**
 * Of which kind of account the detector takes a row of `transactions`: 1 a joint one that counts, 2 a joint one that stands aside, 3 my own, and it goes to a joint one; else 0. A row that is linked goes with
 * its cost or income, so that one that moved from the one account to the other stays one series. Where no account was ever marked nothing of it is read.
 */
export const DETECT_AS: SQL = sql`case when not exists (select 1 from accounts where joint_since is not null) then 0
    when coalesce((select c.on_joint from commitments c where c.id = transactions.commitment_id), (select i.on_joint from income_sources i where i.id = transactions.income_source_id), ${onJointNow('transactions')}) then case when ${JOINT_COUNTS} then 1 else 2 end
    when ${withJoint('transactions')} then 3 else 0 end`;
/** The newest bank row of the fixed cost or the income with this id meets `is` (a condition on `transactions newest`). */
export const newestRow = (link: 'commitment_id' | 'income_source_id', id: SQL, is: SQL): SQL =>
  sql`exists (select 1 from transactions newest where newest.id = (select linked.id from transactions linked where ${sql.raw(`linked.${link}`)} = ${id} and linked.source <> 'manual' order by linked.booking_date desc, linked.id desc limit 1) and ${is})`;

/**
 * Of these ids: the bank rows that are on a joint account, and the fixed costs that are one of it now: the owner said so, it paid them the last time, or they are what the owner puts on it. A cost is asked
 * for what comes, so an account that is joint no more says nothing of it. One statement.
 */
export async function jointAmong(db: Db, of: { transactions: readonly number[]; commitments: readonly number[] }): Promise<{ transactions: Set<number>; commitments: Set<number> }> {
  const rows = (await db.values<[string, number]>(sql`select 't', t.id from transactions t where t.id in (select value from json_each(${JSON.stringify(of.transactions)})) and ${onJoint()}
    union all select 'c', c.id from commitments c where c.id in (select value from json_each(${JSON.stringify(of.commitments)})) and ${ANY_JOINT}
      and (c.on_joint = 1 or c.merchant_key in (select 'iban:' || iban from accounts where joint_since is not null and joint_until is null and iban is not null)
        or ${newestRow('commitment_id', sql`c.id`, sql`(${onJointNow('newest')} or newest.counterparty_iban in ${NUMBERS_NOW})`)})`)) as unknown as [string, number][];
  const kind = (k: string) => new Set(rows.filter((r) => r[0] === k).map((r) => Number(r[1])));
  return { transactions: kind('t'), commitments: kind('c') };
}
