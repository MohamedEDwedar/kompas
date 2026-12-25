import { getDb, type Db } from '@/data/db';
import { paidLines } from '@/data/repos/products';
import { addDays, amsterdamDay } from '@/lib/dateMath';
import { nameNorm } from '@/normalise/item';
import config from '../../../../../config/prices.json';
import { priceStoreIds, priceStoreOf } from '../../chains';
import type { PriceDeps, PriceQuery, PriceSource, Quote } from '../../types';

// The owner's own receipts as a price source (docs/stores.md): what was last paid for the product at a shop, within
// `receiptMaxAgeDays`, is that shop's price. One pack, before the discount, on the day of the receipt. It reads the database and
// makes no request, and its lines are asked about nowhere (services/shopping/equivalence.ts). It counts only where the shop has no
// current price of its own (buildPriceModel).
export function createReceiptPriceSource(db: () => Db = () => getDb()): PriceSource {
  return {
    id: 'receipts',
    kind: 'receipt',
    get stores() { return priceStoreIds(); },
    async search(q: PriceQuery, store: string, d: PriceDeps): Promise<Quote[]> {
      const by = q.product ? { product: q.product.name } : { nameNorm: nameNorm(q.text) };
      const today = amsterdamDay(d.now);
      const lines = await paidLines(db(), by, { from: addDays(today, -config.limits.receiptMaxAgeDays), to: today });
      const line = lines.find((l) => priceStoreOf(l.chain) === store); // the newest
      if (!line) return [];
      const priceCents = Math.round(line.lineTotalCents / line.qty);
      // A weighed line's quantity is its weight ("0,864"): what one costs is a kilo's price.
      const [sizeNorm, unit]: [number | null, Quote['unit']] = !Number.isInteger(line.qty) ? [1, 'kg']
        : line.quantityNorm && line.unitNorm ? [Math.round((line.quantityNorm / line.qty) * 1000) / 1000, line.unitNorm] : [null, null];
      return [{
        store, title: line.name, sizeNorm, unit, priceCents, unitPriceCents: sizeNorm ? Math.round(priceCents / sizeNorm) : null,
        kind: 'receipt', sourceId: 'receipts', fetchedAt: line.at,
      }];
    },
  };
}

export const source = createReceiptPriceSource();
