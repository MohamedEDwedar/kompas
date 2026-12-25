import { sql, type SQL } from 'drizzle-orm';
import { othersPart, sharesOfPresent } from '@/engine/split';
import { CATEGORY_KEY } from '@/lib/categoryKeys';
import { getClock } from '@/lib/clock';
import type { CommitmentRow } from '@/engine/budget';
import { scheduleOf, type Instalment, type PartsChange, type ScheduleSource } from '@/engine/outstanding';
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
  /** Where Money counts that row: in the fixed or the variable part of Out, or in In (a settle-up filed as income). Null: in neither, like an order paid later, whose instalments count. */
  money: 'fixed' | 'variable' | 'in' | null;
  /** In which of Money's Mine and Shared that row is listed; what another member paid is shared. */
  scope: 'mine' | 'shared';
}

const ME = sql`(select my_member_id from share_household limit 1)`;
/** The day an entry counts when its own day lay in a period that was closed by the time it was made or arrived (D-2, P-10; countedOn.ts): this phone's own, never shared. */
const COUNTED_ON: SQL = sql`s.counted_on`;
// A bank row `t` with its category `k`, and the same columns as JSON.
const ROW = sql`t.id as id, t.booking_date as day, t.amount_cents as cents, k.key as cat, k.kind as kind, t.commitment_id as cost, t.income_source_id is not null as income,
      t.id in (select transaction_id from liability_purchases where transaction_id is not null) as later, t.source = 'manual' as manual`;
const ROW_JSON = sql`'id', id, 'day', day, 'cents', cents, 'cat', cat, 'kind', kind, 'cost', cost, 'income', income, 'later', later, 'manual', manual`;
/** How long the credit of a refund is waited for: from three days before the entry (the money can be there before the mail) to this many days after it. */
const CREDIT_DAYS = 31;
/** The store a key belongs to: a refund can come under another spelling of the shop. */
const store = (key: SQL): SQL => sql`coalesce((select a.merchant_key from merchant_aliases a where a.alias_key = ${key}), ${key})`;
// The credit that brought money back for a purchase, as `day|category|kind`: of exactly that amount, from the same shop, else one that is filed under Refund (a payment
// service has a name of its own). Only one that counts as spending: my side of the refund counts with it, on its day and where it was filed. Looked up for the
// entries whose credit can lie in the period. The rows are ordered outside the subquery that finds them: the SQLite of the phone and of the web build is older than
// that of the tests, and its ORDER BY knows no column of an outer query (`t`).
const creditOf = (from: string, to: string): SQL => sql`case when s.kind = 'correction' and s.amount_cents < 0 and s.since >= date(${from}, ${`-${CREDIT_DAYS} days`}) and s.since <= date(${to}, '+3 days') then
      (select z.found from (select b.booking_date || '|' || f.key || '|' || f.kind as found, ${store(sql`b.merchant_key`)} = ${store(sql`t.merchant_key`)} as own, b.booking_date as day, b.id as rid from transactions b cross join categories f on f.id = b.category_id
      where b.booking_date >= date(s.since, '-3 days') and b.booking_date <= date(s.since, ${`+${CREDIT_DAYS} days`}) and b.amount_cents = -s.amount_cents
        and ((f.kind in ('variable', 'fixed') and f.key <> ${CATEGORY_KEY.outstanding}) or f.key = ${CATEGORY_KEY.refund}) and b.income_source_id is null and b.commitment_id is null
        and (f.key = ${CATEGORY_KEY.refund} or ${store(sql`b.merchant_key`)} = ${store(sql`t.merchant_key`)})
        and b.id not in (select transaction_id from share_settlements where transaction_id is not null)) z order by z.own desc, z.day, z.rid limit 1) end`;
// The day of a split without one is worked out in parseShareDeltas (the Amsterdam day of an instant); the UTC day is at most one before it.
const SPLIT_DAY = sql`coalesce(${COUNTED_ON}, s.since, substr(s.updated_at, 1, 10))`;

// The purchases that can count in [from, to]: with an entry made in it (or a refund whose credit can lie in it), or with their bank row in it, through the purchase
// or through its receipt. From the period's rows and never from all splits: years of shared shopping must not slow down a page (AGENTS §7).
const nearby = (from: string, to: string): SQL => sql`select s.attached_id as pid from share_splits s where s.kind <> 'commitment' and (s.since between date(${from}, ${`-${CREDIT_DAYS} days`}) and date(${to}, '+3 days') or ${COUNTED_ON} between ${from} and ${to})
      union select p.id from transactions t cross join purchases p on p.transaction_id = t.id where t.booking_date between ${from} and ${to}
      union select p.id from purchases p where p.transaction_id is null and p.receipt_id in (select r.id from transactions t cross join receipts r on r.transaction_id = t.id where t.booking_date between ${from} and ${to})`;

/**
 * Everything the corrections of [from, to] are made of, as one JSON value: a scalar column that rides on a statement a reader already runs, as
 * SPLIT_JSON does. Null without a purchase split and without a linked settle-up. It follows the indexes of the period's rows and primary keys
 * (`cross join` keeps that order). A purchase of mine with one entry in the period comes with all of them.
 */
export const shareDeltasJson = (from: string, to: string): SQL => sql`(select case when exists (select 1 from share_splits where kind <> 'commitment') or exists (select 1 from share_settlements where transaction_id is not null) then json_object(
    'me', ${ME}, 'from', ${from}, 'to', ${to},
    'gone', (select json_group_array(json_object('id', id, 'at', removed_at)) from share_members where removed_at is not null),
    'mine', (with m as (select s.id as sid, s.kind as what, s.attached_id as pid, s.shares_json as shares, s.amount_cents as total, s.since as since, s.updated_at as at, ${COUNTED_ON} as counted, ${creditOf(from, to)} as credit, ${ROW}
        from share_splits s cross join purchases p on p.id = s.attached_id cross join transactions t on t.id = ${BANK_ROW} left join categories k on k.id = t.category_id
        where s.attached_id in (${nearby(from, to)}) and s.kind <> 'commitment' and s.share_id is not null and s.payer_id = ${ME} and p.origin = 'own' and t.amount_cents < 0)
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

interface BankRow { id: number; day: string; cents: number; cat: string | null; kind: string | null; cost: number | null; income: number; later: number; manual: number }
interface Dated { since: string | null; at: string | null; counted: string | null }
/** One entry of a purchase I paid: the split it was shared with, or a correction of it. */
interface MyEntry extends BankRow, Dated { pid: number; what: 'purchase' | 'correction'; shares: string | null; total: number; credit: string | null }
interface TheirEntry extends Dated { payer: string; shares: string | null; total: number; cat: string | null; /** Of a correction: the day of its purchase, as stored. */ bought: string | null }
interface Raw { me: string | null; from: string; to: string; gone: { id: string; at: string }[] | string; mine: MyEntry[] | string; theirs: TheirEntry[] | string; settled: BankRow[] | string }

// An older SQLite drops the JSON subtype through a subquery, so a nested array can arrive as its text (as in parseSplitData).
export const arr = <T,>(v: T[] | string): T[] => (typeof v === 'string' ? (JSON.parse(v) as T[]) : v);
/** The parts, member id to cents; null when they cannot be read, and then the balance has no entry for the split either. */
function sharesOf(json: string | null): Record<string, number> | null {
  try {
    const v = json ? (JSON.parse(json) as unknown) : null;
    return v && typeof v === 'object' && !Array.isArray(v) ? (v as Record<string, number>) : null;
  } catch { return null; }
}
const dayOf = (v: string): string => (v.length > 10 ? amsterdamDay(new Date(v)) : v);
const ownDay = (r: Dated): string | null => { const v = r.since ?? r.at; return v ? dayOf(v) : null; };
/** Where Money counts a bank row: COUNTED, FIXED and IN of repos/money.ts, for the rows a correction can be of (never a payment to an own savings account). */
function moneyOf(r: BankRow): ShareDelta['money'] {
  if (r.manual) return null;
  const refund = r.cat === CATEGORY_KEY.refund;
  const spending = refund || (r.cat == null ? r.cents < 0 : r.kind === 'variable' || r.kind === 'fixed');
  if (!r.income && spending) return r.cost != null || r.kind === 'fixed' ? 'fixed' : 'variable';
  return r.cents > 0 && (r.income || (r.kind === 'income' && !refund)) ? 'in' : null;
}
const onRow = (r: BankRow, cents: number, scope: ShareDelta['scope']): ShareDelta => ({
  day: r.day, categoryKey: r.cat ?? '', variable: r.kind === 'variable', commitmentId: r.cost, payLater: !!r.later, income: !!r.income, debit: r.cents < 0, cents, transactionId: r.id, money: moneyOf(r), scope,
});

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
  // Money lists its row under Shared while somebody has a part of it (SHARED_NOW), else under Mine; the corrections go with the row.
  const scope = rows.reduce((a, r) => a + othersPart(sharesOf(r.shares) ?? {}, me), 0) > 0 ? 'shared' : 'mine';
  const out: ShareDelta[] = [];
  let owed = 0, counted = 0; // what the others owe by the entries, and what of it could come off the row
  for (const [i, r] of rows.entries()) {
    const shares = sharesOf(r.shares);
    if (!shares) continue;
    owed += othersPart(sharesOfPresent(shares, me, (id) => bought > goneOn(id)), me);
    const free = room.get(r.id) ?? -r.cents;
    const next = Math.max(0, Math.min(owed, counted + free));
    const cents = counted - next;
    room.set(r.id, free - (next - counted));
    counted = next;
    if (!cents) continue;
    // Money back: every part goes down or stays. An entry in which somebody's part goes up is another division, whatever its amount.
    const back = r.what === 'correction' && r.total < 0 && Object.values(shares).every((c) => c <= 0);
    // Money back for an order paid later never comes in: its row (and its parts) were lowered, so the others' part of that goes with the row.
    if (r.what === 'purchase' || (back && r.later)) { out.push({ ...onRow(r, cents, scope), day: later(base.counted ?? base.day, base.day) }); continue; }
    const own = r.counted ?? ownDay(r) ?? r.day;
    if (!back) { out.push({ ...onRow(r, cents, scope), day: later(own, r.day) }); continue; }
    // My side of a refund counts with its credit, not when a mail tells of it. Without one: on the day the order went on after all (restoreSplit), else once
    // no credit is waited for any more. The money came some other way then, and what the others no longer owe is mine.
    const credit = r.credit?.split('|');
    const day = credit ? credit[0] : rows.slice(i + 1).find((x) => x.total === -r.total)?.since ?? addDays(ownDay(r) ?? r.day, CREDIT_DAYS);
    if (!credit && day > today) continue;
    const entry: ShareDelta = { ...onRow(r, cents, scope), day: later(later(day, r.day), r.counted ?? ''), debit: false };
    // The credit is a row of its own: also when the purchase is that of a fixed cost, it lowers the spending of the category it was filed under.
    out.push(credit ? { ...entry, categoryKey: credit[1], variable: credit[2] === 'variable', commitmentId: null, income: false, money: credit[2] === 'fixed' ? 'fixed' : 'variable', scope: 'mine' } : entry);
  }
  return out;
}

/** The bank rows in a value of `shareDeltasJson` that are settle-ups (the value as its JSON, or as the text of it). */
export const settledRows = (json: unknown): Set<number> => new Set(json == null ? [] : arr((typeof json === 'string' ? (JSON.parse(json) as Raw) : (json as Raw)).settled).map((r) => r.id));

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
    return [{ day, categoryKey: s.cat ?? '', variable: true, commitmentId: null, payLater: false, income: false, debit: s.total >= 0 || cents > 0, cents, transactionId: null, money: 'variable', scope: 'shared' }];
  });
  return [...mine, ...theirs, ...arr(d.settled).map((r) => onRow(r, r.cents, 'mine'))]; // a settle-up's row counts as -cents: adding its own cents takes it out
}

// ---- What each reader takes: the corrections of the rows that its own SQL counts ----------------------

const sum = (ds: readonly ShareDelta[], counts: (d: ShareDelta) => boolean): number => ds.reduce((a, d) => (counts(d) ? a + d.cents : a), 0);
export const within = <T extends { day: string }>(ds: readonly T[], p: { start: string; end: string }): T[] => ds.filter((d) => d.day >= p.start && d.day <= p.end);
/** As VARIABLE_SPEND: a variable category or Refund, no source of income, no fixed cost, no order paid later. */
const isVariable = (d: ShareDelta) => (d.variable || (d.categoryKey === CATEGORY_KEY.refund && !d.income)) && d.commitmentId == null && !d.payLater;

/** A budget's spend: its category, without a fixed cost's debits; an order paid later in full on the day it was bought. */
export const budgetShare = (ds: readonly ShareDelta[], key: string): number => sum(ds, (d) => d.categoryKey === key && d.commitmentId == null);
/** One category's spend over the periods (categorySpendMany): a fixed cost's debit counts there when the category is not a variable one. */
export const categoryShare = (ds: readonly ShareDelta[], key: string): number => sum(ds, (d) => d.categoryKey === key && (d.commitmentId == null || !d.variable));
/** The day bars: money out for variable spending, an order paid later in full; never money that came in. */
export const inDayBars = (d: ShareDelta): boolean => d.variable && d.debit && !d.income && d.commitmentId == null;

export interface ShareTerms { variableCents: number; cashCents: number; receivedCents: number; /** By fixed cost: what the others have of its debits that were shared as payments by themselves. */ ofCosts: ReadonlyMap<number, number> }
/** What the corrections of one period change in the inputs of Left to spend. */
export function shareTerms(ds: readonly ShareDelta[]): ShareTerms {
  const ofCosts = new Map<number, number>();
  for (const d of ds) if (d.commitmentId != null) ofCosts.set(d.commitmentId, (ofCosts.get(d.commitmentId) ?? 0) - d.cents);
  return {
    variableCents: sum(ds, isVariable),
    cashCents: sum(ds, (d) => d.categoryKey === CATEGORY_KEY.cash && d.commitmentId == null),
    receivedCents: -sum(ds, (d) => d.income && !d.debit), // a settle-up from a source of income is no income
    ofCosts,
  };
}
/** The fixed costs, each with the others' part of its debits in the period (engine/budget.ts takes it off that cost). A cost that is not in the plan any more counts nowhere, nor does this. */
export const withOthers = (costs: CommitmentRow[], ofCosts: ReadonlyMap<number, number>): CommitmentRow[] =>
  (ofCosts.size ? costs.map((c) => (ofCosts.get(c.id) ? { ...c, othersCents: ofCosts.get(c.id)! } : c)) : costs);

// ---- Orders paid later: the others' part comes off the instalments ------------------------------------

/** The orders paid later of this phone that were shared, with every entry of each, as one JSON value; null while no purchase is shared. */
export const SHARED_ORDERS: SQL = sql`(select case when exists (select 1 from share_splits where kind <> 'commitment') then json_object('me', ${ME},
    'gone', (select json_group_array(json_object('id', id, 'at', removed_at)) from share_members where removed_at is not null),
    'entries', (select json_group_array(json_object('order', oid, 'cents', cents, 'left', remaining, 'plan', plan, 'first', first, 'table', planned, 'banked', banked, 'shares', shares, 'total', total, 'since', since, 'at', at, 'counted', counted)) from (
      select o.id as oid, o.amount_cents as cents, o.remaining_cents as remaining, o.plan as plan, o.first_due as first, o.schedule_json as planned, s.shares_json as shares, s.amount_cents as total, s.since as since, s.updated_at as at, ${COUNTED_ON} as counted,
        exists (select 1 from transactions t where t.id = o.transaction_id and t.source <> 'manual') as banked
      from share_splits s cross join purchases p on p.id = s.attached_id cross join liability_purchases o on (o.transaction_id = ${BANK_ROW} or o.receipt_id = p.receipt_id)
      where s.attached_id in (select q.id from purchases q where q.transaction_id in (select transaction_id from liability_purchases) union select q.id from purchases q where q.receipt_id in (select receipt_id from liability_purchases))
        and s.kind <> 'commitment' and s.share_id is not null and s.payer_id = ${ME} and p.origin = 'own'
      order by s.id))) end)`;

interface OrderEntry { order: number; cents: number; left: number; plan: ScheduleSource['plan']; first: string | null; table: string | null; banked: number; shares: string | null; total: number; since: string | null; at: string | null; counted: string | null }
/** One shared order: its price and what is still open of it, its instalments by the bank, and what each entry of its split changed. */
export interface SharedOrder { id: number; amountCents: number; remainingCents: number; parts: Instalment[]; banked: boolean; changes: PartsChange[] }

/** The orders in a value of SHARED_ORDERS. */
export function parseSharedOrders(json: unknown): SharedOrder[] {
  if (typeof json !== 'string') return [];
  const d = JSON.parse(json) as { me: string | null; gone: Raw['gone']; entries: OrderEntry[] | string };
  const me = d.me;
  if (!me) return [];
  const left = new Map(arr(d.gone).map((g) => [g.id, amsterdamDay(new Date(g.at))]));
  const orders = new Map<number, SharedOrder & { bought: string }>();
  for (const e of arr(d.entries)) {
    const day = ownDay({ since: e.since, at: e.at, counted: null }), shares = sharesOf(e.shares);
    if (!day || !shares) continue;
    let o = orders.get(e.order);
    if (!o) orders.set(e.order, (o = { id: e.order, amountCents: e.cents, remainingCents: e.left, parts: scheduleOf({ amountCents: e.cents, plan: e.plan, firstDue: e.first, scheduleJson: e.table }), banked: !!e.banked, changes: [], bought: day }));
    const bought = o.bought; // the first entry is the split it was shared with
    o.changes.push({ day, ...(e.counted && { counted: e.counted }), amountCents: e.total, othersCents: othersPart(sharesOfPresent(shares, me, (id) => bought > (left.get(id) ?? '9999-12-31')), me) });
  }
  return [...orders.values()].map(({ bought: _b, ...o }) => o);
}

/** Whether anything is or was shared in this household: then the categories count your share, and the pages that show both say so (G-5). */
export async function sharesAnything(db: Db): Promise<boolean> {
  const [r] = (await db.values<[number]>(sql`select exists (select 1 from share_splits)`)) as unknown as [number][];
  return !!r?.[0];
}

/** What to add to "spent" in [from, to], both days in it. One statement. */
export async function shareDeltas(db: Db, from: string, to: string): Promise<ShareDelta[]> {
  const rows = (await db.values<[unknown]>(sql`select ${shareDeltasJson(from, to)}`)) as unknown as [unknown][];
  return parseShareDeltas(rows[0]?.[0]);
}
