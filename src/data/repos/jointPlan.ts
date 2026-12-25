import { and, eq, inArray, sql, type SQL } from 'drizzle-orm';
import { chunks } from '@/lib/chunk';
import { ofWhichAccount, paysToo, type SeriesKind, type SeriesRow } from '@/engine/jointCost';
import type { Db } from '../db';
import { transactions } from '../schema';
import { isBusinessName } from '@/normalise/merchant';
import { ANY_JOINT, newestRow, onJointNow } from './jointRows';

// The plan with a joint account in it (C8, J-3): a fixed cost and an income are of the kind of account that pays it, or on which it comes in (`on_joint`). The same firm can be in the plan twice, once for
// each. A cost moves when the other account takes it over (engine/jointCost.ts); until then what that account pays is another cost. Where no account was ever marked nothing here runs.

const TABLE = { commitment: sql`commitments`, income: sql`income_sources` } as const;
const LINK = { commitment: sql`t.commitment_id`, income: sql`t.income_source_id` } as const;
const DIRECTION = { commitment: sql`t.amount_cents < 0`, income: sql`t.amount_cents > 0` } as const;
const KINDS: readonly SeriesKind[] = ['commitment', 'income'];

/** A fixed cost or an income of the plan as the linker sees it. */
export interface Planned { id: number; key: string | null; amountCents: number; cadence: string; onJoint: number }
type Read = [link: number, id: number, day: string, cents: number, joint: number];
const seriesRow = ([, id, day, cents, joint]: Read): SeriesRow => ({ id: Number(id), day, cents: Number(cents), joint: !!joint });
/** The bank's rows of these costs or incomes, by which one they are. */
async function rowsOf(db: Db, kind: SeriesKind, ids: SQL): Promise<Map<number, SeriesRow[]>> {
  const out = new Map<number, SeriesRow[]>();
  for (const r of (await db.values<Read>(sql`select ${LINK[kind]}, t.id, t.booking_date, abs(t.amount_cents), ${onJointNow()} from transactions t where ${LINK[kind]} in (${ids}) and ${DIRECTION[kind]} and t.source <> 'manual' order by t.booking_date, t.id`)) as unknown as Read[]) out.set(Number(r[0]), [...(out.get(Number(r[0])) ?? []), seriesRow(r)]);
  return out;
}
const list = (xs: readonly (string | number)[]): SQL => sql.join(xs.map((x) => sql`${x}`), sql`, `);
const setFlag = async (db: Db, kind: SeriesKind, ids: readonly number[], onJoint: 0 | 1): Promise<void> => { if (ids.length) await db.run(sql`update ${TABLE[kind]} set on_joint = ${onJoint} where id in (${list(ids)})`); };
const nearest = <T extends Planned>(cs: readonly T[], cents: number): T | undefined => cs.reduce<T | undefined>((a, b) => (!a || Math.abs(cents - b.amountCents) < Math.abs(cents - a.amountCents) ? b : a), undefined);

/**
 * The linker (planWrite.ts linkRecurringTransactions) where there is a joint account, for the payees that have rows to link: a row goes to the cost or the income of its own kind of account, of several to
 * the nearest amount. Without one it goes to that of the other kind when it is that one all the same (paysToo), and as the newest payment of it, it takes it along. How many rows were linked.
 */
export async function linkByAccount(db: Db, plan: Record<SeriesKind, readonly Planned[]>, keys: readonly string[]): Promise<number> {
  let n = 0;
  for (const kind of KINDS) {
    const items = plan[kind].filter((x) => x.key && keys.includes(x.key)).map((x) => ({ ...x }));
    if (!items.length) continue;
    const open = (await db.values<[string, ...Read]>(sql`select t.merchant_key, 0, t.id, t.booking_date, abs(t.amount_cents), ${onJointNow()} from transactions t where t.merchant_key in (${list([...new Set(items.map((x) => x.key!))])}) and ${DIRECTION[kind]}
      and ${LINK[kind]} is null${kind === 'commitment' ? sql` and t.commitment_unlinked = 0` : sql``} order by t.booking_date, t.id`)) as unknown as [string, ...Read][];
    if (!open.length) continue;
    const linked = await rowsOf(db, kind, list(items.map((x) => x.id)));
    const to = new Map<number, number[]>(), moved = new Map<number, 0 | 1>();
    let waiting = open.map(([key, ...r]) => ({ key, row: seriesRow(r) }));
    // Again while something moved: what the other account had paid before that, and was left alone, is of the same cost then.
    for (let again = true; again;) {
      again = false;
      const left: typeof waiting = [];
      for (const w of waiting) {
        const { row } = w, same = items.filter((x) => x.key === w.key), joint = row.joint ? 1 : 0;
        let hit = nearest(same.filter((x) => x.onJoint === joint), row.cents);
        if (!hit) {
          const other = nearest(same, row.cents);
          if (other && paysToo(kind, { cents: other.amountCents, cadence: other.cadence }, linked.get(other.id) ?? [], row)) {
            hit = other;
            if ((linked.get(other.id) ?? []).every((r) => r.day < row.day)) { other.onJoint = joint; moved.set(other.id, joint); again = true; }
          }
        }
        if (!hit) { left.push(w); continue; }
        linked.set(hit.id, [...(linked.get(hit.id) ?? []), row]);
        to.set(hit.id, [...(to.get(hit.id) ?? []), row.id]);
        n++;
      }
      waiting = left;
    }
    for (const [id, ids] of to) for (const part of chunks(ids, 500)) await db.update(transactions).set(kind === 'commitment' ? { commitmentId: id } : { incomeSourceId: id }).where(inArray(transactions.id, part));
    for (const flag of [0, 1] as const) await setFlag(db, kind, [...moved].filter(([, f]) => f === flag).map(([id]) => id), flag);
  }
  return n;
}

/** Whether the linker has to look at the kind of account: there is a joint one, or something in the plan is still of one. */
export const goesByAccount = (anyJoint: boolean, plan: Record<SeriesKind, readonly Planned[]>): boolean => anyJoint || KINDS.some((k) => plan[k].some((x) => x.onJoint === 1));

/** The kinds of account the rows of a cost or an income are on, with its own: what was deleted is remembered for each of them. */
export async function kindsOf(db: Db, kind: SeriesKind, id: number, onJoint: number): Promise<boolean[]> {
  const rows = (await db.values<[number]>(sql`select distinct ${onJointNow()} from transactions t where ${LINK[kind]} = ${id}`)) as unknown as [number][];
  return [...new Set([!!onJoint, ...rows.map((r) => !!r[0])])];
}

/**
 * An account was marked as a joint one: what was found before that is told apart (ofWhichAccount), and is of the kind of account that it says. The rows that are not of it are free again: the linker and
 * the detector look at them anew. One statement for each kind when nothing is on it.
 */
export async function takeApart(db: Db): Promise<void> {
  for (const kind of KINDS) {
    const rows = await rowsOf(db, kind, sql`select ${LINK[kind]} from transactions t where ${LINK[kind]} is not null and ${onJointNow()}`);
    if (!rows.size) continue;
    const items = (await db.values<[number, string | null, number, string]>(sql`select id, merchant_key, amount_cents, cadence from ${TABLE[kind]} where id in (${list([...rows.keys()])})`)) as unknown as [number, string | null, number, string][];
    const flags: Record<0 | 1, number[]> = { 0: [], 1: [] }, free: number[] = [];
    for (const [id, key, cents, cadence] of items) {
      const r = ofWhichAccount(kind, { cents: Number(cents), cadence }, rows.get(Number(id))!);
      flags[r.joint ? 1 : 0].push(Number(id));
      if (key) free.push(...r.leave); // one without a payee was linked by hand: it stays
    }
    for (const flag of [0, 1] as const) await setFlag(db, kind, flags[flag], flag);
    for (const part of chunks(free, 500)) {
      if (kind === 'income') { await db.update(transactions).set({ incomeSourceId: null }).where(inArray(transactions.id, part)); continue; }
      await db.update(transactions).set({ commitmentId: null }).where(inArray(transactions.id, part));
      await db.update(transactions).set({ categorySource: null }).where(and(inArray(transactions.id, part), eq(transactions.categorySource, 'commitment'))); // its category came from the cost
    }
  }
}

/**
 * An account is the owner's alone again. Its bills are theirs: too low rather than too high. What came in on it every month is not counted on before it comes again, for that was for both; only the main
 * income is theirs at once. `mistake`: it never was a joint one, so nothing of it stays. The costs typed by hand that nobody can tell the account of are the owner's when no joint account is left:
 * their ids, for when the mark comes back on the same day.
 */
export async function giveBack(db: Db, mistake: boolean): Promise<number[]> {
  const ids = async (where: SQL, kind: SeriesKind): Promise<number[]> => ((await db.values<[number]>(sql`select id from ${TABLE[kind]} where on_joint = 1 and ${where}`)) as unknown as [number][]).map((r) => Number(r[0]));
  const paid = (kind: SeriesKind) => sql`exists (select 1 from transactions t where ${LINK[kind]} = ${TABLE[kind]}.id and t.source <> 'manual')`;
  /** Its newest row is on an account that is joint still. */
  const still = (kind: SeriesKind) => newestRow(kind === 'income' ? 'income_source_id' : 'commitment_id', sql`${TABLE[kind]}.id`, onJointNow('newest'));
  const typed = await ids(sql`not ${ANY_JOINT} and not ${paid('commitment')}`, 'commitment');
  await setFlag(db, 'commitment', [...typed, ...(await ids(sql`${paid('commitment')} and not ${still('commitment')}`, 'commitment'))], 0);
  await setFlag(db, 'income', await ids(sql`(is_primary = 1 or ${mistake ? 1 : 0}) and (not ${ANY_JOINT} or ${paid('income')}) and not ${still('income')}`, 'income'), 0);
  return typed;
}
/** What giveBack said was typed by hand is the joint account's again. */
export const takeTyped = (db: Db, ids: readonly number[]): Promise<void> => setFlag(db, 'commitment', ids, 1);

/** `joint.main`: the income that was the main one until the joint account it comes in on stood aside; it is the main one again when that counts again (jointMain.ts). */
export const MAIN_ASIDE = 'joint.main';
/** Whether the detector found a salary: the classifier said so, or a firm pays it. */
export const isSalary = (kind: string | null | undefined, payer: string | null): boolean => kind === 'salary' || isBusinessName(payer ?? '');
