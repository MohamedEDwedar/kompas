import type { Db } from '@/data/db';
import type { Quote } from '@/engine/priceTypes';

/** "This is it" or "Not this" (S-52) about a product found for `wanted`. What it returns takes the answer back. */
export async function answerProduct(_db: Db, _wanted: string, _quote: Quote, _yes: boolean, _now: Date): Promise<() => Promise<void>> {
  return async () => undefined;
}
