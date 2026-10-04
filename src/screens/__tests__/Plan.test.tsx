import { render, fireEvent, act } from '@testing-library/react-native';
import { Plan } from '../Plan';
import { usePlan, type PlanHubModel } from '@/hooks/usePlan';
import { useSession } from '@/state/session';
import { useOverlay } from '@/state/overlay';
import type { CandidateModel } from '@/components/ConfirmCard';

const mockPush = jest.fn();
jest.mock('expo-router', () => ({ useRouter: () => ({ push: mockPush }) }));
jest.mock('@/hooks/usePlan', () => ({ ...jest.requireActual('@/hooks/usePlan'), usePlan: jest.fn() }));
jest.mock('@/hooks/useHeaderIcons', () => ({ useHeaderIcons: () => [] }));
const mockUsePlan = usePlan as unknown as jest.Mock;
const mockConfirm = jest.fn(async (_v: unknown) => undefined);
const mockDismiss = jest.fn(async (_v: unknown) => undefined);
jest.mock('@/hooks/usePlanWrites', () => ({
  useConfirmCandidate: () => ({ mutateAsync: mockConfirm }),
  useDismissCandidate: () => ({ mutateAsync: mockDismiss }),
}));

function candidate(overrides: Partial<CandidateModel> = {}): CandidateModel {
  return {
    id: 1, name: 'Disney+', initials: 'D', categoryKey: 'abonnementen', categoryLabel: 'Subscriptions',
    amountCents: 899, cadence: 'monthly', cadenceLabel: 'monthly', seenLabel: 'seen 3×, last 11 Sep',
    sure: true, day: 11, seen: [{ date: '2026-09-11', cents: 899 }],
    ...overrides,
  };
}

// Rows in the prototype's own order (3-scan-plan.html Screen/Plan 79-104).
function baseModel(overrides: Partial<PlanHubModel> = {}): PlanHubModel {
  return {
    counts: { fixed: 12, income: 2, senders: 2 },
    preview: [
      candidate({ id: 1, name: 'Disney+' }),
      candidate({ id: 2, name: 'Odido', categoryLabel: 'Subscriptions', seenLabel: 'seen 7×, last 15 Aug' }),
      candidate({ id: 3, name: 'Gemeente Veghel', categoryLabel: 'Housing', sure: false, seenLabel: 'seen 2×, last 1 Jul' }),
    ],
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

// ConfirmCard's collapse is an Animated.timing: fake timers let each test finish it inside act.
beforeEach(() => jest.useFakeTimers());
afterEach(async () => {
  await act(async () => { jest.runOnlyPendingTimers(); });
  jest.useRealTimers();
  useSession.setState({ state: null, lang: 'en' });
  useOverlay.setState({ toast: null, sheet: null });
  mockPush.mockClear();
  mockConfirm.mockClear();
  mockDismiss.mockClear();
});

test('renders the hub: title, count chips, preview cards and the plan list', async () => {
  const { getByTestId, getByText } = await renderScreen(baseModel());
  expect(getByTestId('screen-plan')).toBeTruthy();
  expect(getByText('12 fixed costs')).toBeTruthy();
  expect(getByText('2 income')).toBeTruthy();
  expect(getByText('2 senders')).toBeTruthy();
  expect(getByText('Disney+')).toBeTruthy();
  expect(getByText('View all 14')).toBeTruthy();
  expect(getByText('€ 3.300 on the 24th')).toBeTruthy();
});

test('renders the "Je plan" rows in the prototype order', async () => {
  const { getAllByText } = await renderScreen(baseModel());
  const titles = ['Income', 'Fixed costs', 'Pots & calendar', 'Savings goals', 'Budgets', 'Wishlist', 'Outstanding', 'Contracts'];
  const found = getAllByText(new RegExp(`^(${titles.join('|')})$`)).map((el) => el.children[0]);
  expect(found).toEqual(titles);
});

test('the count chips and "View all" link route to /plan/confirm, the senders chip to ?filter=mail', async () => {
  const { getByText } = await renderScreen(baseModel());
  await fireEvent.press(getByText('View all 14'));
  expect(mockPush).toHaveBeenLastCalledWith('/plan/confirm');
  await fireEvent.press(getByText('12 fixed costs'));
  expect(mockPush).toHaveBeenLastCalledWith('/plan/confirm');
  await fireEvent.press(getByText('2 senders'));
  expect(mockPush).toHaveBeenLastCalledWith('/plan/confirm?filter=mail');
});

test('a plan row routes to its own screen', async () => {
  const { getByText } = await renderScreen(baseModel());
  await fireEvent.press(getByText('Budgets'));
  expect(mockPush).toHaveBeenCalledWith('/plan/budgets');
});

test('confirming a preview card toasts "Confirmed" and dismissing toasts "Dismissed"', async () => {
  useSession.setState({ demo: true }); // the prototype's toast is the demo's; outside demo it says "Nog niet beschikbaar"
  const { getAllByText } = await renderScreen(baseModel());
  await fireEvent.press(getAllByText('Confirm')[0]);
  expect(useOverlay.getState().toast?.text).toBe('Confirmed');
  await fireEvent.press(getAllByText('Dismiss')[0]);
  expect(useOverlay.getState().toast?.text).toBe('Dismissed');
});

test('tapping a preview card name opens the candidate sheet', async () => {
  const { getByText } = await renderScreen(baseModel());
  await fireEvent.press(getByText('Disney+'));
  expect(useOverlay.getState().sheet?.id).toBe('candidate');
  expect(useOverlay.getState().sheet?.props).toMatchObject({ name: 'Disney+' });
});

test('state=empty shows the empty state, no "View all" link, and the first 5 rows reading "Nothing yet" with no route', async () => {
  const { getByTestId, getByText, getAllByText, queryByText } = await renderScreen(baseModel({ empty: true }), 'empty');
  expect(getByTestId('screen-plan-empty')).toBeTruthy();
  expect(getByText('After importing, I will find your fixed costs here.')).toBeTruthy();
  expect(queryByText('View all 14')).toBeNull();
  expect(getByText('Budgets')).toBeTruthy();
  expect(queryByText('Contracts')).toBeNull(); // only the first 5 rows show in the empty state
  expect(getAllByText('Nothing yet')).toHaveLength(5);
  expect(queryByText('€ 3.300 on the 24th')).toBeNull(); // real values are replaced by "Nothing yet"
  await fireEvent.press(getByText('Budgets'));
  expect(mockPush).not.toHaveBeenCalled(); // empty rows aren't pressable (no chevron/route in the prototype)
});

// Tests that assert the demo's own toasts switch demo on; reset it so order never matters.
afterEach(() => useSession.setState({ demo: false }));

// U1: outside demo the hub's cards store the choice (the same mutations as the Confirm screen) and open a real sheet.
test('outside demo Confirm and Dismiss run the plan mutations and say so; the row is not faked away', async () => {
  useSession.setState({ demo: false });
  const model = baseModel({ preview: [candidate({ id: 7, name: 'Disney+', kind: 'income' }), candidate({ id: 8, name: 'Odido' })] });
  const { getAllByText } = await renderScreen(model);
  await fireEvent.press(getAllByText('Confirm')[0]);
  expect(mockConfirm).toHaveBeenCalledWith({ kind: 'income', id: 7 });
  expect(useOverlay.getState().toast?.text).toBe('Confirmed');
  await fireEvent.press(getAllByText('Dismiss')[1]);
  expect(mockDismiss).toHaveBeenCalledWith({ kind: 'commitment', id: 8 });
  expect(useOverlay.getState().toast?.text).toBe('Dismissed');
});

test('a failed write toasts the failure instead of Confirmed', async () => {
  useSession.setState({ demo: false });
  mockConfirm.mockRejectedValueOnce(new Error('disk'));
  const { getAllByText } = await renderScreen(baseModel());
  await fireEvent.press(getAllByText('Confirm')[0]);
  await act(async () => {});
  expect(useOverlay.getState().toast?.text).toBe("Couldn't save. Try again.");
});

test('outside demo the edit sheet opens with the candidate kind and id (so Save is real)', async () => {
  useSession.setState({ demo: false });
  const { getByText } = await renderScreen(baseModel({ preview: [candidate({ id: 5, name: 'Disney+', kind: 'commitment' })] }));
  await fireEvent.press(getByText('Disney+'));
  expect(useOverlay.getState().sheet?.props).toMatchObject({ kind: 'commitment', id: 5, confirmed: false });
});
