import { render, fireEvent } from '@testing-library/react-native';
import { Transactions, groupByDay } from '../Transactions';
import { useTransactions } from '@/hooks/useTransactions';
import { useSession } from '@/state/session';
import type { TxRowModel } from '@/components/TransactionRow';

jest.mock('expo-router', () => ({ useRouter: () => ({ push: jest.fn() }) }));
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

afterEach(() => useSession.setState({ state: null, lang: 'en' }));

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
