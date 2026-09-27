import { render, fireEvent } from '@testing-library/react-native';
import { PlanIncome } from '../PlanIncome';
import { useIncome, type IncomeModel } from '@/hooks/useIncome';
import { useOverlay } from '@/state/overlay';
import { useSession } from '@/state/session';

const mockBack = jest.fn();
jest.mock('expo-router', () => ({ useRouter: () => ({ back: mockBack }) }));
jest.mock('@/hooks/useIncome', () => ({ useIncome: jest.fn() }));
const mockUseIncome = useIncome as unknown as jest.Mock;

// A Text's rendered `children` can mix a literal `false` (a skipped conditional, e.g. KvRow's unused
// `bold` slot) with the real string — flatten and drop non-strings rather than assume a plain string.
function textOf(node: { props: { children?: unknown } }): string {
  const c = node.props.children;
  return (Array.isArray(c) ? c : [c]).filter((x) => typeof x === 'string' || typeof x === 'number').join('');
}

const MODEL: IncomeModel = {
  meta: '€ 3.300 per month · payday the 24th',
  sources: [
    { id: 1, name: 'Salary · Employer B.V.', initials: 'WB', meta: 'monthly, 24th', amountCents: 330000, amountMuted: false, primary: true, confirmed: true },
    { id: 2, name: 'Holiday allowance', initials: 'VG', meta: 'yearly, May', amountCents: 196000, amountMuted: false, primary: false, confirmed: true },
    { id: 3, name: '13th month', initials: '13', meta: 'yearly, December · not confirmed', amountCents: 245000, amountMuted: true, primary: false, confirmed: false },
  ],
  seen: [
    { date: '2026-08-24', cents: 330000 },
    { date: '2026-07-24', cents: 245000 },
    { date: '2026-06-24', cents: 245000 },
    { date: '2026-05-24', cents: 441000 },
  ],
};

function renderScreen(model: IncomeModel | undefined) {
  useSession.setState({ lang: 'en' });
  useOverlay.setState({ sheet: null, dialog: null, toast: null });
  mockUseIncome.mockReturnValue({ data: model });
  return render(<PlanIncome />);
}

test('renders the title, meta and every source row, in the prototype order', async () => {
  const { getByTestId, getByText, getAllByText } = await renderScreen(MODEL);
  expect(getByTestId('screen-plan-income')).toBeTruthy();
  expect(getByText('Income')).toBeTruthy();
  expect(getByText('€ 3.300 per month · payday the 24th')).toBeTruthy();
  const names = getAllByText(/Salary|Holiday allowance|13th month/).map(textOf);
  expect(names).toEqual(['Salary · Employer B.V.', 'Holiday allowance', '13th month']);
  // Only the primary (monthly, salarisdag) source carries the "payday" chip.
  expect(getByText('payday')).toBeTruthy();
  expect(getByText('+ € 3.300,00')).toBeTruthy();
  expect(getByText('+ € 2.450,00')).toBeTruthy();
});

test('the Seen list shows every row, most recent first', async () => {
  const { getAllByText } = await renderScreen(MODEL);
  const dates = getAllByText(/24 Aug|24 Jul|24 Jun|24 May/).map(textOf);
  expect(dates).toEqual(['24 Aug', '24 Jul', '24 Jun', '24 May']);
});

test('the Add link opens the income sheet', async () => {
  const { getByText } = await renderScreen(MODEL);
  await fireEvent.press(getByText('Add'));
  expect(useOverlay.getState().sheet?.id).toBe('income');
});

test('a source row also opens the income sheet', async () => {
  const { getByText } = await renderScreen(MODEL);
  await fireEvent.press(getByText('Holiday allowance'));
  expect(useOverlay.getState().sheet?.id).toBe('income');
});

test('back button returns to Plan', async () => {
  const { getByText } = await renderScreen(MODEL);
  await fireEvent.press(getByText('Plan'));
  expect(mockBack).toHaveBeenCalled();
});

test('renders nothing while the model is still loading', async () => {
  const { queryByTestId } = await renderScreen(undefined);
  expect(queryByTestId('screen-plan-income')).toBeNull();
});

// Phase 2: outside demo the sheet opens on the row it edits.
test('outside demo a source row opens the income sheet with that source', async () => {
  const edit = { id: 2, label: 'Vakantiegeld', amountCents: 196000, cadence: 'yearly' as const, dayOfMonth: null, month: 5, isPrimary: false };
  const model = { ...MODEL, sources: MODEL.sources.map((s) => (s.id === 2 ? { ...s, edit } : s)) };
  useSession.setState({ demo: false });
  const { getByText } = await renderScreen(model);
  await fireEvent.press(getByText('Holiday allowance'));
  expect(useOverlay.getState().sheet).toEqual(expect.objectContaining({ id: 'income', props: { edit } }));
});
