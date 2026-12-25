import type { Db } from '@/data/db';
import { getList, listSignature, openLists, setListCheck, standingCheck, type ListCheck, type Outcome } from '@/data/repos/shopping';
import { addDays, amsterdamDay, amsterdamStartOf } from '@/lib/dateMath';
import config from '../../../config/prices.json';
import { listPriceModel } from './prices';

/**
 * At the end of a price check: what it came to, kept for the list and for the Shopping page, which works out no price itself. The best shop
 * is in it only when it is a sure one (engine/basketTotals.ts). It reads the prices as the list does and stands as long as the list has
 * them: until the first of them is `quoteTtlHours` old, and not past midnight, when an offer or an old price can drop out. Without a price
 * there is nothing to keep, and what was kept goes. `asked`: the list as it was before the first question (listSignature). A list that is another
 * by now was not asked about: nothing is named until the next check, also when it is changed back (S-30). The outcome stays that of the list that was asked
 * about, and says whether every question of it was answered, so that the page can give the true reason (S-64).
 */
export async function refreshListBest(db: Db, listId: number, now: Date, result: Outcome = { complete: true, failed: {} }, asked?: string): Promise<ListCheck | null> {
  const list = await getList(db, listId);
  if (!list) return null;
  const sig = asked ?? await listSignature(db, list); // before the prices are read: an edit made meanwhile hides the outcome
  const changed = asked !== undefined && asked !== await listSignature(db, list);
  const { model, askedAt } = await listPriceModel(db, list, now, async () => null, { outcome: { ...result, complete: result.complete && !changed } }); // the totals do not depend on the usual shop
  const top = model?.totals.find((t) => t.best);
  const fresh = askedAt && new Date(Date.parse(askedAt) + config.limits.quoteTtlHours * 3_600_000).toISOString();
  const check = !model || !fresh ? null : {
    ...result, sig, ...(changed ? { changed: true as const } : {}), fresh, best: top ? { store: top.store, cents: top.totalCents, estimated: top.estimated > 0 } : null,
    until: [fresh, amsterdamStartOf(addDays(amsterdamDay(now), 1))].sort()[0],
  };
  await setListCheck(db, listId, check);
  return check;
}

/** The owner said what a product is (answers.ts): what the last check came to is worked out again for every open list where it still stands. No question is asked. */
export async function refreshStanding(db: Db, now: Date): Promise<void> {
  for (const list of await openLists(db)) {
    const last = await standingCheck(db, list, now);
    if (last?.status === 'stands') await refreshListBest(db, list.id, now, { complete: last.check.complete, failed: last.check.failed }, last.check.sig);
  }
}
