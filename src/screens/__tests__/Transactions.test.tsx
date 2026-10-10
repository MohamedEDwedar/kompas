import { act, render, fireEvent } from '@testing-library/react-native';
import { Transactions, groupByDay, SEARCH_DEBOUNCE_MS } from '../Transactions';
import { makeTestDb } from '@/data/__tests__/testDb';
import { accounts, transactions } from '@/data/schema';
import { listTransactionsPage } from '@/data/repos/transactions';
import { useTransactions, type TransactionFilters } from '@/hooks/useTransactions';
import { useSession } from '@/state/session';
import { useToday } from '@/hooks/useToday';
import { useOverlay } from '@/state/overlay';
import type { TxRowModel } from '@/components/TransactionRow';

let mockParams: Record<string, string> = {};
const mockPush = jest.fn();
const mockReplace = jest.fn();
jest.mock('expo-router', () => ({ usePathname: () => '/', useRouter: () => ({ push: mockPush, canGoBack: () => false, back: jest.fn(), replace: mockReplace }), useLocalSearchParams: () => mockParams }));
jest.mock('@/hooks/useTransactions', () => ({ ...jest.requireActual('@/hooks/useTransactions'), useTransactions: jest.fn() }));
jest.mock('@/hooks/useUnreadAlertCount', () => ({ useUnreadAlertCount: () => 0 }));
// PeriodBar reads the cycle, daily series and budget spend from the Today model.
jest.mock('@/hooks/useToday', () => ({ useToday: jest.fn() }));
const mockUseTransactions = useTransactions as unknown as jest.Mock;
// The Account chip's pick list.
const mockAccounts = jest.fn(() => ({ data: [{ id: 1, name: 'ABN AMRO current', short: 'ABN •••• 1234', ibanMasked: 'NL•• •••• 1234' }, { id: 3, name: 'bunq', short: 'bunq •••• 9012', ibanMasked: 'NL•• •••• 9012' }] }));
jest.mock('@/hooks/useCategories', () => ({ useCategories: () => ({ data: [{ id: 7, key: 'boodschappen', label: 'Boodschappen', kind: 'variable' }] }) }));
jest.mock('@/hooks/useAccounts', () => ({ ...jest.requireActual('@/hooks/useAccounts'), useAccountList: () => mockAccounts() }));
const mockUseToday = useToday as unknown as jest.Mock;
const PERIOD = {
  cycle: { start: '2026-08-24', end: '2026-09-23', days: 31, elapsed: 21, left: 11, nextPayday: '2026-09-24' },
  daily: { valuesCents: [1000, 3000, 2000], totalCents: 6000, averageCents: 2000, allowanceCents: 3700 },
  categories: [
    { categoryKey: 'boodschappen', label: 'Groceries', spentCents: 31200, limitCents: 48000 },
    { categoryKey: 'uiteten', label: 'Eating out', spentCents: 9600, limitCents: 9000 },
  ],
};

function row(overrides: Partial<TxRowModel> = {}): TxRowModel {
  return {
    id: 1, name: 'Albert Heijn', merchantKey: 'albert heijn', searchHaystack: 'albert heijn', initials: 'AH', categoryKey: 'boodschappen', categoryLabel: 'Boodschappen',
    commitmentLabel: null, amountCents: -6742, income: false, dateLabel: 'yesterday', hasReceipt: false, receiptId: null,
    needsReview: false, refunded: false, accountShort: null,
    ...overrides,
  };
}

const ROWS: TxRowModel[] = [
  row({ id: 1, name: 'Albert Heijn', searchHaystack: 'albert heijn bea, betaalpas · albert heijn 1633 veghel', dateLabel: 'yesterday', amountCents: -6742 }),
  row({ id: 2, name: 'Lidl', searchHaystack: 'lidl bea, betaalpas · lidl 512 veghel', dateLabel: '12 Sep', amountCents: -3418, categoryLabel: 'Groceries' }),
  // Its own displayed name never mentions "kiosk" — only the raw bank description does, so a search for
  // "kiosk" must still find it (task-9-fix-round-1 finding 3: search matches merchant AND description).
  row({ id: 3, name: 'Coffee Company', searchHaystack: 'coffee company bea, betaalpas · kiosk ns veghel', dateLabel: '12 Sep', amountCents: -420, categoryKey: null, categoryLabel: null, needsReview: true }),
  row({ id: 4, name: 'Werkgever B.V.', searchHaystack: 'werkgever b.v. sepa salarisbetaling · werkgever b.v.', dateLabel: '24 Aug', amountCents: 330000, income: true, categoryKey: 'inkomen' }),
];

// Performance A: the hook filters in SQL; the mock does what the query does, on the rows handed in.
const mockFetchNextPage = jest.fn();
function answer(rows: TxRowModel[] | undefined, f: TransactionFilters) {
  const q = f.search?.toLowerCase();
  return {
    data: rows?.filter((r) => (!f.needsReview || r.needsReview) && (!q || r.searchHaystack.includes(q))),
    any: rows === undefined ? undefined : rows.length > 0,
    reviewCount: (rows ?? []).filter((r) => r.needsReview).length,
    hasNextPage: false,
    fetchNextPage: mockFetchNextPage,
  };
}
async function typeSearch(screen: { getByPlaceholderText: (t: string) => unknown }, text: string) {
  await fireEvent.changeText(screen.getByPlaceholderText('Search shop or description') as never, text);
  await act(async () => { jest.advanceTimersByTime(SEARCH_DEBOUNCE_MS); });
}

beforeEach(() => jest.useFakeTimers());
afterEach(() => jest.useRealTimers());

function renderScreen(rows: TxRowModel[] | undefined, state: string | null = null) {
  useSession.setState({ state, lang: 'en' });
  mockUseTransactions.mockImplementation((f: TransactionFilters) => answer(rows, f));
  if (!mockUseToday.getMockImplementation()) mockUseToday.mockReturnValue({ data: PERIOD });
  return render(<Transactions />);
}

afterEach(() => { useSession.setState({ state: null, lang: 'en' }); mockParams = {}; });

test('groupByDay groups consecutive same-day rows and sums only the day\'s debits', () => {
  const groups = groupByDay(ROWS);
  expect(groups.map((g) => g.label)).toEqual(['yesterday', '12 Sep', '24 Aug']);
  expect(groups[1].subtotalCents).toBe(3838); // Lidl 34,18 + Coffee Company 4,20
  expect(groups[2].subtotalCents).toBe(0); // salary only, no debit that day
});

test('renders the day groups, subtotal and rows', async () => {
  const { getByText, getByTestId } = await renderScreen(ROWS);
  expect(getByTestId('screen-transactions')).toBeTruthy();
  expect(getByText('12 Sep')).toBeTruthy();
  expect(getByText('€38.38')).toBeTruthy();
  expect(getByText('Lidl')).toBeTruthy();
  expect(getByText('Albert Heijn')).toBeTruthy();
});

test('the review chip filters to needsReview rows only', async () => {
  const { getByText, queryByText } = await renderScreen(ROWS);
  await fireEvent.press(getByText('No category yet · 1'));
  expect(getByText('Coffee Company')).toBeTruthy();
  expect(queryByText('Albert Heijn')).toBeNull();
});

test('search narrows the list and shows the no-results empty state when nothing matches', async () => {
  const screen = await renderScreen(ROWS);
  const { getByText, queryByText } = screen;
  await typeSearch(screen, 'lidl');
  expect(mockUseTransactions).toHaveBeenLastCalledWith({ search: 'lidl' });
  expect(getByText('Lidl')).toBeTruthy();
  expect(queryByText('Albert Heijn')).toBeNull();
  await typeSearch(screen, 'zzz');
  expect(getByText("Nothing found for 'zzz'")).toBeTruthy();
  await fireEvent.press(getByText('Clear search'));
  await act(async () => { jest.advanceTimersByTime(SEARCH_DEBOUNCE_MS); });
  expect(getByText('Albert Heijn')).toBeTruthy();
});

test('the search waits for a pause in typing before it queries', async () => {
  const screen = await renderScreen(ROWS);
  await fireEvent.changeText(screen.getByPlaceholderText('Search shop or description'), 'li');
  await fireEvent.changeText(screen.getByPlaceholderText('Search shop or description'), 'lid');
  expect(mockUseTransactions).toHaveBeenLastCalledWith({});
  await act(async () => { jest.advanceTimersByTime(SEARCH_DEBOUNCE_MS); });
  expect(mockUseTransactions).toHaveBeenLastCalledWith({ search: 'lid' });
  expect(mockUseTransactions).not.toHaveBeenCalledWith({ search: 'li' });
});

test('search matches the raw bank description, not just the displayed merchant name', async () => {
  const screen = await renderScreen(ROWS);
  const { getByText, queryByText } = screen;
  await typeSearch(screen, 'kiosk');
  expect(getByText('Coffee Company')).toBeTruthy();
  expect(queryByText('Lidl')).toBeNull();
});

test('state=empty shows the no-transactions empty state and no filter chips', async () => {
  const { getByTestId, getByText, queryByText } = await renderScreen([], 'empty');
  expect(getByTestId('screen-transactions-empty')).toBeTruthy();
  expect(getByText('No transactions yet')).toBeTruthy();
  expect(queryByText('This period')).toBeNull();
});

test('a real empty database (no ?state=) shows the no-transactions empty state, not "nothing found"', async () => {
  const { getByText, queryByText } = await renderScreen([]);
  expect(getByText('No transactions yet')).toBeTruthy();
  expect(queryByText('Clear search')).toBeNull();
  expect(queryByText('This period')).toBeNull();
});

test('still loading (no data yet) shows neither empty state', async () => {
  const { queryByText } = await renderScreen(undefined);
  expect(queryByText('No transactions yet')).toBeNull();
  expect(queryByText('Clear search')).toBeNull();
});

// Closeout #41: Weekly review's cleanup link opens /transactions?review=1 with the review filter on.
test('?review=1 opens the list with the "No category yet" filter pressed, showing only rows to review', async () => {
  mockParams = { review: '1' };
  const { getByText, queryByText } = await renderScreen(ROWS);
  expect(getByText('Coffee Company')).toBeTruthy();
  expect(queryByText('Albert Heijn')).toBeNull();
  await fireEvent.press(getByText('No category yet · 1'));
  expect(getByText('Albert Heijn')).toBeTruthy();
});

test('the review filter excludes reviewed rows of a real (non-demo) database', async () => {
  const { db } = makeTestDb();
  const [a] = await db.insert(accounts).values({ provider: 'camt', iban: 'NL00TEST0123456789', name: 'Rekening •••• 6789', createdAt: '2026-09-01T00:00:00.000Z' }).returning({ id: accounts.id });
  const tx = (id: number, name: string, needsReview: number) => ({
    id, accountId: a.id, bookingDate: `2026-09-1${id}`, amountCents: -100 * id, descriptionRaw: name, merchantKey: name.toLowerCase(), displayName: name,
    source: 'camt' as const, dedupeHash: `t-${id}`, needsReview, createdAt: '2026-09-10T10:00:00.000Z',
  });
  await db.insert(transactions).values([tx(1, 'Jumbo', 0), tx(2, 'Kiosk', 1), tx(3, 'Action', 0), tx(4, 'Bakker', 1)]);
  // The "No category yet" chip's filter is the repository's own (the partial index transactions_needs_review_idx).
  expect((await listTransactionsPage(db, { needsReview: true }, null)).rows.map((r) => r.displayName)).toEqual(['Bakker', 'Kiosk']);
  expect((await listTransactionsPage(db, {}, null)).rows).toHaveLength(4);
});

// Redesign (prototype transactions.html, 24 Sep 2026): a PeriodBar card above the list, each day on a card.
test('shows the PeriodBar with the budgets as the stack legend', async () => {
  const { getByTestId, getAllByTestId } = await renderScreen(ROWS);
  expect(getByTestId('period-bar')).toBeTruthy();
  expect(getAllByTestId('stack-legend-label').map((e) => e.props.children)).toEqual(['Groceries', 'Eating out']);
});

test('no PeriodBar when the search finds nothing or there is no daily series', async () => {
  const empty = await renderScreen(ROWS);
  await typeSearch(empty, 'zzz');
  expect(empty.queryByTestId('period-bar')).toBeNull();
  mockUseToday.mockReturnValue({ data: { ...PERIOD, daily: null } });
  const noDaily = await renderScreen(ROWS);
  expect(noDaily.queryByTestId('period-bar')).toBeNull();
  mockUseToday.mockReturnValue({ data: PERIOD });
});

test('the "No category yet" chip passes the review filter to the query', async () => {
  const { getByText } = await renderScreen(ROWS);
  await fireEvent.press(getByText('No category yet · 1'));
  expect(mockUseTransactions).toHaveBeenLastCalledWith({ needsReview: true });
});

// The filter chips (Oct 2026): each opens Sheet/TxFilter; the pick narrows the query, and Clear filters undoes them all.
test('Period, Category and Account open their pick list and filter the list in SQL', async () => {
  mockUseTransactions.mockClear();
  const { getByText } = await renderScreen([row()]);
  expect(mockUseTransactions).toHaveBeenLastCalledWith({});
  const pick = async (chip: string, key: string) => {
    await fireEvent.press(getByText(chip));
    const sheet = useOverlay.getState().sheet as { id: string; props: { options: { key: string; label: string }[]; onPick: (k: string) => void } };
    expect(sheet.id).toBe('tx-filter');
    await act(async () => { sheet.props.onPick(key); });
    return sheet.props.options;
  };
  const accounts = await pick('Account', '3');
  expect(accounts.map((o) => o.label)).toEqual(['All accounts', 'ABN AMRO current', 'bunq']);
  expect(mockUseTransactions).toHaveBeenLastCalledWith({ accountId: 3 });
  const cats = await pick('Category', '7');
  expect(cats[0].label).toBe('All categories');
  expect(mockUseTransactions).toHaveBeenLastCalledWith({ accountId: 3, categoryId: 7 });
  const periods = await pick('Period', 'year');
  expect(periods.map((o) => o.key)).toEqual(['this', 'last', 'months3', 'year', 'all']);
  expect(mockUseTransactions).toHaveBeenLastCalledWith({ accountId: 3, categoryId: 7, from: '2026-01-01', to: expect.stringMatching(/^2026-/) });
  expect(getByText('bunq •••• 9012')).toBeTruthy(); // the chip shows the choice
  expect(getByText('This year')).toBeTruthy();
});

test('no row under the filters: its own empty state, and Clear filters resets them', async () => {
  mockUseTransactions.mockClear();
  const { getByText } = await renderScreen([row()]);
  mockUseTransactions.mockImplementation((f: TransactionFilters) => ({ ...answer([row()], f), data: f.accountId ? [] : [row()] })); // any: the whole history's
  await fireEvent.press(getByText('Account'));
  const sheet = useOverlay.getState().sheet as unknown as { props: { onPick: (k: string) => void } };
  await act(async () => { sheet.props.onPick('1'); });
  expect(getByText('No transactions match these filters')).toBeTruthy();
  await fireEvent.press(getByText('Clear filters'));
  expect(mockUseTransactions).toHaveBeenLastCalledWith({});
});

// Performance A: a long history is a virtualised SectionList — only a screenful of rows is mounted, and the next page
// (150 rows, useTransactions) is asked for as the scroll nears the end.
test('250 rows: only the first screenful of rows mounts', async () => {
  const many = Array.from({ length: 250 }, (_, i) => row({ id: i + 1, name: `Shop ${i + 1}`, searchHaystack: `shop ${i + 1}`, dateLabel: `day ${Math.floor(i / 5)}` }));
  mockFetchNextPage.mockClear();
  const { getAllByTestId } = await renderScreen(many);
  expect(getAllByTestId(/^tx-row-/).length).toBeLessThanOrEqual(20);
});

test('the list asks for the next page when its end comes into view', async () => {
  mockFetchNextPage.mockClear();
  const { getByTestId } = await renderScreen(ROWS);
  const scroll = getByTestId('tab-scroll');
  await act(async () => {
    fireEvent(scroll, 'layout', { nativeEvent: { layout: { x: 0, y: 0, width: 400, height: 800 } } });
    fireEvent(scroll, 'contentSizeChange', 400, 900);
    fireEvent.scroll(scroll, { nativeEvent: { contentOffset: { x: 0, y: 100 }, contentSize: { width: 400, height: 900 }, layoutMeasurement: { width: 400, height: 800 } } });
  });
  expect(mockFetchNextPage).toHaveBeenCalled();
});

test('Transactions is a pushed screen with a back header to Money and its own title', async () => {
  const r = await renderScreen(ROWS);
  expect(r.queryByLabelText('Assistant')).toBeNull();
  expect(r.getByText('Money')).toBeTruthy();
  await act(async () => { fireEvent.press(r.getByText('Money')); });
  expect(mockReplace).toHaveBeenCalledWith('/money'); // no history (a cold link): back goes to the logical parent
  expect(r.getAllByText('Transactions').length).toBeGreaterThan(0);
});

test('a transaction opens under Money', async () => {
  const r = await renderScreen(ROWS);
  await act(async () => { fireEvent.press(r.getByText('Lidl')); });
  expect(mockPush).toHaveBeenCalledWith(expect.stringMatching(/^\/money\/transactions\/\d+$/));
});

test('the empty state adds a source', async () => {
  const r = await renderScreen([], 'empty');
  mockPush.mockClear();
  await act(async () => { fireEvent.press(r.getByText('Add a source')); });
  expect(mockPush).toHaveBeenCalledWith('/settings/sources');
});
