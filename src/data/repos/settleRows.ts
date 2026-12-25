import { eq, sql, type SQL } from 'drizzle-orm';
import { CATEGORY_KEY } from '@/lib/categoryKeys';
import type { Db } from '../db';
import { shareSettlements, transactions } from '../schema';
import { isBusinessName } from '@/normalise/merchant';
import { deleteSetting, getSetting, setSetting } from './settings';

// The bank rows a settle-up can stand for (C8, sharing/settleUp.ts decides). What the owner said about them is kept in two kinds of setting: they stay
// on this phone, are in no record, and go with the household (`share.%`).
// `share.settle.payer.<member id>`: the accounts a member paid from, each confirmed by the owner. `share.settle.no.<transaction id>`: a row that settles
// nothing; it keeps the row's day, amount and account too, so that the same row read again after "Reset transactions" is still refused.
const PAYER = 'share.settle.payer.';
const REFUSED = 'share.settle.no.';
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
}

// Claimed by nothing: no receipt, fixed cost, income, purchase (a shared debit is one, by itself or through its receipt) or settle-up, no transfer between own accounts,
// and not refused by the owner.
const FREE = sql`t.receipt_id is null and t.commitment_id is null and t.income_source_id is null
      and not exists (select 1 from receipts r where r.transaction_id = t.id)
      and not exists (select 1 from purchases p where p.transaction_id = t.id)
      and not exists (select 1 from share_settlements y where y.transaction_id = t.id)
      and (t.counterparty_iban is null or t.counterparty_iban not in (select iban from accounts where iban is not null))
      and not exists (select 1 from settings n where ${under('n', REFUSED)} and (n.key = ${REFUSED} || t.id
        or (json_extract(n.value, '$.day') = t.booking_date and json_extract(n.value, '$.cents') = t.amount_cents and json_extract(n.value, '$.iban') is t.counterparty_iban
          and not exists (select 1 from transactions g where g.id = cast(substr(n.key, ${REFUSED.length + 1}) as integer)))))`;
// A debit that can be a payment to another member: from the bank, no cash and no instalment.
const PAYMENT = sql`t.source <> 'manual' and not exists (select 1 from liability_payments l where l.transaction_id = t.id)
      and coalesce((select k.key from categories k where k.id = t.category_id), '') not in (${CATEGORY_KEY.cash}, ${CATEGORY_KEY.outstanding})`;
const PAYERS = sql`(select group_concat(substr(x.key, ${PAYER.length + 1})) from settings x, json_each(x.value) j
      where ${under('x', PAYER)} and json_extract(j.value, '$.iban') = t.counterparty_iban and json_extract(j.value, '$.name') is t.counterparty_name)`;

const payersOf = (v: string | null): string[] => (v ? [...new Set(v.split(','))] : []);

async function credits(db: Db, which: SQL): Promise<SettleCredit[]> {
  const rows = (await db.values<[number, string, number, string | null, string | null]>(sql`select t.id, t.booking_date, t.amount_cents, t.counterparty_name, ${PAYERS}
    from transactions t where ${which} and t.amount_cents > 0 and ${FREE} order by t.booking_date, t.id`)) as unknown as [number, string, number, string | null, string | null][];
  return rows.map(([id, bookingDate, amountCents, name, payers]) => ({ id, bookingDate, amountCents, name, payers: payersOf(payers) }));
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

/** 3b, point 5: not built yet. */
export interface PlannedPayment { kind: 'income' | 'commitment'; id: number; label: string; amountCents: number; cadence: string; members: { id: string; name: string }[] }
export const paymentsInPlan = async (_db: Db): Promise<PlannedPayment[]> => [];
