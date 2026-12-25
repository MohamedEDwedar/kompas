import { act, fireEvent, render, waitFor, within } from '@testing-library/react-native';
import { StyleSheet } from 'react-native';
import { eq } from 'drizzle-orm';
import { color } from '@theme';
import { makeTestDb } from '@/data/__tests__/testDb';
import { seedTaxonomy } from '@/data/seed';
import type { Db } from '@/data/db';
import { priceQuotes, receiptItems, subcategories } from '@/data/schema';
import { upsertProduct } from '@/data/repos/products';
import { insertReceipt } from '@/data/repos/receipts';
import { addItem, closeList, createList, getList, listItems, openLists, readListChecks, saveVerdicts, setListCheck, setPlannedDays, updateItem, updateList } from '@/data/repos/shopping';
import { PriceSourceUnavailable, PriceTooOld, type PriceSource } from '@/integrations/prices/types';
import { fakeQuote, fakeSource } from '@/integrations/prices/testing';
import { forgetChecks } from '@/hooks/usePriceCheck';
import { itemNorm } from '@/normalise/item';
import { EQUIVALENCE_VERSION } from '@/services/shopping/shoppingQuestions';
import { arText } from '@/test-utils/arabic';
import { useSession } from '@/state/session';
import { useOverlay } from '@/state/overlay';
import { settleQueries, testQueryClient, withQueryClient } from '@/test-utils/query';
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
  const now = () => (jest.requireActual('@/state/session').useSession.getState().demo ? actual.demoClock() : new Date('2026-09-23T10:00:00Z'));
  return { ...actual, useClock: now, getClock: () => now };
});
jest.mock('@/integrations/llm/secrets', () => ({ getApiKey: jest.fn(async () => null) }));

jest.mock('expo-network', () => ({ getNetworkStateAsync: jest.fn(async () => ({ isConnected: true, isInternetReachable: true })) }));
const NOW = new Date('2026-09-23T10:00:00Z');
beforeEach(() => {
  mockPush.mockClear();
  mockReplace.mockClear();
  useOverlay.setState({ sheet: null, toast: null });
  useSession.setState({ lang: 'en', demo: true, state: null, theme: 'light' });
});
afterAll(() => useSession.setState({ lang: 'en', demo: false, state: null, theme: 'light' }));

const CARD = 'The whole list per shop', CHIP = 'Cheapest found', FOUND = 'From the prices Kompas found.';
const UNSURE = 'The difference is too small or too uncertain to name the cheapest shop.', CHANGED = 'The list or the day changed after this check. Check again to compare the shops.', KEY = 'Without an AI key, Kompas counts few prices.', LEFT = 'No cheapest shop is named, because not all prices were checked.';

const settle = (ms = 40) => act(async () => { await new Promise((done) => setTimeout(done, ms)); });
async function renderList(id = 'weekboodschappen') {
  const client = testQueryClient();
  const r = await render(withQueryClient(withSafeArea(<ListDetail id={id} />), client));
  await settleQueries(client);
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
    for (const s of ['Shopping', 'Weekly 14–20 Sep', 'Week', '14–20 Sep', 'List settings', 'Add an item', 'Suggested from what you often buy', 'Shops', '0 of 12', 'items ticked', 'Check prices', 'To buy']) expect(r.getAllByText(s).length).toBeGreaterThan(0);
    for (const s of ['Koffiebonen 1 kg', 'Wc-papier 8 rollen', 'Pindakaas 350 g']) expect(r.getAllByText(s).length).toBeGreaterThan(0); // chips (and, for the first, an item)
    expect(r.getByText('Halfvolle melk 2 L')).toBeTruthy();
    expect(r.getByText('always')).toBeTruthy();
    expect(r.getAllByText('last bought').length).toBeGreaterThan(5);
    expect(r.getAllByText('9 Sep').length).toBeGreaterThan(2);
    expect(r.getAllByText('× 2').length).toBeGreaterThan(0);
  });

  test('ticking an item moves the progress at once', async () => {
    const r = await renderList();
    await act(async () => { fireEvent.press(r.getAllByLabelText(/^Tick /)[0]); });
    await waitFor(() => expect(r.getByText('1 of 12')).toBeTruthy());
    await act(async () => { fireEvent.press(r.getAllByLabelText(/^Tick /)[0]); });
    await waitFor(() => expect(r.getByText('0 of 12')).toBeTruthy());
  });

  test('the add field, List settings, Stores and an item open their sheets', async () => {
    const r = await renderList();
    await act(async () => { fireEvent.press(r.getByLabelText('Add an item')); });
    expect(useOverlay.getState().sheet).toMatchObject({ id: 'add-item' });
    await act(async () => { fireEvent.press(r.getByText('List settings')); });
    expect(useOverlay.getState().sheet).toMatchObject({ id: 'list-settings' });
    await act(async () => { fireEvent.press(r.getByText('Shops')); });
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
    for (const s of ['Finished', '7–13 Sep', 'Paid', '€34.83', 'Planned', '€34.93', 'Use again', 'Copies every item into a new open list that repeats the same way.', 'Items', 'not bought']) expect(r.getAllByText(s).length).toBeGreaterThan(0);
    expect(r.queryByText('List settings')).toBeNull();
    await act(async () => { fireEvent.press(r.getByText('Bananen 1 kg')); });
    expect(useOverlay.getState().sheet).toBeNull(); // a finished list's items are read-only
  });

  test('Dutch and Arabic: the frame words, RTL amounts isolated', async () => {
    useSession.setState({ lang: 'nl', state: 'shopped' });
    let r = await renderList();
    await toEnd(r);
    for (const s of ['Winkelen', 'Betaald', '€ 34,83', 'Verschil', 'Van 2 bonnen: Lidl 15 sep, Albert Heijn 15 sep.', 'Geen prijs', 'Lijst afronden', 'meer betaald']) expect(r.getAllByText(s).length).toBeGreaterThan(0);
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

describe('Check prices: the demo frames', () => {
  test('checking: progress per source, the privacy line, rows with a price and rows still spinning', async () => {
    useSession.setState({ state: 'checking' });
    const r = await renderList();
    await toEnd(r);
    expect(r.getByTestId('screen-list-detail-checking')).toBeTruthy();
    for (const s of ['Checking prices', '7 of 12', 'Albert Heijn', 'Price file (Checkjebon)', 'Only product words leave your phone. Every source gets one item at a time.', 'Shops', 'To buy', '€1.69', '€4.87']) expect(r.getAllByText(s).length).toBeGreaterThan(0);
    expect(r.getAllByText('checking…').length).toBe(5);
    expect(r.queryByText('Add an item')).toBeNull();
    expect(r.queryByText('Check prices')).toBeNull();
  });

  const SPLIT = 'Cheaper at two shops: Lidl + Albert Heijn', OPEN = 'Products marked "alternative?" can change that: open one and say whether it is right.';
  const AWAY = 'No cheapest shop is named, because Jumbo did not answer.';
  test('prices: the suggested plan, the whole list per shop, per item the cheapest store with sources, offer and agreement; no price; the footnote', async () => {
    useSession.setState({ state: 'prices' });
    const r = await renderList();
    await toEnd(r);
    expect(r.getByTestId('screen-list-detail-prices')).toBeTruthy();
    for (const s of ['Suggested plan', '€34.93', 'Lidl + Albert Heijn', CARD, 'Jumbo', '€40.70', '1 estimated', '€41.95', '€34.46', '1 item without a price', SPLIT, FOUND, 'Check again',
      '25 % off', 'confirmed', '2 for €3', '2nd half price: buy 2', 'no price', 'Prices from today 11:42. Offers that end before your shopping day are ignored.']) expect(r.getAllByText(s).length).toBeGreaterThan(0);
    expect(r.getAllByText(CHIP)).toHaveLength(1);
    for (const s of [/not available right now/, 'alternative?', UNSURE, /saves/, /[Bb]est/]) expect(r.queryByText(s)).toBeNull();
    expect(r.getAllByLabelText('Your receipts')).toHaveLength(7); // what Lidl asked on 3 Sep
    expect(r.getAllByText('3 Sep')).toHaveLength(7);
    await act(async () => { fireEvent.press(r.getByLabelText('Add an item')); }); // the owner can still add below the prices
    expect(useOverlay.getState().sheet).toMatchObject({ id: 'add-item' });
    await act(async () => { fireEvent.press(r.getByText('Suggested plan')); });
    expect(useOverlay.getState().sheet).toMatchObject({ id: 'plan' });
    await act(async () => { fireEvent.press(r.getByText('Bananen 1 kg')); });
    expect(useOverlay.getState().sheet).toMatchObject({ id: 'item-prices', props: { itemId: 2 } });
  });

  test.each([
    ['prices-unsure', [CARD, UNSURE, OPEN, FOUND, 'alternative?', '1 estimated', '1 item without a price'], [CHIP, SPLIT, AWAY, CHANGED, KEY, LEFT], 'the difference is not sure'],
    ['prices-noanswer', [CARD, AWAY, FOUND, 'Jumbo prices are not available right now.', 'Its prices come from the price file of 12 Sep. The other sources still count.', 'Try again', '€39.18'], [CHIP, SPLIT, UNSURE, OPEN, CHANGED, '1 estimated'], 'a shop did not answer'],
    ['prices-changed', [CARD, CHANGED, FOUND, '€40.70', 'Roomboter 250 g', 'Aldi'], [CHIP, SPLIT, UNSURE, AWAY], 'the list changed'],
    ['prices-nokey', [KEY, 'Only products with exactly the same name count now, and what is on your receipts.', 'Add a key', 'Suggested plan', '€14.98', 'alternative?'], [CARD, CHIP, SPLIT, FOUND, UNSURE], 'no AI key'],
  ])('%s: what it says, and what it does not', async (state, says, not, _why) => {
    useSession.setState({ state });
    const r = await renderList();
    expect(r.getByTestId(`screen-list-detail-${state}`)).toBeTruthy();
    await toEnd(r);
    for (const s of says) expect(r.getAllByText(s).length).toBeGreaterThan(0);
    for (const s of not) expect(r.queryByText(s)).toBeNull();
  });

  test('"Add a key" opens the assistant\'s settings', async () => {
    useSession.setState({ state: 'prices-nokey' });
    const r = await renderList();
    await act(async () => { fireEvent.press(r.getByText('Add a key')); });
    expect(mockPush).toHaveBeenCalledWith('/settings/assistant');
  });

  test('offline: the dated old prices, the banner, Check again disabled', async () => {
    useSession.setState({ state: 'offline' });
    const r = await renderList();
    await toEnd(r);
    expect(r.getByTestId('screen-list-detail-offline')).toBeTruthy();
    for (const s of ['No connection. These prices are from yesterday 18:20.', 'You can still tick items off. Check again when you are online.', 'Suggested plan', '€34.93']) expect(r.getAllByText(s).length).toBeGreaterThan(0);
    expect([r.getAllByText('yesterday').length, r.getAllByText('3 Sep').length]).toEqual([4, 7]);
    for (const s of ['alternative?', CARD, CHIP, FOUND]) expect(r.queryByText(s)).toBeNull(); // nothing can be compared now
    expect(r.getAllByText('Check again').length).toBe(2); // the banner's action and the disabled button
    expect(r.getByLabelText('Add an item')).toBeTruthy();
  });

  test('plan: the summary, the list by store with subtotals, no price last; Change plan, Back to prices', async () => {
    useSession.setState({ state: 'plan' });
    const r = await renderList();
    await toEnd(r);
    expect(r.getByTestId('screen-list-detail-plan')).toBeTruthy();
    for (const s of ['Two shops', 'Change plan', '€34.93', 'cheaper than your usual shop', '2 shops · 11 of 12 items priced', 'Lidl', '€28.47', 'Albert Heijn', '€6.46', 'No price', 'Back to prices']) expect(r.getAllByText(s).length).toBeGreaterThan(0);
    expect(r.getByLabelText('Add an item')).toBeTruthy();
    await act(async () => { fireEvent.press(r.getByText('Tahin 250 g')); });
    expect(useOverlay.getState().sheet).toMatchObject({ id: 'list-item' }); // the no-price group opens the item itself
    await act(async () => { fireEvent.press(r.getByText('Bananen 1 kg')); });
    expect(useOverlay.getState().sheet).toMatchObject({ id: 'item-prices' });
    await act(async () => { fireEvent.press(r.getByText('Change plan')); });
    expect(useOverlay.getState().sheet).toMatchObject({ id: 'plan' });
    await act(async () => { fireEvent.press(r.getByText('Back to prices')); });
    expect(useSession.getState().state).toBe('prices');
  });

  test('a plan with prices of an earlier day: it says which day, asks for a check, and is no longer called cheaper', async () => {
    useSession.setState({ state: 'plan-old' });
    const r = await renderList();
    expect(r.getByTestId('screen-list-detail-plan-old')).toBeTruthy();
    for (const s of ['These prices are from 6 Sep.', 'Check again before you go to the shop.', 'Check again', 'Two shops', '€34.93']) expect(r.getAllByText(s).length).toBeGreaterThan(0);
    expect(r.queryByText('cheaper than your usual shop')).toBeNull();
    await act(async () => { fireEvent.press(r.getByText('Check again')); });
    expect(useSession.getState().state).toBe('checking');
  });

  test('Dutch and Arabic: the frame words, amounts isolated', async () => {
    useSession.setState({ lang: 'nl', state: 'prices-unsure' });
    let r = await renderList();
    await toEnd(r);
    for (const s of ['Voorgesteld plan', 'De hele lijst per winkel', 'Het verschil is te klein of te onzeker om de goedkoopste winkel te noemen.', 'Opnieuw controleren', '25 % korting', 'bevestigd', 'alternatief?', 'geen prijs']) expect(r.getAllByText(s).length).toBeGreaterThan(0);
    await r.unmount();
    useSession.setState({ lang: 'ar', state: 'plan', theme: 'dark' });
    r = await renderList();
    expect(r.getAllByText(arText('٣٤٫٩٣ يورو')).length).toBeGreaterThan(0);
    for (const s of ['متجران', 'أرخص من متجرك المعتاد']) expect(r.getAllByText(s).length).toBeGreaterThan(0);
  });
});

describe('Check prices: real data, fake sources', () => {
  const sources = () => [
    fakeSource({ id: 'ah-app', stores: ['ah'], kind: 'app', search: async (q) => (q.text === 'Tahin' ? [] : [fakeQuote('ah', q.text, { priceCents: q.text === 'Melk' ? 150 : 200, sourceId: 'ah-app' })]) }),
    fakeSource({ id: 'lidl-file', stores: ['lidl'], kind: 'file', search: async (q) => (q.text === 'Melk' ? [fakeQuote('lidl', 'Melk', { priceCents: 120, kind: 'file', sourceId: 'lidl-file' })] : []) }),
    fakeSource({ id: 'jumbo-app', stores: ['jumbo'], search: async () => { throw new PriceSourceUnavailable('down'); } }),
  ];
  async function fixture(texts: string[], stores = ['ah', 'lidl', 'jumbo']) {
    const { db } = makeTestDb();
    mockDb = db;
    forgetChecks();
    useSession.setState({ demo: false, state: null });
    const list = await createList(db, { name: 'Week', rhythm: 'week', startsOn: '2026-09-21', endsOn: '2026-09-27', stores }, NOW);
    const ids: number[] = [];
    for (const text of texts) ids.push(await addItem(db, { listId: list, text, productId: null, origin: 'typed' }, NOW));
    return { db, list, ids };
  }
  const renderReal = async (list: number, using = sources()) => {
    const client = testQueryClient();
    const r = await render(withQueryClient(withSafeArea(<ListDetail id={String(list)} priceSources={using} />), client));
    await settleQueries(client);
    return r;
  };

  test('tapping Check prices shows the progress, then the plan teaser, the failed source and the cheapest store per item', async () => {
    const { list } = await fixture(['Melk', 'Brood', 'Tahin']);
    const r = await renderReal(list);
    await act(async () => { fireEvent.press(r.getByText('Check prices')); });
    await waitFor(() => expect(r.getByText('Suggested plan')).toBeTruthy(), { timeout: 4000 });
    expect(r.getByTestId('screen-list-detail-prices')).toBeTruthy();
    expect(r.getByText('Jumbo prices are not available right now.')).toBeTruthy();
    expect(r.getAllByText('€1.20').length).toBeGreaterThan(0); // melk at Lidl (1,20 against AH 1,50)
    expect(r.getAllByText('€2.00').length).toBeGreaterThan(0);
    expect(r.getAllByText('no price').length).toBe(1); // Tahin
    expect(within(r.getByTestId('plan-teaser')).getByText('€3.50')).toBeTruthy(); // Albert Heijn for both: 30 cents are not worth a second stop
  });

  test('a price from the owner\'s receipts has the receipt icon and its day, in the prices, when no shop can be reached, and in a chosen plan', async () => {
    const receipts = fakeSource({ id: 'receipts', kind: 'receipt', stores: ['lidl'], search: async () => [fakeQuote('lidl', 'HUISMERK MELK', { kind: 'receipt', sourceId: 'receipts', priceCents: 120, fetchedAt: '2026-09-22' })] });
    const app = (up: boolean) => fakeSource({ id: 'lidl-app', stores: ['lidl'], search: async () => { if (!up) throw new PriceSourceUnavailable('network'); return []; } });
    for (const [up, frame] of [[true, 'prices'], [false, 'offline']] as const) {
      const { db, list, ids } = await fixture(['Melk'], ['lidl']);
      const r = await renderReal(list, [app(up), receipts]);
      await act(async () => { fireEvent.press(r.getByText('Check prices')); });
      await waitFor(() => expect(r.getByTestId(`screen-list-detail-${frame}`)).toBeTruthy(), { timeout: 4000 });
      expect(r.getAllByText('€1.20').length).toBeGreaterThan(0);
      expect(r.getAllByLabelText('Your receipts')).toHaveLength(1);
      expect(r.getByText('22 Sep')).toBeTruthy(); // the day itself, not "yesterday": it is the day of a purchase
      await r.unmount();
      await updateList(db, list, { chosenPlan: 'one_store' }, NOW);
      await updateItem(db, ids[0], { plannedStore: 'lidl', plannedCents: 120, plannedSource: 'receipts' }, NOW);
      await setPlannedDays(db, list, { [ids[0]]: '2026-09-22' });
      const plan = await renderReal(list, []);
      await waitFor(() => expect(plan.getByTestId('screen-list-detail-plan')).toBeTruthy());
      expect(plan.getAllByLabelText('Your receipts')).toHaveLength(1);
      expect(plan.getByText('22 Sep')).toBeTruthy();
      await plan.unmount();
    }
  });

  // What the list says after a check: every situation, one row each (the table is in the report of C11 steps 1 to 3). `says` is all of it.
  describe('the message after a check', () => {
    const NOTHING = 'Prices checked. No current price was found for this list.';
    const TOAST = 'No connection. Try again.';
    const OLD = 'No connection. These prices are from 3 Sep.';
    const away = (shop: string) => `${shop} prices are not available right now.`;
    const EVERY = [NOTHING, OLD, ...['Albert Heijn', 'Lidl', 'Jumbo', 'Plus', 'Spar'].map(away)];
    const fails = (store: string, reason: string) => fakeSource({ id: `${store}-app`, stores: [store], search: async () => { throw new PriceSourceUnavailable(reason); } });
    const answers = (store: string, cents?: number) => fakeSource({ id: `${store}-app`, stores: [store], search: async (q) => (cents ? [fakeQuote(store, q.text, { priceCents: cents, sourceId: `${store}-app` })] : []) });
    const file = (stores: string[], e: Error) => fakeSource({ id: 'checkjebon', kind: 'file', stores, search: async () => { throw e; } });
    const NO_FILE = new PriceSourceUnavailable('no price file yet and not on Wi-Fi');
    /** What was paid at a shop on 3 Sep; without a size it counts for "Melk" and not for "Cola 1,5 L". */
    const paid = (store: string) => fakeSource({ id: 'receipts', kind: 'receipt', stores: [store], search: async () => [fakeQuote(store, 'HUISMERK', { kind: 'receipt', sourceId: 'receipts', priceCents: 95, fetchedAt: '2026-09-03' })] });
    const paidNothing = (...stores: string[]) => fakeSource({ id: 'receipts', kind: 'receipt', stores, search: async () => [] });

    interface Row { stores: string[]; sources: PriceSource[]; item?: string; phase?: 'prices' | 'offline'; says: string[] }
    test.each<[string, Row]>([
      // prices to show
      ['prices, and every shop answered', { stores: ['ah', 'lidl'], sources: [answers('ah', 150), answers('lidl')], phase: 'prices', says: [] }],
      ['prices, and the app of one shop failed', { stores: ['ah', 'jumbo'], sources: [answers('ah', 150), fails('jumbo', 'HTTP 403')], phase: 'prices', says: [away('Jumbo')] }],
      ['prices, and only the price file failed for a shop whose app gave a price', { stores: ['jumbo'], sources: [answers('jumbo', 150), file(['jumbo'], NO_FILE)], phase: 'prices', says: [] }],
      ['prices, and the price file failed for a shop that is left without one', { stores: ['ah', 'spar'], sources: [answers('ah', 150), file(['spar'], NO_FILE)], phase: 'prices', says: [away('Spar')] }],
      ['prices from a receipt, and the only app failed for another reason than the connection', { stores: ['jumbo', 'plus'], sources: [fails('jumbo', 'open the Jumbo sign-in once'), paid('plus')], phase: 'prices', says: [away('Jumbo')] }],
      ['prices from a receipt, and no app could be reached', { stores: ['ah', 'plus'], sources: [fails('ah', 'network'), paid('plus')], phase: 'offline', says: [OLD] }],
      // no price to show
      ['no price, and no app could be reached', { stores: ['ah', 'plus'], sources: [fails('ah', 'network'), paidNothing('ah', 'plus')], says: [TOAST] }],
      ['no price, and the page of a shop had no connection', { stores: ['jumbo'], sources: [fails('jumbo', 'HTTP 0')], says: [TOAST] }],
      ['no price, one app could not be reached and the other refused', { stores: ['ah', 'jumbo'], sources: [fails('ah', 'network'), fails('jumbo', 'HTTP 403')], says: [TOAST] }],
      ['no app could be reached, and all there is is a receipt that is not counted', { stores: ['ah', 'plus'], item: 'Cola 1,5 L', sources: [fails('ah', 'network'), paid('plus')], says: [TOAST] }],
      ['no price, and the only app failed for another reason than the connection', { stores: ['jumbo', 'plus'], sources: [fails('jumbo', 'open the Jumbo sign-in once'), paidNothing('plus')], says: [away('Jumbo')] }],
      ['no price, one app failed and the other has nothing', { stores: ['ah', 'lidl'], sources: [fails('ah', 'HTTP 403'), answers('lidl')], says: [away('Albert Heijn')] }],
      ['no price, and there is no price file yet (mobile data)', { stores: ['spar'], sources: [file(['spar'], NO_FILE), paidNothing('spar')], says: [away('Spar')] }],
      ['no price: every one is too old', { stores: ['jumbo', 'spar'], sources: [file(['jumbo', 'spar'], new PriceTooOld(15))], says: [NOTHING] }],
      ['no price: every shop was asked and has nothing', { stores: ['ah', 'plus'], sources: [answers('ah'), paidNothing('ah', 'plus')], says: [NOTHING] }],
      ['no price: no shop of the list can be asked', { stores: ['name:oost-west'], sources: [], says: [NOTHING] }],
    ])('%s', async (_name, row) => {
      const { list } = await fixture([row.item ?? 'Melk'], row.stores);
      const r = await renderReal(list, row.sources);
      const said = () => { const toast = useOverlay.getState().toast?.text; return [...(toast ? [toast] : []), ...EVERY.filter((x) => r.queryByText(x))]; };
      expect(said()).toEqual([]); // nothing was checked yet
      await act(async () => { fireEvent.press(r.getByText('Check prices')); });
      const screen = row.phase ? `screen-list-detail-${row.phase}` : 'screen-list-detail';
      await waitFor(() => { expect(said()).toEqual(row.says); expect(r.getByTestId(screen)).toBeTruthy(); }, { timeout: 4000 });
      await settle();
      expect(said()).toEqual(row.says); // and nothing more after it
    });

    test('a product or a shop that was added after the check was not asked about: no message until the next one', async () => {
      const { db, list } = await fixture(['Melk'], ['plus']);
      const reopen = async () => { const r = await renderReal(list, [paidNothing('plus', 'aldi')]); const says = !!r.queryByText(NOTHING); await r.unmount(); return says; };
      const r = await renderReal(list, [paidNothing('plus', 'aldi')]);
      await act(async () => { fireEvent.press(r.getByText('Check prices')); });
      await waitFor(() => expect(r.getByText(NOTHING)).toBeTruthy(), { timeout: 4000 });
      await r.unmount();
      expect(await reopen()).toBe(true); // the same list
      await updateList(db, list, { stores: ['plus', 'aldi'] }, NOW);
      expect(await reopen()).toBe(false);
      await updateList(db, list, { stores: ['plus'] }, NOW);
      expect(await reopen()).toBe(true);
      await addItem(db, { listId: list, text: 'Brood', productId: null, origin: 'typed' }, NOW);
      expect(await reopen()).toBe(false);
    });
  });

  test('a price of the file shows its day when that is before yesterday', async () => {
    const { list } = await fixture(['Melk', 'Brood'], ['jumbo']);
    const file = fakeSource({ id: 'checkjebon', kind: 'file', stores: ['jumbo'], search: async (q) => [fakeQuote('jumbo', q.text, { kind: 'file', sourceId: 'checkjebon', fetchedAt: q.text === 'Melk' ? '2026-09-12T06:08:06.000Z' : '2026-09-22T06:08:06.000Z' })] });
    const r = await renderReal(list, [file]);
    await act(async () => { fireEvent.press(r.getByText('Check prices')); });
    await waitFor(() => expect(r.getByTestId('screen-list-detail-prices')).toBeTruthy(), { timeout: 4000 });
    expect(r.getAllByLabelText('Price file')).toHaveLength(2);
    expect(r.getAllByText('12 Sep')).toHaveLength(1);
    expect(r.queryByText('22 Sep')).toBeNull(); // the file is made once a day: yesterday's is today's
  });

  test('the step "Price file" shows only when a shop of the list is in the file', async () => {
    let answer!: () => void;
    const held = new Promise<void>((done) => { answer = done; });
    const app = (store: string) => fakeSource({ id: `${store}-app`, stores: [store], search: async (q) => { await held; return [fakeQuote(store, q.text)]; } });
    const file = fakeSource({ id: 'checkjebon', kind: 'file', stores: ['jumbo'], search: async () => { await held; return []; } });
    const { list } = await fixture(['Melk'], ['ah', 'lidl']);
    const r = await renderReal(list, [app('ah'), app('lidl'), file]);
    await act(async () => { fireEvent.press(r.getByText('Check prices')); });
    await waitFor(() => expect(r.getByText('Checking prices')).toBeTruthy());
    expect(r.queryByText('Price file (Checkjebon)')).toBeNull();
    await act(async () => { answer(); });
    await waitFor(() => expect(r.getByTestId('screen-list-detail-prices')).toBeTruthy(), { timeout: 4000 });
  });

  test('a check that could not ask everything says how many are left', async () => {
    const { list } = await fixture(Array.from({ length: 31 }, (_, i) => `Item ${i}`));
    const r = await renderReal(list);
    await act(async () => { fireEvent.press(r.getByText('Check prices')); });
    await waitFor(() => expect(r.getByText(/^Not all prices checked \(\d+ left\)$/)).toBeTruthy(), { timeout: 5000 });
  });

  test('a plan chosen regroups the items by store with a subtotal each, no-price items last', async () => {
    const { db, list, ids } = await fixture(['Melk', 'Brood', 'Tahin']);
    await updateList(db, list, { chosenPlan: 'two_stores' }, NOW);
    await updateItem(db, ids[0], { plannedStore: 'lidl', plannedCents: 120, plannedSource: 'lidl-file' }, NOW);
    await updateItem(db, ids[1], { plannedStore: 'ah', plannedCents: 200, plannedSource: 'ah-app' }, NOW);
    await setPlannedDays(db, list, { [ids[0]]: '2026-09-23', [ids[1]]: '2026-09-23' });
    const r = await renderReal(list);
    await waitFor(() => expect(r.getByTestId('screen-list-detail-plan')).toBeTruthy());
    for (const s of ['Two shops', '2 shops · 2 of 3 items priced', 'Lidl', '€1.20', 'Albert Heijn', '€2.00', 'No price', 'Tahin', 'Back to prices']) expect(r.getAllByText(s).length).toBeGreaterThan(0);
    expect(r.queryByText(/These prices are from/)).toBeNull();
  });

  // Clarity C11 step 8, on real data. Every product is one piece that was judged before to be the one on the list.
  describe('the whole list per shop', () => {
    const GOODS = ['Melk', 'Brood', 'Kaas'];
    /** A shop's app: a price per product; null: it has nothing for it. */
    const PIECE = { sizeNorm: 1, unit: 'pc' as const };
    const app = (store: string, cents: Record<string, number | null>, wait?: Promise<void>) => fakeSource({ id: `${store}-app`, stores: [store], search: async (q) => {
      await wait;
      const c = cents[q.text];
      if (c == null) return [];
      await saveVerdicts(mockDb, [{ wantedNorm: itemNorm(q.text), store, titleNorm: itemNorm(q.text), ...PIECE, verdict: 'use', yes: 0.95, promptVersion: EQUIVALENCE_VERSION, judgedAt: NOW.toISOString() }]);
      return [fakeQuote(store, q.text, { ...PIECE, priceCents: c, sourceId: `${store}-app`, fetchedAt: NOW.toISOString() })];
    } });
    const CHEAP = { Melk: 100, Brood: 500, Kaas: 300 }, DEAR = { Melk: 500, Brood: 160, Kaas: 310 }; // 9,00 and 9,70; both shops 5,60
    const check = async (r: Awaited<ReturnType<typeof renderReal>>) => { await act(async () => { fireEvent.press(r.getByText(/^Check (prices|again)$/)); }); await waitFor(() => expect(r.queryByText('Checking prices')).toBeNull(), { timeout: 4000 }); await settle(); };
    const says = (r: Awaited<ReturnType<typeof renderReal>>) => [CARD, CHIP, 'Cheaper at two shops: Albert Heijn + Lidl', UNSURE, CHANGED].filter((s) => r.queryByText(s));

    test('after a check it stands there; a guess is marked; not with one shop, nor when most of the list has no price', async () => {
      const { list } = await fixture([...GOODS, 'Thee', 'Eieren'], ['ah', 'lidl']);
      const r = await renderReal(list, [app('ah', { ...CHEAP, Thee: 200, Eieren: 400 }), app('lidl', { ...DEAR, Thee: 400 })]); // 15,00, and 13,70 with the eggs at 2,40 or more
      expect(says(r)).toEqual([]);
      await check(r);
      expect(says(r)).toEqual([CARD, CHIP, 'Cheaper at two shops: Albert Heijn + Lidl']);
      expect(r.getByText('1 estimated')).toBeTruthy(); // Lidl's eggs
      await r.unmount();
      const alone = await fixture(GOODS, ['ah']);
      const one = await renderReal(alone.list, [app('ah', CHEAP)]);
      await check(one);
      expect([one.queryByText('Suggested plan') != null, says(one)]).toEqual([true, []]);
      await one.unmount();
      const few = await fixture([...GOODS, 'Tahin', 'Miso'], ['ah', 'lidl']);
      const some = await renderReal(few.list, [app('ah', CHEAP), app('lidl', DEAR)]);
      await check(some);
      expect([some.queryByText('Suggested plan') != null, says(some)]).toEqual([true, []]);
    });

    test('a shop of the list without any price has its row too, says so, and is no rival (S-65)', async () => {
      const { list } = await fixture(GOODS, ['ah', 'lidl', 'dirk']);
      const r = await renderReal(list, [app('ah', CHEAP), app('lidl', DEAR), app('dirk', {})]);
      await check(r);
      expect(says(r)).toContain(CHIP);
      expect(['ah', 'lidl', 'dirk'].map((s) => r.queryAllByTestId(`price-total-${s}`).length)).toEqual([1, 1, 1]);
      expect(r.getAllByText('no price')).toHaveLength(1);
      expect(r.getByText('Dirk')).toBeTruthy();
    });

    test('a check that left questions out says so as the reason, also after a restart, and not that an answer could help (S-64)', async () => {
      const { db, list } = await fixture(GOODS, ['ah', 'lidl']);
      const r = await renderReal(list, [app('ah', CHEAP), app('lidl', DEAR)]);
      await check(r);
      await r.unmount();
      const kept = (await readListChecks(db, [list])).get(list)!;
      await setListCheck(db, list, { ...kept, complete: false, best: null });
      const later = await renderReal(list, []);
      expect([says(later), later.queryByText(LEFT) != null, later.queryByText(/can change that/)]).toEqual([[CARD], true, null]);
    });

    test('nothing is named while a check runs, nor beside a list that is no longer the one that was checked', async () => {
      let answer!: () => void;
      const held = new Promise<void>((done) => { answer = done; });
      const { db, list, ids } = await fixture(GOODS, ['ah', 'lidl']);
      const r = await renderReal(list, [app('ah', CHEAP), app('lidl', DEAR)]);
      await check(r);
      expect(says(r)).toContain(CHIP);
      await updateItem(db, ids[0], { qty: 2 }, NOW);
      await r.unmount();
      const changed = await renderReal(list, [app('ah', CHEAP), app('lidl', DEAR)]);
      expect(says(changed)).toEqual([CARD, CHANGED]);
      await changed.unmount();
      await db.delete(priceQuotes); // so that the next check has to ask
      const again = await renderReal(list, [app('ah', CHEAP, held), app('lidl', DEAR, held)]);
      await act(async () => { fireEvent.press(again.getByText('Check prices')); });
      await waitFor(() => expect(again.getByText('Checking prices')).toBeTruthy());
      expect([says(again), (await readListChecks(db, [list])).size]).toEqual([[], 0]);
      await act(async () => { answer(); });
      await waitFor(() => expect(says(again)).toContain(CHIP), { timeout: 4000 });
    });

    test('prices that begin to drop out, six hours old, are no longer added up', async () => {
      const { db, list } = await fixture(GOODS, ['ah', 'lidl']);
      const r = await renderReal(list, [app('ah', CHEAP), app('lidl', DEAR)]);
      await check(r);
      await r.unmount();
      const kept = (await readListChecks(db, [list])).get(list)!;
      await setListCheck(db, list, { ...kept, until: NOW.toISOString(), fresh: NOW.toISOString() });
      const later = await renderReal(list, []);
      expect([later.queryByText('Suggested plan') != null, says(later)]).toEqual([true, []]);
    });
  });

  test('no AI key: what was found under another name is not counted, the page says why, and each such product can be opened', async () => {
    const { list, ids } = await fixture(['Melk', 'Tahin'], ['ah', 'lidl']);
    const other = (store: string) => fakeSource({ id: `${store}-app`, stores: [store], search: async (q) => [fakeQuote(store, store === 'lidl' && q.text === 'Melk' ? 'Melk' : `${store} ${q.text}`, { sourceId: `${store}-app` })] });
    const r = await renderReal(list, [other('ah'), other('lidl')]);
    await act(async () => { fireEvent.press(r.getByText('Check prices')); });
    await waitFor(() => expect(r.getByText(KEY)).toBeTruthy(), { timeout: 4000 });
    expect(r.getAllByText('alternative?')).toHaveLength(2);
    expect(r.getAllByText('no price')).toHaveLength(1); // the tahini
    await act(async () => { fireEvent.press(r.getByText('Tahin')); });
    expect(useOverlay.getState().sheet).toMatchObject({ id: 'item-prices', props: { itemId: ids[1] } });
  });

  test('a list of which nothing counts without a key still shows what was found', async () => {
    const { list } = await fixture(['Melk'], ['ah']);
    const r = await renderReal(list, [fakeSource({ id: 'ah-app', stores: ['ah'], search: async () => [fakeQuote('ah', 'AH Halfvolle melk', { sourceId: 'ah-app' })] })]);
    await act(async () => { fireEvent.press(r.getByText('Check prices')); });
    await waitFor(() => expect(r.getByText(KEY)).toBeTruthy(), { timeout: 4000 });
    expect(r.getByTestId('screen-list-detail-prices')).toBeTruthy();
    for (const s of ['no price', 'alternative?', 'Check again']) expect(r.getAllByText(s).length).toBeGreaterThan(0);
    for (const s of ['Suggested plan', 'Prices checked. No current price was found for this list.']) expect(r.queryByText(s)).toBeNull();
  });

  describe('a chosen plan keeps its prices', () => {
    const planned = async (rows: [source: string, day: string | null][]) => {
      const f = await fixture(rows.map((_, n) => `Item ${n}`), ['ah', 'lidl']);
      await updateList(f.db, f.list, { chosenPlan: 'one_store' }, NOW);
      for (const [n, [source]] of rows.entries()) await updateItem(f.db, f.ids[n], { plannedStore: 'lidl', plannedCents: 100 + n, plannedSource: source }, NOW);
      await setPlannedDays(f.db, f.list, Object.fromEntries(rows.flatMap(([, day], n) => (day ? [[f.ids[n], day]] : []))));
      return f;
    };
    test('each row says where its own price came from, a guess as such, although the shops are no longer known to ask that', async () => {
      const { list } = await planned([['receipts', '2026-09-03'], ['estimate', '2026-09-23'], ['checkjebon', '2026-09-12'], ['lidl', '2026-09-23']]);
      const r = await renderReal(list, []);
      expect(r.getByTestId('screen-list-detail-plan')).toBeTruthy();
      for (const s of ['Estimated', '3 Sep', '12 Sep']) expect(r.getAllByText(s)).toHaveLength(1);
      for (const s of ['Your receipts', 'Price file', 'Shop app']) expect(r.getAllByLabelText(s)).toHaveLength(1);
      expect(r.queryByText(/These prices are from/)).toBeNull(); // a receipt is always of an earlier day
    });
    test('prices a shop asked yesterday are old: the page says so; not once part of it was paid', async () => {
      const { db, list, ids } = await planned([['receipts', '2026-09-03'], ['lidl', '2026-09-22']]);
      const r = await renderReal(list, []);
      expect(r.getByText('These prices are from 22 Sep.')).toBeTruthy();
      expect(r.queryByText('Change plan')).toBeNull(); // the shops' prices are no longer kept: there are no plans to choose from
      await r.unmount();
      await updateItem(db, ids[0], { checked: 1, paidCents: 100 }, NOW);
      expect((await renderReal(list, [])).queryByText(/These prices are from/)).toBeNull();
    });
    test('a plan from the price file alone is not called old on the day it was checked: the file has nothing newer (review, Minor 1)', async () => {
      const { db, list } = await planned([['checkjebon', '2026-09-12']]);
      const says = async () => { const r = await renderReal(list, []); const n = r.queryAllByText('These prices are from 12 Sep.').length; await r.unmount(); return n; };
      expect(await says()).toBe(1); // nobody knows when it was checked
      const at = (h: number) => new Date(NOW.getTime() + h * 3_600_000).toISOString();
      await setListCheck(db, list, { complete: true, failed: {}, sig: 'x', until: at(6), fresh: at(6), best: null });
      expect(await says()).toBe(0);
      await setListCheck(db, list, { complete: true, failed: {}, sig: 'x', until: at(-18), fresh: at(-18), best: null }); // checked yesterday
      expect(await says()).toBe(1);
    });
    test('a plan from before Kompas kept the day of its prices is dropped, and the owner is told to check (S-17)', async () => {
      const { db, list } = await planned([['lidl', '2026-09-23'], ['lidl', null]]);
      const r = await renderReal(list, []);
      await waitFor(() => expect(r.getByTestId('screen-list-detail')).toBeTruthy());
      expect(useOverlay.getState().toast?.text).toBe('Check again before you go to the shop.');
      expect([(await getList(db, list))!.chosenPlan, (await listItems(db, list)).some((i) => i.plannedStore)]).toEqual([null, false]);
    });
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
      const r = await insertReceipt(db, { source: 'ah', store: null, totalCents: 400, imagePath: null, rawJson: '{}', merchant: 'Albert Heijn', purchasedAt: `${d}T10:00:00Z` }, [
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
    await act(async () => { fireEvent.press(r.getAllByLabelText(/^Tick /)[0]); });
    await waitFor(() => expect(r.getByText('1 of 2')).toBeTruthy());
    expect((await listItems(db, list)).find((i) => i.id === a)).toMatchObject({ checked: 1 });
    await act(async () => { fireEvent.press(r.getByText('Finish list')); });
    await waitFor(() => expect(mockPush).toHaveBeenCalled()); // the screen leaves once the list is done and the next one exists
    expect((await getList(db, list))!.status).toBe('done');
    const [next] = await openLists(db);
    expect((await listItems(db, next.id)).map((i) => i.text)).toEqual(['brood']);
    expect(mockPush).toHaveBeenCalledWith(`/shopping/lists/${next.id}`);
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
    await waitFor(() => expect(mockPush).toHaveBeenCalled());
    const [next] = await openLists(db);
    expect((await listItems(db, next.id)).map((i) => [i.text, i.checked])).toEqual([['melk', 0], ['brood', 0]]);
    expect(mockPush).toHaveBeenCalledWith(`/shopping/lists/${next.id}`);
  });

  test('an item sheet opens for a tap on the row; a list that is gone goes back to the overview', async () => {
    const { db, list } = await fixture();
    const a = await addItem(db, { listId: list, text: 'melk', productId: null, origin: 'typed' }, NOW);
    const r = await renderList(String(list));
    await act(async () => { fireEvent.press(r.getByText('melk')); });
    expect(useOverlay.getState().sheet).toMatchObject({ id: 'list-item', props: { listId: list, itemId: a } });
    await r.unmount();
    await renderList('999');
    expect(mockReplace).toHaveBeenCalledWith('/shopping');
  });
});
