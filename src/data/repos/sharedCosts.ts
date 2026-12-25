import { and, eq, sql, type SQL } from 'drizzle-orm';
import type { Db } from '../db';
import { categories, commitments, shareMembers, shareSplits } from '../schema';
import { occurrencesBetween } from '@/engine/occurrence';
import { billOpens, billsOf, debitsOfBills, paidWindowDays } from '@/engine/paidWindow';
import { renormalise } from '@/engine/split';
import { addDays, amsterdamDay } from '@/lib/dateMath';
import type { DefaultSplit } from '@/sharing/defaults';
import { getHousehold } from '@/sharing/repo';
import { withShareLock } from '@/sharing/sync';
import { closeAlerts, raiseAlert } from './alerts';
import { ANY_JOINT, onJoint } from './jointRows';
import { deleteSetting, getSetting, setSetting } from './settings';
import { againFrom, billOf, liveOf, startWindow, stopOn, type SplitRow } from './split';

// The end of a shared fixed cost of mine whose contract is over (3b point 6, G-2, H-3). A contract often runs on, so its last day ends nothing: the debits say it.
// - It was paid before, and then its bills came without a debit: shared no longer, from the first of them, so that nobody owes a part of a bill that never came.
//   A monthly one after two in a row (a debit can fail once), a quarterly or yearly one after its next bill. The Inbox says so once.
// - It is paid after all: the Inbox asks whether to share it again, from that bill on. Never by itself.
// - Nothing can be told, because no debit was ever linked to it (paid from an account that Kompas does not know), or its account shows nothing any more: the Inbox
//   asks once whether it has ended, and it stays shared until the owner says so.
// - A joint account pays it from now on (C8): shared no longer from the first bill that it paid, for that is paid by both. When an account of my own pays again, the Inbox asks.
// What was ended and what the owner keeps are settings of this phone; they go with the household (`share.%`).
const ENDED = 'share.ended.'; // `share.ended.<cost>`: how it was divided, until it is asked about
const KEPT = 'share.kept.'; // `share.kept.<cost>`: the end date the owner said that it goes on after
/** A bank is waited for this long after the days of a bill have passed; then its account is taken to show nothing any more. */
const BEHIND_DAYS = 31;

interface EndedCost { until: string; mode: SplitRow['mode']; percents: Record<string, number> | null; /** A joint account took it over: what that paid since is never shared. */ joint?: boolean }
const markOf = (row: SplitRow, until: string, joint?: boolean): EndedCost => ({ until, mode: row.mode, percents: row.percentsJson ? (JSON.parse(row.percentsJson) as Record<string, number>) : null, ...(joint && { joint }) });
/** The bills after the last day that no debit came for: every one whose days begin after the newest debit, which has paid the last bill before that (engine/paidWindow.ts debitsOfBills). */
const unpaid = (row: SplitRow, endDate: string, last: string | null, today: string): string[] =>
  occurrencesBetween(billOf(row), addDays(endDate, 1), today).filter((d) => d >= row.since! && (last == null || billOpens(d, row.cadence!) > last));

/** Looks at each shared cost past its last day. `said`: the rows it put in the Inbox. For a caller that holds the lock. One select when there is none. */
export async function endExpiredSplits(db: Db, now: Date): Promise<{ ended: number; said: number }> {
  type Found = [splitId: number, costId: number, label: string, endDate: string, last: string | null, shown: string | null];
  const today = amsterdamDay(now), out = { ended: 0, said: 0 };
  const rows = (await db.values<Found>(sql`select s.id, c.id, c.label, c.end_date,
      (select max(t.booking_date) from transactions t where t.commitment_id = c.id and t.amount_cents < 0),
      (select n.booking_date from transactions n where n.source <> 'manual' and n.account_id = (select t.account_id from transactions t where t.commitment_id = c.id and t.amount_cents < 0 order by t.booking_date desc limit 1) order by n.booking_date desc limit 1)
    from share_splits s join commitments c on c.id = s.attached_id
    where s.kind = 'commitment' and s.until is null and s.payer_id = (select my_member_id from share_household limit 1) and c.end_date < ${today}
      and not exists (select 1 from settings k where k.key = ${KEPT} || c.id and k.value = json_quote(c.end_date)) order by s.id`)) as unknown as Found[];
  for (const [splitId, costId, label, endDate, last, shown] of rows) {
    const [row] = await db.select().from(shareSplits).where(eq(shareSplits.id, Number(splitId)));
    if (!row?.since || !row.cadence) continue;
    const monthly = row.cadence === 'monthly', missed = unpaid(row, endDate, last, addDays(today, -1)), bill = missed[monthly ? 1 : 0];
    const said = { commitmentId: Number(costId), label }, route = `/plan/fixed/${costId}`;
    const over = bill && addDays(bill, paidWindowDays(row.cadence)); // the last day on which that bill can still be paid
    if (last != null && (!over || today <= over)) continue;
    if (last != null && (shown && shown < today ? shown : today) > over!) {
      await stopOn(db, row, missed[0], now);
      await setSetting(db, `${ENDED}${costId}`, markOf(row, missed[0]));
      if (await raiseAlert(db, { kind: 'share_ended', dedupeKey: `share_ended:${costId}:${missed[0]}`, severity: 'info', payload: { ...said, cadence: row.cadence }, scheduleAt: null, route }, now)) out.said++;
      out.ended++;
    } else if (last == null || today > addDays(over!, BEHIND_DAYS)) {
      if (await raiseAlert(db, { kind: 'share_end_question', dedupeKey: `share_end_question:${costId}:${endDate}`, severity: 'info', payload: { ...said, endDate, last }, scheduleAt: null, route }, now)) out.said++;
    }
  }
  return out;
}

type Window = SplitRow & { since: string; cadence: NonNullable<SplitRow['cadence']> };
interface PaidBill { due: string; /** The window that shares it. */ window: Window | null; /** The debit that paid it, null while nobody saw one. `joint`: on an account that was joint then, or was marked later. */ debit: { day: string; joint: boolean } | null }
/** The bills of a shared cost of mine from its first window up to the coming days, the oldest first, each with the debit that paid it (engine/paidWindow.ts debitsOfBills). */
async function billsPaid(db: Db, costId: number, today: string): Promise<PaidBill[]> {
  const windows = (await db.select().from(shareSplits).where(and(eq(shareSplits.kind, 'commitment'), eq(shareSplits.attachedId, costId)))).flatMap((w) => (w.since && w.cadence ? [{ ...w, since: w.since, cadence: w.cadence }] : []));
  if (!windows.length) return [];
  const first = windows.reduce((a, w) => (w.since < a ? w.since : a), windows[0].since), days = paidWindowDays('yearly');
  const debits = ((await db.values<[string, number, number]>(sql`select t.booking_date, -t.amount_cents, ${onJoint()} from transactions t where t.commitment_id = ${costId} and t.amount_cents < 0 and t.booking_date >= ${addDays(first, -days)}
    order by t.booking_date, t.id`)) as unknown as [string, number, number][]).map(([day, cents, joint]) => ({ day, cents: Number(cents), joint: !!joint }));
  const bills = billsOf<Window>(windows, first, addDays(today, days)), paid = debitsOfBills(debits, bills);
  return bills.map((b) => ({ due: b.due, window: b.window, debit: paid.get(b) ?? null })).sort((a, b) => a.due.localeCompare(b.due));
}
interface JointCost {
  id: number;
  label: string;
  /** The day the account that paid it was marked; null: none of its debits is on such an account. */
  since: string | null;
  /** That account is joint now, and not the owner's alone again. */
  now: boolean;
  /** The plan has it as one of the joint account: the owner said so (M-10), or that account paid it last (jointPlan.ts). */
  said: boolean;
}
/** The costs of mine that have a window (`live`: one that runs) and are the joint account's: it paid one of their bills, or the owner said so. */
async function costsOfJoint(db: Db, live: boolean): Promise<JointCost[]> {
  const rows = (await db.values<[number, string, number, string]>(sql`select c.id, c.label, c.on_joint = 1 and ${ANY_JOINT}, (select json_array(min(a.joint_since), max(a.joint_until is null)) from transactions t cross join accounts a on a.id = t.account_id
        where t.commitment_id = c.id and t.amount_cents < 0 and ${onJoint()})
    from (select distinct attached_id as id from share_splits where kind = 'commitment' and attached_id is not null and payer_id = (select my_member_id from share_household limit 1)${live ? sql` and until is null` : sql``}) s
    cross join commitments c on c.id = s.id order by c.id`)) as unknown as [number, string, number, string][];
  return rows.map(([id, label, said, paid]) => { const [since, now] = JSON.parse(paid) as [string | null, number | null]; return { id: Number(id), label, since, now: !!now, said: !!said }; }).filter((c) => c.said || c.since != null);
}

/**
 * A shared cost of mine that a joint account pays: nobody owes a part of what both pay. It is shared no longer from the first bill that account paid since it was marked; when it had
 * paid the last one already, from the day of the mark; and when only the owner says that it pays the cost, from today (what was shared before that is the owner's to take back: endJointBills).
 * `said`: the rows it put in the Inbox. For a caller that holds the lock.
 */
export async function endCostsOfJoint(db: Db, now: Date): Promise<{ ended: number; said: number }> {
  const today = amsterdamDay(now), out = { ended: 0, said: 0 };
  for (const { id, label, since, now: still, said } of await costsOfJoint(db, true)) {
    const row = await liveOf(db, id), bills = await billsPaid(db, id, today);
    if (!row?.since) continue;
    const taken = since ? bills.find((b) => b.window?.id === row.id && b.debit?.joint && b.debit.day >= since)?.due : undefined;
    const until = taken ?? (still && bills.filter((b) => b.debit).at(-1)?.debit?.joint ? since : said ? today : null);
    if (!until) continue;
    await stopOn(db, row, until, now);
    await setSetting(db, `${ENDED}${id}`, markOf(row, until, true));
    if (await raiseAlert(db, { kind: 'share_ended', dedupeKey: `share_ended:${id}:${until}`, severity: 'info', payload: { commitmentId: id, label, cadence: row.cadence, reason: 'joint' }, scheduleAt: null, route: `/plan/fixed/${id}` }, now)) out.said++;
    out.ended++;
  }
  return out;
}

/** A bill of a shared cost of mine that is shared though the joint account paid it. */
export interface JointBill { costId: number; due: string }
/** All of them. When only the owner said that the joint account pays the cost, also those behind us that no debit was seen for. */
export async function jointBills(db: Db, now: Date): Promise<JointBill[]> {
  const today = amsterdamDay(now), out: JointBill[] = [];
  for (const { id, since, said } of await costsOfJoint(db, false)) {
    for (const b of await billsPaid(db, id, today)) if (b.window && (b.debit ? b.debit.joint : said && since == null && b.due < today)) out.push({ costId: id, due: b.due });
  }
  return out;
}
/**
 * The owner takes these back (M-9): the window ends at the first of them, and the bills after it that are not among them are shared again as they were, from the next one on. For a caller that
 * holds the lock and has ended the live ones (endCostsOfJoint).
 */
export async function endJointBills(db: Db, back: readonly JointBill[], now: Date): Promise<void> {
  for (const costId of new Set(back.map((b) => b.costId))) {
    const over = new Set(back.filter((b) => b.costId === costId).map((b) => b.due)), bills = await billsPaid(db, costId, amsterdamDay(now));
    for (const window of new Set(bills.flatMap((b) => (b.window ? [b.window] : [])))) {
      const days = bills.filter((b) => b.window === window).map((b) => b.due), first = days.findIndex((d) => over.has(d));
      if (first < 0) continue;
      await stopOn(db, window, days[first], now);
      for (let i = first; i < days.length; i++) {
        if (over.has(days[i]) || !over.has(days[i - 1])) continue; // only where it goes on after one that was taken back
        await againFrom(db, window, days[i], days.slice(i).find((d) => over.has(d)) ?? window.until, now);
      }
    }
  }
}

/**
 * The first debit that paid a cost again after it ended, and the bill it paid: the last one whose days had begun. `debits`: their days, without those of a joint account: what that
 * pays is never shared again.
 */
function paidAgain(c: Parameters<typeof billOf>[0], until: string, debits: readonly string[]): { day: string; bill: string } | null {
  const days = paidWindowDays(c.cadence!), day = debits.filter((d) => d >= addDays(until, -days)).sort()[0];
  return day ? { day, bill: occurrencesBetween(billOf(c), until, addDays(day, days)).at(-1) ?? until } : null;
}
const OWN_DEBITS = (cost: SQL): SQL => sql`(select json_group_array(t.booking_date) from transactions t where t.commitment_id = ${cost} and t.amount_cents < 0 and not ${onJoint()})`;

/**
 * The questions about a shared cost: asks when one that ended is paid after all, and closes what holds no more (it is shared again, shared no longer, or paid since). How
 * many rows of the Inbox changed. For a caller that holds the lock.
 */
export async function followEndedCosts(db: Db, now: Date): Promise<number> {
  type Marked = [costId: number, value: string, label: string | null, active: number | null, live: number, debits: string];
  const marks = (await db.values<Marked>(sql`select m.cost, m.value, c.label, c.active, exists (select 1 from share_splits s where s.kind = 'commitment' and s.attached_id = m.cost and s.until is null),
      ${OWN_DEBITS(sql`m.cost`)}
    from (select cast(substr(key, ${ENDED.length + 1}) as integer) as cost, value from settings where key >= ${ENDED} and key < ${ENDED.slice(0, -1) + '/'}) m left join commitments c on c.id = m.cost`)) as unknown as Marked[];
  let changed = 0;
  for (const [cost, value, label, active, live, debits] of marks) {
    if (live || !active) { await deleteSetting(db, `${ENDED}${cost}`); continue; }
    const { until } = JSON.parse(value) as EndedCost;
    const [c] = await db.select({ cadence: commitments.cadence, dueDay: commitments.dueDay, dueMonth: commitments.dueMonth }).from(commitments).where(eq(commitments.id, Number(cost)));
    const again = paidAgain(c, until, JSON.parse(debits) as string[]);
    if (again && await raiseAlert(db, { kind: 'share_again_question', dedupeKey: `share_again_question:${cost}:${until}`, severity: 'info', payload: { commitmentId: Number(cost), label, ...again }, scheduleAt: null, route: `/plan/fixed/${cost}` }, now)) changed++;
  }
  const over = (await db.values<[string]>(sql`select a.dedupe_key from alerts a where a.acknowledged_at is null and a.kind in ('share_end_question', 'share_again_question')
      and (a.kind = 'share_again_question') = exists (select 1 from share_splits s join commitments c on c.id = s.attached_id where s.kind = 'commitment' and s.until is null and s.attached_id = json_extract(a.payload_json, '$.commitmentId')
        and (a.kind = 'share_again_question' or (c.end_date = json_extract(a.payload_json, '$.endDate')
          and (select max(t.booking_date) from transactions t where t.commitment_id = c.id and t.amount_cents < 0) is json_extract(a.payload_json, '$.last'))))`)) as unknown as [string][];
  await closeAlerts(db, over.map(([key]) => key), now);
  return changed + over.length;
}

/** Shares a cost that the app ended again, from `bill` on and never before the day it ended. False when the app ended none. For a caller that holds the lock and has seen that it has no live window. */
async function resume(db: Db, costId: number, o: { bill?: string; split?: DefaultSplit }, now: Date): Promise<boolean> {
  const h = await getHousehold(db);
  const [mark] = (await db.values<[string]>(sql`select value from settings where key = ${`${ENDED}${costId}`}`)) as unknown as [string][];
  if (!h || !mark) return false;
  const was = JSON.parse(mark[0]) as EndedCost;
  const mode = o.split?.mode ?? was.mode, percents = o.split ? (o.split.mode === 'custom' ? o.split.percents : null) : was.percents;
  const [c] = await db.select({ c: commitments, categoryKey: categories.key }).from(commitments).innerJoin(categories, eq(categories.id, commitments.categoryId)).where(and(eq(commitments.id, costId), eq(commitments.active, 1)));
  const ids = (await db.select({ id: shareMembers.id }).from(shareMembers).where(sql`${shareMembers.removedAt} is null`)).map((m) => m.id);
  if (c && ids.length > 1) {
    await startWindow(db, {
      kind: 'commitment', attachedId: costId, label: c.c.label, amountCents: c.c.amountCents, payerId: h.myMemberId, mode, percents: mode === 'custom' && percents ? renormalise(percents, ids) : null,
      since: o.bill && o.bill > was.until ? o.bill : was.until, cadence: c.c.cadence, dueDay: c.c.dueDay, dueMonth: c.c.dueMonth, categoryKey: c.categoryKey,
    }, now);
  }
  await deleteSetting(db, `${ENDED}${costId}`);
  return true;
}

/** "Yes": shared again from that bill on, divided as it was, among the members of now. Does nothing when it is shared by then, so that a second tap adds nothing. */
export const shareAgain = (db: Db, costId: number, bill: string, now: Date): Promise<void> => withShareLock(async () => {
  if (!(await liveOf(db, costId))) await resume(db, costId, { bill }, now);
});
/**
 * The owner's own switch, on a cost that the app ended (I-5): shared again from the day it ended, so that no bill in between is lost, and kept after this last day. The bank cannot
 * tell a contract that is over from one that is paid from an account Kompas does not know; the owner can. False when the app ended none. For a caller that holds the lock.
 */
export async function switchedOnAgain(db: Db, costId: number, split: DefaultSplit | undefined, now: Date): Promise<boolean> {
  const mark = await getSetting<EndedCost>(db, `${ENDED}${costId}`);
  let bill: string | undefined;
  if (mark?.joint) { // the bills in between were paid by both: from the first one that my own account paid again
    const [c] = await db.select({ cadence: commitments.cadence, dueDay: commitments.dueDay, dueMonth: commitments.dueMonth }).from(commitments).where(eq(commitments.id, costId));
    const [r] = (await db.values<[string]>(sql`select ${OWN_DEBITS(sql`${costId}`)}`)) as unknown as [string][];
    bill = (c && paidAgain(c, mark.until, JSON.parse(r[0]) as string[])?.bill) ?? amsterdamDay(now);
  }
  if (!(await resume(db, costId, { bill, split }, now))) return false;
  const [c] = await db.select({ endDate: commitments.endDate }).from(commitments).where(eq(commitments.id, costId));
  if (c?.endDate) await keepShared(db, costId, c.endDate);
  return true;
}
/** "No": it stays the payer's, and is not asked about again. */
export const leaveEnded = (db: Db, costId: number): Promise<void> => deleteSetting(db, `${ENDED}${costId}`);

/** "Stop sharing" of a cost whose end nobody saw: from the first bill after its last day that no debit came for, else from today. */
export const stopEnded = (db: Db, costId: number, now: Date): Promise<void> => withShareLock(async () => {
  const row = await liveOf(db, costId);
  if (!row?.since || !row.cadence) return;
  const [c] = await db.select({ endDate: commitments.endDate, last: sql<string | null>`(select max(t.booking_date) from transactions t where t.commitment_id = ${commitments.id} and t.amount_cents < 0)` }).from(commitments).where(eq(commitments.id, costId));
  const today = amsterdamDay(now);
  await stopOn(db, row, (c?.endDate && unpaid(row, c.endDate, c.last, today)[0]) || today, now);
});
/** "Keep": it goes on after this last day, whatever the bank shows. Another end date is asked about anew. */
export const keepShared = (db: Db, costId: number, endDate: string): Promise<void> => setSetting(db, `${KEPT}${costId}`, endDate);
