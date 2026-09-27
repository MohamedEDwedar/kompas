import { useMutation, useQueryClient } from '@tanstack/react-query';
import { getDb, type Db } from '@/data/db';
import { saveNibudProfile, type NibudProfile } from '@/data/repos/nibudProfile';
import { deactivateContract, upsertContract, type ContractInput } from '@/data/repos/contracts';
import { evaluateAlerts } from '@/services/alerts/evaluateAlerts';
import { requestReschedule } from '@/services/notifications/Scheduler';
import {
  confirmAllSure, confirmCandidate, deactivateCommitment, dismissCandidate, saveCommitment, saveGoal, saveIncome, saveProvision, setBudgetLimit,
  type CandidateKind, type CandidatePatch, type CommitmentInput, type GoalInput, type IncomeInput, type ProvisionInput,
} from '@/data/repos/planWrite';

// Phase 2: the writes behind Plan → Te bevestigen and the Plan sheets. A plan change moves the hub, Today's
// hero and banners, the lists and the insights at once, so every mutation refetches everything (the same
// choice as useSetCategory).
function usePlanWrite<V, R>(fn: (db: Db, v: V) => Promise<R>) {
  const client = useQueryClient();
  return useMutation({ mutationFn: (v: V) => fn(getDb(), v), onSuccess: () => client.invalidateQueries() });
}

export const useConfirmCandidate = () => usePlanWrite((db, v: { kind: CandidateKind; id: number; patch?: CandidatePatch }) => confirmCandidate(db, v.kind, v.id, v.patch));
export const useDismissCandidate = () => usePlanWrite((db, v: { kind: CandidateKind; id: number }) => dismissCandidate(db, v.kind, v.id));
export const useConfirmAllSure = () => usePlanWrite((db, _v: void) => confirmAllSure(db));
export const useSaveIncome = () => usePlanWrite((db, v: IncomeInput) => saveIncome(db, v));
export const useSaveCommitment = () => usePlanWrite((db, v: CommitmentInput) => saveCommitment(db, v));
export const useDeactivateCommitment = () => usePlanWrite((db, id: number) => deactivateCommitment(db, id));
export const useSaveProvision = () => usePlanWrite((db, v: ProvisionInput) => saveProvision(db, v));
export const useSaveGoal = () => usePlanWrite((db, v: GoalInput) => saveGoal(db, v));
export const useSetBudgetLimit = () => usePlanWrite((db, v: { categoryId: number; limitCents: number }) => setBudgetLimit(db, v.categoryId, v.limitCents));
export const useSaveNibudProfile = () => usePlanWrite((db, v: NibudProfile) => saveNibudProfile(db, v));

// Phase 6a Task 10 (F24): a contract change moves its two reminders, so the rules run again and the schedule follows.
async function afterContractChange(db: Db) {
  await evaluateAlerts(db, new Date());
  requestReschedule(getDb);
}
export const useSaveContract = () => usePlanWrite(async (db, v: ContractInput) => {
  const id = await upsertContract(db, v);
  await afterContractChange(db);
  return id;
});
export const useDeactivateContract = () => usePlanWrite(async (db, id: number) => {
  await deactivateContract(db, id);
  await afterContractChange(db);
});
