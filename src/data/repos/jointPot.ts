import { sql } from 'drizzle-orm';
import { incomeBetween, type IncomeRow } from '@/engine/budget';
import { EARLY_DAYS } from '@/engine/due';
import { pot, POT_DAYS, type Pot, type PotBill, type PotFacts } from '@/engine/joint';
import { occurrencesBetween } from '@/engine/occurrence';
import { debitPays, paidWindowDays } from '@/engine/paidWindow';
import type { Transfer } from '@/engine/putIn';
import { addDays, amsterdamDay } from '@/lib/dateMath';
import { isBusinessName } from '@/normalise/merchant';
import type { Db } from '../db';
import { commitmentOf, FIXED_COST_COLUMNS, type FixedCostRow } from './engineInputs';

// The pot (C8, J-5): what engine/joint.ts needs of the joint accounts, from the rows of the bank alone, so that both phones find the same. All joint current accounts are one pot; what goes from the one to
// the other is nothing. A joint savings account is none.

/** Far enough back for three whole months of the pot before this one, and the days of the first of them. */
const BACK_DAYS = 140;
const POTS = sql`(select id from accounts where joint_since is not null and joint_until is null and role <> 'savings')`;

type AccountJson = [cents: number | null, asOf: string | null, since: string, first: string | null];
/** `own`: the account at the other end is one of this phone: 'me' (it counts), 'pot' (another joint one) or 'aside' (savings, and what does not count). */
type RowJson = [id: number, day: string, cents: number, key: string, name: string | null, own: 'me' | 'pot' | 'aside' | null, commitmentId: number | null, incomeId: number | null];
type IncomeJson = [id: number, cents: number, cadence: IncomeRow['cadence'], anchor: string | null, day: number | null, month: number | null, kind: string | null];

export interface JointPot {
  pot: Pot;
  /** What is on it, and the day on which the bank said so; of two accounts the older day. Null when the bank gave none for one of them. */
  balance: { day: string; cents: number } | null;
  /** Its bills of the coming month, and those that passed and were not booked. */
  bills: PotBill[];
  /** The name at the bank of everybody else who puts money on it, by `who` of the pot. */
  names: Record<string, string>;
  /** A salary comes in on it: then it is no pot that is filled every month (the card shows the balance and the bills only). */
  salary: boolean;
}

/** Null without a joint current account. One statement. */
export async function loadJoint(db: Db, now: Date): Promise<JointPot | null> {
  const today = amsterdamDay(now), back = addDays(today, -BACK_DAYS);
  const [r] = (await db.values<string[]>(sql`select
      (select json_group_array(json_array(a.balance_cents, a.balance_as_of, a.joint_since, (select min(x.booking_date) from transactions x where x.account_id = a.id and x.source <> 'manual'))) from accounts a where a.id in ${POTS}),
      (select json_group_array(json_array(t.id, t.booking_date, t.amount_cents, t.merchant_key, t.counterparty_name,
          (select case when o.id in ${POTS} then 'pot' when o.role <> 'savings' and o.in_budget = 1 then 'me' else 'aside' end from accounts o where o.iban = t.counterparty_iban limit 1), t.commitment_id, t.income_source_id))
        from transactions t where t.account_id in ${POTS} and t.booking_date >= ${back} and t.source <> 'manual'),
      (select json_group_array(json_array(${FIXED_COST_COLUMNS})) from commitments c join categories k on k.id = c.category_id where c.on_joint = 1 and c.confirmed = 1 and c.active = 1),
      (select json_group_array(json_array(t.commitment_id, t.booking_date)) from transactions t join commitments c on c.id = t.commitment_id where c.on_joint = 1 and t.amount_cents < 0 and t.booking_date >= ${addDays(today, -2 * paidWindowDays('yearly'))}),
      (select json_group_array(json_array(i.id, i.amount_cents, i.cadence, i.anchor_date, i.day_of_month, i.month, case when json_valid(i.detected_json) then json_extract(i.detected_json, '$.kind') end)) from income_sources i where i.on_joint = 1 and i.confirmed = 1 and i.active = 1)
    where exists ${POTS}`)) as unknown as string[][];
  if (!r) return null;
  const [accounts, rows, costs, debits, incomes] = r.map((x) => JSON.parse(x)) as [AccountJson[], RowJson[], FixedCostRow[], [number, string][], IncomeJson[]];

  const dayOf = (asOf: string) => (asOf.length === 10 ? asOf : amsterdamDay(new Date(asOf)));
  const known = accounts.every(([cents, asOf]) => cents != null && asOf != null);
  const balance = known ? { day: accounts.map(([, asOf]) => dayOf(asOf!)).sort()[0], cents: accounts.reduce((a, [cents]) => a + cents!, 0) } : null;

  // Who puts money on it: my own account that counts, and everybody else who put more on it from an account than went to them. A firm does not, nor does what the classifier knows for another income.
  const income = new Map(incomes.map((i) => [i[0], i])), ofIncome = (x: RowJson) => (x[7] == null ? undefined : income.get(x[7]));
  const firm = (x: RowJson) => isBusinessName(x[4] ?? '') || ![undefined, null, 'transfer_to_person'].includes(ofIncome(x)?.[6]);
  const sums = new Map<string, number>();
  for (const x of rows) if (!x[5] && x[3].startsWith('iban:') && !firm(x)) sums.set(x[3], (sums.get(x[3]) ?? 0) + x[2]);
  const whoOf = (x: RowJson): string | null => (x[5] === 'me' ? 'me' : !x[5] && (sums.get(x[3]) ?? 0) > 0 ? x[3] : null);
  const people = new Map<string, { who: string; terms: null; transfers: Transfer[] }>([['me', { who: 'me', terms: null, transfers: [] }]]), names: Record<string, string> = {}; // J-4 gives what I typed
  const spent: PotFacts['spent'][number][] = [];
  for (const x of [...rows].sort((a, b) => a[1].localeCompare(b[1]) || a[0] - b[0])) {
    const [id, day, cents, , name, own, commitmentId, incomeId] = x, who = whoOf(x);
    if (own === 'pot' || (commitmentId != null && cents < 0)) continue;
    if (who) {
      (people.get(who) ?? people.set(who, { who, terms: null, transfers: [] }).get(who)!).transfers.push({ id, day, cents });
      if (who !== 'me' && name) names[who] = name;
    }
    if (cents < 0) spent.push({ day, cents: -cents, ...((who || own) && { moved: true }) });
    else if (!who && !own && incomeId == null) spent.push({ day, cents: -cents }); // money back
  }

  const paid = new Map<number, string[]>();
  for (const [id, day] of debits) paid.set(id, [...(paid.get(id) ?? []), day]);
  const commitments = costs.map(commitmentOf);
  // Behind us it is still to be booked when the bank can show it; one typed by hand only until the balance is of a later day.
  const bills = commitments.filter((c) => !c.estimate && c.amountCents > 0).flatMap((c) => occurrencesBetween(c, addDays(today, -paidWindowDays(c.cadence)), addDays(today, POT_DAYS))
    .filter((day) => (day >= today || c.matchable || (balance != null && day > balance.day)) && !paid.get(c.id)?.some((d) => debitPays(d, day, c.cadence)))
    .map((day): PotBill => ({ id: c.id, label: c.label, day, cents: c.amountCents }))).sort((a, b) => a.day.localeCompare(b.day) || a.id - b.id);

  const others = incomes.filter(([id]) => rows.some((x) => x[7] === id && firm(x)));
  const due = others.flatMap(([id, cents, cadence, anchorDate, dayOfMonth, month]) => {
    const row: IncomeRow = { id, amountCents: cents, cadence, anchorDate, dayOfMonth, month, isPrimary: false }, came = rows.filter((x) => x[7] === id).map((x) => x[1]);
    return Array.from({ length: POT_DAYS + paidWindowDays('monthly') + 1 }, (_, n) => addDays(today, n - paidWindowDays('monthly')))
      .filter((day) => incomeBetween([row], day, day) > 0 && !came.some((d) => d >= addDays(day, -EARLY_DAYS) && d <= addDays(day, paidWindowDays('monthly')))).map((day) => ({ day, cents }));
  });

  const facts: PotFacts = {
    today, since: accounts.map((a) => a[2]).sort()[0], from: accounts.flatMap((a) => (a[3] ? [a[3]] : [])).sort()[0] ?? today, balance, bills,
    yearly: commitments.filter((c) => c.cadence !== 'monthly').map((c) => ({ ...c, debitDays: paid.get(c.id) })), incomes: due, spent, people: [...people.values()],
  };
  return { pot: pot(facts), balance, bills, names, salary: others.some(([id, , , , , , kind]) => kind === 'salary' || (kind == null && rows.some((x) => x[7] === id && isBusinessName(x[4] ?? '')))) };
}
