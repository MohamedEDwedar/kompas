import type { Db } from '@/data/db';
import { productCategoryKeys, purchaseCounts } from '@/data/repos/shopping';
import { allDescriptors } from '@/integrations/receipts/descriptors';
import { productCandidates, type Candidate } from './addItem';

// Sheet/AddItem's rows: up to three of the owner's products the typed words may mean, with when, where and how often they
// bought them. Three statements however many words: the pre-filter and history (productCandidates), the counts, the colours.
export interface CandidateView { productId: number; canonicalName: string; nameEn: string | null; nameAr: string | null; unit: 'kg' | 'l' | 'pc' | null; lastBought: string | null; lastStore: string | null; count: number; categoryKey: string | null }

/** A chain's label ("Albert Heijn") as the lists write it ("AH"). */
export const shortStore = (label: string): string => allDescriptors().find((d) => d.chain?.label === label)?.shortName ?? label;

/** The matches with their counts and colours (the pick sheet shows what resolveTyped found, the add sheet what the words match). */
export async function toViews(db: Db, found: Candidate[]): Promise<CandidateView[]> {
  if (!found.length) return [];
  const ids = found.map((c) => c.productId);
  const [counts, keys] = await Promise.all([purchaseCounts(db, ids), productCategoryKeys(db, ids)]);
  return found.map((c) => ({
    productId: c.productId, canonicalName: c.canonicalName, nameEn: c.nameEn, nameAr: c.nameAr, unit: c.unit,
    lastBought: c.lastBought, lastStore: c.lastStore ? shortStore(c.lastStore) : null, count: counts.get(c.productId) ?? 0, categoryKey: keys.get(c.productId) ?? null,
  }));
}

export async function candidateViews(db: Db, typed: string, max = 3): Promise<CandidateView[]> {
  return toViews(db, await productCandidates(db, typed, max));
}
