import { StyleSheet } from 'react-native';
import { act, fireEvent, render } from '@testing-library/react-native';
import { Insights } from '../Insights';
import { useInsights, type InsightsModel } from '@/hooks/useInsights';
import { useSession } from '@/state/session';

const mockPush = jest.fn();
jest.mock('expo-router', () => ({ usePathname: () => '/', useRouter: () => ({ push: mockPush }) }));
jest.mock('@/hooks/useInsights', () => ({ useInsights: jest.fn() }));
// The area header's unread-count hook — mocked the same way Today.test.tsx does, not what this
// screen's own tests assert on.
jest.mock('@/hooks/useUnreadAlertCount', () => ({ useUnreadAlertCount: () => 0 }));
const mockUseInsights = useInsights as unknown as jest.Mock;

function baseModel(overrides: Partial<InsightsModel> = {}): InsightsModel {
  return {
    variableCents: 64200,
    deltaCents: 12000,
    cycle: { start: '2026-08-24', end: '2026-09-23' },
    // Labels deliberately don't reuse "Groceries" (the Groceries SectionHeader's own text) — the real
    // boodschappen row would collide with it there too, but this
    // fixture only needs to prove the screen preserves array order, not real category names.
    barPairs: [
      { key: 'boodschappen', label: 'Staples', colorKey: 'boodschappen', plannedFraction: 0.77, actualFraction: 0.65, over: false, spentCents: 31200, limitCents: 48000 },
      { key: 'uiteten', label: 'Eating out', colorKey: 'uiteten', plannedFraction: 0.94, actualFraction: 1, over: true, spentCents: 9600, limitCents: 9000 },
      { key: 'bezorgd', label: 'Delivery', colorKey: 'bezorgd', plannedFraction: 1, actualFraction: 0.64, over: false, spentCents: 3200, limitCents: 5000 },
    ],
    donut: {
      slices: [
        { key: 'staple', label: 'staple', cents: 12800, colorKey: 'boodschappen' },
        { key: 'vers', label: 'vers', cents: 7400, colorKey: 'vers' },
      ],
      centerTop: '€ 312',
      centerBottom: '7 receipts',
    },
    online: { cents: 20900, pct: 33, breakdown: 'bol.com € 103 · Thuisbezorgd € 62 · Coolblue € 44' },
    trend: { values: [530, 562, 608, 577, 522, 641, 598, 575, 655, 612, 590, 642], max: 700, median: 594, axisStart: "Oct '25", axisEnd: "Sep '26" },
    ...overrides,
  };
}

function renderScreen(model: InsightsModel, demo = true) {
  useSession.setState({ lang: 'en', demo });
  mockUseInsights.mockReturnValue({ data: model });
  return render(<Insights />);
}

afterEach(() => useSession.setState({ lang: 'en', demo: false }));

const BASKET = 'Lidl €2.14 · AH €2.47 · Jumbo €2.31 average per item';
test('in demo the basket line shows as in the prototype', async () => {
  expect((await renderScreen(baseModel(), true)).getByText(BASKET)).toBeTruthy();
});

test('outside demo there is no basket line', async () => {
  expect((await renderScreen(baseModel(), false)).queryByText(BASKET)).toBeNull();
});

test('renders the headline, tab-root testID and section links', async () => {
  const { getByTestId, getByText } = await renderScreen(baseModel());
  expect(getByTestId('screen-money')).toBeTruthy();
  expect(getByText('€642')).toBeTruthy();
  expect(getByText('+€120 compared with last period')).toBeTruthy();
});

test('bar pairs render in the model order (Staples, Eating out, Delivery)', async () => {
  const { getAllByText } = await renderScreen(baseModel());
  const found = getAllByText(/^(Staples|Eating out|Delivery)$/).map((el) => el.children[0]);
  // Once in the Breakdown legend, then once in the bar pairs: both in model order.
  expect(found).toEqual(['Staples', 'Eating out', 'Delivery', 'Staples', 'Eating out', 'Delivery']);
});

test('the Money hub: Transactions row, What changed with its three rows, no Health block, no Leaks preview', async () => {
  const r = await renderScreen(baseModel());
  expect(r.getByTestId('screen-money')).toBeTruthy();
  expect(r.getByText('Transactions')).toBeTruthy();
  expect(r.getByText('Bank and cash')).toBeTruthy();
  for (const label of ['What changed', 'Leaks', 'Rising']) expect(r.getByText(label)).toBeTruthy();
  expect(r.getAllByText('Compare').length).toBeGreaterThan(0);
  expect(r.queryByText('Health')).toBeNull();
  expect(r.queryByText(/Online purchases/i)).toBeNull();
  expect(r.queryByText('Where did the money go?')).toBeNull();
  expect(r.getByText('Receipts from e-mail')).toBeTruthy();
});

test('each row opens its place', async () => {
  const r = await renderScreen(baseModel());
  for (const [label, route] of [['Transactions', '/money/transactions'], ['Leaks', '/money/leaks'], ['Rising', '/money/rising'], ['Sources', '/settings/sources']] as const) {
    mockPush.mockClear();
    await act(async () => { fireEvent.press(r.getByText(label)); });
    expect(mockPush).toHaveBeenCalledWith(route);
  }
  mockPush.mockClear();
  await act(async () => { fireEvent.press(r.getAllByText('Compare').at(-1)!); });
  expect(mockPush).toHaveBeenCalledWith('/money/compare');
});

test('the Groceries link opens the Products screen of Shopping', async () => {
  const r = await renderScreen(baseModel());
  mockPush.mockClear();
  await act(async () => { fireEvent.press(r.getAllByText('All')[1]); });
  expect(mockPush).toHaveBeenCalledWith('/shopping/products');
});

// Final review I1: in Arabic the delta chip and the donut centre are plain Txt; without an LTR isolate
// the RTL paragraph reorders them to "120 € +" / "312 €". The pixel gate cannot see amount order.
test('in Arabic the delta chip and donut centre keep their amounts in reading order', async () => {
  useSession.setState({ lang: 'ar' });
  mockUseInsights.mockReturnValue({ data: baseModel() });
  const { getByText, getAllByText } = await render(<Insights />);
  expect(getByText(/^⁦\u061c\+١٢٠ يورو⁩ /)).toBeTruthy(); // the sign with the number, the currency word inside the isolate
  // The donut centre is a display-face figure (LtrText, direction ltr) since 24 Sep 2026: no isolate needed.
  for (const el of getAllByText('\u061c٣١٢ يورو')) expect(StyleSheet.flatten(el.props.style).direction).toBe('ltr');
});

// Redesign (prototype insights.html, 24 Sep 2026): a Breakdown card of every budget, then the Trend card.
test('Breakdown ranks every budget under the period total; Trend shows twelve bars with the median chip', async () => {
  const { getByTestId, getAllByTestId, getByText } = await renderScreen(baseModel());
  expect(getByTestId('breakdown')).toBeTruthy();
  expect(getAllByTestId('breakdown-row')).toHaveLength(3);
  expect(getByText('This period')).toBeTruthy();
  expect(getByText('median €594')).toBeTruthy();
  expect(getByText("Oct '25")).toBeTruthy();
});

test('no Trend card without history', async () => {
  const { queryByText } = await renderScreen(baseModel({ trend: null }));
  expect(queryByText('Trend')).toBeNull();
});
