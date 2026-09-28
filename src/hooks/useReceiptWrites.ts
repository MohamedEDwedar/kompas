import { useMutation, useQueryClient } from '@tanstack/react-query';
import { File } from 'expo-file-system';
import { getDb, type Db } from '@/data/db';
import { addItem, confirmReceipt, deleteReceipt, insertManualReceipt, linkReceipt, setReceiptStore, updateItem } from '@/data/repos/receipts';
import { correctItem } from '@/integrations/receipts/classify';
import { receiptImageFiles } from '@/integrations/receipts/capture';
import { subcategoryByName } from '@/data/repos/products';
import { linkReceiptAlias } from '@/services/stores/identity';
import { getClock } from '@/lib/clock';
import { log } from '@/lib/log';
import { invalidate } from './queryKeys';

// Phase 4: the writes behind ReceiptReview, ItemEdit, LinkReceipt and ReceiptDetail. A receipt moves the
// transaction list, Today's badges and the insights: the queries reading receipts and transactions refetch.
function useReceiptWrite<V, R>(fn: (db: Db, v: V) => Promise<R>) {
  const client = useQueryClient();
  return useMutation({ mutationFn: (v: V) => fn(getDb(), v), onSuccess: () => invalidate(client, 'receiptEdit') });
}

export const useConfirmReceipt = () => useReceiptWrite((db, id: number) => confirmReceipt(db, id));
export const useAddItem = () => useReceiptWrite((db, receiptId: number) => addItem(db, receiptId));
export const useLinkReceipt = () =>
  useReceiptWrite(async (db, v: { receiptId: number; transactionId: number }) => {
    await linkReceipt(db, v.receiptId, v.transactionId, 1);
    await linkReceiptAlias(db, v.receiptId, v.transactionId, getClock()()); // Winkels: the two keys become one store
  });
export const useSaveReceiptStore = () => useReceiptWrite((db, v: { receiptId: number; merchant: string; store: string | null }) => setReceiptStore(db, v.receiptId, v));
export const useManualReceipt = () => useReceiptWrite((db, v: { imagePath: string | null; purchasedAt: string }) => insertManualReceipt(db, v.imagePath, v.purchasedAt));

/** Name/price first; a changed product or subcategory becomes a manual alias applied to every same-named item. */
export const useSaveItem = () =>
  useReceiptWrite(async (db, v: { id: number; name: string; lineTotalCents: number; product?: { canonical: string; subcategory: string } }) => {
    await updateItem(db, v.id, { name: v.name, lineTotalCents: v.lineTotalCents });
    const subId = v.product ? await subcategoryByName(db, 'boodschappen', v.product.subcategory) : null;
    return v.product && subId != null ? correctItem(db, v.id, v.product.canonical, subId) : { reapplied: 0 };
  });

/** The row and its lines go; its photo files too (a missing file is not an error). */
export const useDeleteReceipt = () =>
  useReceiptWrite(async (db, id: number) => {
    const { imagePath } = await deleteReceipt(db, id);
    for (const uri of imagePath ? receiptImageFiles(imagePath) : []) {
      try {
        const f = new File(uri);
        if (f.exists) f.delete();
      } catch (e) {
        log.warn('receipt image delete failed', String(e));
      }
    }
  });
