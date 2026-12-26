import { commitments, transactions, wishlist } from '@/data/schema';
import { addWish } from '@/data/repos/wishlist';
import { affordHome, type AffordHome } from '@/test-utils/affordHome';
import { createMemoryNotifications } from '@/test-utils/memoryNotifications';
import { NotificationScheduler } from '@/services/notifications/Scheduler';
import { useSession } from '@/state/session';
import { createOrchestrator, type SyncTrigger } from '../SyncOrchestrator';
import { matchWishes } from '../steps/matchWishes';

// Clarity C7, C-61: what the PHONE has planned for a wish, after a sync. A reminder that a sync takes away must not go off all the same. Payday 24, salary 3.000,
// rent 1.000 on the 1st, 1.000 spent; sneakers of 900 fit on 24 October, planned for 18:00 that day.
const at = (day: string, time = '12:00') => new Date(`${day}T${time}:00+02:00`);
beforeEach(() => useSession.setState({ lang: 'en' }));
async function home() {
  const h = await affordHome({ balance: 120000 });
  await h.paid('2026-09-24');
  await h.cost('Huur', 100000, 1, {}, '2026-10-01');
  await h.groceries('2026-10-05', 100000);
  await addWish(h.db, { label: 'Sneakers', amountCents: 90000, fitsOn: '2026-10-24' }, at('2026-10-14', '09:00'));
  const phone = createMemoryNotifications();
  let now = at('2026-10-14'), fresh: number[] = [];
  /** The app starts: a new process, with what the phone had planned. */
  const start = () => {
    const app = createOrchestrator({
      db: h.db, now: () => now, bankAggregator: async () => null, invalidate: () => undefined,
      steps: { rolloverCyclesIfNeeded: async () => undefined, maybeBackup: async () => undefined, postProcess: async (db) => ({ wishesBought: await matchWishes(db, fresh.splice(0), now) }), reschedule: (db, day) => NotificationScheduler.reschedule(db, day, phone) },
    });
    return async (day: string, trigger: SyncTrigger = 'foreground') => {
      now = at(day);
      await h.fresh(day);
      const { changes } = await app.runSync(trigger);
      await NotificationScheduler.reschedule(h.db, now, createMemoryNotifications()); // another phone: it waits for the one the sync started, for they run in a row
      return changes!.alerts;
    };
  };
  const arrives = async (day: string, cents: number, displayName: string) => { await h.booked(day, -cents, { displayName, categoryId: h.cat.overig }); fresh = [(await h.db.select().from(transactions)).at(-1)!.id]; };
  const planned = () => [...phone.store.values()].filter((m) => m.kind === 'wish_decide').map((m) => [m.fireAt.toISOString().slice(0, 10), m.title]);
  return { h, start, arrives, planned, phone };
}
const PLANNED = [['2026-10-24', 'Time to decide on a wish']];
const wish = async (h: AffordHome) => (await h.db.select().from(wishlist))[0];

test('bought on 20 October, in a sync that brings no new notice: nothing goes off on the 24th', async () => {
  const { h, start, arrives, planned } = await home(), sync = start();
  await sync('2026-10-14', 'open');
  await sync('2026-10-19');
  expect(planned()).toEqual(PLANNED);
  await arrives('2026-10-19', 90000, 'Sneakers Store');
  expect(await sync('2026-10-20')).toBe(0); // no alert was raised
  expect([(await wish(h)).status, planned()]).toEqual(['bought', []]);
});

test('bought or removed by the partner, and a wish that fits on no day any more: the same', async () => {
  for (const change of [
    (h: AffordHome) => h.db.update(wishlist).set({ status: 'bought', decidedAt: '2026-10-20T08:00:00.000Z' }),
    (h: AffordHome) => h.db.delete(wishlist),
    (h: AffordHome) => h.db.update(commitments).set({ amountCents: 260000 }),
  ]) {
    const { h, start, planned } = await home(), sync = start();
    await sync('2026-10-14', 'open');
    await sync('2026-10-19');
    expect(planned()).toEqual(PLANNED);
    await change(h);
    await sync('2026-10-20');
    expect(planned()).toEqual([]);
  }
});

test('the first sync after the app starts plans again: a notice of the version before, with the name and the price in it, goes', async () => {
  const { start, planned, phone } = await home(), before = start();
  await before('2026-10-14', 'open');
  await before('2026-10-19');
  for (const m of phone.store.values()) if (m.kind === 'wish_decide') m.title = 'Sneakers € 900 — decide now';
  expect(await before('2026-10-19')).toBe(0);
  expect(planned()).toEqual([['2026-10-24', 'Sneakers € 900 — decide now']]); // a quiet sync leaves the phone alone (P6)
  const after = start();
  expect(await after('2026-10-19', 'open')).toBe(0);
  expect(planned()).toEqual(PLANNED);
});
