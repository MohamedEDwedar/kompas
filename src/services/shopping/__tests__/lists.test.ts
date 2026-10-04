import { eq } from 'drizzle-orm';
import { makeTestDb } from '@/data/__tests__/testDb';
import { seedTaxonomy } from '@/data/seed';
import { receiptItems, subcategories } from '@/data/schema';
import { upsertProduct } from '@/data/repos/products';
import { insertReceipt } from '@/data/repos/receipts';
import * as shoppingRepo from '@/data/repos/shopping';
import { addItem, createList, getList, listItems, openLists, skipSuggestion, updateItem } from '@/data/repos/shopping';
import { finishList, renewDueLists, reuseList, suggestionsFor } from '../lists';
import { autoListName } from '../listName';

const NOW0 = new Date('2026-09-14T08:00:00Z');
type Db = ReturnType<typeof makeTestDb>['db'];

async function weekFixture(db: Db) {
  const old = await createList(db, { name: 'Groceries', rhythm: 'week', startsOn: '2026-09-14', endsOn: '2026-09-20', stores: ['ah'], shoppingDay: '2026-09-18' }, NOW0);
  await addItem(db, { listId: old, text: 'milk', productId: null, origin: 'typed' }, NOW0);
  await addItem(db, { listId: old, text: 'bread', productId: null, origin: 'typed' }, NOW0);
  await addItem(db, { listId: old, text: 'coffee', productId: null, origin: 'typed', always: true }, NOW0);
  const [bread] = (await listItems(db, old)).filter((i) => i.text === 'bread');
  await updateItem(db, bread.id, { checked: 1 }, NOW0);
  return old;
}

test('Review Focus 1: ten days later one new list for the current week, unticked carried once', async () => {
  const { db } = makeTestDb();
  const old = await weekFixture(db);
  const created = await renewDueLists(db, new Date('2026-09-30T09:00:00Z')); // a Wednesday, 10 days after the week ended
  expect(created).toHaveLength(1);
  const [list] = await openLists(db);
  expect([list.startsOn, list.endsOn, list.name, list.storeKeys, list.shoppingDay]).toEqual(['2026-09-28', '2026-10-04', 'Groceries', ['ah'], '2026-10-02']);
  expect((await listItems(db, list.id)).map((i) => [i.text, i.origin])).toEqual([['milk', 'carried'], ['coffee', 'always']]);
  expect((await getList(db, old))!.status).toBe('expired');
  expect(await renewDueLists(db, new Date('2026-09-30T10:00:00Z'))).toEqual([]); // idempotent
});

test('a month list that ended while no week list exists creates only a month list', async () => {
  const { db } = makeTestDb();
  await createList(db, { name: 'Monthly', rhythm: 'month', startsOn: '2026-08-01', endsOn: '2026-08-31', stores: [] }, NOW0);
  const created = await renewDueLists(db, new Date('2026-09-30T09:00:00Z'));
  expect(created).toHaveLength(1);
  expect((await openLists(db)).map((l) => [l.rhythm, l.startsOn, l.endsOn])).toEqual([['month', '2026-09-01', '2026-09-30']]);
});

test('an open list of the rhythm covering today is not duplicated; a once list just expires', async () => {
  const { db } = makeTestDb();
  await createList(db, { name: 'Groceries', rhythm: 'week', startsOn: '2026-09-14', endsOn: '2026-09-20', stores: [] }, NOW0);
  await createList(db, { name: 'Groceries', rhythm: 'week', startsOn: '2026-09-28', endsOn: '2026-10-04', stores: [] }, NOW0);
  await createList(db, { name: 'One', rhythm: 'once', startsOn: '2026-09-01', endsOn: '2026-09-01', stores: [] }, NOW0);
  expect(await renewDueLists(db, new Date('2026-09-30T09:00:00Z'))).toEqual([]);
  expect((await openLists(db)).map((l) => l.startsOn)).toEqual(['2026-09-28']);
});

const wk = (name: string, startsOn: string, endsOn: string) => ({ name, rhythm: 'week' as const, startsOn, endsOn, stores: [] });
test('two weekly series both renew; an open list blocks only its own series', async () => {
  const { db } = makeTestDb();
  await createList(db, wk('Weekboodschappen', '2026-09-14', '2026-09-20'), NOW0);
  await createList(db, wk('Drogist', '2026-09-14', '2026-09-20'), NOW0);
  expect(await renewDueLists(db, new Date('2026-09-30T09:00:00Z'))).toHaveLength(2);
  expect((await openLists(db)).map((l) => l.name).sort()).toEqual(['Drogist', 'Weekboodschappen']);

  const { db: db2 } = makeTestDb();
  await createList(db2, wk('Weekboodschappen', '2026-09-14', '2026-09-20'), NOW0);
  await createList(db2, wk('Drogist', '2026-09-14', '2026-09-20'), NOW0);
  await createList(db2, wk('Drogist', '2026-09-28', '2026-10-04'), NOW0);
  expect(await renewDueLists(db2, new Date('2026-09-30T09:00:00Z'))).toHaveLength(1);
  expect((await openLists(db2)).map((l) => l.name).sort()).toEqual(['Drogist', 'Weekboodschappen']);
});

test('three expired weeks of the same list yield one new list, from the newest', async () => {
  const { db } = makeTestDb();
  await createList(db, wk('Groceries', '2026-09-07', '2026-09-13'), NOW0);
  const mid = await createList(db, wk('Groceries', '2026-09-14', '2026-09-20'), NOW0);
  const newest = await createList(db, wk('Groceries', '2026-09-21', '2026-09-27'), NOW0);
  await addItem(db, { listId: mid, text: 'old', productId: null, origin: 'typed' }, NOW0);
  await addItem(db, { listId: newest, text: 'milk', productId: null, origin: 'typed' }, NOW0);
  const created = await renewDueLists(db, new Date('2026-09-30T09:00:00Z'));
  expect(created).toHaveLength(1);
  expect((await listItems(db, created[0])).map((i) => i.text)).toEqual(['milk']);
});

test('renewDueLists with nothing due runs one statement', async () => {
  const { db, raw } = makeTestDb();
  await weekFixture(db);
  const stmts: string[] = [];
  const p = raw.prepare.bind(raw);
  (raw as unknown as { prepare: (q: string) => unknown }).prepare = (q: string) => { stmts.push(q); return p(q); };
  expect(await renewDueLists(db, new Date('2026-09-15T09:00:00Z'))).toEqual([]);
  expect(stmts).toHaveLength(1);
  expect(stmts[0]).toMatch(/^select/i);
});

test('finishList: done, next list carries unticked and always items once; once returns null', async () => {
  const { db } = makeTestDb();
  const old = await weekFixture(db);
  await addItem(db, { listId: old, text: 'Milk', productId: null, origin: 'typed' }, NOW0); // same text again: one row
  const next = (await finishList(db, old, new Date('2026-09-18T09:00:00Z')))!;
  expect((await getList(db, old))!.status).toBe('done');
  const l = (await getList(db, next))!;
  expect([l.startsOn, l.endsOn, l.status]).toEqual(['2026-09-21', '2026-09-27', 'open']);
  expect((await listItems(db, next)).map((i) => [i.text, i.origin])).toEqual([['milk', 'carried'], ['coffee', 'always']]);
  const once = await createList(db, { name: 'One', rhythm: 'once', startsOn: '2026-09-18', endsOn: '2026-09-18', stores: [] }, NOW0);
  expect(await finishList(db, once, NOW0)).toBeNull();
  expect((await getList(db, once))!.status).toBe('done');
});

test('reuseList copies every item unticked into the current period', async () => {
  const { db } = makeTestDb();
  const old = await weekFixture(db);
  const id = await reuseList(db, old, new Date('2026-09-30T09:00:00Z'));
  const l = (await getList(db, id))!;
  expect([l.rhythm, l.startsOn, l.endsOn, l.status]).toEqual(['week', '2026-09-28', '2026-10-04', 'open']);
  expect((await listItems(db, id)).map((i) => [i.text, i.checked])).toEqual([['milk', 0], ['bread', 0], ['coffee', 0]]);
  expect((await getList(db, old))!.status).toBe('open');
});

describe('suggestions', () => {
  async function setup() {
    const { db } = makeTestDb();
    await seedTaxonomy(db);
    const [sub] = await db.select({ id: subcategories.id }).from(subcategories).limit(1);
    const melk = await upsertProduct(db, 'Halfvolle melk', sub.id, 'l');
    const kaas = await upsertProduct(db, 'Jonge kaas', sub.id, 'kg');
    for (const d of ['2026-08-01', '2026-08-10', '2026-08-19', '2026-08-28', '2026-09-06', '2026-09-15']) {
      const r = await insertReceipt(db, { source: 'photo', store: null, totalCents: 300, imagePath: null, rawJson: '{}', status: 'parsed', merchant: 'Lidl', purchasedAt: `${d}T10:00:00Z` }, [
        { name: 'melk', qty: 1, unitPriceCents: 119, lineTotalCents: 119, discountCents: 0 },
        { name: 'kaas', qty: 1, unitPriceCents: 300, lineTotalCents: 300, discountCents: 0 },
      ]);
      await db.update(receiptItems).set({ productId: melk }).where(eq(receiptItems.id, r.itemIds[0]));
      await db.update(receiptItems).set({ productId: kaas }).where(eq(receiptItems.id, r.itemIds[1]));
    }
    const a = await createList(db, { name: 'A', rhythm: 'week', startsOn: '2026-09-21', endsOn: '2026-09-27', stores: [] }, NOW0);
    const b = await createList(db, { name: 'B', rhythm: 'week', startsOn: '2026-09-21', endsOn: '2026-09-27', stores: [] }, NOW0);
    return { db, melk, kaas, a, b };
  }
  test('proposed when due, minus items on the list, minus skipped for that list only', async () => {
    const { db, melk, kaas, a, b } = await setup();
    expect((await suggestionsFor(db, a, '2026-09-23')).map((s) => s.canonicalName)).toEqual(['Halfvolle melk', 'Jonge kaas']);
    await addItem(db, { listId: a, text: 'melk', productId: melk, origin: 'typed' }, NOW0);
    expect((await suggestionsFor(db, a, '2026-09-23')).map((s) => s.productId)).toEqual([kaas]);
    await skipSuggestion(db, a, kaas);
    expect(await suggestionsFor(db, a, '2026-09-23')).toEqual([]);
    expect((await suggestionsFor(db, b, '2026-09-23')).map((s) => s.productId)).toEqual([melk, kaas]);
    expect(await suggestionsFor(db, b, '2026-09-20')).toEqual([]); // not yet due
  });
});

test('C5: a crash between creating the successor and closing the old list leaves the old one due; the rerun does not duplicate', async () => {
  const { db } = makeTestDb();
  const old = await weekFixture(db);
  const spy = jest.spyOn(shoppingRepo, 'closeList').mockRejectedValueOnce(new Error('killed'));
  await expect(renewDueLists(db, new Date('2026-09-30T09:00:00Z'))).rejects.toThrow('killed');
  spy.mockRestore();
  expect((await getList(db, old))!.status).toBe('open');
  expect(await openLists(db)).toHaveLength(2);
  expect(await renewDueLists(db, new Date('2026-09-30T10:00:00Z'))).toEqual([]);
  expect((await getList(db, old))!.status).toBe('expired');
  expect((await openLists(db)).map((l) => l.startsOn)).toEqual(['2026-09-28']);
});

test('C6: finishing a list that is not open does nothing', async () => {
  const { db } = makeTestDb();
  const old = await weekFixture(db);
  expect(await finishList(db, old, new Date('2026-09-18T09:00:00Z'))).not.toBeNull();
  expect(await finishList(db, old, new Date('2026-09-18T10:00:00Z'))).toBeNull();
  expect(await openLists(db)).toHaveLength(1);
});

test('C5: a part-copied successor is completed (all four carried items once), then the old list expires; a rerun changes nothing', async () => {
  const { db } = makeTestDb();
  const old = await createList(db, { name: 'Groceries', rhythm: 'week', startsOn: '2026-09-14', endsOn: '2026-09-20', stores: [] }, NOW0);
  for (const t of ['a', 'b', 'c', 'd']) await addItem(db, { listId: old, text: t, productId: null, origin: 'typed' }, NOW0);
  const succ = await createList(db, { name: 'Groceries', rhythm: 'week', startsOn: '2026-09-28', endsOn: '2026-10-04', stores: [] }, NOW0);
  for (const t of ['a', 'b']) await addItem(db, { listId: succ, text: t, productId: null, origin: 'carried' }, NOW0);
  expect(await renewDueLists(db, new Date('2026-09-30T09:00:00Z'))).toEqual([]);
  expect((await listItems(db, succ)).map((i) => i.text)).toEqual(['a', 'b', 'c', 'd']);
  expect((await getList(db, old))!.status).toBe('expired');
  expect(await renewDueLists(db, new Date('2026-09-30T10:00:00Z'))).toEqual([]);
  expect((await listItems(db, succ)).map((i) => i.text)).toEqual(['a', 'b', 'c', 'd']);
});

describe('auto-named lists follow their period', () => {
  const autoWeek = (db: Db, lang: 'en' | 'nl' | 'ar', startsOn = '2026-09-14', endsOn = '2026-09-20') =>
    createList(db, { name: autoListName('week', startsOn, endsOn, lang), rhythm: 'week', startsOn, endsOn, stores: [] }, NOW0);

  test('a week auto name renews as the next week auto name', async () => {
    const { db } = makeTestDb();
    await autoWeek(db, 'en');
    await renewDueLists(db, new Date('2026-09-22T09:00:00Z'));
    const [l] = await openLists(db);
    expect([l.startsOn, l.name]).toEqual(['2026-09-21', 'Weekly 21–27 Sep']);
  });

  test('a Dutch auto name stays Dutch', async () => {
    const { db } = makeTestDb();
    await autoWeek(db, 'nl');
    await renewDueLists(db, new Date('2026-09-30T09:00:00Z'));
    expect((await openLists(db)).map((l) => l.name)).toEqual(['Wekelijks 28 sep – 4 okt']);
  });

  test('finish and use again rename too; an owner-typed name is copied unchanged', async () => {
    const { db } = makeTestDb();
    const a = await autoWeek(db, 'en');
    const typed = await createList(db, { name: 'Weekboodschappen', rhythm: 'week', startsOn: '2026-09-14', endsOn: '2026-09-20', stores: [] }, NOW0);
    const next = await finishList(db, a, new Date('2026-09-18T09:00:00Z'));
    expect((await getList(db, next!))!.name).toBe('Weekly 21–27 Sep');
    const again = await reuseList(db, typed, new Date('2026-09-30T09:00:00Z'));
    expect((await getList(db, again))!.name).toBe('Weekboodschappen');
  });

  test('a crash between create and close does not duplicate (auto-named series)', async () => {
    const { db } = makeTestDb();
    const old = await autoWeek(db, 'en');
    const spy = jest.spyOn(shoppingRepo, 'closeList').mockRejectedValueOnce(new Error('killed'));
    await expect(renewDueLists(db, new Date('2026-09-30T09:00:00Z'))).rejects.toThrow('killed');
    spy.mockRestore();
    expect(await renewDueLists(db, new Date('2026-09-30T10:00:00Z'))).toEqual([]);
    expect((await getList(db, old))!.status).toBe('expired');
    expect((await openLists(db)).map((l) => l.name)).toEqual(['Weekly 28 Sep – 4 Oct']);
  });
});

// Deep review C10: the successor exists before the list closes, and a double tap makes one successor.
test('C10: a crash while copying leaves the list open; a double tap makes one successor', async () => {
  const { db } = makeTestDb();
  const old = await weekFixture(db);
  const now = new Date('2026-09-18T09:00:00Z');
  const spy = jest.spyOn(shoppingRepo, 'closeList').mockRejectedValueOnce(new Error('crash'));
  await expect(finishList(db, old, now)).rejects.toThrow('crash');
  expect((await getList(db, old))!.status).toBe('open'); // closed only after the successor existed
  spy.mockRestore();
  const [a, b] = await Promise.all([finishList(db, old, now), finishList(db, old, now)]);
  expect([a, b].filter((x) => x != null)).toHaveLength(1);
});
