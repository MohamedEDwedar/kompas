import { eq } from 'drizzle-orm';
import { makeTestDb } from '@/data/__tests__/testDb';
import { shareFields, shareLinks, tasks, wishlist } from '@/data/schema';
import { addWish, decideWish } from '@/data/repos/wishlist';
import { addManualTask } from '@/data/repos/tasks';
import { addMember, createHouseholdRow, setPrivate, setSharedType } from '../repo';
import { markersFor, sharedMarker } from '../markers';
import { encodeHlc } from '../hlc';
import { NOW, outbox } from '../testHelpers';

jest.mock('@/integrations/secrets/secureStore', () => ({ deleteSecret: async () => undefined }));

const SARA = 'a'.repeat(32);
async function household(types: Array<'wish' | 'task' | 'list'> = ['wish']) {
  const t = makeTestDb();
  await createHouseholdRow(t.db, { name: 'Home', myMemberId: 'me', now: NOW });
  await addMember(t.db, { id: 'me', name: 'Mohamed', color: 'brand', publicKey: 'k', joinedAt: NOW.toISOString() });
  await addMember(t.db, { id: SARA, name: 'Sara', color: 'vers', publicKey: 'k', joinedAt: NOW.toISOString() });
  for (const ty of types) await setSharedType(t.db, ty, true);
  return t;
}
const hlc = (wall: number, member: string) => encodeHlc({ wall, counter: 0, member });

test('a shared wish by Sara says "added" with her name and time; the same phone with no link says nothing', async () => {
  const { db } = await household();
  const mine = await addWish(db, { label: 'Bike', amountCents: 40000 }, NOW);
  await setSharedType(db, 'wish', false);
  const off = await addWish(db, { label: 'Lamp', amountCents: 4000 }, NOW);
  await setSharedType(db, 'wish', true);
  const theirs = await addWish(db, { label: 'Sneakers', amountCents: 8000 }, NOW);
  // Sara's creation arrives: her clock, her fields.
  const sid = (await db.select().from(shareLinks).where(eq(shareLinks.localId, theirs)))[0].shareId;
  const t0 = Date.parse('2026-10-03T08:24:00Z');
  await db.update(shareFields).set({ hlc: hlc(t0, SARA) }).where(eq(shareFields.shareId, sid));

  expect(await sharedMarker(db, 'wish', theirs)).toEqual({ shared: true, private: false, kind: 'added', author: 'Sara', hue: 'vers', at: new Date(t0).toISOString() });
  expect((await sharedMarker(db, 'wish', mine)).author).toBe('Mohamed');
  expect(await sharedMarker(db, 'wish', off)).toMatchObject({ shared: false, author: null, kind: null });
});

test('a later change by another member says "changed"; a tick says "ticked"', async () => {
  const { db } = await household();
  const id = await addWish(db, { label: 'Bike', amountCents: 40000 }, NOW);
  const sid = (await db.select().from(shareLinks).where(eq(shareLinks.localId, id)))[0].shareId;
  const later = NOW.getTime() + 3600_000;
  await db.insert(shareFields).values({ shareId: sid, field: 'amountCents', hlc: hlc(later, SARA) }).onConflictDoUpdate({ target: [shareFields.shareId, shareFields.field], set: { hlc: hlc(later, SARA) } });
  expect(await sharedMarker(db, 'wish', id)).toMatchObject({ kind: 'changed', author: 'Sara' });
  await db.insert(shareFields).values({ shareId: sid, field: 'checked', hlc: hlc(later + 1000, SARA) });
  expect((await sharedMarker(db, 'wish', id)).kind).toBe('changed'); // "ticked" belongs to list items only
});

test('Private sets the column and sends nothing; the marker turns into the lock; a following edit writes no outbox row', async () => {
  const { db } = await household();
  const id = await addWish(db, { label: 'Bike', amountCents: 40000 }, NOW);
  const n = (await outbox(db)).length;
  await setPrivate(db, 'wish', id, true);
  expect((await db.select({ p: wishlist.private }).from(wishlist).where(eq(wishlist.id, id)))[0].p).toBe(1);
  expect((await outbox(db)).length).toBe(n);
  expect(await sharedMarker(db, 'wish', id)).toMatchObject({ shared: false, private: true });
  await decideWish(db, id, 'dropped', NOW);
  expect((await outbox(db)).length).toBe(n);
  await setPrivate(db, 'wish', id, false);
  expect((await sharedMarker(db, 'wish', id)).private).toBe(false);
});

test('a switched-off type shows no marker and no lock anywhere', async () => {
  const { db } = await household();
  const id = await addWish(db, { label: 'Bike', amountCents: 40000 }, NOW);
  await setPrivate(db, 'wish', id, true);
  await setSharedType(db, 'wish', false);
  expect(await sharedMarker(db, 'wish', id)).toMatchObject({ shared: false, private: false, author: null });
  expect((await markersFor(db, 'wish', [id])).get(id)).toMatchObject({ shared: false, private: false });
});

test('no household: nothing is shared and nothing is private', async () => {
  const { db } = makeTestDb();
  const id = await addWish(db, { label: 'Bike', amountCents: 40000 }, NOW);
  expect(await sharedMarker(db, 'wish', id)).toEqual({ shared: false, private: false, kind: null, author: null, hue: null, at: null });
});

test('a manual to-do is marked; a mail to-do never is and cannot be made private', async () => {
  const { db } = await household(['task']);
  const manual = await addManualTask(db, { kind: 'action', title: 'Call the bank' }, NOW);
  expect(await sharedMarker(db, 'task', manual)).toMatchObject({ shared: true, author: 'Mohamed', kind: 'added' });
  const mailId = (await db.insert(tasks).values({ source: 'mail', sender: 'x@y.nl', kind: 'action', title: 'Pay', confidence: 1, needsCheck: 0, urgency: 0, createdAt: 'x', updatedAt: 'x' }).returning({ id: tasks.id }))[0].id;
  expect(await sharedMarker(db, 'task', Number(mailId))).toMatchObject({ shared: false, private: false, author: null });
  await setPrivate(db, 'task', Number(mailId), true);
  expect((await db.select({ p: tasks.private }).from(tasks).where(eq(tasks.id, Number(mailId))))[0].p).toBe(0);
});
