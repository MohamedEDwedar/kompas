// Winkels (stores spec §3.2–§3.3): the owner's changes to a whole store. Each write is the owner's own (manual) and
// refreshes the list and that store only — never the whole cache (AGENTS.md §7).
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { getDb } from '@/data/db';
import { setStoreCategory } from '@/services/stores/manual';
import { invalidateStore } from './useStoreDetail';

export function useSetStoreCategory() {
  const client = useQueryClient();
  return useMutation({
    mutationFn: (v: { storeKey: string; categoryId: number }) => setStoreCategory(getDb(), v.storeKey, v.categoryId),
    onSuccess: (_applied, v) => invalidateStore(client, v.storeKey),
  });
}
