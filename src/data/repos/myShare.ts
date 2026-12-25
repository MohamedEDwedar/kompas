import { sql, type SQL } from 'drizzle-orm';
import { amsterdamDay } from '@/lib/dateMath';
import { BANK_ROW } from '@/sharing/scope';
import type { Db } from '../db';

// Household sharing (C8), the one definition of your share: what counts for me is what I paid less what the others owe me of it, and my part of
// what they paid. Not "my part of what I paid": the two differ as soon as an amount changes after the split (a refund, a tip), and only this one
// keeps every cent in exactly one place. A settle-up is no spending on either phone, whatever its bank row was filed under.
// The readers count bank rows as before and add these corrections; the others' parts and the balance (sharing/settle.ts) come from the same
// frozen shares. A shared fixed cost is not in here: sharing/yourShare.ts applyShares puts your share in its place.

export interface ShareDelta {
  /** The bank row's own day; for what another member paid the day it was bought, as the balance dates it. */
  day: string;
  /** The bank row's own category, or the one the split names. Empty for a row nobody has filed and for a split without a known category. */
  categoryKey: string;
  /** In the variable spend. What another member paid without a known category is; a row of mine that nobody has filed is not, as it counts nowhere itself. */
  variable: boolean;
  /** The bank row is a debit of this fixed cost. */
  commitmentId: number | null;
  /** The bank row belongs to a source of income. */
  income: boolean;
  /** The bank row is an order paid later: its instalments count instead of it, except in a budget. */
  payLater: boolean;
  /** Money out: false for a settle-up that came in. */
  debit: boolean;
  /** What to add to "spent": below zero for the others' part of what I paid. */
  cents: number;
  /** The bank row it corrects, null for what another member paid. */
  transactionId: number | null;
}

const ME = sql`(select my_member_id from share_household limit 1)`;
// A bank row `t` with its category `k`, and the same columns as JSON.
const ROW = sql`t.id as id, t.booking_date as day, t.amount_cents as cents, k.key as cat, k.kind as kind, t.commitment_id is not null as fixed,
      t.id in (select transaction_id from liability_purchases where transaction_id is not null) as later`;
const ROW_JSON = sql`'id', id, 'day', day, 'cents', cents, 'cat', cat, 'kind', kind, 'fixed', fixed, 'later', later`;
// The day of a split without one is worked out in parseShareDeltas (the Amsterdam day of an instant); the UTC day is at most one before it.
const SPLIT_DAY = sql`coalesce(s.since, substr(s.updated_at, 1, 10))`;

/**
 * Everything the corrections of [from, to] are made of, as one JSON value: a scalar column that rides on a statement a reader already runs, as
 * SPLIT_JSON does. Null without a purchase split and without a linked settle-up. It starts at the few splits and settle-ups and follows primary
 * keys (`cross join` keeps that order), never at the bank rows.
 */
export const shareDeltasJson = (from: string, to: string): SQL => sql`(select case when exists (select 1 from share_splits where kind = 'purchase') or exists (select 1 from share_settlements where transaction_id is not null) then json_object(
    'me', ${ME}, 'from', ${from}, 'to', ${to},
    'mine', (select json_group_array(json_object(${ROW_JSON}, 'shares', shares)) from (select ${ROW}, s.shares_json as shares
      from share_splits s cross join purchases p on p.id = s.attached_id cross join transactions t on t.id = ${BANK_ROW} left join categories k on k.id = t.category_id
      where s.kind = 'purchase' and s.share_id is not null and s.payer_id = ${ME} and p.origin = 'own' and t.amount_cents < 0 and t.booking_date >= ${from} and t.booking_date <= ${to} order by s.id)),
    'theirs', (select json_group_array(json_object('shares', shares, 'since', since, 'at', at, 'cat', cat, 'kind', kind)) from (select s.shares_json as shares, s.since as since, s.updated_at as at, k.key as cat, k.kind as kind
      from share_splits s left join categories k on k.key = s.category_key
      where s.kind = 'purchase' and s.share_id is not null and s.payer_id <> ${ME} and ${SPLIT_DAY} >= date(${from}, '-1 day') and ${SPLIT_DAY} <= ${to} order by s.id)),
    'settled', (select json_group_array(json_object(${ROW_JSON})) from (select ${ROW}
      from share_settlements x cross join transactions t on t.id = x.transaction_id left join categories k on k.id = t.category_id
      where t.booking_date >= ${from} and t.booking_date <= ${to} order by x.id))) end)`;

interface BankRow { id: number; day: string; cents: number; cat: string | null; kind: string | null; fixed: number; later: number }
interface TheirSplit { shares: string | null; since: string | null; at: string | null; cat: string | null; kind: string | null }
interface Raw { me: string | null; from: string; to: string; mine: (BankRow & { shares: string | null })[] | string; theirs: TheirSplit[] | string; settled: BankRow[] | string }

// An older SQLite drops the JSON subtype through a subquery, so a nested array can arrive as its text (as in parseSplitData).
const arr = <T,>(v: T[] | string): T[] => (typeof v === 'string' ? (JSON.parse(v) as T[]) : v);
/** The frozen shares, member id to cents; null when they cannot be read, and then the balance has no entry for the split either. */
function sharesOf(json: string | null): Record<string, number> | null {
  try {
    const v = json ? (JSON.parse(json) as unknown) : null;
    return v && typeof v === 'object' && !Array.isArray(v) ? (v as Record<string, number>) : null;
  } catch { return null; }
}
const onRow = (r: BankRow, cents: number): ShareDelta => ({ day: r.day, categoryKey: r.cat ?? '', variable: r.kind === 'variable', commitmentId: r.fixed ? 0 : null, income: false, payLater: !!r.later, debit: r.cents < 0, cents, transactionId: r.id });

/** The corrections in a value of `shareDeltasJson`: what I paid, then what the others paid, then the settle-ups. */
export function parseShareDeltas(json: unknown): ShareDelta[] {
  if (typeof json !== 'string') return [];
  const d = JSON.parse(json) as Raw;
  const me = d.me;
  if (!me) return [];
  const out: ShareDelta[] = [];
  const unshared = new Map<number, number>(); // what is left of a bank row to owe: the others never owe more than was paid, also not over two splits
  for (const r of arr(d.mine)) {
    const others = Object.entries(sharesOf(r.shares) ?? {}).reduce((a, [id, c]) => (id === me ? a : a + c), 0);
    const room = unshared.get(r.id) ?? -r.cents;
    const cents = Math.min(others, room);
    unshared.set(r.id, room - cents);
    if (cents > 0) out.push(onRow(r, -cents));
  }
  for (const s of arr(d.theirs)) {
    const day = s.since ?? (s.at ? amsterdamDay(new Date(s.at)) : null);
    const cents = sharesOf(s.shares)?.[me] ?? 0;
    if (!day || day < d.from || day > d.to || cents <= 0) continue;
    out.push({ day, categoryKey: s.cat ?? '', variable: s.kind == null || s.kind === 'variable', commitmentId: null, income: false, payLater: false, debit: true, cents, transactionId: null });
  }
  for (const r of arr(d.settled)) out.push(onRow(r, r.cents)); // the row counts as -cents: adding its own cents takes it out
  return out;
}

/** What to add to "spent" in [from, to], both days in it. One statement. */
export async function shareDeltas(db: Db, from: string, to: string): Promise<ShareDelta[]> {
  const rows = (await db.values<[unknown]>(sql`select ${shareDeltasJson(from, to)}`)) as unknown as [unknown][];
  return parseShareDeltas(rows[0]?.[0]);
}
