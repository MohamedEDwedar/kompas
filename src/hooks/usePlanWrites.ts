import { useMutation, useQueryClient } from '@tanstack/react-query';
import { getDb, type Db } from '@/data/db';
import { categoryIdByKey } from '@/data/repos/categories';
import { addWish, buyNow, buyWish, decideWish, savePlannedWish, undoBought, wishOfPlan, type Bought } from '@/data/repos/wishlist';
import type { SavedFrom } from '@/engine/wishlist';
import { addCashLog } from '@/data/repos/cashLog';
import { blockSender, confirmSender } from '@/integrations/mail/senders';
import { readSender } from '@/integrations/mail/sync';
import { evaluateAlerts } from '@/services/alerts/evaluateAlerts';
import { requestReschedule } from '@/services/notifications/Scheduler';
import {
  candidateFromTransaction, relinkToCommitment, unlinkFromCommitment, deactivateCommitment, deleteCommitment, deleteIncomeSource, saveCommitment, saveGoal, saveIncome, setBudgetLimit,
  type CandidateKind, type CommitmentInput, type GoalInput, type IncomeInput,
} from '@/data/repos/planWrite';
import { backfillHealth } from '@/services/sync/healthBackfill';
import { askWhatPaid } from '@/services/sync/steps/matchWishes';
import { getClock } from '@/lib/clock';
import { log } from '@/lib/log';
import { useSession } from '@/state/session';
import { invalidate, type WriteKind } from './queryKeys';

// Phase 2: the writes behind the Plan sheets (auto-record: no confirm step; income, fixed costs and contracts are added, edited and deleted). A plan change moves the hub, Today's
// hero and banners, the lists and the insights at once; Performance A: each write names what it changed
// (queryKeys.ts WRITE_AREAS) and only the queries reading that refetch.
function usePlanWrite<V, R>(fn: (db: Db, v: V) => Promise<R>, kind: WriteKind = 'planEdit') {
  const client = useQueryClient();
  return useMutation({ mutationFn: (v: V) => fn(getDb(), v), onSuccess: () => invalidate(client, kind) });
}

// A transaction's detail (U2): "Mark as fixed cost / income" records it in the plan; the switch unlinks the row.
export const useCandidateFromTransaction = () => usePlanWrite((db, v: { txId: number; kind: CandidateKind }) => candidateFromTransaction(db, v.txId, v.kind));
export const useUnlinkFromCommitment = () => usePlanWrite((db, txId: number) => unlinkFromCommitment(db, txId));
export const useRelinkToCommitment = () => usePlanWrite((db, txId: number) => relinkToCommitment(db, txId));
// A saved income may set the payday: the history's cycles then get their health rows (the next sync would, too).
const healthAfter = async <R>(db: Db, r: R): Promise<R> => {
  await backfillHealth(db, getClock()()).catch((e) => log.warn('health backfill failed', String(e)));
  return r;
};
export const useSaveIncome = () => usePlanWrite<IncomeInput, number>(async (db, v: IncomeInput) => healthAfter(db, await saveIncome(db, v)), 'planIncome');
export const useDeleteIncome = () => usePlanWrite((db, id: number) => deleteIncomeSource(db, id));
// The sheet knows a picked category's id, or only the key it shows.
export const useSaveCommitment = () => usePlanWrite(async (db, { categoryId, categoryKey, ...v }: Omit<CommitmentInput, 'categoryId'> & { categoryId?: number; categoryKey: string }) => {
  const id = categoryId ?? (await categoryIdByKey(db, categoryKey));
  if (id == null) throw new Error(`unknown category ${categoryKey}`);
  const saved = await saveCommitment(db, { ...v, categoryId: id });
  if (v.endDate !== undefined || v.noticeDays !== undefined) await afterAlertInputChange(db); // the new reminder dates are written and scheduled
  return saved;
});
// An ended cost's pending reminders are gone from the alerts: the phone's scheduled notifications follow.
const andReschedule = async (write: Promise<unknown>) => {
  await write;
  if (!useSession.getState().demo) requestReschedule(getDb);
};
export const useDeleteCommitment = () => usePlanWrite((db, id: number) => andReschedule(deleteCommitment(db, id)));
export const useDeactivateCommitment = () => usePlanWrite((db, id: number) => andReschedule(deactivateCommitment(db, id)));
export const useSaveGoal = () => usePlanWrite((db, v: GoalInput) => saveGoal(db, v));
export const useSetBudgetLimit = () => usePlanWrite((db, v: { categoryId: number; limitCents: number }) => setBudgetLimit(db, v.categoryId, v.limitCents), 'budgetLimits');

// A change that moves a reminder (a contract's dates, a wish's decide day) runs the rules again; the schedule follows.
export async function afterAlertInputChange(db: Db) {
  await evaluateAlerts(db, new Date());
  requestReschedule(getDb);
}

// Clarity C7: what "Can I afford it?" and a wish store. Each runs the alert rules again: a wish's reminder moves with it. What was written stands when those fail (the
// next sync runs them too): "Couldn't save" would make the owner save, or buy, a second time.
const useWishWrite = <V, R>(write: (db: Db, v: V, now: Date) => Promise<R>) => usePlanWrite(async (db, v: V) => {
  const r = await write(db, v, new Date());
  await afterAlertInputChange(db).catch((e) => log.warn('wish: alerts failed', e instanceof Error ? e.name : 'Error'));
  return r;
}, 'planAlerts');
/** `amountCents`: the whole price; `yourCents`: your part of a shared thing. `from`: the answer, which says when it comes up. */
export const useSaveAffordWish = () => useWishWrite((db, v: { label: string; amountCents: number; yourCents: number | null; from: SavedFrom }, now) => addWish(db, v, now));
export const useSavePlannedWish = () => useWishWrite((db, v: Parameters<typeof savePlannedWish>[1], now) => savePlannedWish(db, v, now));
/** A thing bought at once, or a wish; `goalId`: the thing has that saving plan, so it is the plan's wish. Undo takes what this returns. The bank can have shown it already (C-63). */
export const useBuy = () => useWishWrite(async (db, v: BuyInput, now) => {
  const bought = await buy(db, v, now);
  await askWhatPaid(db, now).catch((e) => log.warn('wish: question failed', e instanceof Error ? e.name : 'Error'));
  return bought;
});
type BuyInput = { label: string; amountCents: number; yourCents: number | null; goalId?: number } | { wishId: number };
async function buy(db: Db, v: BuyInput, now: Date): Promise<Bought> {
  if ('wishId' in v) return buyWish(db, v.wishId, now);
  const planned = v.goalId == null ? null : await wishOfPlan(db, v.goalId);
  return planned == null ? buyNow(db, v, now) : buyWish(db, planned, now);
}
export const useUndoBought = () => useWishWrite((db, v: Bought, now) => undoBought(db, v, now));
/** Returns the new decide day for 'wait'. */
export const useDecideWish = () => useWishWrite((db, v: { id: number; outcome: 'dropped' | 'wait' | 'stop' }, now) => decideWish(db, v.id, v.outcome, now));

// Phase 6b (§15.14): a cash purchase noted by hand; it moves Today's figures, so everything refetches.
export const useAddCash = () => usePlanWrite(async (db, v: { amountCents: number; categoryKey: string; note: string | null }) => {
  const categoryId = await categoryIdByKey(db, v.categoryKey);
  if (categoryId == null) throw new Error(`unknown category ${v.categoryKey}`);
  return addCashLog(db, { amountCents: v.amountCents, categoryId, note: v.note, source: 'manual' }, new Date());
}, 'cash');

// Phase 6c (§25.3): a proposed sender (Inbox → E-mail → Proposed) is read from now on, or never proposed again.
export const useConfirmSender = () => usePlanWrite((db, id: number) => confirmSender(db, id, (senderId) => readSender(db, senderId, new Date())), 'senderConfirm');
export const useBlockSender = () => usePlanWrite((db, id: number) => blockSender(db, id), 'senders');
