import { useMutation, useQueryClient } from '@tanstack/react-query';
import { getDb, type Db } from '@/data/db';
import { categoryIdByKey } from '@/data/repos/categories';
import { addLiability, addPurchase, assignUnknownPurchase, clearBalance, deleteLiability, deletePurchase, setBalance, updatePurchase } from '@/data/repos/liabilities';
import { getClock } from '@/lib/clock';
import { defaultProviderId } from '@/lib/paylater';
import { addDays } from '@/lib/dateMath';
import { amsterdamDay } from '@/lib/dates';
import { invalidate } from './queryKeys';

// Phase 4: Saldo aanpassen and Aankoop toevoegen. A liability moves Plan, Today's Openstaand and (for a
// purchase) the spend: the queries reading plan and transactions refetch (Performance A).
function useLiabilityWrite<V, R>(fn: (db: Db, v: V) => Promise<R>) {
  const client = useQueryClient();
  return useMutation({ mutationFn: (v: V) => fn(getDb(), v), onSuccess: () => invalidate(client, 'liabilityEdit') });
}

export const useSetBalance = () =>
  useLiabilityWrite((db, v: { liabilityId: number; cents: number | null; instalmentCents: number | null; dueDay: number | null }) => setBalance(db, v.liabilityId, v.cents, v.instalmentCents, v.dueDay));

/** "Use the calculated balance": the owner's typed balance is given back to the calculation. */
export const useClearBalance = () => useLiabilityWrite((db, liabilityId: number) => clearBalance(db, liabilityId));
export const useAddLiability = () => useLiabilityWrite((db, v: { label: string; balanceCents: number | null; instalmentCents: number | null; dueDay: number | null }) => addLiability(db, v));
/** Delete a provider: remembered, so it is never added again unless the owner adds it by hand. */
export const useDeleteLiability = () => useLiabilityWrite((db, liabilityId: number) => deleteLiability(db, liabilityId));
export const useUpdatePurchase = () => useLiabilityWrite((db, v: { id: number; merchant: string; amountCents: number; plan?: 'pay_later_30' | 'in_3'; categoryKey?: string }) => updatePurchase(db, v.id, v));
export const useDeletePurchase = () => useLiabilityWrite((db, id: number) => deletePurchase(db, id));

/** A pay-later purchase bought today: "in 3 delen" starts today, "betaal later" is due in 30 days. */
export const useAddPurchase = () =>
  useLiabilityWrite(async (db, v: { merchant: string; amountCents: number; plan: 'pay_later_30' | 'in_3'; categoryKey: string }) => {
    const today = amsterdamDay(getClock()());
    const categoryId = await categoryIdByKey(db, v.categoryKey);
    return addPurchase(db, { provider: defaultProviderId(), merchant: v.merchant, amountCents: v.amountCents, plan: v.plan, categoryId, firstDue: v.plan === 'in_3' ? today : addDays(today, 30), date: today });
  });

/** Sheet/PurchaseAssign: the shop behind a provider's bank-only payment, dated on that payment. */
export const useAssignPurchase = () =>
  useLiabilityWrite((db, v: { liabilityId: number; merchant: string; amountCents: number; plan: 'pay_later_30' | 'in_3'; categoryKey: string; date: string }) => assignUnknownPurchase(db, v));
