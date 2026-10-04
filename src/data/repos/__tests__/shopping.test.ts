import { makeTestDb } from '@/data/__tests__/testDb';
import { seedTaxonomy } from '@/data/seed';
import { eq } from 'drizzle-orm';
import { receiptItems, subcategories } from '@/data/schema';
import { upsertProduct } from '../products';
import { insertReceipt, replaceReceiptItems, deleteReceipt } from '../receipts';
import { listProgress, addItem, cachedQuotes, closedLists, closeList, createList, getList, listItems, openLists, removeItem, saveQuotes, setWordLink, updateItem, updateList, wordLink, purchaseRhythmInputs, skippedSuggestions, skipSuggestion } from '../shopping';
import { pruneHistory } from '@/services/history';

const NOW = new Date('2026-10-01T08:00:00Z');
const week = { name: 'This week', rhythm: 'week' as const, startsOn: '2026-09-28', endsOn: '2026-10-04', stores: ['ah', 'lidl'] };

test('create, add, update and remove round-trip', async () => {
  const { db } = makeTestDb();
  const id = await createList(db, week, NOW);
  const a = await addItem(db, { listId: id, text: 'melk', productId: null, origin: 'typed' }, NOW);
  await addItem(db, { listId: id, text: 'brood', productId: null, origin: 'typed', always: true }, NOW);
  await updateItem(db, a, { checked: 1, checkedAt: NOW.toISOString() }, NOW);
  expect((await listItems(db, id)).map((i) => [i.text, i.checked, i.always])).toEqual([['melk', 1, 0], ['brood', 0, 1]]);
  await removeItem(db, a);
  expect((await listItems(db, id)).map((i) => i.text)).toEqual(['brood']);
});

test('a list reads its stores back as storeKeys, and a new list is open and not private', async () => {
  const { db } = makeTestDb();
  const id = await createList(db, week, NOW);
  const l = (await getList(db, id))!;
  expect([l.storeKeys, l.status, l.private, l.shareId, l.chosenPlan, l.shoppingDay]).toEqual([['ah', 'lidl'], 'open', 0, null, null, null]);
  expect(await getList(db, 999)).toBeNull();
});

test('openLists leaves closed ones out; closedLists pages by keyset, newest first', async () => {
  const { db } = makeTestDb();
  const ids: number[] = [];
  for (let d = 0; d < 5; d++) ids.push(await createList(db, { ...week, name: `L${d}` }, NOW));
  for (const [i, id] of ids.slice(0, 4).entries()) await closeList(db, id, 'done', new Date(`2026-10-0${i + 1}T10:00:00Z`));
  expect((await openLists(db)).map((l) => l.id)).toEqual([ids[4]]);
  const p1 = await closedLists(db, { limit: 3 });
  expect(p1.rows.map((l) => l.name)).toEqual(['L3', 'L2', 'L1']);
  const p2 = await closedLists(db, { before: p1.next, limit: 3 });
  expect(p2.rows.map((l) => l.name)).toEqual(['L0']);
  expect(p2.next).toBeNull();
});

test('a manual word link is not overwritten by an ai one; a manual one replaces an ai one', async () => {
  const { db } = makeTestDb();
  await seedTaxonomy(db);
  const [sub] = await db.select({ id: subcategories.id }).from(subcategories).limit(1);
  const melk = await upsertProduct(db, 'Halfvolle melk', sub.id, 'l');
  const kaas = await upsertProduct(db, 'Jonge kaas', sub.id, 'kg');
  await setWordLink(db, 'melk', melk, 'manual', null);
  await setWordLink(db, 'melk', kaas, 'ai', 0.9);
  expect(await wordLink(db, 'melk')).toEqual({ productId: melk, source: 'manual', confidence: null });
  await setWordLink(db, 'kaas', melk, 'ai', 0.85);
  await setWordLink(db, 'kaas', kaas, 'manual', null);
  expect(await wordLink(db, 'kaas')).toEqual({ productId: kaas, source: 'manual', confidence: null });
});

test('cachedQuotes returns only rows newer than since', async () => {
  const { db } = makeTestDb();
  const q = (fetchedAt: string) => ({ queryNorm: 'melk', storeKey: 'ah', sourceId: 'ah', kind: 'app' as const, title: 'Halfvolle melk 1 l', sizeNorm: 1, unit: 'l' as const, priceCents: 119, unitPriceCents: 119, offerJson: null, url: null, fetchedAt });
  await saveQuotes(db, [q('2026-10-01T02:00:00Z'), q('2026-10-01T07:00:00Z')]);
  expect((await cachedQuotes(db, 'melk', 'ah', 'ah', '2026-10-01T06:00:00Z')).map((r) => r.fetchedAt)).toEqual(['2026-10-01T07:00:00Z']);
});

test('saveQuotes chunks a long batch', async () => {
  const { db } = makeTestDb();
  const rows = Array.from({ length: 60 }, (_, i) => ({ queryNorm: 'melk', storeKey: 'ah', sourceId: 'ah', kind: 'app' as const, title: `m${i}`, sizeNorm: null, unit: null, priceCents: 100 + i, unitPriceCents: null, offerJson: null, url: null, fetchedAt: '2026-10-01T07:00:00Z' }));
  await saveQuotes(db, rows);
  expect((await cachedQuotes(db, 'melk', 'ah', 'ah', '2026-10-01T00:00:00Z')).length).toBe(60);
});

test('updatedAt is set by addItem, updateItem and updateList', async () => {
  const { db } = makeTestDb();
  const t1 = new Date('2026-10-01T08:00:00Z');
  const t2 = new Date('2026-10-02T09:00:00Z');
  const t3 = new Date('2026-10-03T09:00:00Z');
  const id = await createList(db, week, t1);
  const i = await addItem(db, { listId: id, text: 'melk', productId: null, origin: 'typed' }, t1);
  expect((await listItems(db, id))[0].updatedAt).toBe(t1.toISOString());
  await updateItem(db, i, { qty: 2 }, t2);
  expect((await listItems(db, id))[0].updatedAt).toBe(t2.toISOString());
  await updateList(db, id, { name: 'Next', stores: ['jumbo'] }, t3);
  const l = (await getList(db, id))!;
  expect([l.updatedAt, l.name, l.storeKeys]).toEqual([t3.toISOString(), 'Next', ['jumbo']]);
});

// Three places delete receipt items; a list item pointing at one keeps its tick and amount paid and loses only the link.
describe.each([['on'], ['off']])('deleting a receipt line a list item points at (foreign keys %s)', (fk) => {
  // Off is the phone (native never turns them on): the trigger in migration 0025 alone has to clear the link.
  async function setup() {
    const { db, raw } = makeTestDb();
    raw.pragma(`foreign_keys = ${fk}`);
    const base = { source: 'photo' as const, store: null, totalCents: 300, imagePath: null, rawJson: '{}', status: 'parsed' as const, merchant: 'Lidl' };
    const line = { name: 'melk', qty: 1, unitPriceCents: 119, lineTotalCents: 119, discountCents: 0 };
    const r = await insertReceipt(db, { ...base, purchasedAt: '2020-01-01' }, [line]);
    const listId = await createList(db, week, NOW);
    const itemId = await addItem(db, { listId, text: 'melk', productId: null, origin: 'typed' }, NOW);
    await updateItem(db, itemId, { checked: 1, checkedAt: NOW.toISOString(), paidCents: 119, receiptItemId: r.itemIds[0] }, NOW);
    const check = async () => {
      const [i] = await listItems(db, listId);
      expect([i.checked, i.paidCents, i.receiptItemId]).toEqual([1, 119, null]);
    };
    return { db, r, line, check };
  }

  test('replaceReceiptItems', async () => {
    const { db, r, line, check } = await setup();
    await replaceReceiptItems(db, r.id, { totalCents: 119, rawJson: '{}', rawSource: null, status: 'parsed' }, [line]);
    await check();
  });

  test('deleteReceipt', async () => {
    const { db, r, check } = await setup();
    await deleteReceipt(db, r.id);
    await check();
  });

  test('the history trim', async () => {
    const { db, check } = await setup();
    await pruneHistory(db, '2021-01-01');
    await check();
  });
});

test('skipSuggestion is per list and idempotent', async () => {
  const { db } = makeTestDb();
  await skipSuggestion(db, 1, 5);
  await skipSuggestion(db, 1, 5);
  await skipSuggestion(db, 1, 6);
  expect([...(await skippedSuggestions(db, 1))]).toEqual([5, 6]);
  expect((await skippedSuggestions(db, 2)).size).toBe(0);
});

test('purchaseRhythmInputs: one statement, distinct days ascending, products with >= 3 days, since the cut-off', async () => {
  const { db, raw } = makeTestDb();
  await seedTaxonomy(db);
  const [sub] = await db.select({ id: subcategories.id }).from(subcategories).limit(1);
  const melk = await upsertProduct(db, 'Halfvolle melk', sub.id, 'l');
  const kaas = await upsertProduct(db, 'Jonge kaas', sub.id, 'kg');
  const base = { source: 'photo' as const, store: null, totalCents: 300, imagePath: null, rawJson: '{}', status: 'parsed' as const, merchant: 'Lidl' };
  const line = { name: 'x', qty: 1, unitPriceCents: 100, lineTotalCents: 100, discountCents: 0 };
  for (const [d, n] of [['2026-09-10T08:00:00Z', 2], ['2026-09-01T08:00:00Z', 1], ['2026-09-20T08:00:00Z', 1], ['2025-01-01T08:00:00Z', 1], ['2026-09-20T17:00:00Z', 1]] as const) {
    const r = await insertReceipt(db, { ...base, purchasedAt: d }, Array.from({ length: n }, () => line));
    for (const id of r.itemIds) await db.update(receiptItems).set({ productId: d.startsWith('2025') ? kaas : melk }).where(eq(receiptItems.id, id));
  }
  const stmts: string[] = [];
  const p = raw.prepare.bind(raw);
  (raw as unknown as { prepare: (q: string) => unknown }).prepare = (q: string) => { stmts.push(q); return p(q); };
  expect(await purchaseRhythmInputs(db, '2026-01-01')).toEqual([{ productId: melk, dates: ['2026-09-01', '2026-09-10', '2026-09-20'] }]);
  expect(stmts).toHaveLength(1);
});

test('listProgress: one grouped statement with counts, ticks and the planned and paid sums', async () => {
  const { db } = makeTestDb();
  const a = await createList(db, week, NOW);
  const b = await createList(db, { ...week, name: 'Other' }, NOW);
  const empty = await createList(db, { ...week, name: 'Empty' }, NOW);
  const m = await addItem(db, { listId: a, text: 'melk', productId: null, origin: 'typed' }, NOW);
  await addItem(db, { listId: a, text: 'brood', productId: null, origin: 'typed' }, NOW);
  await addItem(db, { listId: b, text: 'kaas', productId: null, origin: 'typed' }, NOW);
  await updateItem(db, m, { checked: 1, plannedCents: 238, paidCents: 250 }, NOW);
  const rows = await listProgress(db, [a, b, empty]);
  expect(rows.sort((x, y) => x.listId - y.listId)).toEqual([
    { listId: a, total: 2, done: 1, plannedCents: 238, paidCents: 250 },
    { listId: b, total: 1, done: 0, plannedCents: null, paidCents: null },
  ]);
  expect(await listProgress(db, [])).toEqual([]);
});
