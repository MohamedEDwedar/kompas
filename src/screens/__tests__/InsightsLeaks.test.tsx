import { render } from '@testing-library/react-native';
import { InsightsLeaks } from '../InsightsLeaks';
import { useLeaks, type LeaksModel } from '@/hooks/useLeaks';
import { useSession } from '@/state/session';

jest.mock('expo-router', () => ({ useRouter: () => ({ back: jest.fn(), canGoBack: () => true }) }));
jest.mock('@/hooks/useLeaks', () => ({ useLeaks: jest.fn() }));
const mockUseLeaks = useLeaks as unknown as jest.Mock;

const MODEL: LeaksModel = {
  totalCents: 21400,
  rows: [
    { key: 'coffee-company', name: 'Coffee Company', meta: '9 visits · median € 4.20', totalCents: 3800, series: [3, 5, 4, 6, 7, 9], colorKey: 'koffie' },
    { key: 'thuisbezorgd', name: 'Thuisbezorgd', meta: '3 orders · median € 14.50', totalCents: 4400, series: [2, 1, 3, 2, 4, 3], colorKey: 'bezorgd' },
    { key: 'snacks-drank-op-bonnen', name: 'Snacks & drink on receipts', meta: '12 receipts · 23 % of groceries', totalCents: 7100, series: [50, 55, 48, 62, 66, 71], colorKey: 'uiteten' },
    { key: 'bakkerij-van-dijk', name: 'Bakkerij Van Dijk', meta: '6 visits · median € 4.20', totalCents: 2500, series: [2, 3, 3, 4, 5, 6], colorKey: 'kleding' },
    { key: 'parkeren', name: 'Parking', meta: '8× · median € 4.50', totalCents: 3600, series: [4, 3, 5, 6, 7, 8], colorKey: 'vervoer' },
  ],
};

function renderScreen() {
  useSession.setState({ lang: 'en' });
  mockUseLeaks.mockReturnValue({ data: MODEL });
  return render(<InsightsLeaks />);
}

afterEach(() => useSession.setState({ lang: 'en', demo: false }));

test('renders the five leak rows in the fixture order', async () => {
  const { getByTestId, getAllByText } = await renderScreen();
  expect(getByTestId('screen-insights-leaks')).toBeTruthy();
  const found = getAllByText(/^(Coffee Company|Thuisbezorgd|Snacks & drink on receipts|Bakkerij Van Dijk|Parking)$/).map((el) => el.children[0]);
  expect(found).toEqual(['Coffee Company', 'Thuisbezorgd', 'Snacks & drink on receipts', 'Bakkerij Van Dijk', 'Parking']);
});

test('outside demo the intro is composed over the real total, and no leaks read "Nothing yet"', async () => {
  useSession.setState({ lang: 'en', demo: false });
  mockUseLeaks.mockReturnValue({ data: { totalCents: 5300, rows: [] } });
  const { getByText } = await render(<InsightsLeaks />);
  expect(getByText('Small, frequently recurring expenses. €53 together this period.')).toBeTruthy();
  expect(getByText('Nothing yet')).toBeTruthy();
});

test('in demo the intro stays the prototype literal', async () => {
  useSession.setState({ demo: true });
  const { getByText } = await renderScreen();
  expect(getByText('Small, frequently recurring expenses. €214 together this period.')).toBeTruthy();
});

test('the rule line states the engine thresholds', async () => {
  const { getByText } = await renderScreen();
  expect(getByText(/^Small, frequent spending at one shop \(6\+ visits, usually €15 or less\), or 3\+ visits for Coffee & snacks/)).toBeTruthy();
});

test('the back label reads Money', async () => {
  const { getByText } = await renderScreen();
  expect(getByText('Money')).toBeTruthy();
});
