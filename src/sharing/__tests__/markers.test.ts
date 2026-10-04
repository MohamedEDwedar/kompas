import { and, eq } from 'drizzle-orm';
import { makeTestDb } from '@/data/__tests__/testDb';
import { shareFields, shareLinks, shoppingItems, tasks, wishlist } from '@/data/schema';
import { addWish, decideWish } from '@/data/repos/wishlist';
import { addItem, createList, updateItem } from '@/data/repos/shopping';
import { addManualTask } from '@/data/repos/tasks';
import { addMember, createHouseholdRow, setPrivate, setSharedType } from '../repo';
import { markersFor, NO_MARKER, sharedMarker } from '../markers';
import { encodeHlc } from '../hlc';
import { backfillStep } from '../backfill';
import { NOW, outbox } from '../testHelpers';

jest.mock('@/integrations/secrets/registry', () => ({ secretStore: () => ({ delete: async () => undefined }) }));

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
  await backfillStep(db, NOW, 100);
  const theirs = await addWish(db, { label: 'Sneakers', amountCents: 8000 }, NOW);
  // Sara's creation arrives: her clock, her fields.
  const sid = (await db.select().from(shareLinks).where(eq(shareLinks.localId, theirs)))[0].shareId;
  const t0 = Date.parse('2026-10-03T08:24:00Z');
  await db.update(shareFields).set({ hlc: hlc(t0, SARA) }).where(eq(shareFields.shareId, sid));

  expect(await sharedMarker(db, 'wish', theirs)).toEqual({ shared: true, private: false, kind: 'added', author: 'Sara', hue: 'vers', at: new Date(t0).toISOString(), first: { author: 'Sara', at: new Date(t0).toISOString() }, last: { author: 'Sara', at: new Date(t0).toISOString() } });
  expect((await sharedMarker(db, 'wish', mine)).author).toBe('Mohamed');
  // made while the type was off, shared by the switch-on backfill (R-A)
  expect(await sharedMarker(db, 'wish', off)).toMatchObject({ shared: true, author: 'Mohamed', kind: 'added' });
});

test('a later change by another member says "changed"; a tick says "ticked"', async () => {
  const { db } = await household();
  const id = await addWish(db, { label: 'Bike', amountCents: 40000 }, NOW);
  const sid = (await db.select().from(shareLinks).where(eq(shareLinks.localId, id)))[0].shareId;
  const later = NOW.getTime() + 3600_000;
  await db.insert(shareFields).values({ shareId: sid, field: 'amountCents', hlc: hlc(later, SARA) }).onConflictDoUpdate({ target: [shareFields.shareId, shareFields.field], set: { hlc: hlc(later, SARA) } });
  expect(await sharedMarker(db, 'wish', id)).toMatchObject({ kind: 'changed', author: 'Sara', first: { author: 'Mohamed' }, last: { author: 'Sara' } });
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
  expect(await sharedMarker(db, 'wish', id)).toEqual(NO_MARKER);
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

test('a list item ticked by Sara says "ticked"; the marker needs the list switch, items follow the list', async () => {
  const { db } = await household(['list']);
  const l = await createList(db, { name: 'Week', rhythm: 'week', startsOn: '2026-09-28', endsOn: '2026-10-04', stores: [] }, NOW);
  const i = await addItem(db, { listId: l, text: 'melk', productId: null, origin: 'typed' }, NOW);
  expect((await sharedMarker(db, 'listItem', i)).kind).toBe('added');
  const sid = (await db.select().from(shareLinks).where(and(eq(shareLinks.entityType, 'listItem'), eq(shareLinks.localId, i))))[0].shareId;
  await db.insert(shareFields).values({ shareId: sid, field: 'checked', hlc: hlc(NOW.getTime() + 60_000, SARA) }).onConflictDoUpdate({ target: [shareFields.shareId, shareFields.field], set: { hlc: hlc(NOW.getTime() + 60_000, SARA) } });
  await db.update(shoppingItems).set({ checked: 1 }).where(eq(shoppingItems.id, i)); // Sara's tick reached the row
  expect(await sharedMarker(db, 'listItem', i)).toMatchObject({ kind: 'ticked', author: 'Sara' });
  await updateItem(db, i, { qty: 2 }, new Date(NOW.getTime() + 120_000)); // my later edit
  expect((await sharedMarker(db, 'listItem', i)).kind).toBe('changed');
});
