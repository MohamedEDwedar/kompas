// Winkels (stores spec §3.2–§3.3): the owner's changes to a whole store. Each write is the owner's own (manual) and
// refreshes what reads a store's name, keys or category, and of the store screens that store only (AGENTS.md §7).
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { getDb } from '@/data/db';
import { mergeStores, renameStore, setStoreCategory, splitKeys } from '@/services/stores/manual';
import { invalidateStore } from './useStoreDetail';

export function useSetStoreCategory() {
  const client = useQueryClient();
  return useMutation({
    mutationFn: (v: { storeKey: string; categoryId: number }) => setStoreCategory(getDb(), v.storeKey, v.categoryId),
    onSuccess: (_applied, v) => invalidateStore(client, v.storeKey, 'storeCategory'),
  });
}

export function useRenameStore() {
  const client = useQueryClient();
  return useMutation({
    mutationFn: (v: { storeKey: string; name: string }) => renameStore(getDb(), v.storeKey, v.name, new Date()),
    onSuccess: (_r, v) => invalidateStore(client, v.storeKey),
  });
}

/** `from`'s store joins `storeKey`'s (the store the sheet was opened on). */
export function useMergeStores() {
  const client = useQueryClient();
  return useMutation({
    mutationFn: (v: { storeKey: string; from: string }) => mergeStores(getDb(), v.from, v.storeKey, new Date()),
    onSuccess: (_r, v) => invalidateStore(client, v.storeKey),
  });
}

export function useSplitKeys() {
  const client = useQueryClient();
  return useMutation({
    mutationFn: (v: { storeKey: string; keys: string[] }) => splitKeys(getDb(), v.storeKey, v.keys, new Date()),
    onSuccess: (_r, v) => invalidateStore(client, v.storeKey),
  });
}
