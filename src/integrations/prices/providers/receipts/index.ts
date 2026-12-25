import { getDb, type Db } from '@/data/db';
import { priceStoreIds } from '../../chains';
import type { PriceSource } from '../../types';

export function createReceiptPriceSource(_db: () => Db = () => getDb()): PriceSource {
  return { id: 'receipts', kind: 'receipt', get stores() { return priceStoreIds(); }, search: async () => [] };
}
