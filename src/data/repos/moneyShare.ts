import { sql, type SQL } from 'drizzle-orm';
import { openParts } from '@/engine/agendaPayments';
import { yourParts } from '@/engine/outstanding';
import type { CommitmentRow } from '@/engine/budget';
import { debitOfBill, paidWindowDays } from '@/engine/paidWindow';
import { CATEGORY_KEY } from '@/lib/categoryKeys';
import { getClock } from '@/lib/clock';
import { addDays, amsterdamDay } from '@/lib/dateMath';
import { occurrencesOf, parseSplitData, SPLIT_JSON, type SplitLine } from '@/sharing/yourShare';
import type { Scope } from '@/sharing/scope';
import type { Db } from '../db';
import { arr, parseShareDeltas, parseSharedOrders, SHARED_ORDERS, shareDeltasJson, within } from './myShare';

// Money at your share (C8, ruling P-3): the bank's rows count in full, as before, and these corrections come on top, in the same category, so By category
// still sums to Out. They are the corrections of the shared purchases and the settle-ups (myShare.ts), with two things that have no bank row of their own there:
// - a shared fixed cost: what the others have of a bill comes off the debit that paid it, on its day; my part of a bill another member pays counts on its due day;
// - an order paid later: what the others have of an instalment comes off on its due day, once it was paid.
// What another member pays follows the balance: a bill counts there from the day after it fell due. What I paid is known by its debit.

export interface MoneyShare {
  day: string;
  categoryKey: string;
  /** The figure it is part of. */
  part: 'fixed' | 'variable' | 'in';
  /** What to add to that figure. */
  cents: number;
  /** The scope that lists the bank row it belongs to, so that Mine and Shared add up to All. */
  scope: 'mine' | 'shared';
}
export interface MoneyShares { list: MoneyShare[]; categories: ReadonlyMap<string, { label: string; kind: string }> }

const AROUND = 2 * paidWindowDays('yearly'); // a debit and its due day can lie on two sides of the period's first or last day
/** Everything the corrections of [from, to] are made of, as one JSON value that rides on a statement of Money. Null while nothing is shared. */
export const moneySharesJson = (from: string, to: string): SQL => sql`(select case when exists (select 1 from share_splits) or exists (select 1 from share_settlements where transaction_id is not null) then json_object(
    'from', ${from}, 'to', ${to}, 'purchases', ${shareDeltasJson(from, to)}, 'orders', ${SHARED_ORDERS}, 'costs', ${SPLIT_JSON},
    'debits', (select json_group_array(json_object('cost', cost, 'day', day, 'cents', cents, 'cat', cat)) from (select t.commitment_id as cost, t.booking_date as day, -t.amount_cents as cents, k.key as cat
      from (select distinct attached_id as id from share_splits where kind = 'commitment' and attached_id is not null) c cross join transactions t on t.commitment_id = c.id left join categories k on k.id = t.category_id
      where t.booking_date >= date(${from}, ${`-${AROUND} days`}) and t.booking_date <= date(${to}, ${`+${AROUND} days`}) and t.amount_cents < 0 and t.source <> 'manual' and t.income_source_id is null
        and coalesce(k.kind, 'variable') in ('fixed', 'variable') order by t.booking_date, t.id)),
    'categories', (select json_group_array(json_object('key', key, 'label', name, 'kind', kind)) from categories)) end)`;

interface Debit { cost: number; day: string; cents: number; cat: string | null }
interface Raw { from: string; to: string; purchases: unknown; orders: unknown; costs: unknown; debits: Debit[] | string; categories: { key: string; label: string; kind: string }[] | string }
const textOf = (v: unknown): unknown => (v == null || typeof v === 'string' ? v : JSON.stringify(v)); // a value nested as JSON or as its text (`arr` in myShare.ts)

/** A shared fixed cost in the bank's rows: each bill meets the nearest debit of its cost that can have paid it, also one that was debited before its day, and each debit pays one bill. */
function ofCosts(d: Raw, today: string): MoneyShare[] {
  const sp = parseSplitData(textOf(d.costs));
  if (!sp) return [];
  const free = arr(d.debits);
  const shared = (cost: number, day: string) => sp.lines.some((l: SplitLine) => l.attachedId === cost && l.since <= day && (!l.until || day < l.until)); // SHARED_TX's own rule
  return occurrencesOf(sp.lines, sp.members, sp.me, addDays(today, AROUND), { start: addDays(d.from, -AROUND), end: addDays(d.to, AROUND) }).sort((a, b) => a.due.localeCompare(b.due)).flatMap(({ line, due, amountCents, shares }): MoneyShare[] => {
    const mine = shares[sp.me] ?? 0;
    if (line.payerId !== sp.me) return mine && due < today ? [{ day: due, categoryKey: line.categoryKey, part: 'fixed', cents: mine, scope: 'shared' }] : [];
    const near = debitOfBill(free.filter((x) => x.cost === line.attachedId), { due, cents: amountCents, cadence: line.cadence as CommitmentRow['cadence'] });
    if (!near) return []; // not paid yet, or not by this account: nothing left it
    free.splice(free.indexOf(near), 1);
    const others = Math.min(amountCents - mine, near.cents);
    return others ? [{ day: near.day, categoryKey: near.cat ?? CATEGORY_KEY.other, part: 'fixed', cents: -others, scope: shared(near.cost, near.day) ? 'shared' : 'mine' }] : [];
  });
}

export function parseMoneyShares(json: unknown, today: string = amsterdamDay(getClock()())): MoneyShares {
  if (typeof json !== 'string') return { list: [], categories: new Map() };
  const d = JSON.parse(json) as Raw;
  const categories = new Map(arr(d.categories).map((c) => [c.key, { label: c.label, kind: c.kind }]));
  const purchases = parseShareDeltas(textOf(d.purchases), today)
    .flatMap((x): MoneyShare[] => (x.money ? [{ day: x.day, categoryKey: x.categoryKey || CATEGORY_KEY.other, part: x.money, cents: x.money === 'in' ? -x.cents : x.cents, scope: x.scope }] : []));
  // The provider's debits are filed under Outstanding, whatever was bought.
  const part = categories.get(CATEGORY_KEY.outstanding)?.kind === 'variable' ? 'variable' : 'fixed';
  const orders = parseSharedOrders(textOf(d.orders)).filter((o) => !o.banked).flatMap((o) => {
    const parts = yourParts(o.parts, o.changes).map((p) => ({ merchant: '', ...p })).sort((a, b) => a.due.localeCompare(b.due));
    const open = openParts({ amountCents: o.amountCents, remainingCents: o.remainingCents, parts });
    return parts.flatMap((p, i): MoneyShare[] => (p.amountCents !== p.bankCents && p.due <= today && open[i].amountCents === 0 ? [{ day: p.due, categoryKey: CATEGORY_KEY.outstanding, part, cents: p.amountCents - p.bankCents, scope: 'shared' }] : []));
  });
  return { list: within([...purchases, ...orders, ...ofCosts(d, today)], { start: d.from, end: d.to }), categories };
}

/**
 * What to add to the totals of the categories in the Assistant's analytics input (repos/analytics.ts), where every row counts in its own category and an order paid
 * later in full on the day it was bought: your share of the shared payments, of those orders and of the shared fixed costs. Below a category nothing is divided:
 * what a product costs is what it costs.
 */
export async function categoryShares(db: Db, from: string, to: string, today: string): Promise<{ day: string; categoryKey: string; cents: number }[]> {
  const [r] = (await db.values<[unknown]>(sql`select ${moneySharesJson(from, to)}`)) as unknown as [unknown][];
  if (typeof r?.[0] !== 'string') return [];
  const d = JSON.parse(r[0]) as Raw, spending = new Set(arr(d.categories).filter((c) => (c.kind === 'variable' || c.kind === 'fixed') && c.key !== CATEGORY_KEY.outstanding).map((c) => c.key));
  return within([...parseShareDeltas(textOf(d.purchases), today), ...ofCosts(d, today)], { start: from, end: to }).filter((x) => spending.has(x.categoryKey));
}

/** The corrections a page of this scope takes. */
export const inScope = (list: readonly MoneyShare[], scope: Scope): MoneyShare[] => list.filter((x) => scope === 'all' || x.scope === scope);
