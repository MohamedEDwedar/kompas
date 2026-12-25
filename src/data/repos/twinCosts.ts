import { eq, sql, type SQL } from 'drizzle-orm';
import type { Db } from '../db';
import { commitments } from '../schema';
import { getHousehold } from '@/sharing/repo';
import { withShareLock } from '@/sharing/sync';
import { closeOpenTwinQuestions, endCommitmentAlerts, raiseAlert } from './alerts';
import { deleteSetting, getSetting, setSetting } from './settings';
import { restart, type EndedCost } from './sharedCosts';
import { deleteSplit, liveOf } from './split';

// One cost that two members share (I-6). Each has the rent in the plan of their own phone, and each can turn its switch on before hearing of the other: then every phone counts a half
// twice, and nobody owes anybody. When the app knows of the other one it asks before it shares (the switch, hooks/useSharedSwitch.ts). When it hears of it afterwards, the one that was
// shared last stops being shared, on the phone it is of, and the Inbox asks whether they are two costs: people do each pay a half to the landlord. Both phones pick the same one, by the day
// it was shared and then by its share id. A cost that no debit of this phone ever paid leaves the plan as well, for my part of theirs is in it by then; one that I do pay stays in it whole.
// What the owner said is a setting of this phone and goes with the household (`share.%`).
const TWIN = 'share.twin.'; // `share.twin.<cost>`: how it was shared, until the question is answered
type Twin = EndedCost & { /** It left the plan too. */ out: boolean };
const BOTH = 'share.both.'; // `share.both.<cost>`: the owner said that they are two costs
const WEEK = 7;

type Due = { cadence: string; dueDay: number | null; dueMonth: number | null };
/** Whether two bills of one frequency fall due within a week of each other; a day or a month that nobody knows stands in no way. */
export function dueTogether(a: Due, b: Due): boolean {
  if (a.dueDay == null || b.dueDay == null) return true;
  const months = a.cadence === 'yearly' ? 12 : a.cadence === 'quarterly' ? 3 : 1, year = months * 31;
  if (months > 1 && (a.dueMonth == null || b.dueMonth == null)) return true;
  const at = (x: Due) => ((months > 1 ? x.dueMonth! - 1 : 0) % months) * 31 + x.dueDay!, apart = Math.abs(at(a) - at(b));
  return Math.min(apart, year - apart) <= WEEK;
}

/** Of the same kind: in one category, or by one name. Two phones can file one rent apart, and two subscriptions of € 10 are not one cost. A category that nobody knows stands in no way. */
const alike = (category: SQL, label: SQL, other: SQL, otherLabel: SQL): SQL => sql`(${category} is null or ${other} is null or ${category} = ${other} or lower(${label}) = lower(${otherLabel}))`;
type Pair = [cost: number, shareId: string, since: string, label: string, cadence: string, day: number | null, month: number | null, otherId: string, otherSince: string, otherDay: number | null, otherMonth: number | null, otherLabel: string, name: string, iPay: number];
/** The live shared costs of mine that look like one another member shares: of the same kind, as often, for the same amount and due within a week. */
async function twins(db: Db): Promise<{ cost: number; shareId: string; label: string; otherLabel: string; name: string; otherId: string; mineIsLast: boolean; iPay: boolean }[]> {
  const rows = (await db.values<Pair>(sql`select s.attached_id, s.share_id, s.since, s.label, s.cadence, s.due_day, s.due_month, o.share_id, o.since, o.due_day, o.due_month, o.label, m.name,
      exists (select 1 from transactions t where t.commitment_id = s.attached_id and t.amount_cents < 0)
    from share_splits s join share_splits o on o.kind = 'commitment' and o.until is null and o.payer_id <> s.payer_id and o.amount_cents = s.amount_cents and o.cadence = s.cadence and o.share_id is not null and o.since is not null
        and ${alike(sql`s.category_key`, sql`s.label`, sql`o.category_key`, sql`o.label`)}
      join share_members m on m.id = o.payer_id and m.removed_at is null
    where s.kind = 'commitment' and s.until is null and s.attached_id is not null and s.share_id is not null and s.payer_id = (select my_member_id from share_household limit 1)
      and not exists (select 1 from settings k where k.key = ${BOTH} || s.attached_id) order by s.id, o.since, o.share_id`)) as unknown as Pair[];
  return rows.filter(([, , , , cadence, day, month, , , otherDay, otherMonth]) => dueTogether({ cadence, dueDay: day, dueMonth: month }, { cadence, dueDay: otherDay, dueMonth: otherMonth }))
    .map(([cost, shareId, since, label, , , , otherId, otherSince, , , otherLabel, name, iPay]) => ({ cost: Number(cost), shareId, label, otherLabel, name, otherId, mineIsLast: `${otherSince}|${otherId}` < `${since}|${shareId}`, iPay: !!iPay }));
}

/** Who shares this cost already, and what they call it: asked before its switch goes on. Null when nobody does. */
export async function sharedBy(db: Db, costId: number): Promise<{ name: string; label: string } | null> {
  const me = (await getHousehold(db))?.myMemberId;
  if (!me) return null;
  const rows = (await db.values<[string, string, string, number | null, number | null, number | null, number | null]>(sql`select m.name, s.label, c.cadence, c.due_day, c.due_month, s.due_day, s.due_month
    from commitments c join categories k on k.id = c.category_id join share_splits s on s.kind = 'commitment' and s.until is null and s.payer_id <> ${me} and s.amount_cents = c.amount_cents and s.cadence = c.cadence
      and ${alike(sql`k.key`, sql`c.label`, sql`s.category_key`, sql`s.label`)}
      join share_members m on m.id = s.payer_id and m.removed_at is null
    where c.id = ${costId} order by s.since, s.share_id`)) as unknown as [string, string, string, number | null, number | null, number | null, number | null][];
  const row = rows.find(([, , cadence, day, month, dueDay, dueMonth]) => dueTogether({ cadence, dueDay: day, dueMonth: month }, { cadence, dueDay, dueMonth }));
  return row ? { name: row[0], label: row[1] } : null;
}

/** Shares a cost of mine no longer that another member shared before me, as if it never was, and asks. How many. For a caller that holds the lock. One select when there is none. */
export async function unshareTwins(db: Db, now: Date): Promise<number> {
  let taken = 0;
  for (const t of await twins(db)) {
    if (!t.mineIsLast) continue;
    const row = await liveOf(db, t.cost);
    if (row?.shareId !== t.shareId) continue; // taken a moment ago: two others can share the same one
    await deleteSplit(db, t.shareId, now);
    await setSetting(db, `${TWIN}${t.cost}`, { until: row.since!, mode: row.mode, percents: row.percentsJson ? JSON.parse(row.percentsJson) : null, out: !t.iPay } satisfies Twin);
    if (!t.iPay) {
      await db.update(commitments).set({ active: 0 }).where(eq(commitments.id, t.cost));
      await endCommitmentAlerts(db, t.cost, now); // before the question: it closes those
    }
    await raiseAlert(db, { kind: 'share_twice_question', dedupeKey: `share_twice_question:${t.cost}:${t.otherId}`, severity: 'info', payload: { commitmentId: t.cost, label: t.otherLabel, name: t.name, out: !t.iPay, ...(t.label.toLowerCase() !== t.otherLabel.toLowerCase() && { mine: t.label }) }, scheduleAt: null, route: t.iPay ? `/plan/fixed/${t.cost}` : '/plan/shared' }, now);
    taken++;
  }
  return taken;
}

/** "Yes, they are two costs": mine is in the plan again, shared from the day it was and divided as it was, and never taken for the other's again. */
export const shareBoth = (db: Db, costId: number, now: Date): Promise<void> => withShareLock(async () => {
  const was = await getSetting<Twin | null>(db, `${TWIN}${costId}`);
  await apart(db, costId, now);
  if (was?.out) await db.update(commitments).set({ active: 1 }).where(eq(commitments.id, costId));
  if (was && !(await liveOf(db, costId))) await restart(db, costId, was, {}, now);
});
/** The owner knows of the other one and shares this one too. For a caller that holds the lock. */
export async function apart(db: Db, costId: number, now: Date): Promise<void> {
  await setSetting(db, `${BOTH}${costId}`, true);
  await forgetTwin(db, costId, now);
}
/** "No, it is the same": mine stays as it is now. */
export async function forgetTwin(db: Db, costId: number, now: Date): Promise<void> {
  await deleteSetting(db, `${TWIN}${costId}`);
  await closeOpenTwinQuestions(db, costId, now);
}
/** Its switch went off: the app asks again when it goes on. */
export const noLongerApart = (db: Db, costId: number): Promise<void> => deleteSetting(db, `${BOTH}${costId}`);

