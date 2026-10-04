import { useMutation, useQueryClient } from '@tanstack/react-query';
import { getDb, type Db } from '@/data/db';
import { saveNibudProfile, type NibudProfile } from '@/data/repos/nibudProfile';
import { deactivateContract, dismissContractSuggestion, upsertContract, type ContractInput } from '@/data/repos/contracts';
import { categoryIdByKey } from '@/data/repos/categories';
import { addWish, decideWish, wishDecideAfter } from '@/data/repos/wishlist';
import { addCashLog } from '@/data/repos/cashLog';
import { markReviewCompleted } from '@/data/repos/review';
import { blockSender, confirmSender } from '@/integrations/mail/senders';
import { readSender } from '@/integrations/mail/sync';
import { dismissPurchase, getPurchaseByTransaction, settlePurchaseOffBank } from '@/data/repos/purchases';
import { evaluateAlerts } from '@/services/alerts/evaluateAlerts';
import { requestReschedule } from '@/services/notifications/Scheduler';
import {
  candidateFromTransaction, relinkToCommitment, confirmAllSure, confirmCandidate, unlinkFromCommitment, deactivateCommitment, dismissCandidate, saveGoal, saveIncome, saveProvision, setBudgetLimit,
  type CandidateKind, type CandidatePatch, type GoalInput, type IncomeInput, type ProvisionInput,
} from '@/data/repos/planWrite';
import { backfillHealth } from '@/services/sync/healthBackfill';
import { getClock } from '@/lib/clock';
import { log } from '@/lib/log';
import { invalidate, type WriteKind } from './queryKeys';

// Phase 2: the writes behind Plan → Te bevestigen and the Plan sheets. A plan change moves the hub, Today's
// hero and banners, the lists and the insights at once; Performance A: each write names what it changed
// (queryKeys.ts WRITE_AREAS) and only the queries reading that refetch.
function usePlanWrite<V, R>(fn: (db: Db, v: V) => Promise<R>, kind: WriteKind = 'planEdit') {
  const client = useQueryClient();
  return useMutation({ mutationFn: (v: V) => fn(getDb(), v), onSuccess: () => invalidate(client, kind) });
}

// A confirmed income may set the payday: the history's cycles then get their health rows (the next sync would, too).
const healthAfter = async <R>(db: Db, r: R): Promise<R> => {
  await backfillHealth(db, getClock()()).catch((e) => log.warn('health backfill failed', String(e)));
  return r;
};

export const useConfirmCandidate = () => usePlanWrite<{ kind: CandidateKind; id: number; patch?: CandidatePatch }, void>(async (db, v: { kind: CandidateKind; id: number; patch?: CandidatePatch }) => healthAfter(db, await confirmCandidate(db, v.kind, v.id, v.patch)), 'planIncome');
// A transaction's detail (U2): "Mark as fixed cost / income" makes a candidate for Plan > To confirm; the switch unlinks the row.
export const useCandidateFromTransaction = () => usePlanWrite((db, v: { txId: number; kind: CandidateKind }) => candidateFromTransaction(db, v.txId, v.kind));
export const useUnlinkFromCommitment = () => usePlanWrite((db, txId: number) => unlinkFromCommitment(db, txId));
export const useRelinkToCommitment = () => usePlanWrite((db, txId: number) => relinkToCommitment(db, txId));
export const useDismissCandidate = () => usePlanWrite((db, v: { kind: CandidateKind; id: number }) => dismissCandidate(db, v.kind, v.id));
export const useConfirmAllSure = () => usePlanWrite<void, number>(async (db, _v: void) => healthAfter(db, await confirmAllSure(db)), 'planIncome');
export const useSaveIncome = () => usePlanWrite<IncomeInput, number>(async (db, v: IncomeInput) => healthAfter(db, await saveIncome(db, v)), 'planIncome');
export const useDeactivateCommitment = () => usePlanWrite((db, id: number) => deactivateCommitment(db, id));
export const useSaveProvision = () => usePlanWrite((db, v: ProvisionInput) => saveProvision(db, v));
export const useSaveGoal = () => usePlanWrite((db, v: GoalInput) => saveGoal(db, v));
export const useSetBudgetLimit = () => usePlanWrite((db, v: { categoryId: number; limitCents: number }) => setBudgetLimit(db, v.categoryId, v.limitCents), 'budgetLimits');
export const useSaveNibudProfile = () => usePlanWrite((db, v: NibudProfile) => saveNibudProfile(db, v), 'nibud');

// A change that moves a reminder (a contract's dates, a wish's decide day) runs the rules again; the schedule follows.
export async function afterAlertInputChange(db: Db) {
  await evaluateAlerts(db, new Date());
  requestReschedule(getDb);
}
export const useSaveContract = () => usePlanWrite(async (db, v: ContractInput) => {
  const id = await upsertContract(db, v);
  await afterAlertInputChange(db);
  return id;
}, 'planAlerts');
export const useDeactivateContract = () => usePlanWrite(async (db, id: number) => {
  await deactivateContract(db, id);
  await afterAlertInputChange(db);
}, 'planAlerts');
// Plan → Contracts → Suggested: "Not a contract" hides the suggestion for this payee for good.
export const useDismissContractSuggestion = () => usePlanWrite((db, merchantKey: string) => dismissContractSuggestion(db, merchantKey), 'planEdit');

// Phase 6b (§15.5): park a wish from the Wish sheet (the category comes from the check that led to it).
export const useAddWish = () => usePlanWrite(async (db, v: { label: string; amountCents: number; categoryKey: string | null; url: string | null }) => {
  const categoryId = v.categoryKey ? await categoryIdByKey(db, v.categoryKey) : null;
  const id = await addWish(db, { label: v.label, amountCents: v.amountCents, categoryId, url: v.url }, new Date());
  const decideAfter = await wishDecideAfter(db, id);
  await afterAlertInputChange(db);
  return { id, decideAfter };
}, 'planAlerts');
/** Returns the new decide day for 'wait'. */
export const useDecideWish = () => usePlanWrite(async (db, v: { id: number; outcome: 'bought' | 'dropped' | 'wait' }) => {
  const next = await decideWish(db, v.id, v.outcome, new Date());
  await afterAlertInputChange(db);
  return next;
}, 'planAlerts');

// Phase 6b (§15.14): a cash purchase noted by hand; it moves Today's figures, so everything refetches.
export const useAddCash = () => usePlanWrite(async (db, v: { amountCents: number; categoryKey: string; note: string | null }) => {
  const categoryId = await categoryIdByKey(db, v.categoryKey);
  if (categoryId == null) throw new Error(`unknown category ${v.categoryKey}`);
  return addCashLog(db, { amountCents: v.amountCents, categoryId, note: v.note, source: 'manual' }, new Date());
}, 'cash');

// Phase 6b (§15.6): "Klaar" on the weekly review — the week is done, the note joins the cycle, the reminder goes.
export const useCompleteReview = () => usePlanWrite(async (db, note: string | null) => {
  await markReviewCompleted(db, new Date(), note);
  requestReschedule(getDb);
}, 'reviewDone');

// Phase 6c (§25.3): a proposed sender from Plan → Te bevestigen → E-mail is read from now on, or never proposed again.
export const useConfirmSender = () => usePlanWrite((db, id: number) => confirmSender(db, id, (senderId) => readSender(db, senderId, new Date())), 'senderConfirm');
export const useBlockSender = () => usePlanWrite((db, id: number) => blockSender(db, id), 'senders');

// Phase 6c (§25.4 step 6): the pending row's two actions, by the row's transaction id.
async function purchaseOf(db: Db, txId: number) {
  const p = await getPurchaseByTransaction(db, txId);
  if (!p) throw new Error(`no purchase for transaction ${txId}`);
  return p;
}
export const useSettlePurchase = () => usePlanWrite(async (db, txId: number) => settlePurchaseOffBank(db, (await purchaseOf(db, txId)).id), 'purchase');
export const useDismissPurchase = () => usePlanWrite(async (db, txId: number) => dismissPurchase(db, (await purchaseOf(db, txId)).id), 'purchase');
