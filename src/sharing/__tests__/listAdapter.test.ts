import { eq, sql } from 'drizzle-orm';
import { makeTestDb } from '@/data/__tests__/testDb';
import type { Db } from '@/data/db';
import { seedTaxonomy } from '@/data/seed';
import { receiptItems, shareFields, shareOutbox, shoppingItems, shoppingLists, subcategories } from '@/data/schema';
import { upsertProduct } from '@/data/repos/products';
import { insertReceipt } from '@/data/repos/receipts';
import { addItem, closeList, createList, deleteList, listItems, removeItem, setWordLink, updateItem, updateList } from '@/data/repos/shopping';
import { checkListsFromReceipts } from '@/services/shopping/checkOff';
import { adapterFor } from '../adapters';
import { MissingParentError } from '../adapters/list';
import { encodeHlc } from '../hlc';
import { applyRecords, isLive, type EntityState } from '../merge';
import { createHouseholdRow, setSharedType } from '../repo';
import type { ChangeRecord } from '../records';

jest.mock('@/integrations/secrets/registry', () => ({ secretStore: () => ({ delete: async () => undefined }) }));

const T = (s: number) => new Date(Date.UTC(2026, 9, 4, 10, 0, s));
const week = { name: 'This week', rhythm: 'week' as const, startsOn: '2026-09-28', endsOn: '2026-10-04', stores: ['iban:NL91ABNA0417164300', 'lidl'] };

async function phone(member: string) {
  const t = makeTestDb();
  await createHouseholdRow(t.db, { name: 'Home', myMemberId: member, now: T(0) });
  await setSharedType(t.db, 'list', true);
  return t.db;
}
const records = async (db: Db): Promise<ChangeRecord[]> => (await db.select().from(shareOutbox)).map((r) => JSON.parse(r.record));

/** What the sync driver does on receive: merge, then apply each live entity (lists first) or remove a dead one. */
async function receive(db: Db, state: Map<string, EntityState>, incoming: ChangeRecord[]) {
  const next = applyRecords(state, incoming);
  const keys = [...next.keys()].sort((a, b) => (a.startsWith('list:') ? 0 : 1) - (b.startsWith('list:') ? 0 : 1));
  for (const key of keys) {
    const [type, shareId] = key.split(':') as ['list' | 'listItem', string];
    const e = next.get(key)!;
    const a = adapterFor(type)!;
    const fields = Object.fromEntries(Object.entries(e.fields).filter(([f]) => !f.startsWith('_')).map(([f, v]) => [f, v.value]));
    if (isLive(e)) {
      await a.apply(db, shareId, fields, { author: 'x', now: T(50) });
      for (const [f, v] of Object.entries(e.fields)) await db.insert(shareFields).values({ shareId, field: f, hlc: encodeHlc(v.hlc) }).onConflictDoNothing(); // as applyIncoming stores the clocks
    }
    else {
      const id = (await db.all<{ local_id: number }>(sql`select local_id from share_links where share_id = ${shareId}`))[0]?.local_id;
      if (id != null) await a.remove(db, id, { author: 'x', now: T(50) });
    }
  }
  return next;
}
const FORBIDDEN = ['plannedCents', 'plannedStore', 'plannedSource', 'paidCents', 'receiptItemId', 'stores', 'productId', 'listId', 'private'];

test('an item added to a shared list sends its allowlisted fields and never the local ones', async () => {
  const db = await phone('me');
  const l = await createList(db, week, T(1));
  const i = await addItem(db, { listId: l, text: 'melk', productId: null, origin: 'typed', qty: 2 }, T(2));
  await updateItem(db, i, { plannedCents: 99, plannedStore: 'lidl', paidCents: 99, plannedSource: 'app' }, T(3)); // local only
  const rs = await records(db);
  for (const f of FORBIDDEN) expect(rs.map((r) => r.field)).not.toContain(f);
  expect(JSON.stringify(rs)).not.toContain('NL91'); // the list's stores hold a bank key
  expect(rs.filter((r) => r.entity.type === 'listItem').map((r) => r.field)).toEqual(expect.arrayContaining(['_created', 'listShareId', 'text', 'qty', 'productName', 'checked']));
  expect(rs.find((r) => r.field === 'listShareId')!.value).toBe(rs.find((r) => r.entity.type === 'list')!.entity.shareId);
  expect(rs.find((r) => r.field === 'qty')!.value).toBe(2);
  expect(rs.filter((r) => r.field === 'plannedCents' || r.field === 'paidCents')).toEqual([]);
});

test('a list made before sharing existed is sent when its first item is added', async () => {
  const t = makeTestDb();
  const l = await createList(t.db, week, T(1));
  await createHouseholdRow(t.db, { name: 'Home', myMemberId: 'me', now: T(2) });
  await setSharedType(t.db, 'list', true);
  await addItem(t.db, { listId: l, text: 'melk', productId: null, origin: 'typed' }, T(3));
  expect(new Set((await records(t.db)).map((r) => r.entity.type))).toEqual(new Set(['list', 'listItem']));
});

test('a private list sends nothing for itself or its items, also after it was shared', async () => {
  const db = await phone('me');
  const l = await createList(db, week, T(1));
  const i = await addItem(db, { listId: l, text: 'melk', productId: null, origin: 'typed' }, T(2));
  const before = (await records(db)).length;
  expect(before).toBeGreaterThan(0);
  await db.update(shoppingLists).set({ private: 1 }).where(eq(shoppingLists.id, l));
  await updateList(db, l, { name: 'Secret' }, T(3));
  await updateItem(db, i, { checked: 1, checkedAt: T(3).toISOString() }, T(3));
  await addItem(db, { listId: l, text: 'kaas', productId: null, origin: 'typed' }, T(4));
  await closeList(db, l, 'done', T(5));
  await removeItem(db, i, T(6));
  expect((await records(db)).length).toBe(before);
});

test('a list that is private from the start sends nothing at all', async () => {
  const db = await phone('me');
  const l = await createList(db, week, T(1));
  await db.delete(shareOutbox);
  await db.update(shoppingLists).set({ private: 1 }).where(eq(shoppingLists.id, l));
  await addItem(db, { listId: l, text: 'melk', productId: null, origin: 'typed' }, T(2));
  expect(await records(db)).toHaveLength(0);
});

test('a tick on phone A and an untick later on phone B end identical, in both arrival orders', async () => {
  const a = await phone('alice');
  const l = await createList(a, week, T(1));
  const i = await addItem(a, { listId: l, text: 'melk', productId: null, origin: 'typed' }, T(2));
  const seed = await records(a);
  const b = await phone('bob');
  let sb = await receive(b, new Map(), seed);
  const bItem = (await listItems(b, 1))[0].id;
  await updateItem(a, i, { checked: 1, checkedAt: T(10).toISOString() }, T(10));
  await updateItem(b, bItem, { checked: 0, checkedAt: null }, T(20)); // B untick, later; B never saw A's tick
  const fromA = (await records(a)).slice(seed.length);
  const fromB = (await records(b)).filter((r) => r.author === 'bob');
  sb = await receive(b, sb, [...fromB, ...fromA]); // the driver state holds own records too
  const sa = await receive(a, applyRecords(new Map(), seed), [...fromA, ...fromB].reverse());
  const checked = async (db: Db) => (await db.select({ c: shoppingItems.checked, at: shoppingItems.checkedAt }).from(shoppingItems))[0];
  expect(await checked(a)).toEqual({ c: 0, at: null });
  expect(await checked(b)).toEqual(await checked(a));
  expect(JSON.stringify([...sb])).toBe(JSON.stringify([...sa]));
});

test('a tick stays ticked when the other phone only edits another field', async () => {
  const a = await phone('alice');
  const l = await createList(a, week, T(1));
  const i = await addItem(a, { listId: l, text: 'melk', productId: null, origin: 'typed' }, T(2));
  const seed = await records(a);
  const b = await phone('bob');
  await receive(b, new Map(), seed);
  await updateItem(a, i, { checked: 1, checkedAt: T(10).toISOString() }, T(10));
  const bItem = (await listItems(b, 1))[0].id;
  await updateItem(b, bItem, { qty: 3 }, T(20));
  const all = [...(await records(a)), ...(await records(b))];
  await receive(a, new Map(), all);
  await receive(b, new Map(), all);
  for (const db of [a, b]) expect((await db.select().from(shoppingItems))[0]).toMatchObject({ checked: 1, qty: 3 });
});

test('a received item links to a local product by canonical name, a word link wins, else free text', async () => {
  const a = await phone('alice');
  const l = await createList(a, week, T(1));
  await addItem(a, { listId: l, text: 'melk', productId: null, origin: 'typed' }, T(2));
  await addItem(a, { listId: l, text: 'iets raars', productId: null, origin: 'typed' }, T(2));
  const b = await phone('bob');
  await seedTaxonomy(b);
  const sub = (await b.select().from(subcategories).limit(1))[0];
  const melk = await upsertProduct(b, 'Halfvolle melk', sub.id, 'l');
  const kaas = await upsertProduct(b, 'Jonge kaas', sub.id, 'kg');
  const recs = await records(a);
  const melkShare = recs.find((r) => r.field === 'text' && r.value === 'melk')!.entity.shareId;
  const named = recs.map((r) => (r.field === 'productName' && r.entity.shareId === melkShare ? { ...r, value: 'Halfvolle melk' } : r));
  await receive(b, new Map(), named);
  const byText = async (t: string) => (await b.select().from(shoppingItems).where(eq(shoppingItems.text, t)))[0];
  expect((await byText('melk')).productId).toBe(melk);
  expect((await byText('iets raars')).productId).toBeNull();
  await setWordLink(b, 'iets raars', kaas, 'manual', null);
  const c = await phone('carol');
  await seedTaxonomy(c);
  await setWordLink(c, 'melk', (await upsertProduct(c, 'Andere melk', (await c.select().from(subcategories).limit(1))[0].id, 'l')), 'manual', null);
  await receive(c, new Map(), named);
  expect((await c.select().from(shoppingItems).where(eq(shoppingItems.text, 'melk')))[0].productId).not.toBeNull();
});

test('an item arriving before its list is refused with a clear error and writes nothing', async () => {
  const b = await phone('bob');
  await expect(adapterFor('listItem')!.apply(b, 'ff', { listShareId: 'nope', text: 'x' }, { author: 'a', now: T(1) })).rejects.toBeInstanceOf(MissingParentError);
  expect(await b.select().from(shoppingItems)).toHaveLength(0);
});

test('removeItem records deleted, and a delete wins over an older edit on the other phone', async () => {
  const a = await phone('alice');
  const l = await createList(a, week, T(1));
  const i = await addItem(a, { listId: l, text: 'melk', productId: null, origin: 'typed' }, T(2));
  const seed = await records(a);
  const b = await phone('bob');
  const sb = await receive(b, new Map(), seed);
  const bItem = (await listItems(b, 1))[0].id;
  await updateItem(b, bItem, { qty: 5 }, T(10)); // older edit
  await removeItem(a, i, T(20));
  const fromA = (await records(a)).slice(seed.length);
  expect(fromA.map((r) => r.field)).toEqual(['_deleted']);
  await receive(b, sb, fromA);
  expect(await listItems(b, 1)).toHaveLength(0);
  expect(await listItems(a, l)).toHaveLength(0);
  const fromB = (await records(b)).filter((r) => r.author === 'bob');
  const merged = applyRecords(new Map(), [...seed, ...fromB, ...fromA]);
  expect([...merged.values()].filter((e) => !isLive(e))).toHaveLength(1);
});

test('applying incoming list records writes no outbox row and keeps the stores local', async () => {
  const a = await phone('alice');
  const l = await createList(a, week, T(1));
  await addItem(a, { listId: l, text: 'melk', productId: null, origin: 'typed' }, T(2));
  const b = await phone('bob');
  await receive(b, new Map(), await records(a));
  expect(await records(b)).toHaveLength(0);
  expect((await b.select().from(shoppingLists))[0]).toMatchObject({ stores: '[]', name: 'This week', rhythm: 'week' });
});

test('a receipt tick-off shares checked and checkedAt only; closing a list shares its status', async () => {
  const db = await phone('me');
  await seedTaxonomy(db);
  const sub = (await db.select().from(subcategories).limit(1))[0];
  const p = await upsertProduct(db, 'Halfvolle melk', sub.id, 'l');
  const l = await createList(db, week, T(1));
  await addItem(db, { listId: l, text: 'melk', productId: p, origin: 'typed' }, T(2));
  const r = await insertReceipt(db, { source: 'lidl', merchant: 'Lidl', store: null, purchasedAt: '2026-10-01T10:00:00Z', totalCents: 119, imagePath: null, rawJson: null, status: 'parsed' },
    [{ name: 'MELK', qty: 1, unitPriceCents: null, lineTotalCents: 119, discountCents: 0 }]);
  await db.update(receiptItems).set({ productId: p }).where(eq(receiptItems.id, r.itemIds[0]));
  expect(await checkListsFromReceipts(db, [r.id], T(3))).toBe(1);
  const ticked = (await records(db)).filter((x) => x.hlc.wall === T(3).getTime());
  expect(ticked.map((x) => [x.entity.type, x.field, x.value]).sort()).toEqual([['listItem', 'checked', 1], ['listItem', 'checkedAt', T(3).toISOString()]]);
  await closeList(db, l, 'done', T(5));
  expect((await records(db)).filter((x) => x.hlc.wall === T(5).getTime()).map((x) => [x.entity.type, x.field, x.value])).toEqual([['list', 'status', 'done']]);
});

test('deleteList puts a tombstone for each item and for the list; with no household nothing is written', async () => {
  const db = await phone('me');
  const l = await createList(db, week, T(1));
  await addItem(db, { listId: l, text: 'melk', productId: null, origin: 'typed' }, T(2));
  await addItem(db, { listId: l, text: 'kaas', productId: null, origin: 'typed' }, T(3));
  await deleteList(db, l, T(4));
  const dead = (await records(db)).filter((r) => r.field === '_deleted');
  expect(dead.map((r) => r.entity.type).sort()).toEqual(['list', 'listItem', 'listItem']);
  expect(await db.select().from(shoppingLists)).toHaveLength(0);
  expect(await db.select().from(shoppingItems)).toHaveLength(0);

  const t = makeTestDb();
  const l2 = await createList(t.db, week, T(1));
  await addItem(t.db, { listId: l2, text: 'melk', productId: null, origin: 'typed' }, T(2));
  await deleteList(t.db, l2, T(3));
  expect(await t.db.select().from(shareOutbox)).toHaveLength(0);
});
