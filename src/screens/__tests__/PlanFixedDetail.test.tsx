import { render, fireEvent, act } from '@testing-library/react-native';
import { PlanFixedDetail } from '../PlanFixedDetail';
import { useFixedDetail, type FixedDetailModel } from '@/hooks/useFixedDetail';
import { useOverlay } from '@/state/overlay';
import { useSession } from '@/state/session';

const mockPush = jest.fn();
const mockBack = jest.fn();
const mockReplace = jest.fn();
jest.mock('expo-router', () => ({ useRouter: () => ({ push: mockPush, back: mockBack, replace: mockReplace }) }));
jest.mock('@/hooks/useFixedDetail', () => ({ useFixedDetail: jest.fn() }));
// Phase 2: outside demo "Niet meer actief" writes through the plan mutation.
const mockDeactivate = jest.fn(async (_id: unknown) => undefined);
jest.mock('@/hooks/usePlanWrites', () => ({ useDeactivateCommitment: () => ({ mutateAsync: mockDeactivate }) }));
const mockUseFixedDetail = useFixedDetail as unknown as jest.Mock;

beforeEach(() => jest.useFakeTimers()); // showToast's 2500ms auto-hide
afterEach(() => jest.useRealTimers());

// A Text's rendered `children` can mix a literal `false` (a skipped conditional, e.g. KvRow's unused
// `bold` slot) with the real string — flatten and drop non-strings rather than assume a plain string.
function textOf(node: { props: { children?: unknown } }): string {
  const c = node.props.children;
  return (Array.isArray(c) ? c : [c]).filter((x) => typeof x === 'string' || typeof x === 'number').join('');
}

const MODEL: FixedDetailModel = {
  label: 'Rent',
  initials: 'HW',
  inactiveTitle: 'Rent no longer active?',
  inactiveToast: 'Rent set to inactive',
  provider: 'Housing association',
  meta: 'Housing association · monthly, 24th',
  amountCents: 115000,
  status: { text: 'expected 24 Sep', tone: 'fine' },
  categoryKey: 'wonen',
  categoryLabel: 'Housing',
  series: [1100, 1100, 1150],
  seriesCaption: '12 months · € 1.100 → € 1.150 since July (+ 4.5 %)',
  history: [
    { date: '24 Aug', amountCents: 115000 },
    { date: '24 Jul', amountCents: 115000 },
    { date: '24 Jun', amountCents: 110000 },
  ],
  contract: { label: 'Rental contract', sub: 'indefinite · 1 month notice' },
  candidate: { name: 'Huur', amountCents: 115000, cadence: 'monthly', day: 24, categoryLabel: 'Wonen', categoryKey: 'wonen', seen: [] },
};

function renderScreen(model: FixedDetailModel | null | undefined) {
  useSession.setState({ lang: 'en' });
  useOverlay.setState({ sheet: null, dialog: null, toast: null });
  mockUseFixedDetail.mockReturnValue({ data: model });
  return render(<PlanFixedDetail id={1} />);
}

test('renders identity, amount card, chart caption, contract row and history, in the prototype order', async () => {
  const { getByTestId, getByText, getAllByText } = await renderScreen(MODEL);
  expect(getByTestId('screen-plan-fixed-detail')).toBeTruthy();
  expect(getByText('Rent')).toBeTruthy();
  expect(getByText('Housing association · monthly, 24th')).toBeTruthy();
  // "€ 1.150,00" also shows twice more in the history list (24 Aug, 24 Jul below) — 3 in total.
  expect(getAllByText('€ 1.150,00')).toHaveLength(3);
  expect(getByText('expected 24 Sep')).toBeTruthy();
  expect(getByText('Housing')).toBeTruthy(); // category chip
  expect(getByText(MODEL.seriesCaption)).toBeTruthy();
  expect(getByText('Rental contract')).toBeTruthy();
  expect(getByText('indefinite · 1 month notice')).toBeTruthy();
  const historyDates = getAllByText(/24 Aug|24 Jul|24 Jun/).map(textOf);
  expect(historyDates).toEqual(['24 Aug', '24 Jul', '24 Jun']);
});

test('an unknown commitment (null model) keeps the back header and shows a not-found state with one button', async () => {
  const { getByTestId, getByText, queryByText } = await renderScreen(null);
  expect(getByTestId('screen-plan-fixed-detail')).toBeTruthy();
  expect(getByText('This fixed cost was not found.')).toBeTruthy();
  expect(queryByText('Edit')).toBeNull();
  await fireEvent.press(getByText('Fixed costs'));
  expect(mockBack).toHaveBeenCalled();
  await fireEvent.press(getByText('To fixed costs'));
  expect(mockReplace).toHaveBeenCalledWith('/plan/fixed');
});

test('Edit opens the candidate sheet; the contract row navigates to Contracts', async () => {
  const { getByText } = await renderScreen(MODEL);
  await fireEvent.press(getByText('Edit'));
  expect(useOverlay.getState().sheet?.id).toBe('candidate');
  // Outside demo (the default here) the sheet edits this commitment, not the demo's Disney+.
  expect(useOverlay.getState().sheet?.props).toEqual({ ...MODEL.candidate, kind: 'commitment', id: 1, confirmed: true });
  await fireEvent.press(getByText('Rental contract'));
  expect(mockPush).toHaveBeenCalledWith('/plan/contracts');
});

test('No longer active opens the inactive dialog; Cancel closes it with no toast, the danger action closes it and toasts', async () => {
  useSession.setState({ demo: true }); // the prototype's toast is the demo's; outside demo it says "Nog niet beschikbaar"
  const { getByText } = await renderScreen(MODEL);
  type DialogProps = { title: string; body: string; actions: { label: string; variant: string; onPress: () => void }[] };

  await fireEvent.press(getByText('No longer active'));
  const dialog = useOverlay.getState().dialog;
  expect(dialog?.id).toBe('inactive');
  const props = dialog?.props as DialogProps;
  expect(props.title).toBe('Rent no longer active?');
  expect(props.body).toBe('The fixed cost is removed from your plan. Earlier transactions stay.');
  expect(props.actions.map((a) => [a.label, a.variant])).toEqual([
    ['Cancel', 'secondary'],
    ['No longer active', 'danger'],
  ]);

  // Cancel: closes with no toast.
  await act(async () => props.actions[0].onPress());
  expect(useOverlay.getState().dialog).toBeNull();
  expect(useOverlay.getState().toast).toBeNull();

  // Re-opening and confirming: closes and toasts.
  await fireEvent.press(getByText('No longer active'));
  const props2 = useOverlay.getState().dialog?.props as DialogProps;
  await act(async () => props2.actions[1].onPress());
  expect(useOverlay.getState().dialog).toBeNull();
  expect(useOverlay.getState().toast?.text).toBe('Rent set to inactive');
});

test('renders nothing while the model is still loading', async () => {
  const { queryByTestId } = await renderScreen(undefined);
  expect(queryByTestId('screen-plan-fixed-detail')).toBeNull();
});

test('outside demo No longer active takes the fixed cost out of the plan, toasts and goes back', async () => {
  const { getByText } = await renderScreen(MODEL);
  await fireEvent.press(getByText('No longer active'));
  const props = useOverlay.getState().dialog?.props as { actions: { onPress: () => void }[] };
  await act(async () => props.actions[1].onPress());
  expect(mockDeactivate).toHaveBeenCalledWith(1);
  expect(useOverlay.getState().toast?.text).toBe('Rent set to inactive');
  expect(mockBack).toHaveBeenCalled();
});

// Tests that assert the demo's own toasts switch demo on; reset it so order never matters.
afterEach(() => useSession.setState({ demo: false }));
