import { and, asc, eq, gte, inArray, isNotNull, isNull, lt, lte, sql, type SQL } from 'drizzle-orm';
import type { Db } from '../db';
import { categories, commitments, incomeSources, shareFields, shareMembers, shareOutbox, shareSettlements, shareSplits, transactions } from '../schema';
import { countedOn } from './countedOn';
import { onJoint } from './jointRows';
import { getPurchaseByReceipt, getPurchaseByTransaction } from './purchases';
import { allowSettleRow, confirmPayer, freeSettleCredit, setSettleRow } from './settleRows';
import { deleteSetting, setSetting } from './settings';
import { knownMemberIds, validatedSplit, validDay, viewOf } from '@/sharing/adapters/split';
import { BANK_ROW, SHARED_NOW } from '@/sharing/scope';
import { CATEGORY_KEY } from '@/lib/categoryKeys';
import { validatedSettle } from '@/sharing/adapters/settle';
import { decodeHlc } from '@/sharing/hlc';
import { validIncome } from '@/sharing/members';
import { emitBatch, recordLocalChange } from '@/sharing/record';
import { getHousehold, linkFor } from '@/sharing/repo';
import { withShareLock } from '@/sharing/sync';
import { addDays, amsterdamDay } from '@/lib/dateMath';
import { dueDate, type CommitmentRow } from '@/engine/budget';
import { billsOf, debitsOfBills } from '@/engine/paidWindow';
import { behind, inRatio, othersPart, sumSplits, type SplitSum } from '@/engine/split';
import { incomeMonthlyCents } from '@/engine/income';
import type { Cycle } from '@/engine/cycle';

// Household sharing S2: shared fixed costs and purchases (splits) and settle-ups. Local rows are written here; every write goes
// through recordLocalChange with shareable keys only (attachedId and transactionId never reach a change object).

type Row = typeof shareSplits.$inferSelect;
export type SplitRow = Row;
export interface SplitInput {
  kind: 'commitment' | 'purchase';
  /** The local commitment or purchase this split belongs to on this phone. */
  attachedId: number;
  label: string;
  amountCents: number;
  payerId: string;
  mode: 'equal' | 'income' | 'custom';
  percents?: Record<string, number> | null;
  shares?: Record<string, number> | null;
  purchaseShareId?: string | null;
  since?: string | null;
  /** The day sharing stopped; null while shared (marking a stopped cost shared again starts a new window: since today, until null). */
  until?: string | null;
  cadence?: 'monthly' | 'quarterly' | 'yearly' | null;
  dueDay?: number | null;
  dueMonth?: number | null;
  categoryKey?: string | null;
}

const valuesOf = (v: ReturnType<typeof validatedSplit>, now: Date) => ({
  kind: v.kind, label: v.label, amountCents: v.amountCents, payerId: v.payerId, mode: v.mode, percentsJson: v.percents ? JSON.stringify(v.percents) : null,
  sharesJson: v.shares ? JSON.stringify(v.shares) : null, purchaseShareId: v.purchaseShareId, since: v.since, until: v.until, cadence: v.cadence, dueDay: v.dueDay, dueMonth: v.dueMonth,
  categoryKey: v.categoryKey, updatedAt: now.toISOString(),
});

/** The fields of the shareable view that differ between two rows. */
function changedFields(before: Row, after: Row): Record<string, unknown> {
  const a = viewOf(before) as Record<string, unknown>, b = viewOf(after) as Record<string, unknown>;
  return Object.fromEntries(Object.keys(b).filter((k) => JSON.stringify(a[k]) !== JSON.stringify(b[k])).map((k) => [k, b[k]]));
}

/** True when the split has an occurrence due before today: that window is history (Task 4 reads balances from it) and is never edited in money terms or deleted. */
export function hasPastOccurrence(row: Pick<Row, 'since' | 'until' | 'cadence' | 'dueDay' | 'dueMonth'>, today: string): boolean {
  if (!row.since || !row.cadence || !behind(row.since, today)) return false; // the same rule as the balance (engine/split behind)
  const last = row.until && row.until < today ? addDays(row.until, -1) : addDays(today, -1);
  if (last < row.since) return false;
  return dueDate(billOf(row), { start: row.since, end: last } as Cycle) != null;
}

/** What a window says of its bills, for the engine: their days only. */
export const billOf = (w: Pick<Row, 'cadence' | 'dueDay' | 'dueMonth'>): CommitmentRow => ({ id: 0, label: '', amountCents: 0, cadence: w.cadence!, dueDay: w.dueDay, dueMonth: w.dueMonth, categoryKey: '' });

const MONEY = ['amountCents', 'payerId', 'mode', 'percentsJson', 'sharesJson', 'cadence', 'dueDay', 'dueMonth'] as const;
const moneyChanged = (a: Row, b: Partial<Pick<Row, (typeof MONEY)[number]>>) => MONEY.some((k) => k in b && JSON.stringify(a[k] ?? null) !== JSON.stringify(b[k] ?? null));

async function insertRow(db: Db, set: Omit<typeof shareSplits.$inferInsert, 'id' | 'shareId' | 'attachedId'>, attachedId: number, now: Date, priv = 0): Promise<number> {
  const counted = set.kind === 'commitment' ? null : await countedOn(db, set.since ?? null, now);
  const id = (await db.insert(shareSplits).values({ ...set, attachedId, private: priv, countedOn: counted }).returning({ id: shareSplits.id }))[0].id;
  await db.update(shareSplits).set({ shareId: await linkFor(db, 'split', id, now) }).where(eq(shareSplits.id, id));
  await recordLocalChange(db, 'split', id, 'created', now);
  return id;
}

/** Ends a window on `until`, today or earlier (a recorded change): its occurrences before that day stay shared. */
async function endWindow(db: Db, row: Row, until: string, now: Date): Promise<void> {
  await db.update(shareSplits).set({ until, updatedAt: now.toISOString() }).where(eq(shareSplits.id, row.id));
  await recordLocalChange(db, 'split', row.id, { until }, now);
}

/** Ends a window on `until`, and leaves no trace of one in which nothing fell due. For a caller that holds the lock. */
export async function stopOn(db: Db, row: Row, until: string, now: Date): Promise<void> {
  if (hasPastOccurrence({ ...row, until }, amsterdamDay(now))) await endWindow(db, row, until, now);
  else if (row.shareId) await deleteSplit(db, row.shareId, now);
}
/** A window that starts on the day it says, also a day behind us. For a caller that holds the lock and has seen that the cost has no live one. */
export const startWindow = async (db: Db, input: SplitInput, now: Date): Promise<number> =>
  insertRow(db, valuesOf(validatedSplit({ ...input, until: null }, await knownMemberIds(db), amsterdamDay(now)), now), input.attachedId, now);

/** The same sharing as in `row`, from a later bill of it (`since`) until `until` (null: it runs). For a caller that holds the lock and has ended `row` before that. */
export async function againFrom(db: Db, row: Row, since: string, until: string | null, now: Date): Promise<void> {
  const { id: _id, shareId: _share, attachedId, private: priv, countedOn: _counted, ...terms } = row;
  await insertRow(db, { ...terms, since, until, updatedAt: now.toISOString() }, attachedId!, now, priv);
}

/** The live window of a commitment: the row not ended yet. */
export const liveOf = async (db: Db, commitmentId: number): Promise<Row | undefined> =>
  (await db.select().from(shareSplits).where(and(eq(shareSplits.kind, 'commitment'), eq(shareSplits.attachedId, commitmentId), isNull(shareSplits.until))).orderBy(asc(shareSplits.id)).limit(1))[0];

/**
 * Marks a commitment or purchase shared (or edits its split). A commitment's split is a window [since, until): marking a stopped cost again
 * inserts a new row (since today); an edit of money (amount, payer, mode, percents, cadence, due day or month) of a window that has an occurrence
 * behind it ends that window today and starts a new row, so the past is never rewritten; otherwise (and for label and category) it edits in place.
 * A purchase's split stays as it was shared: a later change is an entry of its own (setPurchaseSplit). Returns the local id of the row now in force.
 */
export const setSplit = (db: Db, input: SplitInput, now: Date): Promise<number> => withShareLock(() => setSplitNow(db, input, now)); // read-then-insert: one at a time (a double tap)

/** The same for a caller that holds the lock (sharing/shareTarget.ts). */
export async function setSplitNow(db: Db, input: SplitInput, now: Date): Promise<number> {
  const ids = await knownMemberIds(db);
  if (input.kind === 'commitment') {
    const today = amsterdamDay(now);
    const have = await liveOf(db, input.attachedId);
    if (!have) {
      // The first mark takes the day it was given; marking a stopped cost again starts at today (the stopped window is history and stays).
      const stopped = (await db.select({ id: shareSplits.id }).from(shareSplits).where(and(eq(shareSplits.kind, 'commitment'), eq(shareSplits.attachedId, input.attachedId))).limit(1)).length > 0;
      return insertRow(db, valuesOf(validatedSplit({ ...input, since: stopped ? today : input.since, until: null }, ids, amsterdamDay(now)), now), input.attachedId, now);
    }
    const set = valuesOf(validatedSplit({ ...input, since: have.since, until: null }, ids, amsterdamDay(now)), now);
    if (moneyChanged(have, set) && hasPastOccurrence(have, today)) {
      await endWindow(db, have, today, now);
      return insertRow(db, valuesOf(validatedSplit({ ...input, since: today, until: null }, ids, amsterdamDay(now)), now), input.attachedId, now, have.private); // a Private window stays Private
    }
    await db.update(shareSplits).set(set).where(eq(shareSplits.id, have.id));
    const after = (await db.select().from(shareSplits).where(eq(shareSplits.id, have.id)))[0];
    await recordLocalChange(db, 'split', have.id, changedFields(have, after), now);
    return have.id;
  }
  return setPurchaseSplit(db, input, ids, now);
}

/** A shared purchase as it stands: the split it was shared with and the corrections made since, added up. */
export interface PurchaseSplit extends SplitSum {
  /** The split it was shared with; its share id is what the switch and the sheet name. */
  base: Row;
  rows: Row[];
  /** How it was divided last. */
  mode: Row['mode'];
  percents: Record<string, number> | null;
  /** What the other members have of it. Zero: it was shared and is the payer's alone again. */
  othersCents: number;
}
const mapOf = (s: string | null): Record<string, number> => { try { return s ? (JSON.parse(s) as Record<string, number>) : {}; } catch { return {}; } };

/** The split of a purchase of this phone, null when it was never shared. */
export async function loadPurchaseSplit(db: Db, purchaseId: number): Promise<PurchaseSplit | null> {
  const rows = await db.select().from(shareSplits).where(and(inArray(shareSplits.kind, ['purchase', 'correction']), eq(shareSplits.attachedId, purchaseId))).orderBy(asc(shareSplits.id));
  const base = rows.find((r) => r.kind === 'purchase');
  if (!base) return null;
  const sum = sumSplits(rows.map((r) => ({ amountCents: r.amountCents, shares: mapOf(r.sharesJson) })));
  const last = rows[rows.length - 1];
  return { ...sum, base, rows, mode: last.mode, percents: last.percentsJson ? mapOf(last.percentsJson) : null, othersCents: othersPart(sum.shares, base.payerId) };
}

/**
 * Nobody has seen this split and no period has closed over it: it was made today and its record still waits here, or it was never recorded at all
 * (a Private purchase). Only then is it changed in place.
 */
async function unseen(db: Db, row: Row, today: string): Promise<boolean> {
  const made = row.shareId ? (await db.select({ hlc: shareFields.hlc }).from(shareFields).where(and(eq(shareFields.shareId, row.shareId), eq(shareFields.field, '_created'))).limit(1))[0] : undefined;
  if (!made) return true;
  if (amsterdamDay(new Date(decodeHlc(made.hlc).wall)) !== today) return false;
  const [waits] = await db.select({ id: shareOutbox.id }).from(shareOutbox).where(sql`instr(${shareOutbox.record}, ${`"shareId":${JSON.stringify(row.shareId)}},"field":"_created",`}) > 0`).limit(1);
  return !!waits;
}

/** Writes what changed in a shared purchase as an entry of its own (D-0): it counts on `day`, and the split it was shared with stays as it is. */
function correct(db: Db, p: PurchaseSplit, change: SplitSum, o: { day: string; mode?: Row['mode']; percents?: Record<string, number> | null }, ids: readonly string[], now: Date): Promise<number> {
  const v = validatedSplit({
    kind: 'correction', label: p.base.label, amountCents: change.amountCents, shares: Object.fromEntries(Object.entries(change.shares).filter(([, c]) => c !== 0)), payerId: p.base.payerId,
    mode: o.mode ?? p.mode, percents: o.mode ? o.percents ?? null : p.percents, purchaseShareId: p.base.purchaseShareId, since: o.day, categoryKey: p.base.categoryKey,
  }, ids, amsterdamDay(now));
  return insertRow(db, valuesOf(v, now), p.base.attachedId!, now, p.base.private);
}

/** Label, category and how it was divided are no money: they change in place, on the split and its corrections. */
async function describePurchase(db: Db, p: PurchaseSplit, to: Partial<Pick<Row, 'label' | 'categoryKey' | 'mode' | 'percentsJson'>>, now: Date): Promise<void> {
  for (const r of p.rows) {
    const { mode, percentsJson, ...all } = to;
    const after: Row = { ...r, ...all, ...(r === p.rows[p.rows.length - 1] && mode && { mode, percentsJson: percentsJson ?? null }) };
    const change = changedFields(r, after);
    if (!Object.keys(change).length) continue;
    await db.update(shareSplits).set({ label: after.label, categoryKey: after.categoryKey, mode: after.mode, percentsJson: after.percentsJson }).where(eq(shareSplits.id, r.id));
    await recordLocalChange(db, 'split', r.id, change, now);
  }
}

/** Shares a purchase, or changes how: `input` says how it should stand from now on. Returns the local id of the split it was shared with. */
async function setPurchaseSplit(db: Db, input: SplitInput, ids: readonly string[], now: Date): Promise<number> {
  const today = amsterdamDay(now);
  const have = await loadPurchaseSplit(db, input.attachedId);
  const v = validatedSplit({ ...input, ...(have && { purchaseShareId: have.base.purchaseShareId, categoryKey: input.categoryKey === undefined ? have.base.categoryKey : input.categoryKey }) }, ids, today);
  const set = valuesOf(v, now);
  if (!have) return insertRow(db, set, input.attachedId, now);
  if (v.payerId !== have.base.payerId) throw new Error('split: payer'); // the other phones refuse it: a split keeps its payer
  if (have.rows.length === 1 && (await unseen(db, have.base, today))) {
    await db.update(shareSplits).set(set).where(eq(shareSplits.id, have.base.id));
    const after = (await db.select().from(shareSplits).where(eq(shareSplits.id, have.base.id)))[0];
    await recordLocalChange(db, 'split', have.base.id, changedFields(have.base, after), now);
    return have.base.id;
  }
  const change = sumSplits([{ amountCents: v.amountCents, shares: v.shares! }, { amountCents: -have.amountCents, shares: turned(have.shares) }]);
  const moves = Object.values(change.shares).some((c) => c !== 0);
  await describePurchase(db, have, { label: v.label, categoryKey: v.categoryKey, ...(!moves && { mode: v.mode, percentsJson: set.percentsJson }) }, now);
  if (moves) await correct(db, { ...have, base: { ...have.base, label: v.label, categoryKey: v.categoryKey } }, change, { day: today, mode: v.mode, percents: v.percents }, ids, now);
  return have.base.id;
}
const turned = (shares: Readonly<Record<string, number>>): Record<string, number> => Object.fromEntries(Object.entries(shares).map(([id, c]) => [id, -c]));

/** Stops sharing a purchase: what the others still have of it goes back to the payer, today. One that nobody has seen goes without a trace. */
async function stopPurchase(db: Db, purchaseId: number, now: Date): Promise<void> {
  const p = await loadPurchaseSplit(db, purchaseId);
  if (!p) return;
  const today = amsterdamDay(now);
  if (p.rows.length === 1 && (await unseen(db, p.base, today))) return deleteSplit(db, p.base.shareId!, now);
  if (!Object.entries(p.shares).some(([id, c]) => id !== p.base.payerId && c !== 0)) return;
  await correct(db, p, { amountCents: 0, shares: { ...turned(p.shares), [p.base.payerId]: p.othersCents } }, { day: today }, await knownMemberIds(db), now);
}

type Payment = { transactionId: number } | { receiptId: number };
const anchorOf = (db: Db, of: Payment) => ('receiptId' in of ? getPurchaseByReceipt(db, of.receiptId) : getPurchaseByTransaction(db, of.transactionId));

/**
 * Money that came back for a shared purchase (D-1): an entry of its own on `day`, with the parts as they stand and the sign turned, so that it lowers
 * what each spent in the period in which it came. The split itself stays. Never more than is still shared. False when the purchase is not shared.
 */
export const refundSplit = (db: Db, of: Payment, r: { cents: number; day: string }, now: Date): Promise<boolean> => withShareLock(async () => {
  const anchor = await anchorOf(db, of);
  const p = anchor && (await loadPurchaseSplit(db, anchor.id));
  const cents = p ? Math.min(r.cents, p.amountCents) : 0;
  if (!p || cents <= 0 || p.othersCents === 0) return false;
  const today = amsterdamDay(now);
  await correct(db, p, { amountCents: -cents, shares: turned(inRatio(cents, p.shares, p.base.payerId)) }, { day: validDay(r.day, today) ? r.day : today }, await knownMemberIds(db), now);
  return true;
});

/** An order that was cancelled went on after all: the others have the part of it again that they had, from today. */
export const restoreSplit = (db: Db, of: Payment, now: Date): Promise<void> => withShareLock(async () => {
  const anchor = await anchorOf(db, of);
  const p = anchor && (await loadPurchaseSplit(db, anchor.id));
  const last = p?.rows[p.rows.length - 1];
  if (!p || p.amountCents !== 0 || !last || last.amountCents >= 0) return;
  await correct(db, p, { amountCents: -last.amountCents, shares: turned(mapOf(last.sharesJson)) }, { day: amsterdamDay(now) }, await knownMemberIds(db), now);
});

/** The payment itself is deleted here (an order paid later, a receipt that has no debit): what the others have of it goes back to the payer. */
export async function endSplitOf(db: Db, of: Payment, now: Date): Promise<void> {
  const anchor = await anchorOf(db, of);
  if (anchor) await withShareLock(() => stopPurchase(db, anchor.id, now));
}

/**
 * Receipts go (`gone`: a condition on receipts `r`): one that was shared while it waited for its debit leaves nothing on this phone that shows the split, and
 * the debit would be offered as not shared when it comes. The split ends with it, as when that one receipt is deleted.
 */
export async function endWaitingSplits(db: Db, gone: SQL, now: Date): Promise<void> {
  const rows = (await db.values<[number]>(sql`select p.id from ${SHARED_NOW} x join purchases p on p.id = x.pid
    where p.origin = 'own' and ${BANK_ROW} is null and p.receipt_id in (select r.id from receipts r where ${gone})`)) as unknown as [number][];
  if (rows.length) await withShareLock(async () => { for (const [id] of rows) await stopPurchase(db, Number(id), now); });
}

/**
 * One payment has one split (D-6): a receipt and a debit that were each shared, and are now joined, keep the older split and the younger one ends. True when one ended.
 */
export async function endDoubleSplits(db: Db, transactionId: number, now: Date): Promise<boolean> {
  const shared = (await db.values<[number]>(sql`select p.id from ${SHARED_NOW} x join purchases p on p.id = x.pid where p.origin = 'own' and ${BANK_ROW} = ${transactionId}
    order by (select min(s.id) from share_splits s where s.kind = 'purchase' and s.attached_id = p.id)`)) as unknown as [number][];
  if (shared.length < 2) return false;
  await withShareLock(async () => { for (const [id] of shared.slice(1)) await stopPurchase(db, Number(id), now); });
  return true;
}

/**
 * One payment has one split (G-1): a payment that was shared by itself, and that pays a bill of a cost that is shared too, belongs to that bill. Its own split ends;
 * the cost's stays, because a window cannot leave one bill out. In whatever order they came together: the cost shared after its payment, or the payment linked to the
 * cost later. The payment of a cost that nobody shares, or of a bill outside the cost's window, keeps its own. For a caller that holds the lock. One statement when there is none.
 */
export async function endPaymentsOfCosts(db: Db, now: Date): Promise<number> {
  type Paid = [purchaseId: number, transactionId: number, commitmentId: number, day: string];
  const rows = (await db.values<Paid>(sql`select p.id, t.id, t.commitment_id, t.booking_date from ${SHARED_NOW} x join purchases p on p.id = x.pid join transactions t on t.id = ${BANK_ROW}
    where p.origin = 'own' and t.commitment_id in (select s.attached_id from share_splits s where s.kind = 'commitment' and s.attached_id is not null and s.payer_id = (select my_member_id from share_household limit 1)) order by p.id`)) as unknown as Paid[];
  let ended = 0;
  for (const [purchaseId, transactionId, commitmentId, day] of rows) {
    if (!(await paysSharedBill(db, { transactionId: Number(transactionId), commitmentId: Number(commitmentId), day }))) continue;
    const p = (await loadPurchaseSplit(db, Number(purchaseId)))!;
    await setSetting(db, `${IN_BILL}${purchaseId}`, { cost: Number(commitmentId), mode: p.mode, percents: p.percents } satisfies InBill);
    await stopPurchase(db, Number(purchaseId), now);
    ended++;
  }
  return ended;
}

const IN_BILL = 'share.inbill.'; // `share.inbill.<purchase>`: how a payment was divided by itself, until the bill that it pays took it over; of this phone, and gone with the household (`share.%`)
interface InBill { cost: number; mode: Row['mode']; percents: Record<string, number> | null }
/**
 * The payments that a bill of this cost had taken over, and that pay no shared bill any more because the cost's sharing stopped (I-4): each with how it was divided by itself. They are
 * told once: the caller shares them again. One statement when there is none.
 */
export async function takeBackPayments(db: Db, commitmentId: number): Promise<{ transactionId: number; mode: Row['mode']; percents: Record<string, number> | null }[]> {
  type Marked = [purchaseId: number, value: string, transactionId: number | null, cost: number | null, day: string | null];
  const marks = (await db.values<Marked>(sql`select m.pid, m.value, t.id, t.commitment_id, t.booking_date from (select cast(substr(key, ${IN_BILL.length + 1}) as integer) as pid, value from settings
      where key >= ${IN_BILL} and key < ${`${IN_BILL.slice(0, -1)}/`} and json_extract(value, '$.cost') = ${commitmentId}) m left join purchases p on p.id = m.pid left join transactions t on t.id = ${BANK_ROW} order by m.pid`)) as unknown as Marked[];
  const back: { transactionId: number; mode: Row['mode']; percents: Record<string, number> | null }[] = [];
  for (const [purchaseId, value, transactionId, cost, day] of marks) {
    const linked = transactionId != null && Number(cost) === commitmentId; // one that is no payment of this cost any more has its own switch
    if (linked && (await paysSharedBill(db, { transactionId: Number(transactionId), commitmentId, day: day! }))) continue;
    await deleteSetting(db, `${IN_BILL}${purchaseId}`);
    const { mode, percents } = JSON.parse(value) as InBill;
    if (linked) back.push({ transactionId: Number(transactionId), mode, percents });
  }
  return back;
}

const YEAR_AND_DAYS = 380; // a yearly bill can be paid until the days of the next one begin
/** Whether this debit of a cost paid a bill that fell due while the cost was shared (engine/paidWindow.ts debitsOfBills). */
async function paysSharedBill(db: Db, t: { transactionId: number; commitmentId: number; day: string }): Promise<boolean> {
  const [from, to] = [addDays(t.day, -YEAR_AND_DAYS), addDays(t.day, YEAR_AND_DAYS)];
  const windows = (await db.select().from(shareSplits).where(and(eq(shareSplits.kind, 'commitment'), eq(shareSplits.attachedId, t.commitmentId))))
    .flatMap((w) => (w.since && w.cadence ? [{ ...w, since: w.since, cadence: w.cadence }] : []));
  const debits = (await db.select({ id: transactions.id, day: transactions.bookingDate, cents: transactions.amountCents }).from(transactions)
    .where(and(eq(transactions.commitmentId, t.commitmentId), lt(transactions.amountCents, 0), gte(transactions.bookingDate, from), lte(transactions.bookingDate, to))).orderBy(asc(transactions.bookingDate), asc(transactions.id))).map((d) => ({ ...d, cents: -d.cents }));
  return [...debitsOfBills(debits, billsOf(windows, from, to))].some(([bill, d]) => !!bill.window && d.id === t.transactionId);
}

/** The payments of mine that are shared though a joint account paid them (C8). `late`: booked since it was marked, so nobody could know when it was shared: a receipt that waited for its debit. */
export async function jointPayments(db: Db): Promise<{ purchaseId: number; late: boolean }[]> {
  const rows = (await db.values<[number, number]>(sql`select p.id, t.booking_date >= a.joint_since from ${SHARED_NOW} x join purchases p on p.id = x.pid join transactions t on t.id = ${BANK_ROW} join accounts a on a.id = t.account_id
    where p.origin = 'own' and ${onJoint()} order by p.id`)) as unknown as [number, number][];
  return rows.map(([purchaseId, late]) => ({ purchaseId: Number(purchaseId), late: !!late }));
}
/** Stops sharing these, from today: the late ones by itself (settleStep), the others when the owner takes them back (sharing/joint.ts). For a caller that holds the lock. */
export async function endJointPayments(db: Db, over: readonly { purchaseId: number }[], now: Date): Promise<void> {
  for (const p of over) await stopPurchase(db, p.purchaseId, now);
}

/**
 * The others get the category a shared payment has now (R-2): the owner or the app filed it again, or it had none when it was shared. Looked up before
 * anything is sent, so no writer of categories needs to know of sharing. Not one that counts as no spending, and nothing of a purchase that is shared no
 * longer or Private. One statement when nothing changed.
 */
export async function followCategories(db: Db, now: Date): Promise<number> {
  const rows = (await db.values<[number, string]>(sql`select p.id, k.key from ${SHARED_NOW} x join purchases p on p.id = x.pid join transactions t on t.id = ${BANK_ROW} join categories k on k.id = t.category_id
    where p.origin = 'own' and p.private = 0 and k.kind in ('variable', 'fixed') and k.key <> ${CATEGORY_KEY.outstanding}
      and exists (select 1 from share_splits s where s.kind = 'purchase' and s.attached_id = p.id and s.category_key is not k.key)`)) as unknown as [number, string][];
  for (const [id, categoryKey] of rows) {
    const p = await loadPurchaseSplit(db, Number(id));
    if (p) await describePurchase(db, p, { categoryKey }, now);
  }
  return rows.length;
}

/** What became of the shared payments since: before anything is sent, so the others never get what is out of date. How many no longer have a split of their own. */
export async function followPayments(db: Db, now: Date): Promise<number> {
  const ended = await endPaymentsOfCosts(db, now);
  await followCategories(db, now);
  return ended;
}

/**
 * Stops sharing a cost. A window with an occurrence behind it is history: it gets `until` = today (a shareable field, so the others get it) and every
 * recompute of an older period keeps its figures. A mark that never had a due occurrence is retracted without a trace (a tombstone). A purchase: stopPurchase.
 */
export async function removeSplit(db: Db, shareId: string, now: Date): Promise<void> {
  const row = (await db.select().from(shareSplits).where(eq(shareSplits.shareId, shareId)).limit(1))[0];
  if (!row || row.until) return;
  if (row.kind !== 'commitment') return row.attachedId == null ? undefined : stopPurchase(db, row.attachedId, now);
  await stopOn(db, row, amsterdamDay(now), now);
}

/**
 * "Reset plan" deletes every fixed cost of this phone at once: each split that hangs on one ends first, as it does when the owner deletes that
 * cost. What a partner pays hangs on nothing here and is theirs to end. One select when nothing is shared.
 */
export async function endCommitmentSplits(db: Db, now: Date): Promise<void> {
  const live = await db.select({ shareId: shareSplits.shareId }).from(shareSplits).where(and(eq(shareSplits.kind, 'commitment'), isNotNull(shareSplits.attachedId), isNull(shareSplits.until))).orderBy(asc(shareSplits.id));
  for (const s of live) if (s.shareId) await removeSplit(db, s.shareId, now);
}

/** A real delete, only for a mark that never had a due occurrence: a tombstone for the others, then the row goes. */
export async function deleteSplit(db: Db, shareId: string, now: Date): Promise<void> {
  const row = (await db.select({ id: shareSplits.id }).from(shareSplits).where(eq(shareSplits.shareId, shareId)).limit(1))[0];
  if (!row) return;
  await recordLocalChange(db, 'split', row.id, 'deleted', now); // before the delete: the link is found by the local id
  await db.delete(shareSplits).where(eq(shareSplits.id, row.id));
}

export const listSplits = (db: Db): Promise<Row[]> => db.select().from(shareSplits).orderBy(asc(shareSplits.id));
export const listSettlements = (db: Db) => db.select().from(shareSettlements).orderBy(asc(shareSettlements.id));

interface SettlementInput { fromId: string; toId: string; amountCents: number; day: string }
/**
 * Ruling 8: only the member who RECEIVED the money records the settle-up; the debtor's phone never does. Returns the local id.
 * With the credit the owner picked it is one step: looked at, recorded and linked under the one lock, and the account is that member's from now on. When something
 * stands for the credit by now (the app may have recorded this very payment while the sheet was open) nothing is recorded: null. What is recorded is what came in,
 * whatever the caller took it for (G-6): the balance may turn round by it, and the credit is never left to be offered again.
 */
export function recordSettlement(db: Db, s: SettlementInput, now: Date): Promise<number>;
export function recordSettlement(db: Db, s: SettlementInput & { transactionId?: number }, now: Date): Promise<number | null>;
export function recordSettlement(db: Db, given: SettlementInput & { transactionId?: number }, now: Date): Promise<number | null> {
  return withShareLock(async () => {
    const credit = given.transactionId == null ? null : await freeSettleCredit(db, given.transactionId);
    if (given.transactionId != null && !credit) return null;
    const s = credit ? { ...given, amountCents: credit.amountCents } : given;
    const same = await db.select({ at: shareSettlements.createdAt }).from(shareSettlements).where(and(eq(shareSettlements.fromId, s.fromId), eq(shareSettlements.toId, s.toId), eq(shareSettlements.amountCents, s.amountCents), eq(shareSettlements.day, s.day)));
    if (same.some((r) => Math.abs(now.getTime() - Date.parse(r.at)) < DUPLICATE_MS)) throw new Error('settle: duplicate');
    if (!credit) await allowSettleRow(db, s.amountCents, s.day);
    const id = await insertSettlement(db, s, now);
    if (credit) {
      const [{ shareId }] = await db.select({ shareId: shareSettlements.shareId }).from(shareSettlements).where(eq(shareSettlements.id, id));
      await setSettleRow(db, id, credit.id);
      await confirmPayer(db, s.fromId, credit.id, shareId!);
    }
    return id;
  });
}
const DUPLICATE_MS = 10_000; // the same settle-up again this soon is a double tap

/** The same for a caller that holds the lock (sharing/settleUp.ts). */
export async function insertSettlement(db: Db, s: SettlementInput, now: Date): Promise<number> {
  const h = await getHousehold(db);
  if (!h) throw new Error('settle: no household');
  if (s.toId !== h.myMemberId) throw new Error('settle: only the member who received the money records it');
  const v = validatedSettle({ fromId: s.fromId, toId: s.toId, amountCents: s.amountCents, day: s.day }, await knownMemberIds(db), amsterdamDay(now));
  const id = (await db.insert(shareSettlements).values({ ...v, transactionId: null, createdAt: now.toISOString() }).returning({ id: shareSettlements.id }))[0].id;
  await db.update(shareSettlements).set({ shareId: await linkFor(db, 'settle', id, now) }).where(eq(shareSettlements.id, id));
  await recordLocalChange(db, 'settle', id, 'created', now);
  return id;
}

/** The main income source per month: where a member's income for splitting starts (null without one; a once-only source has no monthly figure). */
export async function mainIncomeCents(db: Db): Promise<number | null> {
  const [p] = await db.select({ amountCents: incomeSources.amountCents, cadence: incomeSources.cadence }).from(incomeSources).where(and(eq(incomeSources.isPrimary, 1), eq(incomeSources.active, 1))).limit(1);
  return p && p.cadence !== 'once' ? incomeMonthlyCents(p.cadence, p.amountCents) : null;
}

/** My own income for splitting by income (null: not shared). Own member only; the roster record carries it. */
export async function setMyIncome(db: Db, cents: number | null, now: Date): Promise<void> {
  if (!validIncome(cents)) throw new Error('split: income out of range');
  const h = await getHousehold(db);
  if (!h) return;
  await db.update(shareMembers).set({ splitIncomeCents: cents }).where(eq(shareMembers.id, h.myMemberId));
  await emitBatch(db, h, [{ type: 'member', shareId: h.myMemberId, writes: [['splitIncomeCents', cents]], coalesce: true }], now);
}

/**
 * A commitment changed (confirm, edit, deactivate): its live split follows. A deactivated or missing commitment stops the split (removeSplit: history
 * is kept). An edit of the amount, cadence, due day or month, when the window has an occurrence behind it, ends it today and starts a new row with the
 * new values (payer, mode and percents carried over); otherwise it is edited in place, and label or category always are. One select when there is no split.
 */
export async function syncCommitmentSplit(db: Db, commitmentId: number, now: Date): Promise<void> {
  const split = await liveOf(db, commitmentId);
  if (!split) return;
  const c = (await db.select({ label: commitments.label, amountCents: commitments.amountCents, cadence: commitments.cadence, dueDay: commitments.dueDay, dueMonth: commitments.dueMonth, active: commitments.active, categoryKey: categories.key })
    .from(commitments).leftJoin(categories, eq(commitments.categoryId, categories.id)).where(eq(commitments.id, commitmentId)))[0];
  if (!c || !c.active) { if (split.shareId) await removeSplit(db, split.shareId, now); return; }
  const next = { label: c.label.slice(0, 200), amountCents: c.amountCents, cadence: c.cadence, dueDay: c.dueDay, dueMonth: c.dueMonth, categoryKey: c.categoryKey };
  const today = amsterdamDay(now);
  if (moneyChanged(split, next) && hasPastOccurrence(split, today)) {
    await endWindow(db, split, today, now);
    const { id: _id, shareId: _s, attachedId: _a, ...keep } = split;
    await insertRow(db, { ...keep, ...next, since: today, until: null, updatedAt: now.toISOString() }, commitmentId, now);
    return;
  }
  const after: Row = { ...split, ...next };
  const change = changedFields(split, after);
  if (!Object.keys(change).length) return;
  await db.update(shareSplits).set({ ...next, updatedAt: now.toISOString() }).where(eq(shareSplits.id, split.id));
  await recordLocalChange(db, 'split', split.id, change, now);
}
