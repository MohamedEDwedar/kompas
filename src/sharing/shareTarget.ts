import { eq, sql } from 'drizzle-orm';
import type { Db } from '@/data/db';
import { getRules } from '@/data/repos/rules';
import { ensurePurchaseForReceipt, ensurePurchaseForTransaction, getPurchaseByReceipt, getPurchaseByTransaction, payableCents, paymentLabel } from '@/data/repos/purchases';
import { endPaymentsOfCosts, liveOf, loadPurchaseSplit, removeSplit, setSplitNow, takeBackPayments } from '@/data/repos/split';
import { paysMember } from '@/data/repos/settleRows';
import { switchedOnAgain } from '@/data/repos/sharedCosts';
import { categories, commitments, purchases, receipts, shareMembers, shoppingItems, shoppingLists, transactions } from '@/data/schema';
import { estimateOf } from '@/engine/fixedContract';
import { renormalise, shareOf } from '@/engine/split';
import { CATEGORY_KEY } from '@/lib/categoryKeys';
import { amsterdamDay } from '@/lib/dateMath';
import { storeKeyForName } from '@/normalise/merchant';
import { noDebtRule, type NoDebt } from './debt';
import { defaultFor, getShareDefaults, type DefaultSplit } from './defaults';
import { recordLocalChanges } from './record';
import { getHousehold, randomHex, setPrivate, sharedTypes, shareListsOneByOne, takeRemovedItems } from './repo';
import { withShareLock } from './sync';

// The one Shared switch (C8, Task 5): a bank payment, a receipt, a fixed cost and a shopping list are shared, and stopped, here and nowhere else.
// Turning it on only records; nothing leaves the phone before a file is sent or a folder syncs. What the household gets of each is in the plan's table 4b:
// of a payment its label, amount, day, parts and category, never the lines of its receipt.

export type ShareTarget = { kind: 'transaction' | 'receipt' | 'commitment' | 'list'; id: number };
/** Why something cannot be shared; the switch is not shown then. */
export type NotShareable = NoDebt
  | 'nobody' | 'gone' | 'no-amount' | 'credit' | 'fixed-cost' | 'own-transfer' | 'savings' | 'cash' | 'instalment' | 'settle-up' | 'estimate' | 'private' | 'refunded';

/** The members now, in the order they joined, with their income for splitting. */
const members = (db: Db) => db.select({ id: shareMembers.id, income: shareMembers.splitIncomeCents }).from(shareMembers).where(sql`${shareMembers.removedAt} is null`).orderBy(shareMembers.joinedAt, shareMembers.id);
const anchorOf = (db: Db, t: ShareTarget) => (t.kind === 'receipt' ? getPurchaseByReceipt(db, t.id) : getPurchaseByTransaction(db, t.id));

/** Whether the switch is on: somebody shares it now. Reads only. */
export async function isShared(db: Db, t: ShareTarget): Promise<boolean> {
  if (!(await getHousehold(db))) return false;
  if (t.kind === 'list') {
    const [l] = await db.select({ p: shoppingLists.private }).from(shoppingLists).where(eq(shoppingLists.id, t.id));
    return l?.p === 0 && (await sharedTypes(db)).has('list');
  }
  if (t.kind === 'commitment') return !!(await liveOf(db, t.id));
  const p = await anchorOf(db, t);
  return !!p && ((await loadPurchaseSplit(db, p.id))?.othersCents ?? 0) > 0;
}

/** Whether a file or a sync has carried this list: its record was made and does not wait here any more. */
export async function listWasSent(db: Db, id: number): Promise<boolean> {
  const [[sent]] = (await db.values<[number]>(sql`select exists (select 1 from share_links l join share_fields f on f.share_id = l.share_id and f.field = '_created' where l.entity_type = 'list' and l.local_id = ${id}
    and not exists (select 1 from share_outbox o where instr(o.record, '"shareId":"' || l.share_id || '"},"field":"_created",') > 0))`)) as unknown as [number][];
  return !!sent;
}

/** True when the switch is shown, else why not. A switch that is on is always shown: whatever the payment has become since, the owner can stop sharing it (D-4). */
export async function canShare(db: Db, t: ShareTarget): Promise<true | NotShareable> {
  if (await isShared(db, t)) return true;
  if (!(await getHousehold(db)) || (await members(db)).length < 2) return 'nobody';
  if (t.kind === 'list') return (await db.select({ id: shoppingLists.id }).from(shoppingLists).where(eq(shoppingLists.id, t.id))).length ? true : 'gone';
  if (t.kind === 'commitment') return canShareCost(db, t.id);
  if (t.kind === 'transaction') return canSharePayment(db, t.id);
  const [r] = await db.select({ tx: receipts.transactionId, cents: receipts.totalCents, refunded: receipts.refundedAt, private: receipts.private }).from(receipts).where(eq(receipts.id, t.id));
  if (!r) return 'gone';
  if (r.private) return 'private';
  if (r.tx != null) return canSharePayment(db, r.tx);
  return r.refunded ? 'refunded' : r.cents > 0 ? true : 'no-amount';
}

async function canShareCost(db: Db, id: number): Promise<true | NotShareable> {
  const [c] = await db.select({ cents: commitments.amountCents, active: commitments.active, unknown: commitments.amountUnknown, merchantKey: commitments.merchantKey, detectedJson: commitments.detectedJson, cadence: commitments.cadence, reserveCents: commitments.reserveCents, kind: categories.kind })
    .from(commitments).innerJoin(categories, eq(categories.id, commitments.categoryId)).where(eq(commitments.id, id));
  if (!c?.active) return 'gone';
  const it = { commitmentId: id }, nobodys = (await noDebtRule(db, [it]))(it);
  if (nobodys) return nobodys;
  if (c.kind === 'savings') return 'savings';
  if (c.kind === 'transfer') return 'own-transfer';
  if (estimateOf(c)) return 'estimate';
  if (await paysMember(db, id)) return 'settle-up';
  return c.unknown || c.cents <= 0 ? 'no-amount' : true;
}

type PaymentRow = [cents: number, commitment: number | null, toRole: string | null, key: string, category: string | null, kind: string | null, instalment: number, settled: number, refunded: number, priv: number];
async function canSharePayment(db: Db, id: number): Promise<true | NotShareable> {
  const [t] = (await db.values<PaymentRow>(sql`select t.amount_cents, t.commitment_id, (select a.role from accounts a where a.iban = t.counterparty_iban), t.merchant_key, k.key, k.kind,
      exists (select 1 from liability_payments l where l.transaction_id = t.id), exists (select 1 from share_settlements s where s.transaction_id = t.id),
      t.refunded_at is not null, exists (select 1 from purchases p where p.origin = 'own' and p.private = 1 and p.transaction_id = t.id) or exists (select 1 from receipts r where r.transaction_id = t.id and r.private = 1)
    from transactions t left join categories k on k.id = t.category_id where t.id = ${id}`)) as unknown as PaymentRow[];
  if (!t) return 'gone';
  const [cents, commitment, toRole, key, category, kind, instalment, settled, refunded, priv] = t;
  if (cents >= 0) return 'credit';
  if (priv) return 'private';
  if (settled) return 'settle-up';
  // Whatever it was for, cash, a bill or an order paid later; but not money that goes from the joint account to one of my own.
  const it = { transactionId: id }, nobodys = (await noDebtRule(db, [it]))(it);
  if (nobodys && toRole == null && key !== 'transfer:own') return nobodys;
  if (commitment != null) return 'fixed-cost'; // its own page has the switch
  if (toRole === 'savings' || kind === 'savings') return 'savings';
  if (toRole != null || key === 'transfer:own' || kind === 'transfer') return 'own-transfer';
  if (key === 'atm' || category === CATEGORY_KEY.cash) return 'cash';
  if (instalment || category === CATEGORY_KEY.outstanding) return 'instalment';
  return refunded || (await payableCents(db, id)) <= 0 ? 'refunded' : true;
}

/** The category the household gets: the payment's own when it is spending. None: it follows once the payment is filed (followCategories). */
const spending = (c: { key: string; kind: string } | undefined): string | null => (c && (c.kind === 'variable' || c.kind === 'fixed') && c.key !== CATEGORY_KEY.outstanding ? c.key : null);
const categoryOf = async (db: Db, id: number | null | undefined) => (id == null ? undefined : (await db.select({ key: categories.key, kind: categories.kind }).from(categories).where(eq(categories.id, id)))[0]);

/** What there is to share of a payment or a receipt; the purchase it hangs on is made when there is none. */
async function purchaseOf(db: Db, t: ShareTarget, now: Date): Promise<{ id: number; label: string; cents: number; day: string; categoryKey: string | null }> {
  const [r] = t.kind === 'receipt' ? await db.select().from(receipts).where(eq(receipts.id, t.id)) : [];
  const tx = t.kind === 'receipt' ? r!.transactionId : t.id;
  if (tx == null) {
    const id = await ensurePurchaseForReceipt(db, t.id, now);
    const [p] = await db.select({ label: purchases.merchant }).from(purchases).where(eq(purchases.id, id));
    const key = storeKeyForName(r!.merchant);
    return { id, label: p.label, cents: r!.totalCents, day: r!.purchasedAt.slice(0, 10), categoryKey: spending(await categoryOf(db, (await getRules(db, [key])).get(key)?.categoryId)) };
  }
  const id = t.kind === 'receipt' ? await ensurePurchaseForReceipt(db, t.id, now) : await ensurePurchaseForTransaction(db, tx, now);
  const [row] = await db.select({ day: transactions.bookingDate, categoryId: transactions.categoryId }).from(transactions).where(eq(transactions.id, tx));
  return { id, label: await paymentLabel(db, tx), cents: await payableCents(db, tx), day: row.day, categoryKey: spending(await categoryOf(db, row.categoryId)) };
}

export interface ShareOptions {
  /** Who paid. Only this phone's member can be: the other phones refuse a split that somebody else made (`split: author`). */
  payerId?: string;
  /** How it is divided; not given: the category's default, else half. */
  split?: DefaultSplit;
}

/**
 * Turns the switch on or off. On twice is on once: the split the owner chose stays. Off: a payment that the others have seen goes back to its payer from
 * today, a fixed cost ends today, a list becomes Private and the others keep what they have. Throws for what canShare refuses. True when it had been shared
 * twice, as a cost and as its payment, and counts once now: the page says so.
 */
export const setShared = (db: Db, t: ShareTarget, on: boolean, o: ShareOptions, now: Date): Promise<boolean> => withShareLock(async () => {
  const h = await getHousehold(db);
  if (o.payerId != null && o.payerId !== h?.myMemberId) throw new Error('share: payer');
  if ((await isShared(db, t)) === on) return false;
  if (!on) { await stop(db, t, now); return false; }
  const may = await canShare(db, t);
  if (may !== true || !h) throw new Error(`share: ${may}`);
  if (t.kind === 'list') { await shareList(db, t.id, now); return false; }

  const who = await members(db);
  const ids = who.map((m) => m.id);
  const choose = async (categoryKey: string | null): Promise<DefaultSplit> => o.split ?? defaultFor(await getShareDefaults(db), categoryKey, ids) ?? { mode: 'equal' };
  if (t.kind === 'commitment') {
    if (!(await switchedOnAgain(db, t.id, o.split, now))) { // what a joint account pays does not come here: canShare says so
      const [c] = await db.select({ c: commitments, categoryKey: categories.key }).from(commitments).innerJoin(categories, eq(categories.id, commitments.categoryId)).where(eq(commitments.id, t.id));
      const split = await choose(c.categoryKey);
      await setSplitNow(db, {
        kind: 'commitment', attachedId: t.id, label: c.c.label, amountCents: c.c.amountCents, payerId: h.myMemberId, mode: split.mode, percents: split.mode === 'custom' ? split.percents : null,
        since: amsterdamDay(now), cadence: c.c.cadence, dueDay: c.c.dueDay, dueMonth: c.c.dueMonth, categoryKey: c.categoryKey,
      }, now);
    }
    return (await endPaymentsOfCosts(db, now)) > 0; // the payment of this bill can have been shared by itself (G-1)
  }
  const p = await purchaseOf(db, t, now);
  await sharePayment(db, p, await choose(p.categoryKey), h.myMemberId, who, now);
  return false;
});

type Member = { id: string; income: number | null };
async function sharePayment(db: Db, p: Awaited<ReturnType<typeof purchaseOf>>, split: DefaultSplit, me: string, who: readonly Member[], now: Date): Promise<void> {
  const { shares, fellBack } = shareOf(p.cents, split, who.map((m) => m.id), Object.fromEntries(who.map((m) => [m.id, m.income])), me);
  await setSplitNow(db, {
    kind: 'purchase', attachedId: p.id, label: p.label, amountCents: p.cents, payerId: me, mode: fellBack ? 'equal' : split.mode, percents: split.mode === 'custom' ? split.percents : null,
    shares: Object.fromEntries(shares), purchaseShareId: randomHex(16), since: p.day, categoryKey: p.categoryKey,
  }, now);
}

async function stop(db: Db, t: ShareTarget, now: Date): Promise<void> {
  if (t.kind === 'list') return setPrivate(db, 'list', t.id, true);
  const p = t.kind === 'commitment' ? null : await anchorOf(db, t);
  const split = t.kind === 'commitment' ? await liveOf(db, t.id) : p && (await loadPurchaseSplit(db, p.id))?.base;
  if (split?.shareId) await removeSplit(db, split.shareId, now);
  if (t.kind !== 'commitment') return;
  // A payment that was shared by itself before its bill took it over is so again: else nobody would owe any of it, and it could not be shared either (I-4).
  const h = await getHousehold(db), who = await members(db), ids = who.map((m) => m.id), back = h && who.length > 1 ? await takeBackPayments(db, t.id) : [];
  const noDebt = await noDebtRule(db, [{ commitmentId: t.id }, ...back.map((x) => ({ transactionId: x.transactionId }))]);
  for (const x of back) {
    if (noDebt({ commitmentId: t.id }) || noDebt({ transactionId: x.transactionId })) continue;
    const again = await purchaseOf(db, { kind: 'transaction', id: x.transactionId }, now);
    if (again.cents > 0) await sharePayment(db, again, x.mode === 'custom' && x.percents ? { mode: 'custom', percents: renormalise(x.percents, ids) } : { mode: x.mode === 'custom' ? 'equal' : x.mode }, h!.myMemberId, who, now);
  }
}

/** Only this list (P-8), whole: what changed while it was not shared has no record of its own, and what went off it has to go there too. */
async function shareList(db: Db, id: number, now: Date): Promise<void> {
  if (!(await sharedTypes(db)).has('list')) await shareListsOneByOne(db, id);
  await setPrivate(db, 'list', id, false);
  await recordLocalChanges(db, 'list', [[id, 'created']], now);
  await recordLocalChanges(db, 'listItem', (await takeRemovedItems(db, id)).map((i) => [i, 'deleted'] as const), now);
  const items = await db.select({ id: shoppingItems.id }).from(shoppingItems).where(eq(shoppingItems.listId, id));
  await recordLocalChanges(db, 'listItem', items.map((i) => [i.id, 'created'] as const), now); // one that is Private itself is left out there
}
