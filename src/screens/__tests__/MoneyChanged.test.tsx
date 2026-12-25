import { act, fireEvent, render } from '@testing-library/react-native';
import { MoneyChanged } from '../MoneyChanged';
import { useChanged, type ChangedModel, type ChangedViewRow } from '@/hooks/useChanged';
import { useSession } from '@/state/session';

const mockPush = jest.fn();
let mockParams: Record<string, string> = {};
// setParams({ period: undefined }) drops the param, as the router does.
const mockRouter = { push: mockPush, back: jest.fn(), canGoBack: () => true, setParams: (p: Record<string, string | undefined>) => { for (const k of Object.keys(p)) if (p[k] === undefined) delete mockParams[k]; } };
jest.mock('expo-router', () => ({ usePathname: () => '/money/x', useRouter: () => mockRouter, useLocalSearchParams: () => ({ ...mockParams }) }));
jest.mock('@/hooks/useChanged', () => ({ useChanged: jest.fn() }));
const mockOpenLink = jest.fn();
let mockAt: object | undefined;
let mockSel: object = { kind: 'cycle', offset: 0 };
let mockLabel = '24 Aug – 23 Sep';
jest.mock('@/hooks/useResolvedPeriod', () => ({ useResolvedPeriod: () => ({ data: mockAt, openLink: mockOpenLink, label: mockLabel, sel: mockSel, prev: jest.fn(), next: jest.fn() }) }));
let mockNarration: { text: string; chip: string } | null = null;
jest.mock('@/hooks/useNarration', () => ({ useNarration: () => ({ data: mockNarration }) }));
const mock = useChanged as unknown as jest.Mock;

const row = (o: Partial<ChangedViewRow> & Pick<ChangedViewRow, 'id' | 'kind' | 'key' | 'name'>): ChangedViewRow => ({
  label: o.name, cents: 0, deltaCents: null, badge: o.name[0].toUpperCase(), categoryKey: null, categoryLabel: null, meta: null, why: null,
  colorKey: null, storeKey: null, beforeCents: null, opensCategory: false, ...o,
});
const LEAKS = [
  row({ id: 'leak:receipt-kinds', kind: 'leak', key: 'receipt-kinds', name: 'Snacks & drink on receipts', reason: 'receipt-kinds', cents: 7100, meta: 'Snacks and drinks from 3 receipts', series: [50, 71], colorKey: 'boodschappen' }),
  row({ id: 'leak:coffee company', kind: 'leak', key: 'coffee company', name: 'Coffee Company', reason: 'small-frequent', cents: 2520, meta: '6 visits · usually €4.20', why: 'Small and frequent visits', series: [8, 25], colorKey: 'koffie', storeKey: 'coffee company' }),
];
const RISING = [
  row({ id: 'shop:bol.com', kind: 'shop', key: 'bol.com', name: 'bol.com', cents: 10300, deltaCents: 6000, categoryKey: 'kleding', categoryLabel: 'Clothing', storeKey: 'bol.com' }),
  row({ id: 'product:T-shirt', kind: 'product', key: 'T-shirt', name: 'T-shirt', cents: 5000, deltaCents: 5000, categoryKey: 'kleding', categoryLabel: 'Clothing', meta: '1× bought' }),
  row({ id: 'product:Wasmiddel:overig', kind: 'product', key: 'Wasmiddel:overig', name: 'Detergent', cents: 349, deltaCents: 100, categoryKey: 'overig', categoryLabel: 'Other' }),
  row({ id: 'product:Overig:boodschappen', kind: 'product', key: 'Overig:boodschappen', name: 'Rest', cents: 1140, deltaCents: 600, categoryKey: 'boodschappen', categoryLabel: 'Groceries', opensCategory: true }),
];
const COMPARE = [row({ id: 'category:vervoer', kind: 'category', key: 'vervoer', name: 'Transport', cents: 4100, deltaCents: -3800, beforeCents: 7900, categoryKey: 'vervoer', categoryLabel: 'Transport' })];
const model = (o: Partial<ChangedModel> = {}): ChangedModel => ({ period: { label: '24 Aug – 23 Sep', current: true }, compareNote: 'Compared with the same days last period', leaks: LEAKS, rising: RISING, compare: COMPARE, leaksRule: 'The leak rule.', ...o });

async function show(m: ChangedModel = model()) {
  mock.mockReturnValue({ data: m });
  return render(<MoneyChanged />);
}
const press = (el: Parameters<typeof fireEvent.press>[0]) => act(async () => { fireEvent.press(el); });

beforeEach(() => { jest.clearAllMocks(); mockParams = {}; mockAt = { canPrev: true, canNext: false }; mockNarration = null; mockSel = { kind: 'cycle', offset: 0 }; mockLabel = '24 Aug – 23 Sep'; useSession.setState({ lang: 'en', demo: false, state: null }); });

test('the period, then Leaks with their rule, Rising by shop and product, and Compare', async () => {
  const r = await show();
  expect(r.getByTestId('screen-money-changed')).toBeTruthy();
  for (const text of ['Money', 'What changed', '24 Aug – 23 Sep', 'Compared with the same days last period', 'Leaks', 'The leak rule.', 'Rising', 'Shops', 'Products', 'Compare',
    '6 visits · usually €4.20', 'Small and frequent visits', '€25.20', 'Snacks and drinks from 3 receipts', '€71.00', '€103.00', '+€60.00', '1× bought',
    'Last period', '€79.00', '−€38.00']) expect(r.getByText(text)).toBeTruthy();
  // The name is the title only; the meta does not repeat it.
  expect(r.getAllByText(/Coffee Company/)).toHaveLength(1);
  expect(r.getAllByTestId('sparkline')).toHaveLength(2);
  expect(r.queryByText('Mine')).toBeNull();
});

test('in a household it says what counts your share and what stays whole (G-5); without sharing it says nothing', async () => {
  const note = 'Categories count your share. Shops and products show the whole amount.';
  expect((await show(model({ shares: true }))).getByText(note)).toBeTruthy();
  expect((await show()).queryByText(note)).toBeNull();
  expect((await show(model({ shares: true, leaks: [], rising: [], compare: [] }))).queryByText(note)).toBeNull(); // nothing changed: nothing is counted there
});

test('a leak without a series draws no sparkline', async () => {
  const r = await show(model({ leaks: LEAKS.map((l) => ({ ...l, series: [] })) }));
  expect(r.queryAllByTestId('sparkline')).toHaveLength(0);
});

test('every row opens what it names', async () => {
  const r = await show();
  for (const [text, route] of [
    ['Coffee Company', '/shopping/shops/coffee%20company'], ['Snacks & drink on receipts', '/money/receipts'], ['bol.com', '/shopping/shops/bol.com'],
    ['T-shirt', '/money/product/T-shirt'], ['Detergent', '/money/product/Wasmiddel%3Aoverig'], ['Rest', '/money/category/boodschappen'], ['Last period', '/money/category/vervoer'],
  ]) {
    mockPush.mockClear();
    await press(r.getByText(text));
    expect(mockPush).toHaveBeenCalledWith(route);
  }
});

test('a section without rows is left out with its header, Shops and Products too', async () => {
  const r = await show(model({ leaks: [], rising: RISING.slice(0, 1), compare: [] }));
  for (const text of ['Leaks', 'The leak rule.', 'Products', 'Compare']) expect(r.queryByText(text)).toBeNull();
  expect(r.getByText('Shops')).toBeTruthy();
  const products = await show(model({ leaks: [], rising: RISING.slice(1, 2) }));
  expect(products.queryByText('Shops')).toBeNull();
  expect(products.getByText('Products')).toBeTruthy();
});

test('nothing changed says so and offers the transactions', async () => {
  mockNarration = { text: 'Narrated.', chip: 'looked up: movers' };
  const r = await show(model({ leaks: [], rising: [], compare: [] }));
  expect(r.getByText('Nothing changed this period')).toBeTruthy();
  for (const text of ['Leaks', 'Rising', 'Compare', 'Narrated.']) expect(r.queryByText(text)).toBeNull();
  await press(r.getByText('To transactions'));
  expect(mockPush).toHaveBeenCalledWith('/money/transactions');
});

test('in demo the summary is the frame\'s own paragraph', async () => {
  useSession.setState({ demo: true });
  const r = await show();
  expect(r.getByText('Where did the money go?')).toBeTruthy();
  expect(r.getByText(/^Your variable spending was € 642,70, € 60 more|^Your variable spending was €642\.70, €60 more/)).toBeTruthy();
  expect(r.getByText('looked up: period summary, movers, patterns')).toBeTruthy();
});

test('outside demo the checked narration shows with its source, never the demo paragraph', async () => {
  const none = await show();
  expect(none.queryByText('Where did the money go?')).toBeNull();
  expect(none.queryByText(/Your variable spending/)).toBeNull();
  mockNarration = { text: 'You spent more on clothing.', chip: 'looked up: period overview, movers, compare periods' };
  const r = await show(model({ compare: [], rising: [] }));
  for (const text of ['Where did the money go?', 'You spent more on clothing.', 'looked up: period overview, movers, compare periods']) expect(r.getByText(text)).toBeTruthy();
});

// The narration is always about the current period.
test('rows of an earlier period or a custom range show no summary', async () => {
  mockNarration = { text: 'About this period.', chip: 'looked up: movers' };
  expect((await show(model({ period: { label: '24 Jul – 23 Aug', current: false } }))).queryByText('Where did the money go?')).toBeNull();
});

// The arrows follow at once; the name and the summary stay with the rows on screen until the new ones are read.
test('while the next period is read, the label and the summary belong to the rows', async () => {
  mockNarration = { text: 'About this period.', chip: 'looked up: movers' };
  mockSel = { kind: 'cycle', offset: -1 };
  mockLabel = '24 Jul – 23 Aug';
  const r = await show();
  expect(r.getByText('24 Aug – 23 Sep')).toBeTruthy();
  expect(r.queryByText('24 Jul – 23 Aug')).toBeNull();
  expect(r.getByText('About this period.')).toBeTruthy();
});

test('while the period is read the page keeps its title and picker and claims nothing', async () => {
  mock.mockReturnValue({ data: undefined });
  const r = await render(<MoneyChanged />);
  expect(r.getByText('What changed')).toBeTruthy();
  expect(r.getByText('24 Aug – 23 Sep')).toBeTruthy();
  expect(r.queryByText('Nothing changed this period')).toBeNull();
});

// An alert opens the page on its period ("Period closed": /money/changed?period=<its first day>).
test('the period of a link is taken once, when the periods are known, and the same link works again', async () => {
  mockParams = { period: '2026-07-24' };
  mockAt = undefined; // the payday is still being read
  const r = await show();
  expect(mockOpenLink).not.toHaveBeenCalled();
  mockAt = { canPrev: true, canNext: false };
  await r.rerender(<MoneyChanged />);
  expect(mockOpenLink.mock.calls).toEqual([['2026-07-24']]);
  // Taken: a later choice by the owner re-renders the page and stands.
  await r.rerender(<MoneyChanged />);
  expect(mockOpenLink).toHaveBeenCalledTimes(1);
  mockParams = { period: '2026-07-24' };
  await r.rerender(<MoneyChanged />);
  expect(mockOpenLink).toHaveBeenCalledTimes(2);
});
