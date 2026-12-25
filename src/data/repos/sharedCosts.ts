import { and, eq, sql } from 'drizzle-orm';
import type { Db } from '../db';
import { categories, commitments, shareMembers, shareSplits } from '../schema';
import { occurrencesBetween } from '@/engine/occurrence';
import { billOpens, paidWindowDays } from '@/engine/paidWindow';
import { renormalise } from '@/engine/split';
import { addDays, amsterdamDay } from '@/lib/dateMath';
import { noDebtRule } from '@/sharing/debt';
import type { DefaultSplit } from '@/sharing/defaults';
import { getHousehold } from '@/sharing/repo';
import { withShareLock } from '@/sharing/sync';
import { closeAlerts, raiseAlert } from './alerts';
import { deleteSetting, getSetting, setSetting } from './settings';
import { billOf, liveOf, startWindow, stopOn, type SplitRow } from './split';

// The end of a shared fixed cost of mine whose contract is over (3b point 6, G-2, H-3). A contract often runs on, so its last day ends nothing: the debits say it.
// - It was paid before, and then its bills came without a debit: shared no longer, from the first of them, so that nobody owes a part of a bill that never came.
//   A monthly one after two in a row (a debit can fail once), a quarterly or yearly one after its next bill. The Inbox says so once.
// - It is paid after all: the Inbox asks whether to share it again, from that bill on. Never by itself.
// - Nothing can be told, because no debit was ever linked to it (paid from an account that Kompas does not know), or its account shows nothing any more: the Inbox
//   asks once whether it has ended, and it stays shared until the owner says so.
// What was ended and what the owner keeps are settings of this phone; they go with the household (`share.%`).
const ENDED = 'share.ended.'; // `share.ended.<cost>`: how it was divided, until it is asked about
const KEPT = 'share.kept.'; // `share.kept.<cost>`: the end date the owner said that it goes on after
/** A bank is waited for this long after the days of a bill have passed; then its account is taken to show nothing any more. */
const BEHIND_DAYS = 31;

export interface EndedCost { /** The first day it was shared no longer. */ until: string; mode: SplitRow['mode']; percents: Record<string, number> | null }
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
      await setSetting(db, `${ENDED}${costId}`, { until: missed[0], mode: row.mode, percents: row.percentsJson ? JSON.parse(row.percentsJson) : null } satisfies EndedCost);
      if (await raiseAlert(db, { kind: 'share_ended', dedupeKey: `share_ended:${costId}:${missed[0]}`, severity: 'info', payload: { ...said, cadence: row.cadence }, scheduleAt: null, route }, now)) out.said++;
      out.ended++;
    } else if (last == null || today > addDays(over!, BEHIND_DAYS)) {
      if (await raiseAlert(db, { kind: 'share_end_question', dedupeKey: `share_end_question:${costId}:${endDate}:${last ?? ''}`, severity: 'info', payload: { ...said, endDate, last }, scheduleAt: null, route }, now)) out.said++;
    }
  }
  return out;
}

/**
 * The questions about a shared cost: asks when one that ended is paid after all, and closes what holds no more (it is shared again, shared no longer, or paid since). How
 * many rows of the Inbox changed. For a caller that holds the lock.
 */
export async function followEndedCosts(db: Db, now: Date): Promise<number> {
  type Marked = [costId: number, value: string, label: string | null, active: number | null, live: number, debits: string];
  const marks = (await db.values<Marked>(sql`select m.cost, m.value, c.label, c.active, exists (select 1 from share_splits s where s.kind = 'commitment' and s.attached_id = m.cost and s.until is null),
      (select json_group_array(t.booking_date) from transactions t where t.commitment_id = m.cost and t.amount_cents < 0)
    from (select cast(substr(key, ${ENDED.length + 1}) as integer) as cost, value from settings where key >= ${ENDED} and key < ${ENDED.slice(0, -1) + '/'}) m left join commitments c on c.id = m.cost`)) as unknown as Marked[];
  const noDebt = await noDebtRule(db);
  let changed = 0;
  for (const [cost, value, label, active, live, debits] of marks) {
    if (live || !active || noDebt({ commitmentId: Number(cost) })) { await deleteSetting(db, `${ENDED}${cost}`); continue; }
    const { until } = JSON.parse(value) as EndedCost;
    const [c] = await db.select({ cadence: commitments.cadence, dueDay: commitments.dueDay, dueMonth: commitments.dueMonth }).from(commitments).where(eq(commitments.id, Number(cost)));
    const days = paidWindowDays(c.cadence), day = (JSON.parse(debits) as string[]).filter((d) => d >= addDays(until, -days)).sort()[0];
    if (!day) continue;
    // The bill it paid: the last one whose days had begun.
    const bill = occurrencesBetween(billOf(c), until, addDays(day, days)).at(-1) ?? until;
    if (await raiseAlert(db, { kind: 'share_again_question', dedupeKey: `share_again_question:${cost}:${until}`, severity: 'info', payload: { commitmentId: Number(cost), label, day, bill }, scheduleAt: null, route: `/plan/fixed/${cost}` }, now)) changed++;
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
  const was = await getSetting<EndedCost | null>(db, `${ENDED}${costId}`);
  if (!was || !(await getHousehold(db))) return false;
  await restart(db, costId, was, o, now);
  await deleteSetting(db, `${ENDED}${costId}`);
  return true;
}
/** Shares a cost of mine as it was, from `was.until` on or from a later bill, among the members of now. For a caller that holds the lock and has seen that it has no live window. */
export async function restart(db: Db, costId: number, was: EndedCost, o: { bill?: string; split?: DefaultSplit }, now: Date): Promise<void> {
  const h = await getHousehold(db);
  if (!h) return;
  const mode = o.split?.mode ?? was.mode, percents = o.split ? (o.split.mode === 'custom' ? o.split.percents : null) : was.percents;
  const [c] = await db.select({ c: commitments, categoryKey: categories.key }).from(commitments).innerJoin(categories, eq(categories.id, commitments.categoryId)).where(and(eq(commitments.id, costId), eq(commitments.active, 1)));
  const ids = (await db.select({ id: shareMembers.id }).from(shareMembers).where(sql`${shareMembers.removedAt} is null`)).map((m) => m.id);
  if (c && ids.length > 1) {
    await startWindow(db, {
      kind: 'commitment', attachedId: costId, label: c.c.label, amountCents: c.c.amountCents, payerId: h.myMemberId, mode, percents: mode === 'custom' && percents ? renormalise(percents, ids) : null,
      since: o.bill && o.bill > was.until ? o.bill : was.until, cadence: c.c.cadence, dueDay: c.c.dueDay, dueMonth: c.c.dueMonth, categoryKey: c.categoryKey,
    }, now);
  }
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
  if (!(await resume(db, costId, { split }, now))) return false;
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
