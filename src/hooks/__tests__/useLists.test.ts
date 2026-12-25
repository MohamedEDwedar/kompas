import { makeTestDb } from '@/data/__tests__/testDb';
import { addItem, closeList, createList, updateItem } from '@/data/repos/shopping';
import { createListFor, HISTORY_PAGE, loadHistoryPage, loadOpenLists } from '../useLists';

const NOW = new Date('2026-09-20T10:00:00Z');
const base = { stores: [] as string[] };

test('the open lists come in rhythm order (day, week, month, once) with their progress and planned sums', async () => {
  const { db } = makeTestDb();
  const month = await createList(db, { ...base, name: 'M', rhythm: 'month', startsOn: '2026-09-01', endsOn: '2026-09-30' }, NOW);
  const week = await createList(db, { ...base, name: 'W', rhythm: 'week', startsOn: '2026-09-14', endsOn: '2026-09-20' }, NOW);
  const day = await createList(db, { ...base, name: 'D', rhythm: 'day', startsOn: '2026-09-20', endsOn: '2026-09-20' }, NOW);
  await createList(db, { ...base, name: 'O', rhythm: 'once', startsOn: '2026-09-20', endsOn: '2026-09-20' }, NOW);
  const a = await addItem(db, { listId: week, text: 'melk', productId: null, origin: 'typed' }, NOW);
  await addItem(db, { listId: week, text: 'brood', productId: null, origin: 'typed' }, NOW);
  await updateItem(db, a, { checked: 1, plannedCents: 238 }, NOW);
  const open = await loadOpenLists(db, NOW);
  expect(open.map((l) => l.name)).toEqual(['D', 'W', 'M', 'O']);
  expect(open.find((l) => l.id === week)).toMatchObject({ done: 1, total: 2, plannedCents: 238, paidCents: null });
  expect(open.find((l) => l.id === day)).toMatchObject({ done: 0, total: 0, plannedCents: null });
  expect(open.find((l) => l.id === month)?.total).toBe(0);
});

test('the history pages by the closed-at cursor, HISTORY_PAGE at a time, newest first', async () => {
  const { db } = makeTestDb();
  const total = HISTORY_PAGE + 5;
  for (let i = 0; i < total; i++) {
    const id = await createList(db, { ...base, name: `L${i}`, rhythm: 'week', startsOn: '2026-01-01', endsOn: '2026-01-07' }, NOW);
    await closeList(db, id, 'done', new Date(NOW.getTime() + i * 1000));
  }
  const first = await loadHistoryPage(db, null);
  expect(first.rows.length).toBe(HISTORY_PAGE);
  expect(first.rows[0].name).toBe(`L${total - 1}`);
  const second = await loadHistoryPage(db, first.next);
  expect([second.rows.length, second.next]).toEqual([5, null]);
  expect(second.rows[4].name).toBe('L0');
});

test('createListFor: a week list for the day\'s period in the top stores of the last three months', async () => {
  const { db } = makeTestDb();
  const id = await createListFor(db, 'week', NOW, 'en');
  const [l] = await loadOpenLists(db, NOW);
  expect([l.id, l.rhythm, l.startsOn, l.endsOn, l.name]).toEqual([id, 'week', '2026-09-14', '2026-09-20', 'Weekly 14–20 Sep']);
  await createListFor(db, 'day', NOW, 'nl');
  expect((await loadOpenLists(db, NOW)).map((x) => x.name)).toEqual(['Dagelijks 20 sep', 'Weekly 14–20 Sep']);
});
