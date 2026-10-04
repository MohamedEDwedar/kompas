import { makeTestDb } from '@/data/__tests__/testDb';
import { seedTaxonomy } from '@/data/seed';
import { subcategories } from '@/data/schema';
import { upsertProduct } from '@/data/repos/products';
import { addItem, createList, getList, listItems, setPlanned, updateList } from '@/data/repos/shopping';
import { addFree, addSuggested, addTyped, setListStores, updateItemFields } from '../listEdits';

// C11: a chosen plan is only true for the basket it was made for. Every write that changes the basket forgets it.
const NOW = new Date('2026-10-01T08:00:00Z');
const week = { name: 'This week', rhythm: 'week' as const, startsOn: '2026-09-28', endsOn: '2026-10-04', stores: ['ah', 'lidl'] };

async function planned() {
  const { db } = makeTestDb();
  await seedTaxonomy(db);
  const [sub] = await db.select({ id: subcategories.id }).from(subcategories).limit(1);
  const kaas = await upsertProduct(db, 'Jonge kaas', sub.id, 'kg');
  const list = await createList(db, week, NOW);
  const melk = await addItem(db, { listId: list, text: 'melk', productId: null, origin: 'typed', qty: 2 }, NOW);
  await setPlanned(db, list, [melk], [{ itemId: melk, store: 'ah', cents: 238, source: 'ah' }], NOW);
  await updateList(db, list, { chosenPlan: 'two_stores' }, NOW);
  return { db, list, melk, kaas };
}
const hasPlan = async (db: Awaited<ReturnType<typeof planned>>['db'], list: number) =>
  (await getList(db, list))!.chosenPlan != null || (await listItems(db, list)).some((i) => i.plannedCents != null);

test('a changed quantity or unit forgets the plan; a changed "always" does not', async () => {
  const { db, list, melk } = await planned();
  await updateItemFields(db, list, melk, { qty: 2, unit: null, always: true }, NOW);
  expect(await hasPlan(db, list)).toBe(true);
  await updateItemFields(db, list, melk, { qty: 3, unit: null, always: true }, NOW);
  expect(await hasPlan(db, list)).toBe(false);
});

test('other stores forget the plan', async () => {
  const { db, list } = await planned();
  await setListStores(db, list, ['ah', 'jumbo'], NOW);
  expect(await hasPlan(db, list)).toBe(false);
  expect((await getList(db, list))!.storeKeys).toEqual(['ah', 'jumbo']);
});

test('an item added after the plan forgets it (typed, free words, suggested)', async () => {
  for (const add of [
    (db: Awaited<ReturnType<typeof planned>>['db'], list: number) => addTyped(db, list, 'zeepdispenser', {}, NOW),
    (db: Awaited<ReturnType<typeof planned>>['db'], list: number) => addFree(db, list, ' eigen woorden ', {}, NOW),
    (db: Awaited<ReturnType<typeof planned>>['db'], list: number, kaas: number) => addSuggested(db, list, { productId: kaas, canonicalName: 'Kaas' }, NOW),
  ]) {
    const { db, list, kaas } = await planned();
    await add(db, list, kaas);
    expect(await hasPlan(db, list)).toBe(false);
  }
});

test('nothing typed is refused', async () => {
  const { db, list } = await planned();
  await expect(addFree(db, list, '   ', {}, NOW)).rejects.toThrow('nothing typed');
});
