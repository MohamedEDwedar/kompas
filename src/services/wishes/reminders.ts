import type { Db } from '@/data/db';
import { dropClosedWishReminders, dropPendingAlerts, listWishReminders, localStamp } from '@/data/repos/alerts';
import { loadAffordFacts } from '@/data/repos/afford';
import { listWishes, moveWishDay } from '@/data/repos/wishlist';
import { affordAnswer, affordView } from '@/engine/afford';
import { WISH_REMINDER_AT } from '@/engine/wishlist';
import { addDays, amsterdamDay } from '@/lib/dateMath';

/**
 * Clarity C7 (P-8): the reminder of a wish saved from "Can I afford it?" stands on the day it is expected to fit, so it moves when that day does. Before every
 * run of the alert rules the live answer is taken, each wish by itself (P-18). A day of the owner's own ("7 more days", typed by hand) and that of a saving plan
 * stay. No answer to give: everything stays as it is (C-36). Returns the wishes about which nothing is said now, for they fit on no day that is known. `onDropped`: a
 * reminder went, which the phone still has planned (C-61).
 */
export async function refreshWishReminders(db: Db, now: Date, onDropped?: () => void): Promise<ReadonlySet<number>> {
  const silent = new Set<number>();
  const drop = async (id: number) => { if (await dropPendingAlerts(db, `wish_decide:${id}:`, now)) onDropped?.(); };
  if (await dropClosedWishReminders(db, now)) onDropped?.();
  const wishes = (await listWishes(db)).flatMap((w) => (w.status === 'parked' && w.fitsOn && w.goalId == null ? [{ ...w, fitsOn: w.fitsOn }] : []));
  if (!wishes.length) return silent;
  const facts = await loadAffordFacts(db, now), view = affordView(facts, null);
  if (!view.ready) return silent;

  const today = amsterdamDay(now), stamp = localStamp(now);
  const next = stamp < `${today}T${WISH_REMINDER_AT}` ? today : addDays(today, 1); // the first evening on which a reminder can still come
  const reminders = await listWishReminders(db);
  for (const w of wishes) {
    const r = affordAnswer(view, { yourCents: w.yourCents ?? w.amountCents, fullCents: w.amountCents });
    let day = w.fitsOn;
    if (r?.answer === 'yes') {
      const mine = reminders.filter((x) => x.wishId === w.id);
      const saidThisPeriod = mine.some((x) => x.at < stamp && x.at.slice(0, 10) >= facts.cycle.start);
      // Sooner than its day, or on a day that has passed while nothing was said, for it did not fit then or the income was not in.
      if (!saidThisPeriod && (day > next || (day < next && !mine.some((x) => x.day === w.fitsOn)))) day = next;
    } else if (r?.fitsOn) day = r.fitsOn;
    else {
      silent.add(w.id);
      await drop(w.id);
    }
    if (day === w.fitsOn) continue;
    await drop(w.id);
    await moveWishDay(db, w.id, day, now);
  }
  return silent;
}
