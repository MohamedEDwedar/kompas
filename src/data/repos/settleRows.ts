import { eq, sql, type SQL } from 'drizzle-orm';
import { CATEGORY_KEY } from '@/lib/categoryKeys';
import type { Db } from '../db';
import { shareSettlements, transactions } from '../schema';
import { isBusinessName } from '@/normalise/merchant';
import { newestRow, onJoint, withJoint } from './jointRows';
import { deleteSetting, getSetting, setSetting } from './settings';

// The bank rows a settle-up can stand for (C8, sharing/settleUp.ts decides). What the owner said about them is kept in two kinds of setting: they stay
// on this phone, are in no record, and go with the household (`share.%`).
// `share.settle.payer.<member id>`: the accounts a member paid from, each confirmed by the owner. `share.settle.no.<transaction id>`: a row that settles
// nothing; it keeps the row's day, amount and account too, so that the same row read again after "Reset transactions" is still refused.
// `share.settle.keep.<income|commitment>:<merchant key>`: a member's payment that is in the plan as income or as a fixed cost, and that the owner keeps there.
const PAYER = 'share.settle.payer.';
const REFUSED = 'share.settle.no.';
const KEEP = 'share.settle.keep.';
const PAYMENT_REQUEST = /tikkie|betaalverzoek|payment request/i;
/** The settings under a prefix that ends in a dot, by the primary key. */
const under = (alias: 'n' | 'x', prefix: string): SQL => sql`${sql.raw(alias)}.key >= ${prefix} and ${sql.raw(alias)}.key < ${prefix.slice(0, -1) + '/'}`;

/** An account a member paid from, with the share ids of the settle-ups the owner confirmed it by. The name belongs to it: some accounts pay for many people. */
interface PayerAccount { iban: string; name: string | null; by: string[] }

export interface SettleCredit {
  id: number;
  bookingDate: string;
  amountCents: number;
  /** Who paid, as the bank names them. */
  name: string | null;
  /** The members whose account this is, as the owner confirmed earlier. */
  payers: string[];
  /** It is in the plan as income: the owner is asked, whatever is known of the account. */
  ofIncome?: boolean;
}

// Claimed by nothing: no receipt, fixed cost, purchase (a shared debit is one, by itself or through its receipt) or settle-up, no transfer between own accounts,
// and not refused by the owner. Never one on a joint account: what comes in there is for both, and what goes out is paid by both (C8).
const UNCLAIMED = sql`t.receipt_id is null and t.commitment_id is null and not ${onJoint()}
      and not exists (select 1 from receipts r where r.transaction_id = t.id)
      and not exists (select 1 from purchases p where p.transaction_id = t.id)
      and not exists (select 1 from share_settlements y where y.transaction_id = t.id)
      and (t.counterparty_iban is null or t.counterparty_iban not in (select iban from accounts where iban is not null))
      and not exists (select 1 from settings n where ${under('n', REFUSED)} and (n.key = ${REFUSED} || t.id
        or (json_extract(n.value, '$.day') = t.booking_date and json_extract(n.value, '$.cents') = t.amount_cents and json_extract(n.value, '$.iban') is t.counterparty_iban
          and not exists (select 1 from transactions g where g.id = cast(substr(n.key, ${REFUSED.length + 1}) as integer)))))`;
const FREE = sql`${UNCLAIMED} and t.income_source_id is null`;
// What a member sends every month was often found as income before there was a household. Then nothing would ever ask whose it is, so such a credit is offered too:
// from an account, not the main income, and not one the owner keeps. A firm's is left out below.
const ASKED = sql`${UNCLAIMED} and (t.income_source_id is null or (t.merchant_key like 'iban:%' and exists (select 1 from income_sources i where i.id = t.income_source_id and i.is_primary = 0)
      and not exists (select 1 from settings z where z.key = ${`${KEEP}income:`} || t.merchant_key)))`;
// A debit that can be a payment to another member: from the bank, no cash and no instalment.
const PAYMENT = sql`t.source <> 'manual' and not exists (select 1 from liability_payments l where l.transaction_id = t.id)
      and coalesce((select k.key from categories k where k.id = t.category_id), '') not in (${CATEGORY_KEY.cash}, ${CATEGORY_KEY.outstanding})`;
const PAYERS = sql`(select group_concat(substr(x.key, ${PAYER.length + 1})) from settings x, json_each(x.value) j
      where ${under('x', PAYER)} and json_extract(j.value, '$.iban') = t.counterparty_iban and json_extract(j.value, '$.name') is t.counterparty_name)`;

const payersOf = (v: string | null): string[] => (v ? [...new Set(v.split(','))] : []);

async function credits(db: Db, which: SQL): Promise<SettleCredit[]> {
  const rows = (await db.values<[number, string, number, string | null, string | null, number]>(sql`select t.id, t.booking_date, t.amount_cents, t.counterparty_name, ${PAYERS}, t.income_source_id is not null
    from transactions t where ${which} and t.amount_cents > 0 and ${ASKED} order by t.booking_date, t.id`)) as unknown as [number, string, number, string | null, string | null, number][];
  return rows.filter((r) => !r[5] || !isBusinessName(r[3] ?? ''))
    .map(([id, bookingDate, amountCents, name, payers, ofIncome]) => ({ id, bookingDate, amountCents, name, payers: payersOf(payers), ...(ofIncome && { ofIncome: true }) }));
}
/** Money in, booked in [from, to], that no other thing stands for: the oldest first. */
export const listSettleCredits = (db: Db, from: string, to: string): Promise<SettleCredit[]> => credits(db, sql`t.booking_date >= ${from} and t.booking_date <= ${to}`);
/** This credit, when nothing stands for it; null when something does by now. */
export const freeSettleCredit = async (db: Db, id: number): Promise<SettleCredit | null> => (await credits(db, sql`t.id = ${id}`))[0] ?? null;

/** A settle-up without its bank row, and one row that fits it. */
export interface SettlePair { settleId: number; shareId: string; /** The other member. */ memberId: string; transactionId: number; payers: string[]; /** The row went to an account, or came from one: no card payment, and no payment request. */ byAccount: boolean }
async function pairs(db: Db, who: SQL, other: SQL, amount: SQL, before: number, after: number, row: SQL): Promise<SettlePair[]> {
  const rows = (await db.values<[number, string, string, number, string | null, number]>(sql`select s.id, coalesce(s.share_id, ''), ${other}, t.id, ${PAYERS}, t.merchant_key like 'iban:%'
    from share_settlements s cross join transactions t
    where ${who} and s.transaction_id is null and t.booking_date >= date(s.day, ${`-${before} days`}) and t.booking_date <= date(s.day, ${`+${after} days`}) and t.amount_cents = ${amount} and ${row}
    order by s.id, abs(julianday(t.booking_date) - julianday(s.day)), t.id`)) as unknown as [number, string, string, number, string | null, number][];
  return rows.map(([settleId, shareId, memberId, transactionId, payers, byAccount]) => ({ settleId, shareId, memberId, transactionId, payers: payersOf(payers), byAccount: !!byAccount }));
}

/** Each settle-up `me` received and the credits of its amount booked within `days` of it, the nearest first. Of any age, in one statement. */
export const receivedPairs = (db: Db, me: string, days: number): Promise<SettlePair[]> => pairs(db, sql`s.to_id = ${me}`, sql`s.from_id`, sql`s.amount_cents`, days, days, FREE);

/** Each settle-up `me` paid and the debits of its amount that can have been that payment: booked from four days before it was received to a day after. */
export const paidPairs = (db: Db, me: string): Promise<SettlePair[]> => pairs(db, sql`s.from_id = ${me}`, sql`s.to_id`, sql`-s.amount_cents`, 4, 1, sql`${FREE} and ${PAYMENT}`);

export const setSettleRow = (db: Db, settleId: number, transactionId: number | null): Promise<unknown> =>
  db.update(shareSettlements).set({ transactionId }).where(eq(shareSettlements.id, settleId));

const rowOf = async (db: Db, id: number) =>
  (await db.select({ day: transactions.bookingDate, cents: transactions.amountCents, iban: transactions.counterpartyIban, name: transactions.counterpartyName, key: transactions.merchantKey }).from(transactions).where(eq(transactions.id, id)))[0];

/** This row settles nothing: it is never proposed, recorded or linked again. */
export async function refuseSettleRow(db: Db, transactionId: number): Promise<void> {
  const t = await rowOf(db, transactionId);
  if (t) await setSetting(db, `${REFUSED}${transactionId}`, { day: t.day, cents: t.cents, iban: t.iban });
}
/** The owner writes a settle-up of that amount and day down by hand: a credit of it that was refused by mistake may stand for it again. */
export const allowSettleRow = async (db: Db, cents: number, day: string): Promise<unknown> =>
  db.run(sql`delete from settings where key >= ${REFUSED} and key < ${REFUSED.slice(0, -1) + '/'} and json_extract(value, '$.cents') = ${cents} and json_extract(value, '$.day') = ${day}`);

/**
 * The owner said that `memberId` paid this credit: the account it came from is theirs from now on. Not one that pays for many people under one name (a
 * payment request, a payment service): the row's key names the account only when it belongs to one payee, and its name must be a person's. A member who pays
 * from a firm of their own is asked every time.
 */
export async function confirmPayer(db: Db, memberId: string, transactionId: number, shareId: string): Promise<void> {
  const t = await rowOf(db, transactionId);
  if (!t?.iban || t.key !== `iban:${t.iban}` || isBusinessName(t.name ?? '') || PAYMENT_REQUEST.test(t.name ?? '')) return;
  const known = (await getSetting<PayerAccount[]>(db, PAYER + memberId)) ?? [];
  const at = known.find((a) => a.iban === t.iban && a.name === t.name);
  if (at?.by.includes(shareId)) return;
  if (at) at.by.push(shareId);
  await setSetting(db, PAYER + memberId, at ? known : [...known, { iban: t.iban, name: t.name, by: [shareId] }]);
}

/** The members who have an account of their own that the owner confirmed. */
export async function knownPayers(db: Db): Promise<Set<string>> {
  const rows = (await db.values<[string]>(sql`select substr(x.key, ${PAYER.length + 1}) from settings x where ${under('x', PAYER)}`)) as unknown as [string][];
  return new Set(rows.map((r) => r[0]));
}

/** That settle-up is undone: the account is forgotten when nothing else confirmed it, and also when the app had recorded this one by itself, so that it asks again. */
export async function forgetPayer(db: Db, memberId: string, transactionId: number, shareId: string): Promise<void> {
  const known = await getSetting<PayerAccount[]>(db, PAYER + memberId);
  if (!known) return;
  const t = await rowOf(db, transactionId);
  const undone = (a: PayerAccount) => !!t && a.iban === t.iban && a.name === t.name && !a.by.includes(shareId); // it was recorded without asking
  const left = known.filter((a) => !undone(a)).map((a) => ({ ...a, by: a.by.filter((x) => x !== shareId) })).filter((a) => a.by.length);
  if (left.length) await setSetting(db, PAYER + memberId, left); else await deleteSetting(db, PAYER + memberId);
}

/** This account is no member's own (it is a joint one, repos/joint.ts): whoever was confirmed as paying from it has no account known by it any more. */
export async function forgetAccount(db: Db, iban: string): Promise<void> {
  const rows = (await db.values<[string]>(sql`select x.key from settings x where ${under('x', PAYER)}`)) as unknown as [string][];
  for (const [key] of rows) {
    const known = (await getSetting<PayerAccount[]>(db, key)) ?? [], left = known.filter((a) => a.iban !== iban);
    if (left.length === known.length) continue;
    if (left.length) await setSetting(db, key, left); else await deleteSetting(db, key);
  }
}

/** The settle-ups `me` received whose bank row is on a joint account or came from one: no member paid them. Their share ids. */
export async function settledOnJoint(db: Db, me: string): Promise<string[]> {
  const rows = (await db.values<[string]>(sql`select s.share_id from share_settlements s join transactions t on t.id = s.transaction_id where s.to_id = ${me} and s.share_id is not null and (${onJoint()} or ${withJoint()}) order by s.id`)) as unknown as [string][];
  return rows.map((r) => r[0]);
}

// ---- A member's payment and the plan (3b, point 5) ------------------------------------------------------

export type PlanKind = 'income' | 'commitment';
const memberKeys = (kind: PlanKind): SQL => sql`(select 'iban:' || json_extract(j.value, '$.iban') from settings x, json_each(x.value) j
      where ${under('x', PAYER)} and not exists (select 1 from settings z where z.key = ${`${KEEP}${kind}:iban:`} || json_extract(j.value, '$.iban')))`;
/**
 * A condition on `transactions`: no payment between members. What stands for a settle-up, and what comes from or goes to an account the owner confirmed as a
 * member's, is no income and no fixed cost, however regular it is; detection does not look at it. What the owner keeps in the plan stays what it is there. On a joint account
 * nothing is between members: what one of them puts on it every month is what it is.
 */
export const NOT_BETWEEN_MEMBERS: SQL = sql`(${onJoint('transactions')} or (transactions.id not in (select transaction_id from share_settlements where transaction_id is not null)
      and not (transactions.amount_cents > 0 and transactions.merchant_key in ${memberKeys('income')}) and not (transactions.amount_cents < 0 and transactions.merchant_key in ${memberKeys('commitment')})))`;

/** A payment between members that is in the plan as income or as a fixed cost: it counts there, and in the balance too. `members`: whose it is; two can share an account. */
export interface PlannedPayment { kind: PlanKind; id: number; label: string; amountCents: number; cadence: string; members: { id: string; name: string }[] }

type Found = [kind: PlanKind, id: number, label: string, cents: number, cadence: string, memberId: string, name: string, payee: string | null];
/** The rows of the plan of these kinds that are a payment between members, as one JSON value: a scalar column that can ride on a statement a reader already runs. Null without a household. */
function plannedJson(kinds: readonly PlanKind[], alsoKept = false): SQL {
  const [me, member] = [sql`(select my_member_id from share_household limit 1)`, sql`substr(x.key, ${PAYER.length + 1})`];
  const kept = (kind: PlanKind) => (alsoKept ? sql`1` : sql`not exists (select 1 from settings z where z.key = ${`${KEEP}${kind}:`} || i.merchant_key)`);
  // Paid from a joint account, or coming in on it: no payment between two members, whoever is at the other end.
  const ofJoint = (kind: PlanKind) => newestRow(kind === 'income' ? 'income_source_id' : 'commitment_id', sql`i.id`, onJoint('newest'));
  const known = (kind: PlanKind, table: SQL) => sql`select ${kind} as kind, i.id as id, i.label as label, i.amount_cents as cents, i.cadence as cadence, ${member} as member, m.name as name, null as payee from settings x, json_each(x.value) j
      join ${table} i on i.merchant_key = 'iban:' || json_extract(j.value, '$.iban') join share_members m on m.id = ${member} where ${under('x', PAYER)} and i.active = 1 and ${kept(kind)} and not ${ofJoint(kind)}`;
  const fits = (kind: PlanKind, table: SQL, link: SQL, mine: SQL, other: SQL, cents: SQL, before: number, after: number) => sql`select ${kind}, i.id, i.label, i.amount_cents, i.cadence, ${other}, m.name, t.counterparty_name
      from share_settlements s cross join transactions t cross join ${table} i on i.id = ${link} join share_members m on m.id = ${other}
      where ${mine} = ${me} and s.transaction_id is null and t.booking_date >= date(s.day, ${`-${before} days`}) and t.booking_date <= date(s.day, ${`+${after} days`}) and t.amount_cents = ${cents}
        and t.merchant_key like 'iban:%' and t.merchant_key = i.merchant_key and i.active = 1 and ${kept(kind)} and not ${onJoint()}`;
  const of: Record<PlanKind, SQL[]> = {
    income: [known('income', sql`income_sources`), fits('income', sql`income_sources`, sql`t.income_source_id`, sql`s.to_id`, sql`s.from_id`, sql`s.amount_cents`, 3, 3)],
    commitment: [known('commitment', sql`commitments`), fits('commitment', sql`commitments`, sql`t.commitment_id`, sql`s.from_id`, sql`s.to_id`, sql`-s.amount_cents`, 4, 1)],
  };
  return sql`(select case when exists (select 1 from share_household) then (select json_group_array(json_array(kind, id, label, cents, cadence, member, name, payee))
      from (${sql.join(kinds.flatMap((k) => of[k]), sql` union `)} order by 1, 2, 7)) end)`;
}

/**
 * The incomes that the app can tell to be a member's payment and that the owner has not answered about yet: they are not counted on (G-4). Left to spend would be too
 * high by them, every month; what is really income is back in it after "Keep". For loadCycleInputs and loadCycleInputsMany, read by plannedIds.
 */
export const MEMBERS_INCOME: SQL = plannedJson(['income']);
export const plannedIds = (json: unknown): Set<number> => new Set(parsePlanned(json).map((p) => p.id));

/**
 * The ones the app can tell: from or to an account that the owner confirmed as a member's, or a row of the plan that fits a settle-up which still looks for its bank
 * row (of its amount and in its days, by account and not of a firm). The owner answers with settlesUp or keepInPlan (sharing/settleUp.ts). One statement.
 */
export async function paymentsInPlan(db: Db): Promise<PlannedPayment[]> {
  const [r] = (await db.values<[unknown]>(sql`select ${plannedJson(['income', 'commitment'])}`)) as unknown as [unknown][];
  return parsePlanned(r?.[0]);
}
/** Whether this fixed cost is a payment to another member, also when the owner keeps it in the plan. It settles what one owes the other, so it can never be shared as a cost (I-6). One statement. */
export async function paysMember(db: Db, commitmentId: number): Promise<boolean> {
  const [r] = (await db.values<[unknown]>(sql`select ${plannedJson(['commitment'], true)}`)) as unknown as [unknown][];
  return parsePlanned(r?.[0]).some((p) => p.id === commitmentId);
}
function parsePlanned(json: unknown): PlannedPayment[] {
  const out: PlannedPayment[] = [];
  for (const [kind, id, label, cents, cadence, memberId, name, payee] of typeof json === 'string' ? (JSON.parse(json) as Found[]) : []) {
    if (isBusinessName(payee ?? '')) continue;
    let p = out.find((x) => x.kind === kind && x.id === Number(id));
    if (!p) out.push((p = { kind, id: Number(id), label, amountCents: Number(cents), cadence, members: [] }));
    if (!p.members.some((m) => m.id === memberId)) p.members.push({ id: memberId, name });
  }
  return out;
}

/** The owner keeps it in the plan as what it is there: it is not asked again, and detection goes on with it. */
export async function keepPlanned(db: Db, kind: PlanKind, id: number): Promise<void> {
  const [r] = (await db.values<[string | null]>(sql`select merchant_key from ${kind === 'income' ? sql`income_sources` : sql`commitments`} where id = ${id}`)) as unknown as [string | null][];
  if (r?.[0]) await setSetting(db, `${KEEP}${kind}:${r[0]}`, true);
}
