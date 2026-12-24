import { act, fireEvent, render } from '@testing-library/react-native';
import { MoneyReceipts } from '../MoneyReceipts';
import { useReceiptsList, type ReceiptListItem } from '@/hooks/useReceiptsList';
import { useSession } from '@/state/session';
import { useOverlay } from '@/state/overlay';

const mockPush = jest.fn();
jest.mock('expo-router', () => ({ usePathname: () => '/money/x', useRouter: () => ({ push: mockPush, back: jest.fn(), canGoBack: () => true }) }));
jest.mock('@/hooks/useReceiptsList', () => ({ useReceiptsList: jest.fn(), RECEIPTS_PAGE: 20 }));
const mockPrev = jest.fn();
let mockLabel = '24 Aug – 23 Sep';
jest.mock('@/hooks/useResolvedPeriod', () => ({ useResolvedPeriod: () => ({ data: { canPrev: true, canNext: false }, label: mockLabel, sel: { kind: 'cycle', offset: 0 }, prev: mockPrev, next: jest.fn() }) }));
const list = useReceiptsList as unknown as jest.Mock;

const item = (o: Partial<ReceiptListItem> = {}): ReceiptListItem => ({ id: 1, title: 'Lidl', sourceLabel: 'Shop · Lidl', date: '12 Sep', amount: '€34.18', linked: true, refunded: false, ...o });
const fetchNextPage = jest.fn();
function give(items: ReceiptListItem[], o: object = {}, page: { period?: string; filtered?: boolean } = {}) {
  list.mockReturnValue({ data: { pages: [{ items, next: null, period: '24 Aug – 23 Sep', filtered: false, ...page }] }, hasNextPage: false, isFetchingNextPage: false, isPlaceholderData: false, fetchNextPage, ...o });
}
const press = (el: Parameters<typeof fireEvent.press>[0]) => act(async () => { fireEvent.press(el); });
const type = (el: Parameters<typeof fireEvent.changeText>[0], v: string) => act(async () => { fireEvent.changeText(el, v); });
const wait = (ms: number) => act(async () => { jest.advanceTimersByTime(ms); });

beforeEach(() => { jest.useFakeTimers(); jest.clearAllMocks(); mockLabel = '24 Aug – 23 Sep'; useSession.setState({ lang: 'en', demo: false, state: null }); useOverlay.setState({ sheet: null }); });
afterEach(() => jest.useRealTimers());

test('each receipt shows its date, source, total and whether it is linked, and opens its page', async () => {
  give([item(), item({ id: 2, title: 'bol.com', sourceLabel: 'Email · bol.com', date: '11 Sep', amount: '€61.50', linked: false })]);
  const r = await render(<MoneyReceipts />);
  expect(r.getByTestId('screen-money-receipts')).toBeTruthy();
  for (const text of ['Money', 'Receipts', '24 Aug – 23 Sep', '12 Sep · Shop · Lidl', '11 Sep · Email · bol.com', '€34.18', '€61.50']) expect(r.getByText(text)).toBeTruthy();
  // The filter chips say the same two words.
  expect(r.getAllByText('Linked')).toHaveLength(2);
  expect(r.getAllByText('Not linked yet')).toHaveLength(2);
  // Every receipt, whatever Money's Mine / Shared choice is.
  expect(r.queryByText('Mine')).toBeNull();
  await press(r.getByText('bol.com'));
  expect(mockPush).toHaveBeenCalledWith('/money/receipts/2');
});

test('a refunded receipt says so', async () => {
  give([item({ refunded: true })]);
  expect((await render(<MoneyReceipts />)).getByText('refunded')).toBeTruthy();
});

test('the chips narrow the query at once, the search after 250 ms, and takes at most 200 characters', async () => {
  give([item()]);
  const r = await render(<MoneyReceipts />);
  expect(list).toHaveBeenLastCalledWith({ source: null, linked: null, search: '' });
  await press(r.getAllByText('Not linked yet')[0]);
  await press(r.getByText('Email'));
  expect(list).toHaveBeenLastCalledWith({ source: 'email', linked: false, search: '' });
  const field = r.getByPlaceholderText('Search receipts');
  expect(field.props.maxLength).toBe(200);
  await type(field, 'bol');
  await wait(249);
  expect(list).toHaveBeenLastCalledWith({ source: 'email', linked: false, search: '' });
  await wait(1);
  expect(list).toHaveBeenLastCalledWith({ source: 'email', linked: false, search: 'bol' });
});

test('filters that find nothing: "No receipts found" and Clear filters, not the empty page', async () => {
  give([item()]);
  const r = await render(<MoneyReceipts />);
  give([], {}, { filtered: true });
  await press(r.getByText('Scan'));
  await type(r.getByPlaceholderText('Search receipts'), 'xyz');
  await wait(250);
  expect(r.getByText('No receipts found')).toBeTruthy();
  expect(r.queryByText('No receipts in this period')).toBeNull();
  give([item()]);
  await press(r.getByText('Clear filters'));
  expect(list).toHaveBeenLastCalledWith({ source: null, linked: null, search: '' });
  expect(r.getByPlaceholderText('Search receipts').props.value).toBe('');
});

test('no receipts in the period: one line and the one button, no search or chips', async () => {
  give([]);
  const r = await render(<MoneyReceipts />);
  expect(r.getByText('No receipts in this period')).toBeTruthy();
  expect(r.queryByPlaceholderText('Search receipts')).toBeNull();
  expect(r.queryByText('All sources')).toBeNull();
  await press(r.getByText('Scan a receipt'));
  expect(mockPush).toHaveBeenCalledWith('/scan');
});

test('nothing is called empty while it is still being read', async () => {
  list.mockReturnValue({ data: undefined, hasNextPage: false, fetchNextPage });
  const r = await render(<MoneyReceipts />);
  expect(r.queryByText('No receipts in this period')).toBeNull();
  expect(r.queryByText('No receipts found')).toBeNull();
  // Clearing the filters: the rows of the filtered query are still the ones shown.
  give([], { isPlaceholderData: true }, { filtered: true });
  await r.rerender(<MoneyReceipts />);
  expect(r.queryByText('No receipts in this period')).toBeNull();
});

test('the end of the list asks for the next page, once per page and never from the previous period\'s rows', async () => {
  give([item()], { hasNextPage: true });
  const r = await render(<MoneyReceipts />);
  const end = () => act(async () => { fireEvent(r.getByTestId('tab-scroll'), 'endReached'); });
  await end();
  expect(fetchNextPage).toHaveBeenCalledTimes(1);
  give([item()], { hasNextPage: true, isFetchingNextPage: true });
  await r.rerender(<MoneyReceipts />);
  await end();
  give([item()], { hasNextPage: true, isPlaceholderData: true });
  await r.rerender(<MoneyReceipts />);
  await end();
  expect(fetchNextPage).toHaveBeenCalledTimes(1);
});

test('the picker steps the period and opens its sheet', async () => {
  give([item()]);
  const r = await render(<MoneyReceipts />);
  await press(r.getByLabelText('Previous period'));
  expect(mockPrev).toHaveBeenCalled();
  await press(r.getByLabelText('Choose a period 24 Aug – 23 Sep'));
  expect(useOverlay.getState().sheet).toMatchObject({ id: 'period' });
});

// The arrows follow at once; the name stays with the rows on screen until the new ones are read.
test('while the next period is read, the label belongs to the rows', async () => {
  give([item()], { isPlaceholderData: true });
  mockLabel = '24 Jul – 23 Aug';
  const r = await render(<MoneyReceipts />);
  expect(r.getByText('24 Aug – 23 Sep')).toBeTruthy();
  expect(r.queryByText('24 Jul – 23 Aug')).toBeNull();
});

test('stepping from an empty period keeps the empty frame until the new rows are known', async () => {
  give([], { isPlaceholderData: true });
  const r = await render(<MoneyReceipts />);
  expect(r.getByText('No receipts in this period')).toBeTruthy();
  expect(r.queryByPlaceholderText('Search receipts')).toBeNull();
  expect(r.queryByText('All sources')).toBeNull();
});
