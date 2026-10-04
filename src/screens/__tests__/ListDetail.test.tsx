import { act, fireEvent, render, waitFor } from '@testing-library/react-native';
import { StyleSheet } from 'react-native';
import { eq } from 'drizzle-orm';
import { color } from '@theme';
import { makeTestDb } from '@/data/__tests__/testDb';
import { seedTaxonomy } from '@/data/seed';
import type { Db } from '@/data/db';
import { receiptItems, subcategories } from '@/data/schema';
import { upsertProduct } from '@/data/repos/products';
import { insertReceipt } from '@/data/repos/receipts';
import { addItem, closeList, createList, getList, listItems, openLists, updateItem } from '@/data/repos/shopping';
import { arText } from '@/test-utils/arabic';
import { useSession } from '@/state/session';
import { useOverlay } from '@/state/overlay';
import { withQueryClient } from '@/test-utils/query';
import { withSafeArea } from '@/test-utils/safeArea';
import { ListDetail } from '../ListDetail';

// Shopping list Task 16 (prototype Screen/ListDetail, -Empty, -Shopped, -Closed): add, tick, what is due again, finish, reuse.
const mockPush = jest.fn();
const mockReplace = jest.fn();
jest.mock('expo-router', () => ({ useRouter: () => ({ push: mockPush, replace: mockReplace, back: jest.fn(), canGoBack: () => true }) }));
let mockDb: Db;
jest.mock('@/data/db', () => ({ getDb: () => mockDb }));
jest.mock('@/lib/clock', () => {
  const actual = jest.requireActual('@/lib/clock');
  return { ...actual, useClock: () => (jest.requireActual('@/state/session').useSession.getState().demo ? actual.demoClock() : new Date('2026-09-23T10:00:00Z')) };
});

const NOW = new Date('2026-09-23T10:00:00Z');
beforeEach(() => {
  mockPush.mockClear();
  mockReplace.mockClear();
  useOverlay.setState({ sheet: null, toast: null });
  useSession.setState({ lang: 'en', demo: true, state: null, theme: 'light' });
});
afterAll(() => useSession.setState({ lang: 'en', demo: false, state: null, theme: 'light' }));

const settle = (ms = 40) => act(async () => { await new Promise((done) => setTimeout(done, ms)); });
async function renderList(id = 'weekboodschappen') {
  const r = await render(withQueryClient(withSafeArea(<ListDetail id={id} />)));
  await settle();
  return r;
}
/** The list is virtualised: scroll to the end so the rows below the first screenful are mounted. */
async function toEnd(r: Awaited<ReturnType<typeof renderList>>) {
  const list = r.getByTestId('list-items');
  const frame = { layoutMeasurement: { width: 412, height: 800 }, contentSize: { width: 412, height: 4000 } };
  // the list mounts a batch of rows per pass: two passes reach the last row of a dozen
  for (let pass = 0; pass < 3; pass++) {
    await act(async () => {
      fireEvent(list, 'layout', { nativeEvent: { layout: { x: 0, y: 0, width: 412, height: 800 } } });
      fireEvent(list, 'contentSizeChange', 412, 4000);
      fireEvent.scroll(list, { nativeEvent: { ...frame, contentOffset: { x: 0, y: 3200 } } });
    });
    await settle(60);
  }
}

describe('the demo frames', () => {
  test('open: the title, rhythm and period, the add field, suggested chips, stores, progress, Check prices, the items', async () => {
    const r = await renderList();
    await waitFor(() => expect(r.getAllByText('Pindakaas 350 g').length).toBeGreaterThan(0)); // the chips come from their own query
    expect(r.getByTestId('screen-list-detail')).toBeTruthy();
    for (const s of ['Shopping list', 'Weekboodschappen', 'Week', '14–20 Sep', 'List settings', 'Add an item', 'Suggested from your buying rhythm', 'Stores', '0 of 12', 'items ticked', 'Check prices', 'To buy']) expect(r.getAllByText(s).length).toBeGreaterThan(0);
    for (const s of ['Koffiebonen 1 kg', 'Wc-papier 8 rollen', 'Pindakaas 350 g']) expect(r.getAllByText(s).length).toBeGreaterThan(0); // chips (and, for the first, an item)
    expect(r.getByText('Halfvolle melk 2 L')).toBeTruthy();
    expect(r.getByText('always')).toBeTruthy();
    expect(r.getAllByText('last bought').length).toBeGreaterThan(5);
    expect(r.getAllByText('9 Sep').length).toBeGreaterThan(2);
    expect(r.getAllByText('× 2').length).toBeGreaterThan(0);
  });

  test('ticking an item moves the progress at once', async () => {
    const r = await renderList();
    await act(async () => { fireEvent.press(r.getAllByLabelText('Tick')[0]); });
    await waitFor(() => expect(r.getByText('1 of 12')).toBeTruthy());
    await act(async () => { fireEvent.press(r.getAllByLabelText('Tick')[0]); });
    await waitFor(() => expect(r.getByText('0 of 12')).toBeTruthy());
  });

  test('the add field, List settings, Stores and an item open their sheets', async () => {
    const r = await renderList();
    await act(async () => { fireEvent.press(r.getByLabelText('Add an item')); });
    expect(useOverlay.getState().sheet).toMatchObject({ id: 'add-item' });
    await act(async () => { fireEvent.press(r.getByText('List settings')); });
    expect(useOverlay.getState().sheet).toMatchObject({ id: 'list-settings' });
    await act(async () => { fireEvent.press(r.getByText('Stores')); });
    expect(useOverlay.getState().sheet).toMatchObject({ id: 'list-stores' });
    await act(async () => { fireEvent.press(r.getByText('Bananen 1 kg')); });
    expect(useOverlay.getState().sheet).toMatchObject({ id: 'list-item', props: { itemId: 2 } });
  });

  test('empty: the instruction with its button, and the items due again (Skip hides one)', async () => {
    useSession.setState({ state: 'empty' });
    const r = await renderList();
    expect(r.getByTestId('screen-list-detail-empty')).toBeTruthy();
    expect(r.getByText('Nothing on this list yet.')).toBeTruthy();
    expect(r.getAllByText('Add an item').length).toBe(2); // the field and the button
    expect(r.getByText('Due again')).toBeTruthy();
    for (const s of ['last bought 24 days ago', 'about every 18 days', 'last bought 31 days ago', 'about every 28 days']) expect(r.getByText(s)).toBeTruthy();
    expect(r.getByText('Suggestions come from what you bought at least 3 times in the last year.')).toBeTruthy();
    expect(r.queryByText('0 of 0')).toBeNull();
    await act(async () => { fireEvent.press(r.getAllByText('Skip')[0]); });
    await waitFor(() => expect(r.getAllByText('Skip').length).toBe(2));
  });

  test('shopped: Paid against Planned, the receipts, the items by store, No price, Finish list', async () => {
    useSession.setState({ state: 'shopped' });
    const r = await renderList();
    await toEnd(r);
    expect(r.getByTestId('screen-list-detail-shopped')).toBeTruthy();
    for (const s of ['Paid', '€34.83', 'Planned', '€34.93', 'Difference', 'From 2 receipts: Lidl 15 Sep, Albert Heijn 15 Sep.', 'Lidl', '€28.37', 'Albert Heijn', '€6.46', 'No price', 'not on a receipt', 'paid more', 'paid less', 'Finish list', 'Unticked items move to next week. Always-items return.']) expect(r.getAllByText(s).length).toBeGreaterThan(0);
    expect(r.getByText(/^[-−]€0\.10$/)).toBeTruthy();
    expect(r.queryByText('Add an item')).toBeNull();
    expect(r.queryByText('Check prices')).toBeNull();
    expect(r.getAllByText('planned').length).toBe(11);
  });

  test('closed: Finished, paid and planned, Use again, the items read-only', async () => {
    useSession.setState({ state: 'closed' });
    const r = await renderList();
    await toEnd(r);
    expect(r.getByTestId('screen-list-detail-closed')).toBeTruthy();
    for (const s of ['Finished', '7–13 Sep', 'Paid', '€34.83', 'Planned', '€34.93', 'Use again', 'Copies every item into a new open list with the same rhythm.', 'Items', 'not bought']) expect(r.getAllByText(s).length).toBeGreaterThan(0);
    expect(r.queryByText('List settings')).toBeNull();
    await act(async () => { fireEvent.press(r.getByText('Bananen 1 kg')); });
    expect(useOverlay.getState().sheet).toBeNull(); // a finished list's items are read-only
  });

  test('Dutch and Arabic: the frame words, RTL amounts isolated', async () => {
    useSession.setState({ lang: 'nl', state: 'shopped' });
    let r = await renderList();
    await toEnd(r);
    for (const s of ['Boodschappenlijst', 'Betaald', '€ 34,83', 'Verschil', 'Van 2 bonnen: Lidl 15 sep, Albert Heijn 15 sep.', 'Geen prijs', 'Lijst afronden', 'meer betaald']) expect(r.getAllByText(s).length).toBeGreaterThan(0);
    await r.unmount();
    useSession.setState({ lang: 'ar' });
    r = await renderList();
    expect(r.getAllByText(arText('٣٤٫٨٣ يورو')).length).toBeGreaterThan(0);
    await r.unmount();
    useSession.setState({ lang: 'ar', state: null });
    r = await renderList();
    expect(r.getByText('٠ من ١٢')).toBeTruthy();
  });

  test('dark theme: the screen takes the dark tokens', async () => {
    useSession.setState({ theme: 'dark' });
    const r = await renderList();
    expect(StyleSheet.flatten(r.getByTestId('screen-list-detail').props.style).backgroundColor).toBe(color.dark.paper);
  });
});

describe('real data', () => {
  async function fixture() {
    const { db } = makeTestDb();
    await seedTaxonomy(db);
    mockDb = db;
    useSession.setState({ demo: false, state: null });
    const [sub] = await db.select({ id: subcategories.id }).from(subcategories).limit(1);
    const melk = await upsertProduct(db, 'Halfvolle melk', sub.id, 'l');
    const kaas = await upsertProduct(db, 'Jonge kaas', sub.id, 'kg');
    for (const d of ['2026-08-01', '2026-08-10', '2026-08-19', '2026-08-28', '2026-09-06', '2026-09-15']) {
      const r = await insertReceipt(db, { source: 'ah', store: null, totalCents: 400, imagePath: null, rawJson: '{}', status: 'parsed', merchant: 'Albert Heijn', purchasedAt: `${d}T10:00:00Z` }, [
        { name: 'melk', qty: 1, unitPriceCents: 119, lineTotalCents: 119, discountCents: 0 },
        { name: 'kaas', qty: 1, unitPriceCents: 281, lineTotalCents: 281, discountCents: 0 },
      ]);
      await db.update(receiptItems).set({ productId: melk }).where(eq(receiptItems.id, r.itemIds[0]));
      await db.update(receiptItems).set({ productId: kaas }).where(eq(receiptItems.id, r.itemIds[1]));
    }
    const list = await createList(db, { name: 'Weekboodschappen', rhythm: 'week', startsOn: '2026-09-21', endsOn: '2026-09-27', stores: ['albert heijn', 'lidl'] }, NOW);
    return { db, list, melk, kaas };
  }

  test('tick persists; Done (Finish list) closes the list, makes the next one and opens it', async () => {
    const { db, list } = await fixture();
    const a = await addItem(db, { listId: list, text: 'melk', productId: null, origin: 'typed' }, NOW);
    await addItem(db, { listId: list, text: 'brood', productId: null, origin: 'typed' }, NOW);
    const r = await renderList(String(list));
    expect(r.queryByText('Finish list')).toBeNull(); // nothing ticked yet
    await act(async () => { fireEvent.press(r.getAllByLabelText('Tick')[0]); });
    await waitFor(() => expect(r.getByText('1 of 2')).toBeTruthy());
    expect((await listItems(db, list)).find((i) => i.id === a)).toMatchObject({ checked: 1 });
    await act(async () => { fireEvent.press(r.getByText('Finish list')); });
    await settle();
    expect((await getList(db, list))!.status).toBe('done');
    const [next] = await openLists(db);
    expect((await listItems(db, next.id)).map((i) => i.text)).toEqual(['brood']);
    expect(mockPush).toHaveBeenCalledWith(`/lists/${next.id}`);
  });

  test('accepting a suggestion adds it (suggested); skipping hides it for good', async () => {
    const { db, list, melk } = await fixture();
    const r = await renderList(String(list));
    await waitFor(() => expect(r.getAllByText('Halfvolle melk').length).toBeGreaterThan(0));
    await act(async () => { fireEvent.press(r.getAllByText('Halfvolle melk')[0]); });
    await waitFor(() => expect(r.getAllByText('Halfvolle melk').length).toBeGreaterThan(0));
    expect((await listItems(db, list))[0]).toMatchObject({ productId: melk, origin: 'suggested' });
    expect(r.getAllByText('Jonge kaas').length).toBeGreaterThan(0);
    await r.unmount();
    // skip through the empty-list rows: a fresh list with nothing on it
    const empty = await createList(db, { name: 'B', rhythm: 'week', startsOn: '2026-09-21', endsOn: '2026-09-27', stores: [] }, NOW);
    const e = await renderList(String(empty));
    await waitFor(() => expect(e.getAllByText('Skip').length).toBe(2));
    await act(async () => { fireEvent.press(e.getAllByText('Skip')[0]); });
    await waitFor(() => expect(e.getAllByText('Skip').length).toBe(1));
    await e.unmount();
    const again = await renderList(String(empty)); // a fresh read
    await waitFor(() => expect(again.getAllByText('Skip').length).toBe(1));
  });

  test('a finished list: paid and planned from the items, Use again copies them into a new list and opens it', async () => {
    const { db, list } = await fixture();
    const a = await addItem(db, { listId: list, text: 'melk', productId: null, origin: 'typed' }, NOW);
    const b = await addItem(db, { listId: list, text: 'brood', productId: null, origin: 'typed' }, NOW);
    await updateItem(db, a, { checked: 1, plannedCents: 2000, paidCents: 2310 }, NOW);
    await updateItem(db, b, { checked: 1, plannedCents: 2560, paidCents: 2000 }, NOW);
    await closeList(db, list, 'done', NOW);
    const r = await renderList(String(list));
    expect(r.getByTestId('screen-list-detail-closed')).toBeTruthy();
    expect(r.getByText('€43.10')).toBeTruthy(); // paid
    expect(r.getByText('€45.60')).toBeTruthy(); // planned
    await act(async () => { fireEvent.press(r.getByText('Use again')); });
    await settle();
    const [next] = await openLists(db);
    expect((await listItems(db, next.id)).map((i) => [i.text, i.checked])).toEqual([['melk', 0], ['brood', 0]]);
    expect(mockPush).toHaveBeenCalledWith(`/lists/${next.id}`);
  });

  test('an item sheet opens for a tap on the row; a list that is gone goes back to the overview', async () => {
    const { db, list } = await fixture();
    const a = await addItem(db, { listId: list, text: 'melk', productId: null, origin: 'typed' }, NOW);
    const r = await renderList(String(list));
    await act(async () => { fireEvent.press(r.getByText('melk')); });
    expect(useOverlay.getState().sheet).toMatchObject({ id: 'list-item', props: { listId: list, itemId: a } });
    await r.unmount();
    await renderList('999');
    expect(mockReplace).toHaveBeenCalledWith('/lists');
  });
});
