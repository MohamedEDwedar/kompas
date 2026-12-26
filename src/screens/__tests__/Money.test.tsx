import { act, fireEvent, render } from '@testing-library/react-native';
import { Insights as Money } from '../Insights';
import { useMoney, type MoneyModel } from '@/hooks/useMoney';
import { useSession } from '@/state/session';
import { usePeriod } from '@/state/period';
import { useOverlay } from '@/state/overlay';
import { formatCents } from '@/lib/money';

const mockPush = jest.fn();
jest.mock('expo-router', () => ({ usePathname: () => '/money', useRouter: () => ({ push: mockPush }) }));
jest.mock('@/hooks/useMoney', () => ({ useMoney: jest.fn() }));
const mockPrev = jest.fn(), mockNext = jest.fn();
let mockNowAt: { canPrev: boolean; canNext: boolean } | undefined;
jest.mock('@/hooks/useResolvedPeriod', () => ({ useResolvedPeriod: () => ({ data: mockNowAt, sel: { kind: 'cycle', offset: -1 }, prev: mockPrev, next: mockNext }) }));
jest.mock('@/hooks/useUnreadAlertCount', () => ({ useUnreadAlertCount: () => 0 }));
const mockMoney = useMoney as unknown as jest.Mock;

const model = (o: Partial<MoneyModel> = {}): MoneyModel => ({
  period: { label: '24 Aug – 23 Sep', compareNote: 'Compared with the same days last period', canPrev: true, canNext: false, open: true },
  figures: { inCents: 330000, outCents: 247270, keptCents: 82730, outFixedCents: 183000, outVariableCents: 64270, savedCents: 25000 },
  deltas: { in: '+€120 compared with last period', out: '+€40 compared with last period', kept: null },
  categories: [
    { key: 'wonen', label: 'Housing', cents: 143667, deltaCents: 0, kind: 'fixed', shareBps: 5810 },
    { key: 'kleding', label: 'Clothing', cents: 9600, deltaCents: -6000, kind: 'variable', shareBps: 388 },
  ],
  shops: [{ key: 'name:ALBERT HEIJN', name: 'Albert Heijn', badge: 'A', categoryKey: 'boodschappen', categoryLabel: 'Groceries', cents: 16820, deltaCents: 2200 }],
  products: [
    { key: 'T-shirt', name: 'T-shirt', nameEn: null, nameAr: null, categoryKey: 'kleding', categoryLabel: 'Clothing', cents: 5000, buys: 1, buysLabel: '1× bought', deltaCents: 5000, opensCategory: false },
    { key: 'Wasmiddel:boodschappen', name: 'Detergent', nameEn: null, nameAr: null, categoryKey: 'boodschappen', categoryLabel: 'Groceries', cents: 799, buys: 1, buysLabel: '1× bought', deltaCents: 0, opensCategory: false },
    { key: 'Overig:kleding', name: 'Other', nameEn: null, nameAr: null, categoryKey: 'kleding', categoryLabel: 'Clothing', cents: 750, buys: 0, buysLabel: null, deltaCents: 550, opensCategory: true },
  ],
  household: false, scope: 'all', ...o,
});

async function show(m: MoneyModel = model()) {
  mockMoney.mockReturnValue({ data: m });
  return render(<Money />);
}
const press = (el: Parameters<typeof fireEvent.press>[0]) => act(async () => { fireEvent.press(el); });

beforeEach(() => { jest.clearAllMocks(); mockNowAt = undefined; useSession.setState({ lang: 'en', demo: false }); usePeriod.getState().reset(); useOverlay.setState({ sheet: null }); });

test('In, Out, Kept with their changes, fixed and variable under Out, saved under Kept', async () => {
  const r = await show();
  expect(r.getByTestId('screen-money')).toBeTruthy();
  for (const text of ['In', '€3,300.00', '+€120 compared with last period', 'Out', '€2,472.70', 'Fixed', '€1,830.00', 'Variable', '€642.70', 'Kept', '€827.30', 'Saved', '€250.00']) expect(r.getByText(text)).toBeTruthy();
  // Kept did not change: two change lines, not three.
  expect(r.getAllByText(/compared with last period/)).toHaveLength(2);
});

test('the sections the picker does not drive are gone', async () => {
  const r = await show();
  for (const text of ['Breakdown', 'Trend', 'Planned vs actual', 'Groceries', 'Receipts from e-mail']) expect(r.queryByText(text)).toBeNull();
});

test('a figure opens the explanation of the period on screen, with the scope the figures were read with', async () => {
  const r = await show(model({ household: true, scope: 'shared' }));
  for (const [label, kind] of [['In', 'in'], ['Out', 'out'], ['Kept', 'kept']] as const) {
    await press(r.getByText(label));
    expect(useOverlay.getState().sheet).toMatchObject({ id: 'explain', props: { kind, sel: { kind: 'cycle', offset: -1 }, scope: 'shared' } });
  }
});

test('the picker shows the period and its note, steps it and opens the sheet', async () => {
  const r = await show();
  expect(r.getByText('Compared with the same days last period')).toBeTruthy();
  await press(r.getByLabelText('Previous period'));
  await press(r.getByLabelText('Next period'));
  expect(mockPrev).toHaveBeenCalledTimes(1);
  expect(mockNext).not.toHaveBeenCalled(); // canNext false
  await press(r.getByLabelText('Choose a period 24 Aug – 23 Sep'));
  expect(useOverlay.getState().sheet).toMatchObject({ id: 'period' });
});

test('by category: share and change per row, a row opens its category', async () => {
  const r = await show();
  expect(r.getByText('58 %')).toBeTruthy();
  expect(r.getByText('−€60.00')).toBeTruthy();
  expect(r.queryByText('+€0.00')).toBeNull();
  expect(r.queryByText('€0.00')).toBeNull();
  await press(r.getByText('Housing'));
  expect(mockPush).toHaveBeenCalledWith('/money/category/wonen');
});

test.each([['en', '−€80.00'], ['nl', '− € 80,00'], ['ar', '−٨٠٫٠٠ يورو']] as const)('a refund row has its minus, no share bar and no percent (%s)', async (lang, amount) => {
  useSession.setState({ lang });
  const r = await show(model({ categories: [{ key: 'terugbetaling', label: 'Refund', cents: -8000, deltaCents: 0, kind: 'variable', shareBps: null }] }));
  expect(r.getByText(formatCents(-8000, { lang, sign: 'auto' }))).toBeTruthy();
  expect(formatCents(-8000, { lang, sign: 'auto' }).replace(/[\u00a0\u202f]/g, ' ').replace(/\u061c/g, '')).toBe(amount);
  expect(r.queryByText(/%|٪/)).toBeNull();
  expect(r.queryByTestId('barshare-fill')).toBeNull();
});

test('by shop: the category of each shop, the note, a row opens the shop', async () => {
  const r = await show();
  await press(r.getByText('By shop'));
  expect(r.getByText('Groceries')).toBeTruthy();
  expect(r.getByText('+€22.00')).toBeTruthy();
  expect(r.getByText('What you bought at each shop, shared or not. It can differ from Out.')).toBeTruthy();
  await press(r.getByText('Albert Heijn'));
  expect(mockPush).toHaveBeenCalledWith('/shopping/shops/name%3AALBERT%20HEIJN');
});

test('by product: every category, how often bought, the key URL-encoded, an "Other" row opens its category', async () => {
  const r = await show();
  await press(r.getByText('By product'));
  expect(r.getByText('T-shirt')).toBeTruthy();
  expect(r.getAllByText('1× bought')).toHaveLength(2);
  expect(r.getByText('What is on your receipts, shared or not. It can differ from Out.')).toBeTruthy();
  await press(r.getByText('Detergent'));
  expect(mockPush).toHaveBeenLastCalledWith('/money/product/Wasmiddel%3Aboodschappen');
  await press(r.getByText('Other'));
  expect(mockPush).toHaveBeenLastCalledWith('/money/category/kleding');
});

test('an empty list says so', async () => {
  const r = await show(model({ categories: [] }));
  expect(r.getByText('Nothing in this period')).toBeTruthy();
});

test.each([['By shop', 'shop', { shops: undefined }, 'What you bought at each shop, shared or not. It can differ from Out.'], ['By product', 'product', { products: undefined }, 'What is on your receipts, shared or not. It can differ from Out.']] as const)(
  '%s while its rows are being read: that list is asked for, the page stays and does not call itself empty', async (tab, list, o, note) => {
    const r = await show(model(o));
    expect(mockMoney).toHaveBeenLastCalledWith('category');
    await press(r.getByText(tab));
    expect(mockMoney).toHaveBeenLastCalledWith(list);
    expect(r.queryByText('Nothing in this period')).toBeNull();
    for (const text of ['€2,472.70', note, 'What changed']) expect(r.getByText(text)).toBeTruthy();
  });

test('Mine / Shared / All shows only with a household, and filters', async () => {
  expect((await show()).queryByText('Shared')).toBeNull();
  const r = await show(model({ household: true }));
  expect(r.getByText('Mine')).toBeTruthy();
  await press(r.getByText('Shared'));
  expect(usePeriod.getState().scope).toBe('shared');
});

test('the card under the list: What changed, Transactions, Receipts, and Accounts and balance', async () => {
  const r = await show();
  for (const text of ['Leaks', 'Rising', 'Compare', 'Your bank accounts', 'Shop', 'Email', 'Scan', 'Balance per account']) expect(r.getByText(text)).toBeTruthy();
  for (const [label, route] of [['What changed', '/money/changed'], ['Transactions', '/money/transactions'], ['Receipts', '/money/receipts']] as const) {
    await press(r.getByText(label));
    expect(mockPush).toHaveBeenLastCalledWith(route);
  }
  await press(r.getByText('Accounts and balance'));
  expect(useOverlay.getState().sheet).toMatchObject({ id: 'accounts' });
});

test('Arabic: the shop name arrives isolated and is not wrapped again', async () => {
  useSession.setState({ lang: 'ar' });
  const r = await show(model({ shops: [{ key: 'ah', name: '⁨AH to go⁩', badge: 'A', categoryKey: null, categoryLabel: null, cents: 1200, deltaCents: 0 }] }));
  await press(r.getByText('حسب المتجر'));
  expect(r.getByText('⁨AH to go⁩')).toBeTruthy();
});

test('the arrows follow the chosen period at once, before its figures are read', async () => {
  mockNowAt = { canPrev: true, canNext: true }; // the model still says canNext false
  const r = await show();
  await press(r.getByLabelText('Next period'));
  expect(mockNext).toHaveBeenCalledTimes(1);
});
