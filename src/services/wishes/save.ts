import type { Db } from '@/data/db';
import { loadAffordFacts } from '@/data/repos/afford';
import { addWish } from '@/data/repos/wishlist';
import { affordAnswer, affordView } from '@/engine/afford';
import type { SavedFrom } from '@/engine/wishlist';
import { amsterdamDay } from '@/lib/dateMath';

/**
 * "Save as wish" on the sheet (Clarity C7, C-64). Asked for a later day, the answer does not say whether the thing fits today; when it does, the reminders would move
 * it to this very evening, so that is looked at here.
 */
export async function saveAffordWish(db: Db, w: { label: string; amountCents: number; yourCents: number | null; from: SavedFrom }, now: Date): Promise<number> {
  const { from } = w;
  if (from.answer === 'yes' || from.day <= amsterdamDay(now)) return addWish(db, w, now);
  const v = affordView(await loadAffordFacts(db, now), null);
  const fitsToday = v.ready && affordAnswer(v, { yourCents: w.yourCents ?? w.amountCents, fullCents: w.amountCents })?.answer === 'yes';
  return addWish(db, { ...w, from: { ...from, fitsToday } }, now);
}
