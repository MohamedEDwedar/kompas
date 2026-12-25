import { render, fireEvent } from '@testing-library/react-native';
import { Plan } from '../Plan';
import { usePlan, type PlanHubModel } from '@/hooks/usePlan';
import { useSession } from '@/state/session';
import { useOverlay } from '@/state/overlay';
import { useDue } from '@/hooks/useDue';
import { useToday } from '@/hooks/useToday';
import { isolateAmounts } from '@/i18n';
import { formatCents } from '@/lib/money';
import { arText } from '@/test-utils/arabic';

const mockPush = jest.fn();
jest.mock('expo-router', () => ({ usePathname: () => '/', useRouter: () => ({ push: mockPush }) }));
jest.mock('@/hooks/usePlan', () => ({ ...jest.requireActual('@/hooks/usePlan'), usePlan: jest.fn() }));
jest.mock('@/hooks/useUnreadAlertCount', () => ({ useUnreadAlertCount: () => 0 }));
jest.mock('@/hooks/useDue', () => ({ useDue: jest.fn() }));
jest.mock('@/hooks/useToday', () => ({ useToday: jest.fn() }));
let mockLine: { kind: string; text: string } | null = null;
jest.mock('@/hooks/useBalanceLine', () => ({ useBalanceLine: () => ({ line: mockLine, noHousehold: false }) }));
const mockUsePlan = usePlan as unknown as jest.Mock;
const mockUseDue = useDue as unknown as jest.Mock;
const mockUseToday = useToday as unknown as jest.Mock;

// Rows in the order of design/reference/en/plan.png (Clarity C6). The values of the first two are the screen's.
function baseModel(overrides: Partial<PlanHubModel> = {}): PlanHubModel {
  return {
    rows: [
      { key: 'left', label: 'Left to spend', icon: 'sun', colorKey: 'brand', value: '', route: null },
      { key: 'due', label: 'Due', icon: 'calendar', colorKey: 'potjes', value: '', route: '/plan/due' },
      { key: 'income', label: 'Income', icon: 'cash', colorKey: 'inkomen', value: '€ 3.300 on the 24th', route: '/plan/income' },
      { key: 'fixed', label: 'Fixed costs', icon: 'bank', colorKey: 'wonen', value: '€ 1.830 per month, 14 items', route: '/plan/fixed' },
      { key: 'liabilities', label: 'Outstanding', icon: 'tx', colorKey: 'openstaand', value: '€ 412', route: '/plan/outstanding' },
      { key: 'budgets', label: 'Budgets', icon: 'scale', colorKey: 'brand', value: '€ 1.120 per period', route: '/plan/budgets' },
      { key: 'savings', label: 'Savings', icon: 'star', colorKey: 'sparen', value: 'Buffer 32 %', route: '/plan/savings' },
      { key: 'shared', label: 'Shared', icon: 'users', colorKey: 'vers', value: '', route: '/plan/shared' },
      { key: 'wishlist', label: 'Wishes', icon: 'bookmark', colorKey: 'bezorgd', value: '€ 384 in wishes', route: '/plan/wishlist' },
    ],
    empty: false,
    ...overrides,
  };
}

const TODAY = { hero: { safeCents: 30930, perDayEuros: 28, negative: false } };
function renderScreen(model: PlanHubModel | undefined, state: string | null = null, today: unknown = TODAY) {
  useSession.setState({ state, lang: 'en' });
  mockUsePlan.mockReturnValue({ data: model });
  mockUseDue.mockReturnValue({ data: { periodDueCents: 2700 } });
  mockUseToday.mockReturnValue({ data: today });
  return render(<Plan />);
}

beforeEach(() => { mockLine = { kind: 'owed', text: 'Sara owes you € 86,40' }; });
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

test('the nine rows in the frame\'s order (by rendered text order), the afford button first', async () => {
  const { getAllByText, getByText } = await renderScreen(baseModel());
  const titles = ['Left to spend', 'Due', 'Income', 'Fixed costs', 'Outstanding', 'Budgets', 'Savings', 'Shared', 'Wishes'];
  const found = getAllByText(new RegExp(`^(${titles.join('|')})$`)).map((el) => el.children[0]);
  expect(found).toEqual(titles);
  expect(getByText('Sara owes you € 86,40')).toBeTruthy();
  await fireEvent.press(getByText('Can I afford it?'));
  expect(useOverlay.getState().sheet).toEqual(expect.objectContaining({ id: 'check' }));
});

test('Shared has the sentence of the balance as its value; nothing before anything was shared, and no net without its amount', async () => {
  const value = async () => { const r = await renderScreen(baseModel()); const found = r.queryByText(/owes you|even|Net/); await r.unmount(); return found?.children[0] ?? null; };
  expect(await value()).toBe('Sara owes you € 86,40');
  mockLine = { kind: 'even', text: "You're even" };
  expect(await value()).toBe("You're even");
  mockLine = { kind: 'net', text: 'Net balance' };
  expect(await value()).toBeNull();
  mockLine = null;
  expect(await value()).toBeNull();
});

test('Shared opens Plan > Shared', async () => {
  const { getByText } = await renderScreen(baseModel());
  await fireEvent.press(getByText('Shared'));
  expect(mockPush).toHaveBeenCalledWith('/plan/shared');
});

test('a plan row routes to its own screen', async () => {
  const { getByText } = await renderScreen(baseModel());
  await fireEvent.press(getByText('Budgets'));
  expect(mockPush).toHaveBeenCalledWith('/plan/budgets');
});

test('state=empty shows the empty state and the four rows (Income, Fixed costs, Savings, Budgets) reading "Nothing yet" with no route', async () => {
  const { getByTestId, getByText, getAllByText, queryByText } = await renderScreen(baseModel({ empty: true }), 'empty');
  expect(getByTestId('screen-plan-empty')).toBeTruthy();
  expect(getByText('After importing, I will find your fixed costs here.')).toBeTruthy();
  expect(queryByText('To confirm')).toBeNull();
  expect(getByText('Budgets')).toBeTruthy();
  expect(getAllByText('Nothing yet')).toHaveLength(4);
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
  ['Due', '/plan/due'], ['Income', '/plan/income'], ['Fixed costs', '/plan/fixed'], ['Outstanding', '/plan/outstanding'],
  ['Budgets', '/plan/budgets'], ['Savings', '/plan/savings'], ['Shared', '/plan/shared'], ['Wishes', '/plan/wishlist'],
])('the %s row opens %s', async (label, route) => {
  const { getByText } = await renderScreen(baseModel());
  await fireEvent.press(getByText(label));
  expect(mockPush).toHaveBeenCalledWith(route);
});

// Clarity C6: two rows show figures of other screens, taken from those screens' own reads so they cannot differ.
test.each([
  ['en', '€309.30', '€27 this period'], ['nl', '€ 309,30', '€ 27 deze periode'], ['ar', isolateAmounts(formatCents(30930, { lang: 'ar' }), 'ar'), arText('⁦٢٧ يورو⁩ هذه الفترة')],
] as const)('Left to spend is Today\'s figure and Due the Due page\'s (%s)', async (lang, left, due) => {
  mockUsePlan.mockReturnValue({ data: baseModel() });
  mockUseDue.mockReturnValue({ data: { periodDueCents: 2700 } });
  mockUseToday.mockReturnValue({ data: TODAY });
  useSession.setState({ lang, state: null });
  const r = await render(<Plan />);
  expect(r.getByText(left)).toBeTruthy();
  expect(r.getByText(due)).toBeTruthy();
});

test('Left to spend opens its explanation, not a page', async () => {
  useOverlay.setState({ sheet: null });
  const { getByText } = await renderScreen(baseModel());
  await fireEvent.press(getByText('Left to spend'));
  expect(useOverlay.getState().sheet).toMatchObject({ id: 'explain', props: { kind: 'left' } });
  expect(mockPush).not.toHaveBeenCalled();
});

test('without a payday Left to spend is a dash, as on Today, and opens nothing', async () => {
  useOverlay.setState({ sheet: null });
  const { getByText } = await renderScreen(baseModel(), null, { hero: null });
  expect(getByText('—')).toBeTruthy();
  await fireEvent.press(getByText('Left to spend'));
  expect(useOverlay.getState().sheet).toBeNull();
  expect(mockPush).not.toHaveBeenCalled();
});

// Review of Task 11, M-1: a new phone with an income and a payday, but no transaction yet. Today shows its checklist and withholds the figure.
test('while Today is in its first run Left to spend is a dash too, though the model has a figure', async () => {
  useOverlay.setState({ sheet: null });
  const { getByText, queryByText } = await renderScreen(baseModel(), null, { ...TODAY, setup: true });
  expect(getByText('—')).toBeTruthy();
  expect(queryByText('€309.30')).toBeNull();
  await fireEvent.press(getByText('Left to spend'));
  expect(useOverlay.getState().sheet).toBeNull();
});

test('the empty hub lists its rows in the frame\'s own order, Savings before Budgets', async () => {
  const { getAllByText } = await renderScreen(baseModel({ empty: true }), 'empty');
  expect(getAllByText(/^(Income|Fixed costs|Savings|Budgets)$/).map((el) => el.children[0])).toEqual(['Income', 'Fixed costs', 'Savings', 'Budgets']);
});
