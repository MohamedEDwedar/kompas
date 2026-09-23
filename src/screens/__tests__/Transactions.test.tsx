import { render, fireEvent } from '@testing-library/react-native';
import { Transactions, groupByDay, filterRows } from '../Transactions';
import { makeTestDb } from '@/data/__tests__/testDb';
import { accounts, transactions } from '@/data/schema';
import { listTransactions } from '@/data/repos/transactions';
import { mapTxRow } from '@/hooks/useTransactions';
import { useTransactions } from '@/hooks/useTransactions';
import { useSession } from '@/state/session';
import type { TxRowModel } from '@/components/TransactionRow';

let mockParams: Record<string, string> = {};
jest.mock('expo-router', () => ({ useRouter: () => ({ push: jest.fn() }), useLocalSearchParams: () => mockParams }));
jest.mock('@/hooks/useTransactions', () => ({ ...jest.requireActual('@/hooks/useTransactions'), useTransactions: jest.fn() }));
jest.mock('@/hooks/useHeaderIcons', () => ({ useHeaderIcons: () => [] }));
const mockUseTransactions = useTransactions as unknown as jest.Mock;

function row(overrides: Partial<TxRowModel> = {}): TxRowModel {
  return {
    id: 1, kind: 'transaction', name: 'Albert Heijn', merchantKey: 'albert heijn', searchHaystack: 'albert heijn', initials: 'AH', categoryKey: 'boodschappen', categoryLabel: 'Boodschappen',
    commitmentLabel: null, amountCents: -6742, income: false, dateLabel: 'yesterday', hasReceipt: false, receiptId: null,
    needsReview: false, pending: false, mail: false, refunded: false, klarnaPlan: null, accountShort: null,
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

function renderScreen(rows: TxRowModel[] | undefined, state: string | null = null) {
  useSession.setState({ state, lang: 'en' });
  mockUseTransactions.mockReturnValue({ data: rows });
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
  expect(getByText('€ 38,38')).toBeTruthy();
  expect(getByText('Lidl')).toBeTruthy();
  expect(getByText('Albert Heijn')).toBeTruthy();
});

test('the review chip filters to needsReview rows only', async () => {
  const { getByText, queryByText } = await renderScreen(ROWS);
  await fireEvent.press(getByText('To check · 1'));
  expect(getByText('Coffee Company')).toBeTruthy();
  expect(queryByText('Albert Heijn')).toBeNull();
});

test('search narrows the list and shows the no-results empty state when nothing matches', async () => {
  const { getByPlaceholderText, getByText, queryByText } = await renderScreen(ROWS);
  await fireEvent.changeText(getByPlaceholderText('Search shop or description'), 'lidl');
  expect(getByText('Lidl')).toBeTruthy();
  expect(queryByText('Albert Heijn')).toBeNull();
  await fireEvent.changeText(getByPlaceholderText('Search shop or description'), 'zzz');
  expect(getByText("Nothing found for 'zzz'")).toBeTruthy();
  await fireEvent.press(getByText('Clear search'));
  expect(getByText('Albert Heijn')).toBeTruthy();
});

test('search matches the raw bank description, not just the displayed merchant name', async () => {
  const { getByPlaceholderText, getByText, queryByText } = await renderScreen(ROWS);
  await fireEvent.changeText(getByPlaceholderText('Search shop or description'), 'kiosk');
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
test('?review=1 opens the list with the "To check" filter pressed, showing only rows to review', async () => {
  mockParams = { review: '1' };
  const { getByText, queryByText } = await renderScreen(ROWS);
  expect(getByText('Coffee Company')).toBeTruthy();
  expect(queryByText('Albert Heijn')).toBeNull();
  await fireEvent.press(getByText('To check · 1'));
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
  const rows = (await listTransactions(db, {})).map((r) => mapTxRow(r, new Date('2026-09-20T12:00:00Z'), 'en'));
  expect(filterRows(rows, '', true).map((r) => r.name)).toEqual(['Bakker', 'Kiosk']);
  expect(filterRows(rows, '', false)).toHaveLength(4);
  // Same rule as the repository's own filter.
  expect((await listTransactions(db, { needsReview: true })).map((r) => r.id).sort()).toEqual([2, 4]);
});
