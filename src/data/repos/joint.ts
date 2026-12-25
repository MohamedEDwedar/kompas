import { eq, inArray, sql } from 'drizzle-orm';
import { amsterdamDay } from '@/lib/dateMath';
import { atomic } from '../atomic';
import type { Db } from '../db';
import { accounts } from '../schema';
import { countsTogether } from './bankConnections';
import { followMain } from './jointMain';
import { giveBack, isSalary, takeApart, takeTyped } from './jointPlan';
import { isJoint } from './jointRows';
import { linkRecurringTransactions } from './planWrite';
import { getSetting, setSetting } from './settings';
import { forgetAccount } from './settleRows';

// The joint account (C8): the owner says that an account is one of the two together. It is then a pot of its own: nobody owes anybody for what is paid from it. The day it was
// marked is kept, because what was shared on it before that day is only taken back when the owner says so (sharing/joint.ts), and so is the day it became the owner's alone again.

const ASKED = 'share.joint.asked'; // the owner has answered whether there is one; it goes with the household (`share.%`) and with the accounts (services/reset.ts)
const COUNT = 'joint.count.'; // `joint.count.<account>`: whether it counted before the mark, and while it was joint; it goes with the accounts
interface Counted { before: number; during?: number; /** The costs typed by hand that were the joint account's when the mark went off. */ typed?: number[] }

/** Whether to ask the owner if there is a joint account: in a household, once there is a current account on this phone, until it is answered. */
export async function askJoint(db: Db): Promise<boolean> {
  const [r] = (await db.values<[number]>(sql`select exists (select 1 from share_household) and exists (select 1 from accounts where role = 'current') and not exists (select 1 from settings where key = ${ASKED})`)) as unknown as [number][];
  return !!r[0];
}
/** "We don't have one". */
export const noJoint = (db: Db): Promise<void> => setSetting(db, ASKED, true);

/**
 * Whether it counts in Left to spend when the owner said nothing (D-9): only when a salary is seen on it, and no regular income on any other account. Not knowing an income yet is
 * no reason: Left to spend would then hold money that is for both. An income that no bank row was found for is one elsewhere (M-11). What a person puts on it every month is no salary.
 */
async function salaryOnJoint(db: Db, accountId: number): Promise<boolean> {
  const rows = (await db.values<[string | null, string | null, number | null]>(sql`select i.detected_json, t.counterparty_name, t.account_id = ${accountId} or t.account_id in (select id from accounts where joint_since is not null and joint_until is null)
    from income_sources i left join transactions t on t.id = (select x.id from transactions x where x.income_source_id = i.id and x.amount_cents > 0 order by x.booking_date desc, x.id desc limit 1)
    where i.confirmed = 1 and i.active = 1 and i.cadence in ('monthly', 'fourweekly')`)) as unknown as [string | null, string | null, number | null][];
  const kind = (json: string | null): string | undefined => { try { return (JSON.parse(json ?? 'null') as { kind?: string } | null)?.kind; } catch { return undefined; } }; // unreadable: the name decides
  return rows.every((r) => !!r[2]) && rows.some(([json, payer]) => isSalary(kind(json), payer));
}

/**
 * Marks an account as one of the two together, or (`on` false) as an account of the owner alone from today, which counts; what was booked on it before stays joint. Marked by mistake, that is
 * unmarked on the same day or when the owner says that it `never` was one: nothing is left of the mark, and it counts as it did before. Marked again on the day it was unmarked: as if that had not been.
 * `counts`: what the owner chose; left out, a joint account that is there already decides, for one switch goes for all of them, else salaryOnJoint. A joint savings account has no such choice.
 * Its number is no member's own any more. The plan follows: which costs and incomes are of it (jointPlan.ts), and the main income (jointMain.ts).
 */
export async function setJoint(db: Db, accountId: number, on: boolean, now: Date, o: { counts?: boolean; never?: boolean } = {}): Promise<void> {
  const all = await db.select({ id: accounts.id, iban: accounts.iban, role: accounts.role, inBudget: accounts.inBudget, jointSince: accounts.jointSince, jointUntil: accounts.jointUntil }).from(accounts);
  const account = all.find((a) => a.id === accountId);
  if (!account || (!on && (account.jointSince == null || (!isJoint(account) && !o.never)))) return;
  const today = amsterdamDay(now), savings = account.role === 'savings', key = `${COUNT}${accountId}`, counted = await getSetting<Counted>(db, key);
  if (!on) {
    const mistake = o.never || account.jointSince === today;
    await db.update(accounts).set({ ...(mistake ? { jointSince: null, jointUntil: null } : { jointUntil: today }), ...(!savings && { inBudget: mistake ? counted?.before ?? 1 : 1 }) }).where(eq(accounts.id, accountId));
    const typed = await giveBack(db, mistake);
    await setSetting(db, key, { before: counted?.before ?? 1, during: account.inBudget, typed } satisfies Counted);
    await linkRecurringTransactions(db);
    await followMain(db);
    return;
  }
  const undone = account.jointUntil === today, before = isJoint(account) ? account : all.find((a) => isJoint(a) && a.role !== 'savings');
  const counts = savings ? null : o.counts ?? (before ? before.inBudget === 1 : undone && counted?.during != null ? counted.during === 1 : await salaryOnJoint(db, accountId));
  const together = counts == null ? [] : [...new Set([accountId, ...countsTogether(all, before?.id ?? accountId)])];
  await atomic(db, async () => {
    if (!isJoint(account)) {
      if (!undone) await setSetting(db, key, { before: account.inBudget } satisfies Counted);
      await db.update(accounts).set(undone ? { jointUntil: null } : { jointSince: today, jointUntil: null }).where(eq(accounts.id, accountId));
    }
    if (together.length) await db.update(accounts).set({ inBudget: counts ? 1 : 0 }).where(inArray(accounts.id, together));
    await setSetting(db, ASKED, true);
  });
  if (account.iban) await forgetAccount(db, account.iban);
  if (!isJoint(account)) {
    await takeApart(db);
    if (undone && counted?.typed) await takeTyped(db, counted.typed);
    await linkRecurringTransactions(db);
  }
  await followMain(db);
}
