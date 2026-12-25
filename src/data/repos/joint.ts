import { eq, inArray, sql } from 'drizzle-orm';
import { amsterdamDay } from '@/lib/dateMath';
import { isBusinessName } from '@/normalise/merchant';
import { atomic } from '../atomic';
import type { Db } from '../db';
import { accounts } from '../schema';
import { countsTogether } from './bankConnections';
import { forgetAccount } from './settleRows';

// The joint account (C8): the owner says that an account is one of the two together. It is then a pot of its own: nobody owes anybody for what is paid from it. The day it was
// marked is kept, because what was shared on it before that day is only taken back when the owner says so (sharing/joint.ts).

/**
 * Whether it counts in Left to spend when the owner said nothing (D-9): only when a salary is seen on it, and no regular income on any other account. Not knowing an income yet is
 * no reason: Left to spend would then hold money that is for both. What a person puts on it every month is no salary.
 */
async function salaryOnJoint(db: Db, accountId: number): Promise<boolean> {
  const rows = (await db.values<[string | null, string | null, number]>(sql`select i.detected_json, t.counterparty_name, t.account_id = ${accountId} or t.account_id in (select id from accounts where joint_since is not null)
    from income_sources i join transactions t on t.id = (select x.id from transactions x where x.income_source_id = i.id and x.amount_cents > 0 order by x.booking_date desc, x.id desc limit 1)
    where i.confirmed = 1 and i.active = 1 and i.cadence in ('monthly', 'fourweekly')`)) as unknown as [string | null, string | null, number][];
  const salary = (json: string | null, payer: string | null): boolean => {
    try { if ((JSON.parse(json ?? 'null') as { kind?: string } | null)?.kind === 'salary') return true; } catch { /* unreadable: the name decides */ }
    return isBusinessName(payer ?? '');
  };
  return rows.every((r) => !!r[2]) && rows.some(([json, payer]) => salary(json, payer));
}

/** Whether to ask the owner if there is a joint account. */
export const askJoint = async (_db: Db): Promise<boolean> => false; // not built yet
/** "We don't have one". */
export const noJoint = async (_db: Db): Promise<void> => {}; // not built yet

/**
 * Marks an account as one of the two together, or (`on` false) as an account of the owner alone again, which counts. `counts`: what the owner chose; left out, a joint account that is
 * there already decides, for one switch goes for all of them, else salaryOnJoint. A joint savings account has no such choice. Its number is no member's own any more.
 */
export async function setJoint(db: Db, accountId: number, on: boolean, now: Date, o: { counts?: boolean; /** With `on` false: it never was one. */ never?: boolean } = {}): Promise<void> {
  const all = await db.select({ id: accounts.id, iban: accounts.iban, role: accounts.role, inBudget: accounts.inBudget, jointSince: accounts.jointSince }).from(accounts);
  const account = all.find((a) => a.id === accountId);
  if (!account || (!on && account.jointSince == null)) return;
  const savings = account.role === 'savings';
  if (!on) {
    await db.update(accounts).set({ jointSince: null, ...(!savings && { inBudget: 1 }) }).where(eq(accounts.id, accountId));
    return;
  }
  const before = account.jointSince != null ? account : all.find((a) => a.jointSince != null && a.role !== 'savings');
  const counts = savings ? null : o.counts ?? (before ? before.inBudget === 1 : await salaryOnJoint(db, accountId));
  const together = counts == null ? [] : [...new Set([accountId, ...countsTogether(all, before?.id ?? accountId)])];
  await atomic(db, async () => {
    if (account.jointSince == null) await db.update(accounts).set({ jointSince: amsterdamDay(now) }).where(eq(accounts.id, accountId));
    if (together.length) await db.update(accounts).set({ inBudget: counts ? 1 : 0 }).where(inArray(accounts.id, together));
  });
  if (account.iban) await forgetAccount(db, account.iban);
}
