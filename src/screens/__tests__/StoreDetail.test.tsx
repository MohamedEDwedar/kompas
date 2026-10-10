import { act, fireEvent, render, waitFor, within } from '@testing-library/react-native';
import type { Db } from '@/data/db';
import { decidePair, pairDecision, resolveStore } from '@/data/repos/stores';
import { useSession } from '@/state/session';
import { useOverlay } from '@/state/overlay';
import { settleQueries, testQueryClient, withQueryClient } from '@/test-utils/query';
import { withSafeArea } from '@/test-utils/safeArea';
import { CYCLE, NOW, TODAY, storeDb } from '@/test-utils/storeFixture';
import { storeDetail } from '@/services/stores/queries';
import { MonthFooter, StoreDetail, monthSections } from '../StoreDetail';

// Winkels Task 8 (stores spec §3.2): one store — its figures, the insight and suggestion, what is open, every purchase
// by month, what is bought most, its names and the actions.
const mockPush = jest.fn();
jest.mock('expo-router', () => ({ useRouter: () => ({ push: mockPush, back: jest.fn(), canGoBack: () => true }) }));
let mockDb: Db;
jest.mock('@/data/db', () => ({ getDb: () => mockDb }));
jest.mock('@/lib/clock', () => {
  const actual = jest.requireActual('@/lib/clock');
  return { ...actual, useClock: () => (jest.requireActual('@/state/session').useSession.getState().demo ? actual.demoClock() : new Date('2026-09-20T10:00:00Z')) };
});

const realOpenSheet = useOverlay.getState().openSheet;
afterEach(() => useOverlay.setState({ openSheet: realOpenSheet }));
beforeEach(() => {
  mockPush.mockClear();
  useSession.setState({ lang: 'en', demo: true, state: null, theme: 'light' });
  useOverlay.setState({ sheet: null, dialog: null, toast: null });
});
afterAll(() => useSession.setState({ lang: 'en', demo: false, state: null }));

async function renderStore(key: string) {
  const client = testQueryClient();
  const r = await render(withQueryClient(withSafeArea(<StoreDetail storeKey={key} />), client));
  await settleQueries(client);
  return r;
}
type R = Awaited<ReturnType<typeof renderStore>>;
const text = (children: unknown): string => ([] as unknown[]).concat(children).map((c) => (typeof c === 'string' || typeof c === 'number' ? String(c) : '')).join('');
// The testIDs in the order they are drawn.
function order(r: R): string[] {
  const out: string[] = [];
  const walk = (n: unknown) => {
    if (!n || typeof n !== 'object') return;
    if (Array.isArray(n)) return n.forEach(walk);
    const node = n as { props?: { testID?: string }; children?: unknown[] };
    if (node.props?.testID?.startsWith('store-section-')) out.push(node.props.testID.slice('store-section-'.length));
    walk(node.children);
  };
  walk(r.toJSON());
  return out;
}

test('the demo store: every section in order, with the prototype\'s figures', async () => {
  const r = await renderStore('albert heijn');
  expect(r.getByTestId('screen-store-detail')).toBeTruthy();
  expect(order(r)).toEqual(['figure', 'insight', 'suggestion', 'purchases', 'items', 'names', 'manage']);
  expect(text(r.getByTestId('store-title').props.children)).toBe('Albert Heijn');
  expect(text(r.getByTestId('store-cycle-amount').props.children)).toBe('€168.20');
  expect(r.getByText('12 months €1,809 · avg €37.69 per purchase')).toBeTruthy();
  expect(r.getByText('You spent €17 more at Albert Heijn this period than on average, mostly on snacks.')).toBeTruthy();
  expect(r.getByText('Is \'⁨AH XL Veghel⁩\' the same shop as ⁨Albert Heijn⁩?')).toBeTruthy();
  expect(r.getAllByTestId('cycle-bar')).toHaveLength(12);
  expect(r.getByText('September')).toBeTruthy();
  expect(r.getByText('August')).toBeTruthy();
  expect(r.getByText('not charged yet')).toBeTruthy();
  expect(r.getByText('+€2.49')).toBeTruthy();
  expect(r.getByText('14 items')).toBeTruthy();
  expect(r.getByText('Semi-skimmed milk 2L')).toBeTruthy();
  expect(r.queryByTestId('store-section-open')).toBeNull(); // no pay-later at Albert Heijn
  expect(r.getByText('Split names')).toBeTruthy();
});

test('a shop reads back to Shops and its rows are Transactions', async () => {
  const r = await renderStore('albert heijn');
  expect(within(r.getByTestId('header-back')).getByText('Shops')).toBeTruthy();
  expect(within(r.getByTestId('store-section-purchases')).getByText('Transactions')).toBeTruthy();
});

test('Names: three spellings, then "All names (5)" opens the rest; how each joined', async () => {
  const r = await renderStore('albert heijn');
  expect(r.getAllByTestId('store-name-row')).toHaveLength(3);
  expect(r.getByText('since 3 Mar · 124× · last 12 Sep')).toBeTruthy();
  expect(r.getByText('bank link')).toBeTruthy();
  expect(r.getByText('AI 92 %')).toBeTruthy();
  await act(async () => { fireEvent.press(r.getByText('All names (5)')); });
  expect(r.getAllByTestId('store-name-row')).toHaveLength(5);
  expect(r.getByText('by you')).toBeTruthy();
  expect(r.getByText('Hide')).toBeTruthy();
});

test('a purchase opens its transaction, receipt (an order e-mail is one) or pay-later screen', async () => {
  let r = await renderStore('albert heijn');
  await act(async () => { fireEvent.press(r.getByText('+€2.49')); });
  expect(mockPush).toHaveBeenLastCalledWith('/money/transactions/904');
  await act(async () => { fireEvent.press(r.getByText('not charged yet')); });
  expect(mockPush).toHaveBeenLastCalledWith('/money/receipts/2');
  await r.unmount();
  r = await renderStore('bol.com');
  expect(order(r)).toEqual(['figure', 'open', 'purchases', 'items', 'names', 'manage']);
  expect(r.getByText('next instalment 5 Oct')).toBeTruthy();
  expect(r.getByText('€68.66')).toBeTruthy();
  await act(async () => { fireEvent.press(r.getAllByTestId('store-purchase-row')[0]); });
  expect(mockPush).toHaveBeenLastCalledWith('/money/receipts/7');
  await act(async () => { fireEvent.press(r.getByText('Klarna')); });
  expect(mockPush).toHaveBeenLastCalledWith('/plan/outstanding');
});

test('Arabic: the name is isolated and every amount is its own left-to-right run', async () => {
  useSession.setState({ lang: 'ar' });
  const r = await renderStore('albert heijn');
  expect(text(r.getByTestId('store-title').props.children)).toBe('⁨Albert Heijn⁩');
  const amount = text(r.getByTestId('store-cycle-amount').props.children);
  expect(amount.startsWith('؜')).toBe(true);
  expect(amount).toContain('يورو');
  const refund = r.getAllByTestId('store-purchase-amount').map((n) => text(n.props.children)).find((a) => a.includes('+'));
  expect(refund).toBeDefined();
  expect(refund!.startsWith('؜+')).toBe(true);
  expect(r.getByText('كل الأسماء (٥)')).toBeTruthy();
});

// ---------- real data ----------

async function ahStore() {
  const s = await storeDb();
  mockDb = s.db;
  await s.rule('name:ALBERT HEIJN', 'Albert Heijn', 'boodschappen');
  const t1 = await s.bank('name:ALBERT HEIJN', '2026-09-12', -6742);
  await s.receipt('Albert Heijn', '2026-09-12', 6742, { source: 'ah', lines: 3, tx: t1 });
  await s.bank('name:ALBERT HEIJN', '2026-09-02', 249); // a refund
  await s.bank('name:ALBERT HEIJN', '2026-07-02', -3000);
  useSession.setState({ demo: false });
  return s;
}

test('real data: the figures and the meta are the query\'s; no model means no insight line; no alias means no split', async () => {
  const s = await ahStore();
  const d = (await storeDetail(s.db, 'name:ALBERT HEIJN', { cycle: CYCLE, today: TODAY }))!;
  useSession.setState({ lang: 'nl' });
  const r = await renderStore('name:ALBERT HEIJN');
  expect(text(r.getByTestId('store-cycle-amount').props.children)).toBe('€ 64,93');
  expect(d.cycleCents).toBe(6493);
  expect(r.getByText('12 mnd € 95 · gem. € 47,47 per aankoop')).toBeTruthy(); // (6742 − 249 + 3000) / 2 charged
  expect(r.queryByTestId('store-section-insight')).toBeNull();
  expect(r.queryByTestId('store-section-suggestion')).toBeNull();
  expect(r.queryByText('Namen splitsen')).toBeNull();
  expect(r.getByText('3 producten')).toBeTruthy();
});

test('the suggestion card: Yes joins the other name for good; No keeps it apart for good', async () => {
  const s = await ahStore();
  await s.bank('name:AH XL VEGHEL', '2026-09-05', -1200);
  await decidePair(s.db, 'name:ALBERT HEIJN', 'name:AH XL VEGHEL', true, 'ai', NOW, 0.7);
  let r = await renderStore('name:ALBERT HEIJN');
  expect(r.getByTestId('store-section-suggestion')).toBeTruthy();
  await act(async () => { fireEvent.press(r.getByText('Yes')); });
  await waitFor(async () => expect(await resolveStore(s.db, 'name:AH XL VEGHEL')).toBe('name:ALBERT HEIJN'));
  await waitFor(() => expect(r.queryByTestId('store-section-suggestion')).toBeNull());
  expect(r.getByText('Split names')).toBeTruthy(); // it has an alias now
  await r.unmount();

  const t = await ahStore();
  await t.bank('name:AH XL VEGHEL', '2026-09-05', -1200);
  await decidePair(t.db, 'name:ALBERT HEIJN', 'name:AH XL VEGHEL', true, 'ai', NOW, 0.7);
  r = await renderStore('name:ALBERT HEIJN');
  await act(async () => { fireEvent.press(r.getByText('No')); });
  await waitFor(async () => expect(await resolveStore(t.db, 'name:AH XL VEGHEL')).toBe('name:AH XL VEGHEL'));
  expect(await pairDecision(t.db, 'name:ALBERT HEIJN', 'name:AH XL VEGHEL')).toMatchObject({ same: false, source: 'manual', answered: true });
  await waitFor(() => expect(r.queryByTestId('store-section-suggestion')).toBeNull());
});

test('Review Focus 5: a month of 300 purchases draws the first 100, then "Show more" adds the next 100', async () => {
  const s = await storeDb();
  mockDb = s.db;
  await s.rule('name:LIDL', 'Lidl', 'boodschappen');
  for (let i = 0; i < 300; i++) await s.bank('name:LIDL', `2026-09-${String(1 + (i % 19)).padStart(2, '0')}`, -100 - i);
  useSession.setState({ demo: false });
  const r = await renderStore('name:LIDL');
  const sections = () => r.getByTestId('store-purchase-list').props.data as { key: string; data: unknown[]; more: number }[];
  expect(sections().map((x) => [x.key, x.data.length, x.more])).toEqual([['2026-09', 100, 200]]);
  // The month's footer: the card's foot and "Show more", which draws the next 100.
  const onMore = jest.fn();
  const f = await render(<MonthFooter more={200} onPress={onMore} />);
  await act(async () => { fireEvent.press(f.getByText('Show more')); });
  expect(onMore).toHaveBeenCalled();
  expect(monthSections([{ key: '2026-09', head: 'September', total: '', rows: Array.from({ length: 300 }, (_, i) => ({ id: String(i) })) as never }], { '2026-09': 200 })[0]).toMatchObject({ more: 100 });
  expect((await render(<MonthFooter more={0} onPress={onMore} />)).queryByText('Show more')).toBeNull();
});

test('Change category opens the category sheet for the whole store', async () => {
  const r = await renderStore('albert heijn');
  await act(async () => { fireEvent.press(r.getByText('Change category')); });
  expect(useOverlay.getState().sheet).toMatchObject({ id: 'category', props: { storeKey: 'albert heijn', selectedKey: 'boodschappen', merchant: 'Albert Heijn' } });
});

test('Rename, Merge with… and Split names open their sheets for this store', async () => {
  const r = await renderStore('albert heijn');
  await act(async () => { fireEvent.press(r.getByText('Rename')); });
  expect(useOverlay.getState().sheet).toMatchObject({ id: 'store-rename', props: { storeKey: 'albert heijn', name: 'Albert Heijn' } });
  await act(async () => { fireEvent.press(r.getByText('Merge with…')); });
  expect(useOverlay.getState().sheet).toMatchObject({ id: 'store-merge', props: { storeKey: 'albert heijn', name: 'Albert Heijn' } });
  await act(async () => { fireEvent.press(r.getByText('Split names')); });
  expect(useOverlay.getState().sheet).toMatchObject({ id: 'store-split', props: { storeKey: 'albert heijn' } });
});

test('the Period chip opens the period sheet with the months by name', async () => {
  const openSheet = jest.fn();
  useOverlay.setState({ openSheet } as never);
  const r = await renderStore('albert heijn');
  fireEvent.press(r.getByText('Everything'));
  const [name, props] = openSheet.mock.calls[0];
  expect(name).toBe('tx-filter');
  expect(props.selected).toBe('all');
  expect(props.options.map((o: { key: string }) => o.key)).toContain('month:2026-06');
});

test('picking a month changes the figure, the label and the list (demo)', async () => {
  const openSheet = jest.fn();
  useOverlay.setState({ openSheet } as never);
  const r = await renderStore('albert heijn');
  expect(text(r.getByTestId('store-cycle-amount').props.children)).toBe('€168.20');
  fireEvent.press(r.getByText('Everything'));
  await act(async () => { openSheet.mock.calls[0][1].onPick('month:2026-08'); });
  await waitFor(() => expect(text(r.getByTestId('store-cycle-amount').props.children)).toBe('€146.00'));
  expect(r.getAllByText('August 2026')).toHaveLength(2); // the chip and the figure's kicker
  expect(r.queryByText('September')).toBeNull();
});
