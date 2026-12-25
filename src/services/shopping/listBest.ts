import type { Db } from '@/data/db';
import { getList, listProgress, listSig, setListCheck, type ListCheck, type Outcome } from '@/data/repos/shopping';
import { addDays, amsterdamDay, amsterdamStartOf } from '@/lib/dateMath';
import config from '../../../config/prices.json';
import { listPriceModel } from './prices';

/**
 * At the end of a price check: what it came to, kept for the list and for the Shopping page, which works out no price itself. The best shop
 * is in it only when it is a sure one (engine/basketTotals.ts). It reads the prices as the list does and stands as long as the list has
 * them: until the first of them is `quoteTtlHours` old, and not past midnight, when an offer or an old price can drop out. Without a price
 * there is nothing to keep, and what was kept goes.
 */
export async function refreshListBest(db: Db, listId: number, now: Date, outcome: Outcome = { complete: true, failed: {} }): Promise<ListCheck | null> {
  const list = await getList(db, listId);
  if (!list) return null;
  const sig = listSig(list, (await listProgress(db, [listId]))[0]); // before the prices: an edit made meanwhile hides the outcome
  const { model, askedAt } = await listPriceModel(db, list, now, async () => null, { whole: true, outcome }); // the totals do not depend on the usual shop
  const top = model?.totals.find((t) => t.best);
  const check = !model || !askedAt ? null : {
    ...outcome, sig, best: top ? { store: top.store, cents: top.totalCents, estimated: top.estimated > 0 } : null,
    until: [new Date(Date.parse(askedAt) + config.limits.quoteTtlHours * 3_600_000).toISOString(), amsterdamStartOf(addDays(amsterdamDay(now), 1))].sort()[0],
  };
  await setListCheck(db, listId, check);
  return check;
}
