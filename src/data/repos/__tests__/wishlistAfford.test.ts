import { eq } from 'drizzle-orm';
import { makeTestDb } from '@/data/__tests__/testDb';
import { shareOutbox, wishlist } from '@/data/schema';
import { wishesWithin } from '@/engine/wishlist';
import { wishAdapter } from '@/sharing/adapters/wish';
import { createHouseholdRow, setSharedType } from '@/sharing/repo';
import { addWish, decideWish, listWishes, listWishlist } from '../wishlist';

// Clarity C7: a wish saved from "Can I afford it?" keeps the day it fits, and your part of a shared thing beside its full price.
const NOW = new Date('2026-10-14T10:00:00+02:00');

test('saved from an answer: the day it fits is the day it comes up, whatever the cooling-off', async () => {
  const { db } = makeTestDb();
  const id = await addWish(db, { label: 'Koptelefoon', amountCents: 24900, fitsOn: '2026-10-24' }, NOW);
  const want = { id, amountCents: 24900, decideAfter: '2026-10-24', fitsOn: '2026-10-24', yourCents: null, goalId: null, status: 'parked' };
  expect(await listWishes(db)).toEqual([expect.objectContaining(want)]);
  expect(await listWishlist(db)).toEqual([expect.objectContaining(want)]);
});

test('typed by hand: the cooling-off, and no day on which it fits', async () => {
  const { db } = makeTestDb();
  await addWish(db, { label: 'Sneakers', amountCents: 8000 }, NOW);
  expect(await listWishes(db)).toEqual([expect.objectContaining({ decideAfter: '2026-10-21', fitsOn: null, yourCents: null, goalId: null })]);
});

test('"7 more days" makes the day the owner\'s own', async () => {
  const { db } = makeTestDb();
  const id = await addWish(db, { label: 'Koptelefoon', amountCents: 24900, fitsOn: '2026-10-24' }, NOW);
  expect(await decideWish(db, id, 'wait', NOW)).toBe('2026-10-31');
  expect(await listWishes(db)).toEqual([expect.objectContaining({ decideAfter: '2026-10-31', fitsOn: null })]);
});

describe('a shared thing: 240, of which 120 is yours', () => {
  const sofa = { label: 'Bank', amountCents: 24000, yourCents: 12000, fitsOn: '2026-10-24' };
  test('the price stays the full one, so the debit of 240 still finds it', async () => {
    const { db } = makeTestDb();
    const id = await addWish(db, sofa, NOW);
    const wishes = await listWishes(db);
    expect(wishes).toEqual([expect.objectContaining({ amountCents: 24000, yourCents: 12000 })]);
    expect(wishesWithin(wishes, { amountCents: -24000, bookingDate: '2026-10-25' }).map((w) => w.id)).toEqual([id]);
  });
  test('your part and the day it fits you never leave the phone', async () => {
    const { db } = makeTestDb();
    await createHouseholdRow(db, { name: 'Thuis', myMemberId: 'me', now: NOW });
    await setSharedType(db, 'wish', true);
    const id = await addWish(db, sofa, NOW);
    const seen = await wishAdapter.read(db, id);
    expect(seen).toMatchObject({ label: 'Bank', amountCents: 24000 });
    expect(Object.keys(seen!).filter((k) => /fits|your|goal|saved/i.test(k))).toEqual([]);
    const sent = (await db.select().from(shareOutbox)).map((r) => (JSON.parse(r.record) as { field: string }).field);
    expect(sent.sort()).toEqual(['_created', 'amountCents', 'categoryKey', 'createdAt', 'label', 'status', 'url']);
  });
  test('a price that your partner lowers below your part: your part is all of it, never more', async () => {
    const { db } = makeTestDb();
    const id = await addWish(db, sofa, NOW);
    await db.update(wishlist).set({ amountCents: 10000 }).where(eq(wishlist.id, id));
    expect([(await listWishes(db))[0], (await listWishlist(db))[0]]).toEqual([expect.objectContaining({ yourCents: 10000 }), expect.objectContaining({ yourCents: 10000 })]);
  });
});
