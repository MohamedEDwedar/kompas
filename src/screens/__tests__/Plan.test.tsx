import { render, fireEvent } from '@testing-library/react-native';
import { Plan } from '../Plan';
import { usePlan, type PlanHubModel } from '@/hooks/usePlan';
import { useSession } from '@/state/session';
import { useOverlay } from '@/state/overlay';

const mockPush = jest.fn();
jest.mock('expo-router', () => ({ usePathname: () => '/', useRouter: () => ({ push: mockPush }) }));
jest.mock('@/hooks/usePlan', () => ({ ...jest.requireActual('@/hooks/usePlan'), usePlan: jest.fn() }));
jest.mock('@/hooks/useUnreadAlertCount', () => ({ useUnreadAlertCount: () => 0 }));
const mockUsePlan = usePlan as unknown as jest.Mock;

// Rows in C2's final order (design/reference/en/plan.png).
function baseModel(overrides: Partial<PlanHubModel> = {}): PlanHubModel {
  return {
    rows: [
      { key: 'income', label: 'Income', icon: 'cash', colorKey: 'inkomen', value: '€ 3.300 on the 24th', route: '/plan/income' },
      { key: 'fixed', label: 'Fixed costs', icon: 'bank', colorKey: 'wonen', value: '€ 1.830 per month, 14 items', route: '/plan/fixed' },
      { key: 'provisions', label: 'Yearly fixed costs', icon: 'plan', colorKey: 'potjes', value: '€ 165 per month', route: '/plan/provisions' },
      { key: 'liabilities', label: 'Outstanding', icon: 'tx', colorKey: 'openstaand', value: '€ 412', route: '/plan/outstanding' },
      { key: 'budgets', label: 'Budgets', icon: 'scale', colorKey: 'brand', value: '€ 1.120 per period', route: '/plan/budgets' },
      { key: 'goals', label: 'Savings', icon: 'star', colorKey: 'sparen', value: 'Buffer 32 %', route: '/plan/goals' },
      { key: 'health', label: 'Health', icon: 'heart', colorKey: 'inkomen', value: 'Savings rate 6 %', route: '/plan/health' },
      { key: 'shared', label: 'Shared', icon: 'users', colorKey: 'vers', value: 'Sara owes you € 86,40', route: '/plan/shared' },
      { key: 'wishlist', label: 'Wishes', icon: 'bookmark', colorKey: 'bezorgd', value: '€ 384 in wishes', route: '/plan/wishlist' },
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

test('the nine rows in C2 order (by rendered text order), the afford button first', async () => {
  const { getAllByText, getByText } = await renderScreen(baseModel());
  const titles = ['Income', 'Fixed costs', 'Yearly fixed costs', 'Outstanding', 'Budgets', 'Savings', 'Health', 'Shared', 'Wishes'];
  const found = getAllByText(new RegExp(`^(${titles.join('|')})$`)).map((el) => el.children[0]);
  expect(found).toEqual(titles);
  expect(getByText('Sara owes you € 86,40')).toBeTruthy();
  await fireEvent.press(getByText('Can I afford it?'));
  expect(useOverlay.getState().sheet).toEqual(expect.objectContaining({ id: 'check' }));
});

test('Shared opens Plan > Shared, Health opens Plan > Health', async () => {
  const { getByText } = await renderScreen(baseModel());
  await fireEvent.press(getByText('Shared'));
  expect(mockPush).toHaveBeenCalledWith('/plan/shared');
  await fireEvent.press(getByText('Health'));
  expect(mockPush).toHaveBeenCalledWith('/plan/health');
});

test('a plan row routes to its own screen', async () => {
  const { getByText } = await renderScreen(baseModel());
  await fireEvent.press(getByText('Budgets'));
  expect(mockPush).toHaveBeenCalledWith('/plan/budgets');
});

test('state=empty shows the empty state and the five rows (Income, Fixed costs, Yearly fixed costs, Savings, Budgets) reading "Nothing yet" with no route', async () => {
  const { getByTestId, getByText, getAllByText, queryByText } = await renderScreen(baseModel({ empty: true }), 'empty');
  expect(getByTestId('screen-plan-empty')).toBeTruthy();
  expect(getByText('After importing, I will find your fixed costs here.')).toBeTruthy();
  expect(queryByText('To confirm')).toBeNull();
  expect(getByText('Budgets')).toBeTruthy();
  expect(getAllByText('Nothing yet')).toHaveLength(5);
  expect(queryByText('Outstanding')).toBeNull();
  expect(queryByText('Can I afford it?')).toBeNull(); // only the populated hub has the button (plan-empty.png)
  await fireEvent.press(getByText('Add a source'));
  expect(mockPush).toHaveBeenCalledWith('/settings/sources');
  mockPush.mockClear();
  expect(queryByText('€ 3.300 on the 24th')).toBeNull(); // real values are replaced by "Nothing yet"
  await fireEvent.press(getByText('Budgets'));
  expect(mockPush).not.toHaveBeenCalled(); // empty rows aren't pressable (no chevron/route in the prototype)
});

test.each([
  ['Income', '/plan/income'], ['Fixed costs', '/plan/fixed'], ['Yearly fixed costs', '/plan/provisions'], ['Outstanding', '/plan/outstanding'],
  ['Budgets', '/plan/budgets'], ['Savings', '/plan/goals'], ['Health', '/plan/health'], ['Shared', '/plan/shared'], ['Wishes', '/plan/wishlist'],
])('the %s row opens %s', async (label, route) => {
  const { getByText } = await renderScreen(baseModel());
  await fireEvent.press(getByText(label));
  expect(mockPush).toHaveBeenCalledWith(route);
});
