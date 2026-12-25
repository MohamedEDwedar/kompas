import { eq, sql } from 'drizzle-orm';
import type { Db } from '@/data/db';
import { dropAlert, keepOpenAlerts, raiseAlert } from '@/data/repos/alerts';
import { deleteCommitment, deleteIncomeSource, linkRecurringTransactions } from '@/data/repos/planWrite';
import { allowSettleRow, forgetPayer, keepPlanned, knownPayers, listSettleCredits, paidPairs, paymentsInPlan, receivedPairs, refuseSettleRow, setSettleRow, type PlannedPayment, type SettlePair } from '@/data/repos/settleRows';
import { endExpiredSplits, followEndedCosts } from '@/data/repos/sharedCosts';
import { followPayments, insertSettlement } from '@/data/repos/split';
import { unshareTwins } from '@/data/repos/twinCosts';
import { shareMembers, shareSettlements } from '@/data/schema';
import { addDays, amsterdamDay } from '@/lib/dateMath';
import { MATCH_WINDOW_DAYS } from '@/match/receipt';
import { noDebtRule } from './debt';
import { recordLocalChange } from './record';
import { getHousehold } from './repo';
import { balanceEntries, balanceInput, buildBalance, loadBalance, LOOK_BACK_DAYS, type BalanceEntry } from './settle';
import { withShareLock } from './sync';

// Settling up (C8, P-2, P-4): which bank row a settle-up is, on both phones, and the one case in which the app records one by itself. A row that is
// linked counts in no figure (data/repos/myShare.ts), whatever it is filed under: a link never touches a category.
// Only the member who received the money records it. The first time the app asks; the account it came from is then known, and a payment from there of
// exactly what is owed is recorded by itself. The balance moves when a settle-up is recorded, never when a row is linked.


export interface Settled {
  linked: number;
  /** Splits that ended: of a cost that ran out or that another member shared first, or a payment's own when its cost has one. */
  ended?: number;
  /** Rows of the Inbox that are new or closed. */
  said?: number;
}
/**
 * After a sync, an import and an opened file: finds the credit of each settle-up received here, records what came in from a known account (and says so in the Inbox), and
 * finds my own debit of each settle-up I paid. What is left to the owner is asked in the Inbox. A shared cost of mine that has run out stops being shared (repos/sharedCosts.ts).
 * Idempotent. One select without a household.
 */
export const settleStep = (db: Db, now: Date): Promise<Settled> => withShareLock(async () => {
  const h = await getHousehold(db);
  if (!h) return { linked: 0 };
  await linkRecurringTransactions(db); // first: the debits that this sync or import brought are not a cost's yet, and one that was paid would look unpaid (I-1)
  const double = await followPayments(db, now); // what the app filed or linked since: counted as waiting, not only found when a file is made
  const twice = await unshareTwins(db, now); // what a file or a sync just brought can be shared by its member as well (I-6)
  const costs = await endExpiredSplits(db, now);
  const ended = double + twice + costs.ended;
  let said = twice + costs.said + (await followEndedCosts(db, now)), linked = await matchReceived(db, h.myMemberId);
  while (await recordKnown(db, now)) { linked++; said++; } // one at a time: with three members a payment can move what another one owes
  linked += await matchPaid(db, h.myMemberId);
  said += await askAboutPayments(db, now);
  return { linked, ...(ended && { ended }), ...(said && { said }) };
});

/**
 * The questions of Plan → Shared about money that came in, in the Inbox as well: one row for each payment, which goes when it is answered on either page, recorded by hand, or
 * when nothing is owed any more. How many rows that changed.
 */
export async function askAboutPayments(db: Db, now: Date): Promise<number> {
  const v = await loadBalance(db, now);
  if (!v) return 0;
  const name = (id: string) => v.members.find((m) => m.id === id)?.name ?? '';
  const asked = v.proposals.filter((p, n, all) => all.findIndex((x) => x.transactionId === p.transactionId) === n);
  return keepOpenAlerts(db, 'settle_question', asked.map((p) => {
    const owed = v.rows.find((r) => r.memberId === p.memberId)?.cents ?? 0;
    return {
      kind: 'settle_question', dedupeKey: `settle_question:${p.transactionId}`, severity: 'info', scheduleAt: null, route: '/plan/shared',
      payload: { transactionId: p.transactionId, memberId: p.memberId, name: name(p.memberId), cents: p.amountCents, day: p.day, from: p.from ?? null, ...(owed !== p.amountCents && { owed }), ...(p.or && { or: name(p.or) }) },
    };
  }), now);
}

/** The credit of the same amount within MATCH_WINDOW_DAYS: from the member's own account first, then one that nobody's account is known for, then another member's (two can share one). The nearest of each. */
async function matchReceived(db: Db, me: string): Promise<number> {
  const noDebt = await noDebtRule(db);
  const all = (await receivedPairs(db, me, MATCH_WINDOW_DAYS)).filter((p) => !noDebt(p));
  const done = new Set<number>(), taken = new Set<number>();
  const steps: ((p: SettlePair) => boolean)[] = [(p) => p.payers.includes(p.memberId), (p) => !p.payers.length, () => true];
  for (const fits of steps) {
    for (const p of all) {
      if (done.has(p.settleId) || taken.has(p.transactionId) || !fits(p)) continue;
      await setSettleRow(db, p.settleId, p.transactionId);
      done.add(p.settleId); taken.add(p.transactionId);
    }
  }
  return done.size;
}

/** The last day on which something was added to the balance that the others could know of when they paid: what I shared counts from the day I shared it. */
const knownSince = (entries: readonly BalanceEntry[], me: string): string =>
  entries.reduce((last, e) => [last, e.day, e.payerId === me && e.at ? amsterdamDay(new Date(e.at)) : ''].sort()[2], '');

/**
 * Records one settle-up without asking, only when nothing is left to guess: exactly what this member owes, from an account the owner confirmed as theirs
 * and nobody else's, one such credit, not older than what is owed, no settle-up of that amount that still looks for its credit, and no other member who owes
 * the same and whose account is not known: two can pay from one account. The rest is proposed (loadBalance).
 */
async function recordKnown(db: Db, now: Date): Promise<boolean> {
  const today = amsterdamDay(now), from = addDays(today, -LOOK_BACK_DAYS);
  const noDebt = await noDebtRule(db);
  const credits = (await listSettleCredits(db, from, today)).filter((c) => c.payers.length === 1 && !c.ofIncome && !noDebt({ transactionId: c.id }));
  if (!credits.length) return false;
  const i = await balanceInput(db, now);
  if (!i) return false;
  const since = knownSince(balanceEntries(i), i.me);
  const known = await knownPayers(db);
  const { rows } = buildBalance(i);
  for (const r of rows) {
    const [c, second] = credits.filter((x) => x.payers[0] === r.memberId && x.amountCents === r.cents);
    if (!c || second || c.bookingDate < since) continue;
    if (rows.some((o) => o !== r && o.cents === r.cents && !known.has(o.memberId))) continue;
    if (i.settlements.some((s) => s.fromId === r.memberId && s.toId === i.me && s.transactionId == null && s.amountCents === r.cents && s.day >= from)) continue;
    const id = await insertSettlement(db, { fromId: r.memberId, toId: i.me, amountCents: r.cents, day: c.bookingDate }, now);
    await setSettleRow(db, id, c.id);
    const [{ shareId }] = await db.select({ shareId: shareSettlements.shareId }).from(shareSettlements).where(eq(shareSettlements.id, id));
    await raiseAlert(db, { kind: 'settle_recorded', dedupeKey: `settle_recorded:${shareId}`, severity: 'info', payload: { shareId, name: r.name, cents: r.cents, day: c.bookingDate }, scheduleAt: null, route: '/plan/shared' }, now);
    return true;
  }
  return false;
}

/** The debits that can have paid a settle-up of mine; none that nobody has to be paid back for (debt.ts). */
async function myPayments(db: Db, me: string): Promise<SettlePair[]> {
  const noDebt = await noDebtRule(db);
  return (await paidPairs(db, me)).filter((p) => !noDebt(p));
}

/**
 * My own debit of a settle-up I paid, when it is the only one that fits and went to an account: a card payment of that amount is never it, she may have paid
 * in cash or from an account Kompas does not know. Any other is offered on its page (settlementsFor, linkPayment); until then it counts as spending: too
 * low, never too high.
 */
async function matchPaid(db: Db, me: string): Promise<number> {
  const fits = new Map<number, SettlePair[]>();
  for (const p of await myPayments(db, me)) (fits.get(p.settleId) ?? fits.set(p.settleId, []).get(p.settleId)!).push(p);
  const taken = new Set<number>();
  for (const [settleId, [p, second]] of fits) {
    if (second || !p.byAccount || taken.has(p.transactionId)) continue;
    await setSettleRow(db, settleId, p.transactionId);
    taken.add(p.transactionId);
  }
  return taken.size;
}

/**
 * "It settles up": a payment between members leaves the plan (paymentsInPlan), and detection never brings it back. Its bank rows are free then: one that a settle-up
 * stands for is found at once, and a credit is offered like any other. False when it is not such a payment.
 */
export async function settlesUp(db: Db, p: Pick<PlannedPayment, 'kind' | 'id'>, now: Date): Promise<boolean> {
  if (!(await paymentsInPlan(db)).some((x) => x.kind === p.kind && x.id === p.id)) return false;
  await (p.kind === 'income' ? deleteIncomeSource(db, p.id) : deleteCommitment(db, p.id));
  await settleStep(db, now);
  return true;
}
/** "Keep": it is income, or a fixed cost, and stays that. Not asked again. */
export const keepInPlan = (db: Db, p: Pick<PlannedPayment, 'kind' | 'id'>): Promise<void> => keepPlanned(db, p.kind, p.id);

export interface ByHand { memberId: string; amountCents: number; day: string; /** What the sheet says that they owe. */ owedCents: number; /** When the sheet was opened (an ISO instant). */ since: string }
/**
 * A transfer that the owner writes down by hand, of any amount. What is owed is read again under the lock: when it is no longer what the sheet says, nothing is recorded.
 * 'already': the app or a file recorded this very payment while the sheet was open; 'changed': something else moved the balance, and the owner looks again. Its bank row, when it
 * is there, is linked at once, so that it is not offered as a second payment.
 */
export const settleByHand = (db: Db, s: ByHand, now: Date): Promise<'recorded' | 'already' | 'changed'> => withShareLock(async () => {
  const i = await balanceInput(db, now);
  if (!i) throw new Error('settle: no household');
  const owed = buildBalance(i).rows.find((r) => r.memberId === s.memberId)?.cents ?? 0;
  if (owed !== s.owedCents) return i.settlements.some((x) => x.fromId === s.memberId && x.toId === i.me && x.amountCents === s.amountCents && (x.createdAt ?? '') >= s.since) ? 'already' : 'changed';
  await allowSettleRow(db, s.amountCents, s.day);
  await insertSettlement(db, { fromId: s.memberId, toId: i.me, amountCents: s.amountCents, day: s.day }, now);
  await matchReceived(db, i.me);
  return 'recorded';
});

const settleOf = async (db: Db, shareId: string) => (await db.select().from(shareSettlements).where(eq(shareSettlements.shareId, shareId)))[0];

/**
 * "Not from Sara": the member who received the money takes a settle-up back. The others get a tombstone, the balance is what it was, and the credit
 * is never proposed or recorded again. False on the other phone: it is not theirs to undo.
 */
export const undoSettlement = (db: Db, shareId: string, now: Date): Promise<boolean> => withShareLock(async () => {
  const h = await getHousehold(db);
  const s = await settleOf(db, shareId);
  if (!h || !s || s.toId !== h.myMemberId) return false;
  if (s.transactionId != null) {
    await forgetPayer(db, s.fromId, s.transactionId, shareId);
    await refuseSettleRow(db, s.transactionId);
  }
  await recordLocalChange(db, 'settle', s.id, 'deleted', now); // before the delete: the link is found by the local id
  await db.delete(shareSettlements).where(eq(shareSettlements.id, s.id));
  await dropAlert(db, `settle_recorded:${shareId}`);
  return true;
});

/** A bank row that settles nothing: a credit that was proposed, or a debit of mine that was taken for my payment (it counts as spending again). A settle-up received here is undone instead: false. */
export const notASettlement = (db: Db, transactionId: number): Promise<boolean> => withShareLock(async () => {
  const h = await getHousehold(db);
  const s = (await db.select().from(shareSettlements).where(eq(shareSettlements.transactionId, transactionId)))[0];
  if (!h || s?.toId === h.myMemberId) return false;
  await refuseSettleRow(db, transactionId);
  if (s) await setSettleRow(db, s.id, null);
  return true;
});

export interface Settling {
  /** The settle-up this row stands for: with whom, and whether the money came in here. */
  settled: { shareId: string; name: string; received: boolean } | null;
  /** The settle-ups of mine that this debit may have paid and that have no row yet: "Mark as settled up with Sara". */
  offers: { shareId: string; name: string }[];
}
/** For the page of a payment. One select without a household. */
export async function settlingOf(db: Db, transactionId: number): Promise<Settling> {
  const h = await getHousehold(db);
  if (!h) return { settled: null, offers: [] };
  const [s] = await db.select({ shareId: shareSettlements.shareId, toId: shareSettlements.toId, name: shareMembers.name }).from(shareSettlements)
    .leftJoin(shareMembers, sql`${shareMembers.id} = case when ${shareSettlements.toId} = ${h.myMemberId} then ${shareSettlements.fromId} else ${shareSettlements.toId} end`)
    .where(eq(shareSettlements.transactionId, transactionId));
  if (s?.shareId) return { settled: { shareId: s.shareId, name: s.name ?? '', received: s.toId === h.myMemberId }, offers: [] };
  return { settled: null, offers: await settlementsFor(db, transactionId) };
}

/** The settle-ups of mine that this debit may have paid and that have no row yet. */
export async function settlementsFor(db: Db, transactionId: number): Promise<{ shareId: string; memberId: string; name: string }[]> {
  const h = await getHousehold(db);
  if (!h) return [];
  const fits = (await myPayments(db, h.myMemberId)).filter((p) => p.transactionId === transactionId);
  if (!fits.length) return [];
  const names = new Map((await db.select({ id: shareMembers.id, name: shareMembers.name }).from(shareMembers)).map((m) => [m.id, m.name]));
  return fits.map((p) => ({ shareId: p.shareId, memberId: p.memberId, name: names.get(p.memberId) ?? '' }));
}

/** The owner picked the debit that paid it. */
export const linkPayment = (db: Db, shareId: string, transactionId: number): Promise<boolean> => withShareLock(async () => {
  const h = await getHousehold(db);
  const p = h && (await myPayments(db, h.myMemberId)).find((x) => x.shareId === shareId && x.transactionId === transactionId);
  if (!p) return false;
  await setSettleRow(db, p.settleId, transactionId);
  return true;
});
