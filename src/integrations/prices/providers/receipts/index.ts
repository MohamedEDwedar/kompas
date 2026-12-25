import { getDb, type Db } from '@/data/db';
import { paidLines, type PaidLine } from '@/data/repos/products';
import { addDays, amsterdamDay } from '@/lib/dateMath';
import { extractQuantity, nameNorm } from '@/normalise/item';
import config from '../../../../../config/prices.json';
import { priceStoreIds, priceStoreOf } from '../../chains';
import type { PriceDeps, PriceQuery, PriceSource, Quote } from '../../types';

/** What one costs in a line: its pack, or a kilo of a weighed line, whose quantity is its weight ("0,864"). */
function sizeOf(line: PaidLine): Pick<Quote, 'sizeNorm' | 'unit'> {
  if (!Number.isInteger(line.qty)) return { sizeNorm: 1, unit: 'kg' };
  if (line.quantityNorm && line.unitNorm) return { sizeNorm: Math.round((line.quantityNorm / line.qty) * 1000) / 1000, unit: line.unitNorm };
  const printed = extractQuantity(line.name); // a line that is not sorted yet has only its name
  return { sizeNorm: printed?.quantity ?? null, unit: printed?.unit ?? null };
}

// The owner's own receipts as a price source (docs/stores.md): what was last paid for the product at a shop, within
// `receiptMaxAgeDays`, is that shop's price, for each size that was bought. One pack, before the discount, on the day of the receipt. It
// reads the database and makes no request, and its lines are asked about nowhere (services/shopping/equivalence.ts). It counts only
// where the shop has no current price of its own (buildPriceModel).
export function createReceiptPriceSource(db: () => Db = () => getDb()): PriceSource {
  return {
    id: 'receipts',
    kind: 'receipt',
    get stores() { return priceStoreIds(); },
    async search(q: PriceQuery, store: string, d: PriceDeps): Promise<Quote[]> {
      const by = q.product ? { product: q.product.name } : { nameNorm: nameNorm(q.text) };
      const today = amsterdamDay(d.now);
      const newest = new Map<string, Quote>(); // per size; the lines come newest first
      for (const line of await paidLines(db(), by, { from: addDays(today, -config.limits.receiptMaxAgeDays), to: today })) {
        const { sizeNorm, unit } = sizeOf(line);
        const key = `${unit}|${sizeNorm}`;
        if (priceStoreOf(line.chain) !== store || newest.has(key)) continue;
        const priceCents = Math.round(line.lineTotalCents / line.qty);
        newest.set(key, {
          store, title: line.name, sizeNorm, unit, priceCents, unitPriceCents: sizeNorm ? Math.round(priceCents / sizeNorm) : null,
          kind: 'receipt', sourceId: 'receipts', fetchedAt: line.at,
        });
      }
      return [...newest.values()];
    },
  };
}

export const source = createReceiptPriceSource();
