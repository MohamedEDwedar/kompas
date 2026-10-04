import { render, fireEvent } from '@testing-library/react-native';
import { Plan } from '../Plan';
import { usePlan, type PlanHubModel } from '@/hooks/usePlan';
import { useSession } from '@/state/session';

const mockPush = jest.fn();
jest.mock('expo-router', () => ({ useRouter: () => ({ push: mockPush }) }));
jest.mock('@/hooks/usePlan', () => ({ ...jest.requireActual('@/hooks/usePlan'), usePlan: jest.fn() }));
jest.mock('@/hooks/useHeaderIcons', () => ({ useHeaderIcons: () => [] }));
const mockUsePlan = usePlan as unknown as jest.Mock;

// Rows in the prototype's own order (3-scan-plan.html Screen/Plan 79-104).
function baseModel(overrides: Partial<PlanHubModel> = {}): PlanHubModel {
  return {
    rows: [
      { key: 'income', label: 'Income', icon: 'cash', colorKey: 'inkomen', value: '€ 3.300 on the 24th', route: '/plan/income' },
      { key: 'fixed', label: 'Fixed costs', icon: 'bank', colorKey: 'wonen', value: '€ 1.830 per month, 14 items', route: '/plan/fixed' },
      { key: 'provisions', label: 'Pots & calendar', icon: 'plan', colorKey: 'potjes', value: '€ 165 per month set aside', route: '/plan/provisions' },
      { key: 'goals', label: 'Savings goals', icon: 'star', colorKey: 'sparen', value: 'Buffer 32 %', route: '/plan/goals' },
      { key: 'budgets', label: 'Budgets', icon: 'scale', colorKey: 'brand', value: '€ 1.120 per period', route: '/plan/budgets' },
      { key: 'wishlist', label: 'Wishlist', icon: 'bookmark', colorKey: 'bezorgd', value: '€ 329 parked', route: '/plan/wishlist' },
      { key: 'liabilities', label: 'Outstanding', icon: 'tx', colorKey: 'openstaand', value: '€ 412', route: '/plan/outstanding' },
      { key: 'contracts', label: 'Contracts', icon: 'file', colorKey: 'contracten', value: 'Energy ends 1 Mar', route: '/plan/contracts' },
    ],
    empty: false,
    ...overrides,
  };
}

function renderScreen(model: PlanHubModel | undefined, state: string | null = null) {
  useSession.setState({ state, lang: 'en' });
  mockUsePlan.mockReturnValue({ data: model });
  return render(<Plan />);
}

afterEach(() => {
  useSession.setState({ state: null, lang: 'en', demo: false });
  mockPush.mockClear();
});

test('renders the hub: title and the plan list; no "To confirm" section, cards or count chips (auto-record)', async () => {
  const { getByTestId, getByText, queryByText } = await renderScreen(baseModel());
  expect(getByTestId('screen-plan')).toBeTruthy();
  expect(getByText('Your plan')).toBeTruthy();
  expect(getByText('€ 3.300 on the 24th')).toBeTruthy();
  expect(queryByText('To confirm')).toBeNull();
  expect(queryByText(/to confirm|View all|Confirm/)).toBeNull();
});

test('renders the "Je plan" rows in the prototype order', async () => {
  const { getAllByText } = await renderScreen(baseModel());
  const titles = ['Income', 'Fixed costs', 'Pots & calendar', 'Savings goals', 'Budgets', 'Wishlist', 'Outstanding', 'Contracts'];
  const found = getAllByText(new RegExp(`^(${titles.join('|')})$`)).map((el) => el.children[0]);
  expect(found).toEqual(titles);
});

test('a plan row routes to its own screen', async () => {
  const { getByText } = await renderScreen(baseModel());
  await fireEvent.press(getByText('Budgets'));
  expect(mockPush).toHaveBeenCalledWith('/plan/budgets');
});

test('state=empty shows the empty state and the first 5 rows reading "Nothing yet" with no route', async () => {
  const { getByTestId, getByText, getAllByText, queryByText } = await renderScreen(baseModel({ empty: true }), 'empty');
  expect(getByTestId('screen-plan-empty')).toBeTruthy();
  expect(getByText('After importing, I will find your fixed costs here.')).toBeTruthy();
  expect(queryByText('To confirm')).toBeNull();
  expect(getByText('Budgets')).toBeTruthy();
  expect(queryByText('Contracts')).toBeNull(); // only the first 5 rows show in the empty state
  expect(getAllByText('Nothing yet')).toHaveLength(5);
  expect(queryByText('€ 3.300 on the 24th')).toBeNull(); // real values are replaced by "Nothing yet"
  await fireEvent.press(getByText('Budgets'));
  expect(mockPush).not.toHaveBeenCalled(); // empty rows aren't pressable (no chevron/route in the prototype)
});
