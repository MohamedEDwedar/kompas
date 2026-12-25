import { eq } from 'drizzle-orm';
import type { Db } from '@/data/db';
import { confirmPayer, forgetPayer, listSettleCredits, paidPairs, receivedPairs, refuseSettleRow, setSettleRow } from '@/data/repos/settleRows';
import { followCategories, insertSettlement } from '@/data/repos/split';
import { shareMembers, shareSettlements } from '@/data/schema';
import { addDays, amsterdamDay } from '@/lib/dateMath';
import { MATCH_WINDOW_DAYS } from '@/match/receipt';
import { recordLocalChange } from './record';
import { getHousehold } from './repo';
import { balanceEntries, balanceInput, buildBalance, LOOK_BACK_DAYS, type BalanceEntry } from './settle';
import { withShareLock } from './sync';

// Settling up (C8, P-2, P-4): which bank row a settle-up is, on both phones, and the one case in which the app records one by itself. A row that is
// linked counts in no figure (data/repos/myShare.ts), whatever it is filed under: a link never touches a category.
// Only the member who received the money records it. The first time the app asks; the account it came from is then known, and a payment from there of
// exactly what is owed is recorded by itself. The balance moves when a settle-up is recorded, never when a row is linked.

/**
 * After a sync, an import and an opened file: finds the credit of each settle-up received here, records what came in from a known account, and
 * finds my own debit of each settle-up I paid. Idempotent. One select without a household.
 */
export const settleStep = (db: Db, now: Date, _byItself = true): Promise<{ linked: number }> => withShareLock(async () => {
  const h = await getHousehold(db);
  if (!h) return { linked: 0 };
  await followCategories(db, now); // what the app filed since: counted as waiting, not only found when a file is made
  let linked = await matchReceived(db, h.myMemberId);
  while (await recordKnown(db, now)) linked++; // one at a time: with three members a payment can move what another one owes
  return { linked: linked + (await matchPaid(db, h.myMemberId)) };
});

/** The credit of the same amount within MATCH_WINDOW_DAYS: from the member's own account first, else the nearest that is nobody else's. */
async function matchReceived(db: Db, me: string): Promise<number> {
  const all = await receivedPairs(db, me, MATCH_WINDOW_DAYS);
  const done = new Set<number>(), taken = new Set<number>();
  for (const known of [true, false]) {
    for (const p of all) {
      if (done.has(p.settleId) || taken.has(p.transactionId) || (known ? !p.payers.includes(p.memberId) : p.payers.length > 0)) continue;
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
 * and nobody else's, one such credit, not older than what is owed, and no settle-up of that amount that still looks for its credit. The rest is proposed (loadBalance).
 */
async function recordKnown(db: Db, now: Date): Promise<boolean> {
  const today = amsterdamDay(now), from = addDays(today, -LOOK_BACK_DAYS);
  const credits = (await listSettleCredits(db, from, today)).filter((c) => c.payers.length === 1);
  if (!credits.length) return false;
  const i = await balanceInput(db, now);
  if (!i) return false;
  const since = knownSince(balanceEntries(i), i.me);
  for (const r of buildBalance(i).rows) {
    const [c, second] = credits.filter((x) => x.payers[0] === r.memberId && x.amountCents === r.cents);
    if (!c || second || c.bookingDate < since) continue;
    if (i.settlements.some((s) => s.fromId === r.memberId && s.toId === i.me && s.transactionId == null && s.amountCents === r.cents && s.day >= from)) continue;
    await setSettleRow(db, await insertSettlement(db, { fromId: r.memberId, toId: i.me, amountCents: r.cents, day: c.bookingDate }, now), c.id);
    return true;
  }
  return false;
}

/** My own debit of a settle-up I paid, when exactly one fits. Two: the owner picks one on its page (settlementsFor, linkPayment); until then it counts as spending: too low, never too high. */
async function matchPaid(db: Db, me: string): Promise<number> {
  const fits = new Map<number, number[]>();
  for (const p of await paidPairs(db, me)) (fits.get(p.settleId) ?? fits.set(p.settleId, []).get(p.settleId)!).push(p.transactionId);
  const taken = new Set<number>();
  for (const [settleId, [tx, second]] of fits) {
    if (second != null || taken.has(tx)) continue;
    await setSettleRow(db, settleId, tx);
    taken.add(tx);
  }
  return taken.size;
}

const settleOf = async (db: Db, shareId: string) => (await db.select().from(shareSettlements).where(eq(shareSettlements.shareId, shareId)))[0];

/**
 * The owner confirmed that this credit paid the settle-up they just recorded: it is linked, and the account it came from is that member's from now on.
 * False when the credit is something else's, or another amount.
 */
export const linkSettlement = (db: Db, settleId: number, transactionId: number): Promise<boolean> => withShareLock(async () => {
  const h = await getHousehold(db);
  const s = (await db.select().from(shareSettlements).where(eq(shareSettlements.id, settleId)))[0];
  if (!h || !s?.shareId || s.toId !== h.myMemberId || (s.transactionId != null && s.transactionId !== transactionId)) return false;
  if (s.transactionId == null) {
    const c = (await listSettleCredits(db, addDays(s.day, -366), addDays(s.day, 366))).find((x) => x.id === transactionId && x.amountCents === s.amountCents);
    if (!c) return false;
    await setSettleRow(db, settleId, transactionId);
  }
  await confirmPayer(db, s.fromId, transactionId, s.shareId);
  return true;
});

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

/** The settle-ups of mine that this debit may have paid and that have no row yet: its page asks "This settled up with Sara". */
export async function settlementsFor(db: Db, transactionId: number): Promise<{ shareId: string; memberId: string; name: string }[]> {
  const h = await getHousehold(db);
  if (!h) return [];
  const fits = (await paidPairs(db, h.myMemberId)).filter((p) => p.transactionId === transactionId);
  if (!fits.length) return [];
  const names = new Map((await db.select({ id: shareMembers.id, name: shareMembers.name }).from(shareMembers)).map((m) => [m.id, m.name]));
  return fits.map((p) => ({ shareId: p.shareId, memberId: p.memberId, name: names.get(p.memberId) ?? '' }));
}

/** The owner picked the debit that paid it. */
export const linkPayment = (db: Db, shareId: string, transactionId: number): Promise<boolean> => withShareLock(async () => {
  const h = await getHousehold(db);
  const p = h && (await paidPairs(db, h.myMemberId)).find((x) => x.shareId === shareId && x.transactionId === transactionId);
  if (!p) return false;
  await setSettleRow(db, p.settleId, transactionId);
  return true;
});
