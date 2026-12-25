import { eq } from 'drizzle-orm';
import { makeTestDb } from '@/data/__tests__/testDb';
import type { Db } from '@/data/db';
import { shareOutbox, shoppingItems, shoppingLists } from '@/data/schema';
import * as shoppingRepo from '@/data/repos/shopping';
import { addItem, createList, getList, listItems, openLists } from '@/data/repos/shopping';
import { snapshotRecords } from '@/sharing/compact';
import { createHouseholdRow, setPrivate, setSharedType } from '@/sharing/repo';
import { autoListName } from '../listName';
import { finishList, renewDueLists, reuseList } from '../lists';

// Clarity C8, Task 3b point 0: a list or an item made from another one takes over its Private switch, before anything is recorded for the household.
const T0 = new Date('2026-09-14T08:00:00Z');
const NEXT = new Date('2026-09-22T09:00:00Z');
const week = { name: 'Groceries', rhythm: 'week' as const, startsOn: '2026-09-14', endsOn: '2026-09-20', stores: ['ah'] };

async function phone(o: { list?: boolean; gift?: boolean }) {
  const { db } = makeTestDb();
  await createHouseholdRow(db, { name: 'Home', myMemberId: 'me', now: T0 });
  await setSharedType(db, 'list', true);
  const id = await createList(db, week, T0);
  for (const text of ['milk', 'gift']) await addItem(db, { listId: id, text, productId: null, origin: 'typed', always: text === 'gift' }, T0);
  if (o.list) await setPrivate(db, 'list', id, true);
  if (o.gift) await setPrivate(db, 'listItem', (await listItems(db, id)).find((i) => i.text === 'gift')!.id, true);
  await db.delete(shareOutbox); // what was sent before the switch
  return { db, id };
}
/** Every text and name this phone would send: what waits, and what a file would carry. */
const leaves = async (db: Db) => JSON.stringify([(await db.select().from(shareOutbox)).map((r) => r.record), await snapshotRecords(db, 'me', 1)]);
const flags = async (db: Db, listId: number) => ({
  list: (await db.select().from(shoppingLists).where(eq(shoppingLists.id, listId)))[0].private,
  items: Object.fromEntries((await db.select().from(shoppingItems).where(eq(shoppingItems.listId, listId))).map((i) => [i.text, i.private])),
});

const ways: [string, (db: Db, id: number) => Promise<number>][] = [
  ['the next period', async (db) => (await renewDueLists(db, NEXT))[0]],
  ['Done', async (db, id) => (await finishList(db, id, new Date('2026-09-18T09:00:00Z')))!],
  ['Use again', async (db, id) => reuseList(db, id, NEXT)],
];

test.each(ways)('%s of a Private list is Private from its first record on', async (_way, make) => {
  const { db, id } = await phone({ list: true });
  const next = await make(db, id);
  expect(await flags(db, next)).toMatchObject({ list: 1 });
  expect(Object.keys((await flags(db, next)).items).sort()).toEqual(['gift', 'milk']);
  expect(await db.select().from(shareOutbox)).toEqual([]);
  // and what is added to it later stays here too
  await addItem(db, { listId: next, text: 'surprise', productId: null, origin: 'typed' }, NEXT);
  expect(await db.select().from(shareOutbox)).toEqual([]);
});

test.each(ways)('%s of a shared list with one Private item: the list is shared, the item stays Private', async (_way, make) => {
  const { db, id } = await phone({ gift: true });
  const next = await make(db, id);
  expect(await flags(db, next)).toEqual({ list: 0, items: { milk: 0, gift: 1 } });
  const out = await leaves(db);
  expect(out).toContain('milk');
  expect(out).not.toContain('gift');
});

test('a run that stopped half way through the copy: the successor it left is Private, and so is what the next run adds', async () => {
  const { db } = await phone({ list: true });
  const spy = jest.spyOn(shoppingRepo, 'addItem').mockRejectedValueOnce(new Error('killed'));
  await expect(renewDueLists(db, NEXT)).rejects.toThrow('killed');
  spy.mockRestore();
  expect(await renewDueLists(db, NEXT)).toEqual([]);
  const [next] = await openLists(db);
  expect(await flags(db, next.id)).toMatchObject({ list: 1 });
  expect(Object.keys((await flags(db, next.id)).items).sort()).toEqual(['gift', 'milk']);
  expect(await db.select().from(shareOutbox)).toEqual([]);
});

test('an open list of the same name that is not Private is another series: the Private one gets a next one of its own', async () => {
  const { db, id } = await phone({ list: true });
  const open = await createList(db, { ...week, startsOn: '2026-09-21', endsOn: '2026-09-27' }, NEXT); // the partner's phone sent hers, or the owner made one
  const [next] = await renewDueLists(db, NEXT);
  expect(await flags(db, next)).toEqual({ list: 1, items: { milk: 0, gift: 0 } }); // the list's switch covers its items
  expect(await flags(db, open)).toEqual({ list: 0, items: {} });
  expect((await getList(db, id))!.status).toBe('expired');
  await addItem(db, { listId: next, text: 'surprise', productId: null, origin: 'typed' }, NEXT);
  const out = await leaves(db);
  for (const text of ['milk', 'gift', 'surprise']) expect(out).not.toContain(text);
  expect(await renewDueLists(db, NEXT)).toEqual([]);
});

test('two weekly lists with the name the app gives, one of them Private, both due: each has its own next one', async () => {
  const { db } = makeTestDb();
  await createHouseholdRow(db, { name: 'Home', myMemberId: 'me', now: T0 });
  await setSharedType(db, 'list', true);
  const auto = { ...week, name: autoListName('week', week.startsOn, week.endsOn, 'en') };
  const mine = await createList(db, { ...auto, private: true }, T0);
  await addItem(db, { listId: mine, text: 'gift', productId: null, origin: 'typed' }, T0);
  const ours = await createList(db, auto, T0);
  await addItem(db, { listId: ours, text: 'milk', productId: null, origin: 'typed' }, T0);
  const made = await Promise.all((await renewDueLists(db, NEXT)).map((l) => flags(db, l)));
  expect(made.sort((a, b) => a.list - b.list)).toEqual([{ list: 0, items: { milk: 0 } }, { list: 1, items: { gift: 0 } }]);
  expect((await openLists(db)).map((l) => l.name)).toEqual(['Weekly 21–27 Sep', 'Weekly 21–27 Sep']);
  const out = await leaves(db);
  expect(out).toContain('milk');
  expect(out).not.toContain('gift');
});

test('a list that is not Private is shared from period to period as before', async () => {
  const { db, id } = await phone({});
  const next = (await finishList(db, id, new Date('2026-09-18T09:00:00Z')))!;
  expect(await flags(db, next)).toEqual({ list: 0, items: { milk: 0, gift: 0 } });
  const out = await leaves(db);
  expect(out).toContain('milk');
  expect(out).toContain('gift');
});
