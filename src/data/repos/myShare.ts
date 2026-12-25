import { sql, type SQL } from 'drizzle-orm';
import { sharesOfPresent } from '@/engine/split';
import { CATEGORY_KEY } from '@/lib/categoryKeys';
import { getClock } from '@/lib/clock';
import { addDays, amsterdamDay } from '@/lib/dateMath';
import { BANK_ROW } from '@/sharing/scope';
import type { Db } from '../db';

// Household sharing (C8), the one definition of your share: what counts for me is what I paid less what the others owe me of it, and my part of
// what they paid. Not "my part of what I paid": the two differ as soon as an amount changes after the split (a refund, a tip), and only this one
// keeps every cent in exactly one place. A settle-up is no spending on either phone, whatever its bank row was filed under.
// A change that is made later (money back, another division, no longer shared) is an entry of its own and counts on its own day, on both phones: a
// period that is closed stays as each of us saw it.
// The readers count bank rows as before and add these corrections; the others' parts and the balance (sharing/settle.ts) come from the same
// entries. A shared fixed cost is not in here: sharing/yourShare.ts applyShares puts your share in its place.

export interface ShareDelta {
  /** The bank row's own day; for what another member paid the day it was bought, as the balance dates it; for a later change the day it was made, and for my side of money that came back the day of the credit. */
  day: string;
  /** The bank row's own category, or the one the split names. Empty for a row nobody has filed and for a split without a known category. */
  categoryKey: string;
  /** In the variable spend. What another member paid always is: it can be no fixed cost of mine. A row of mine is when its category is. */
  variable: boolean;
  /** The bank row is a debit of this fixed cost, which was shared as a payment by itself: the correction comes off that cost, in the period of `day`. */
  commitmentId: number | null;
  /** The bank row is an order paid later: its instalments count instead of it, except in a budget. */
  payLater: boolean;
  /** The bank row belongs to a source of income: no spending, whatever its category. */
  income: boolean;
  /** Money out: false for a settle-up that came in and for the others' part of money that came back. */
  debit: boolean;
  /** What to add to "spent": below zero for the others' part of what I paid. */
  cents: number;
  /** The bank row it corrects, null for what another member paid. */
  transactionId: number | null;
}

const ME = sql`(select my_member_id from share_household limit 1)`;
/**
 * The day an entry counts when its own day lay in a period that was closed by the time it was made or arrived (D-2, P-10): this phone's own, never
 * shared. The column `share_splits.counted_on` comes with a later migration; then this is `s.counted_on`, and nothing else in here changes.
 */
const COUNTED_ON: SQL = sql`null`;
// A bank row `t` with its category `k`, and the same columns as JSON.
const ROW = sql`t.id as id, t.booking_date as day, t.amount_cents as cents, k.key as cat, k.kind as kind, t.commitment_id as cost, t.income_source_id is not null as income,
      t.id in (select transaction_id from liability_purchases where transaction_id is not null) as later`;
const ROW_JSON = sql`'id', id, 'day', day, 'cents', cents, 'cat', cat, 'kind', kind, 'cost', cost, 'income', income, 'later', later`;
/** How long the credit of a refund is waited for: from three days before the entry (the money can be there before the mail) to this many days after it. */
const CREDIT_DAYS = 31;
/** The store a key belongs to: a refund can come under another spelling of the shop. */
const store = (key: SQL): SQL => sql`coalesce((select a.merchant_key from merchant_aliases a where a.alias_key = ${key}), ${key})`;
// The credit that brought money back for a purchase, as `day|category|kind`: of exactly that amount, from the same shop, else one that is filed under Refund (a payment
// service has a name of its own). Only one that counts as spending: my side of the refund counts with it, on its day and where it was filed. Looked up for the
// entries whose credit can lie in the period.
const creditOf = (from: string, to: string): SQL => sql`case when s.kind = 'correction' and s.amount_cents < 0 and s.since >= date(${from}, ${`-${CREDIT_DAYS} days`}) and s.since <= date(${to}, '+3 days') then
      (select b.booking_date || '|' || f.key || '|' || f.kind from transactions b cross join categories f on f.id = b.category_id
      where b.booking_date >= date(s.since, '-3 days') and b.booking_date <= date(s.since, ${`+${CREDIT_DAYS} days`}) and b.amount_cents = -s.amount_cents
        and ((f.kind in ('variable', 'fixed') and f.key <> ${CATEGORY_KEY.outstanding}) or f.key = ${CATEGORY_KEY.refund}) and b.income_source_id is null
        and (f.key = ${CATEGORY_KEY.refund} or ${store(sql`b.merchant_key`)} = ${store(sql`t.merchant_key`)})
        and b.id not in (select transaction_id from share_settlements where transaction_id is not null)
      order by ${store(sql`b.merchant_key`)} = ${store(sql`t.merchant_key`)} desc, b.booking_date, b.id limit 1) end`;
// The day of a split without one is worked out in parseShareDeltas (the Amsterdam day of an instant); the UTC day is at most one before it.
const SPLIT_DAY = sql`coalesce(${COUNTED_ON}, s.since, substr(s.updated_at, 1, 10))`;

/**
 * Everything the corrections of [from, to] are made of, as one JSON value: a scalar column that rides on a statement a reader already runs, as
 * SPLIT_JSON does. Null without a purchase split and without a linked settle-up. It starts at the few splits and settle-ups and follows primary
 * keys (`cross join` keeps that order), never at the bank rows. A purchase of mine with one entry in the period comes with all of them.
 */
export const shareDeltasJson = (from: string, to: string): SQL => sql`(select case when exists (select 1 from share_splits where kind <> 'commitment') or exists (select 1 from share_settlements where transaction_id is not null) then json_object(
    'me', ${ME}, 'from', ${from}, 'to', ${to},
    'gone', (select json_group_array(json_object('id', id, 'at', removed_at)) from share_members where removed_at is not null),
    'mine', (with m as (select s.id as sid, s.kind as what, s.attached_id as pid, s.shares_json as shares, s.amount_cents as total, s.since as since, s.updated_at as at, ${COUNTED_ON} as counted, ${creditOf(from, to)} as credit, ${ROW}
        from share_splits s cross join purchases p on p.id = s.attached_id cross join transactions t on t.id = ${BANK_ROW} left join categories k on k.id = t.category_id
        where s.kind <> 'commitment' and s.share_id is not null and s.payer_id = ${ME} and p.origin = 'own' and t.amount_cents < 0)
      select json_group_array(json_object(${ROW_JSON}, 'pid', pid, 'what', what, 'shares', shares, 'total', total, 'since', since, 'at', at, 'counted', counted, 'credit', credit))
      from (select * from m where pid in (select pid from m where day between ${from} and ${to} or since between ${from} and ${to} or counted between ${from} and ${to}
        or substr(credit, 1, 10) between ${from} and ${to} or (total < 0 and date(since, ${`+${CREDIT_DAYS} days`}) between ${from} and ${to})) order by sid)),
    'theirs', (select json_group_array(json_object('payer', payer, 'shares', shares, 'total', total, 'since', since, 'at', at, 'counted', counted, 'bought', bought, 'cat', cat)) from (
      select s.payer_id as payer, s.shares_json as shares, s.amount_cents as total, s.since as since, s.updated_at as at, ${COUNTED_ON} as counted, k.key as cat,
        case when s.kind = 'correction' then (select coalesce(o.since, o.updated_at) from share_splits o where o.kind = 'purchase' and o.purchase_share_id = s.purchase_share_id and o.payer_id = s.payer_id limit 1) end as bought
      from share_splits s left join categories k on k.key = s.category_key
      where s.kind <> 'commitment' and s.share_id is not null and s.payer_id <> ${ME} and ${SPLIT_DAY} >= date(${from}, '-1 day') and ${SPLIT_DAY} <= ${to} order by s.id)),
    'settled', (select json_group_array(json_object(${ROW_JSON})) from (select ${ROW}
      from share_settlements x cross join transactions t on t.id = x.transaction_id left join categories k on k.id = t.category_id
      where t.booking_date >= ${from} and t.booking_date <= ${to} order by x.id))) end)`;

interface BankRow { id: number; day: string; cents: number; cat: string | null; kind: string | null; cost: number | null; income: number; later: number }
interface Dated { since: string | null; at: string | null; counted: string | null }
/** One entry of a purchase I paid: the split it was shared with, or a correction of it. */
interface MyEntry extends BankRow, Dated { pid: number; what: 'purchase' | 'correction'; shares: string | null; total: number; credit: string | null }
interface TheirEntry extends Dated { payer: string; shares: string | null; total: number; cat: string | null; /** Of a correction: the day of its purchase, as stored. */ bought: string | null }
interface Raw { me: string | null; from: string; to: string; gone: { id: string; at: string }[] | string; mine: MyEntry[] | string; theirs: TheirEntry[] | string; settled: BankRow[] | string }

// An older SQLite drops the JSON subtype through a subquery, so a nested array can arrive as its text (as in parseSplitData).
const arr = <T,>(v: T[] | string): T[] => (typeof v === 'string' ? (JSON.parse(v) as T[]) : v);
/** The parts, member id to cents; null when they cannot be read, and then the balance has no entry for the split either. */
function sharesOf(json: string | null): Record<string, number> | null {
  try {
    const v = json ? (JSON.parse(json) as unknown) : null;
    return v && typeof v === 'object' && !Array.isArray(v) ? (v as Record<string, number>) : null;
  } catch { return null; }
}
const dayOf = (v: string): string => (v.length > 10 ? amsterdamDay(new Date(v)) : v);
const ownDay = (r: Dated): string | null => { const v = r.since ?? r.at; return v ? dayOf(v) : null; };
const onRow = (r: BankRow, cents: number): ShareDelta => ({ day: r.day, categoryKey: r.cat ?? '', variable: r.kind === 'variable', commitmentId: r.cost, payLater: !!r.later, income: !!r.income, debit: r.cents < 0, cents, transactionId: r.id });

/** Nothing of a purchase counts before its own bank row does. */
const later = (day: string, row: string): string => (day > row ? day : row);

/**
 * The corrections for one purchase I paid, in the order its entries were made. The others never owe more than was paid, also not when two purchases
 * stand for one bank row: `room` holds what is left of each row.
 */
function ofPurchase(rows: readonly MyEntry[], me: string, goneOn: (id: string) => string, room: Map<number, number>, today: string): ShareDelta[] {
  const base = rows.find((r) => r.what === 'purchase');
  if (!base) return [];
  const bought = ownDay(base) ?? base.day;
  const out: ShareDelta[] = [];
  let owed = 0, counted = 0; // what the others owe by the entries, and what of it could come off the row
  for (const [i, r] of rows.entries()) {
    const shares = sharesOf(r.shares);
    if (!shares) continue;
    owed += Object.entries(sharesOfPresent(shares, me, (id) => bought > goneOn(id))).reduce((a, [id, c]) => (id === me ? a : a + c), 0);
    const free = room.get(r.id) ?? -r.cents;
    const next = Math.max(0, Math.min(owed, counted + free));
    const cents = counted - next;
    room.set(r.id, free - (next - counted));
    counted = next;
    if (!cents) continue;
    // Money back: every part goes down or stays. An entry in which somebody's part goes up is another division, whatever its amount.
    const back = r.what === 'correction' && r.total < 0 && Object.values(shares).every((c) => c <= 0);
    // Money back for an order paid later never comes in: its row (and its parts) were lowered, so the others' part of that goes with the row.
    if (r.what === 'purchase' || (back && r.later)) { out.push({ ...onRow(r, cents), day: base.counted ?? base.day }); continue; }
    const own = r.counted ?? ownDay(r) ?? r.day;
    if (!back) { out.push({ ...onRow(r, cents), day: later(own, r.day) }); continue; }
    // My side of a refund counts with its credit, not when a mail tells of it. Without one: on the day the order went on after all (restoreSplit), else once
    // no credit is waited for any more. The money came some other way then, and what the others no longer owe is mine.
    const credit = r.credit?.split('|');
    const day = credit ? credit[0] : rows.slice(i + 1).find((x) => x.total === -r.total)?.since ?? addDays(own, CREDIT_DAYS);
    if (!credit && day > today) continue;
    out.push({ ...onRow(r, cents), day: later(day, r.day), categoryKey: credit ? credit[1] : r.cat ?? '', variable: (credit ? credit[2] : r.kind) === 'variable', debit: false });
  }
  return out;
}

/** The corrections in a value of `shareDeltasJson`: what I paid, then what the others paid, then the settle-ups. `today`: a refund whose credit is still waited for is not in it. */
export function parseShareDeltas(json: unknown, today: string = amsterdamDay(getClock()())): ShareDelta[] {
  if (typeof json !== 'string') return [];
  const d = JSON.parse(json) as Raw;
  const me = d.me;
  if (!me) return [];
  const left = new Map(arr(d.gone).map((g) => [g.id, amsterdamDay(new Date(g.at))]));
  const goneOn = (id: string) => left.get(id) ?? '9999-12-31'; // the last day a member shares what is bought
  const inPeriod = (day: string) => day >= d.from && day <= d.to;
  const purchases = new Map<number, MyEntry[]>();
  for (const r of arr(d.mine)) (purchases.get(r.pid) ?? purchases.set(r.pid, []).get(r.pid)!).push(r);
  const room = new Map<number, number>();
  const mine = [...purchases.values()].flatMap((rows) => ofPurchase(rows, me, goneOn, room, today)).filter((x) => inPeriod(x.day));
  const theirs = arr(d.theirs).flatMap((s): ShareDelta[] => {
    const own = ownDay(s), day = s.counted ?? own;
    const cents = sharesOf(s.shares)?.[me] ?? 0;
    if (!own || !day || !inPeriod(day) || !cents || (s.bought ? dayOf(s.bought) : own) > goneOn(s.payer)) return []; // the balance's rule: a correction goes with its purchase
    return [{ day, categoryKey: s.cat ?? '', variable: true, commitmentId: null, payLater: false, income: false, debit: s.total >= 0, cents, transactionId: null }];
  });
  return [...mine, ...theirs, ...arr(d.settled).map((r) => onRow(r, r.cents))]; // a settle-up's row counts as -cents: adding its own cents takes it out
}

/** What to add to "spent" in [from, to], both days in it. One statement. */
export async function shareDeltas(db: Db, from: string, to: string): Promise<ShareDelta[]> {
  const rows = (await db.values<[unknown]>(sql`select ${shareDeltasJson(from, to)}`)) as unknown as [unknown][];
  return parseShareDeltas(rows[0]?.[0]);
}
