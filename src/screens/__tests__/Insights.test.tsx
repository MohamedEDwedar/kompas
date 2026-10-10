import { StyleSheet } from 'react-native';
import { render } from '@testing-library/react-native';
import { Insights } from '../Insights';
import { useInsights, type InsightsModel } from '@/hooks/useInsights';
import { useSession } from '@/state/session';

jest.mock('expo-router', () => ({ usePathname: () => '/', useRouter: () => ({ push: jest.fn() }) }));
jest.mock('@/hooks/useInsights', () => ({ useInsights: jest.fn() }));
let mockNarration: { text: string; chip: string } | null = null;
jest.mock('@/hooks/useNarration', () => ({ useNarration: () => ({ data: mockNarration }) }));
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
    leaks: [
      { key: 'coffee-company', name: 'Coffee Company', meta: '9 visits · median € 4.20', totalCents: 3800, series: [3, 5, 4, 6, 7, 9], colorKey: 'koffie' },
      { key: 'thuisbezorgd', name: 'Thuisbezorgd', meta: '3 orders · median € 14.50', totalCents: 4400, series: [2, 1, 3, 2, 4, 3], colorKey: 'bezorgd' },
      { key: 'snacks-drank-op-bonnen', name: 'Snacks & drink on receipts', meta: '12 receipts · 23 % of groceries', totalCents: 7100, series: [50, 55, 48, 62, 66, 71], colorKey: 'uiteten' },
    ],
    health: [
      { value: '6 %', label: 'Savings rate', meaning: 'share of income that went to savings', tone: 'up', glyph: 'up', series: [2, 3, 4, 5, 6], colorKey: 'inkomen' },
      { value: '0,4 mnd', label: 'Buffer', meaning: 'months of fixed costs your buffer covers', tone: 'up', glyph: 'up', series: [0, 0.1, 0.2, 0.3, 0.4], colorKey: 'sparen' },
      { value: '75 %', label: 'Fixed costs', meaning: 'share of income that is fixed', tone: 'flat', glyph: 'flat', series: [72, 74, 75, 75, 75], colorKey: 'wonen' },
      { value: '18 %', label: 'Discretionary', meaning: 'share of income spent freely', tone: 'up', glyph: 'down', series: [24, 22, 21, 19, 18], colorKey: 'uiteten' },
    ],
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

test('outside demo: no basket line or narration, and empty leaks/health read "Nothing yet"', async () => {
  const { queryByText, getAllByText } = await renderScreen(baseModel({ leaks: [], health: [] }), false);
  expect(queryByText('Lidl €2.14 · AH €2.47 · Jumbo €2.31 average per item')).toBeNull();
  expect(queryByText(/Your variable spending was €642/)).toBeNull();
  expect(getAllByText('Nothing yet')).toHaveLength(3);
});

test('in demo the basket line and narration show as in the prototype', async () => {
  const { getByText } = await renderScreen(baseModel());
  expect(getByText('Lidl €2.14 · AH €2.47 · Jumbo €2.31 average per item')).toBeTruthy();
  expect(getByText(/Your variable spending was €642/)).toBeTruthy();
});

test('renders the headline, tab-root testID and section links', async () => {
  const { getByTestId, getByText } = await renderScreen(baseModel());
  expect(getByTestId('screen-insights')).toBeTruthy();
  expect(getByText('€642')).toBeTruthy();
  expect(getByText('+€120 compared with last period')).toBeTruthy();
});

test('bar pairs render in the model order (Staples, Eating out, Delivery)', async () => {
  const { getAllByText } = await renderScreen(baseModel());
  const found = getAllByText(/^(Staples|Eating out|Delivery)$/).map((el) => el.children[0]);
  // Once in the Breakdown legend, then once in the bar pairs: both in model order.
  expect(found).toEqual(['Staples', 'Eating out', 'Delivery', 'Staples', 'Eating out', 'Delivery']);
});

test('leak preview renders the first three rows in the model order', async () => {
  const { getAllByText } = await renderScreen(baseModel());
  const found = getAllByText(/^(Coffee Company|Thuisbezorgd|Snacks & drink on receipts)$/).map((el) => el.children[0]);
  expect(found).toEqual(['Coffee Company', 'Thuisbezorgd', 'Snacks & drink on receipts']);
});

test('health figure renders the four cards in the model order', async () => {
  const { getAllByText } = await renderScreen(baseModel());
  const found = getAllByText(/^(Savings rate|Buffer|Fixed costs|Discretionary)$/).map((el) => el.children[0]);
  expect(found).toEqual(['Savings rate', 'Buffer', 'Fixed costs', 'Discretionary']);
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

test('outside demo the Health card explains an empty strip: no payday, then no booking yet', async () => {
  const { getByText, rerender } = await renderScreen(baseModel({ health: [], healthEmpty: 'payday' }), false);
  expect(getByText('Set your payday to see your financial health')).toBeTruthy();
  mockUseInsights.mockReturnValue({ data: baseModel({ health: [], healthEmpty: 'data' }) });
  await rerender(<Insights />);
  expect(getByText('Your health appears after your first bank import or sync.')).toBeTruthy();
});
