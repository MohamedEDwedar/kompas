import { render, fireEvent, act } from '@testing-library/react-native';
import { PlanFixedDetail } from '../PlanFixedDetail';
import { useFixedDetail, type FixedDetailModel } from '@/hooks/useFixedDetail';
import { useOverlay } from '@/state/overlay';
import { useSession } from '@/state/session';

const mockPush = jest.fn();
const mockBack = jest.fn();
const mockReplace = jest.fn();
jest.mock('expo-router', () => ({ useRouter: () => ({ push: mockPush, back: mockBack, canGoBack: () => true, replace: mockReplace }) }));
jest.mock('@/hooks/useFixedDetail', () => ({ useFixedDetail: jest.fn() }));
// Phase 2: outside demo "Niet meer actief" writes through the plan mutation.
const mockDeactivate = jest.fn(async (_id: unknown) => undefined);
const mockDelete = jest.fn(async (_id: unknown) => undefined);
const mockStop = jest.fn(async (_id: unknown) => undefined);
jest.mock('@/hooks/useShareSplit', () => ({ useStopSharing: () => ({ mutateAsync: mockStop }) }));
jest.mock('@/hooks/usePlanWrites', () => ({ useDeactivateCommitment: () => ({ mutateAsync: mockDeactivate }), useDeleteCommitment: () => ({ mutateAsync: mockDelete }) }));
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
  contract: { type: 'other', typeLabel: 'Other', provider: 'Housing association', startDate: '2025-03-01', endDate: '2027-03-01', noticeBy: '2027-01-30', noticeDays: 30, notes: 'Fixed rate', status: 'ok' },
  household: null,
  candidate: { name: 'Huur', amountCents: 115000, cadence: 'monthly', day: 24, month: null, categoryLabel: 'Wonen', categoryKey: 'wonen', seen: [], type: 'other', provider: null, startDate: null, endDate: null, noticeDays: null, notes: null },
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
  expect(getAllByText('€1,150.00')).toHaveLength(3);
  expect(getByText('expected 24 Sep')).toBeTruthy();
  expect(getByText('Housing')).toBeTruthy(); // category chip
  expect(getByText(MODEL.seriesCaption)).toBeTruthy();
  // the contract section lists the facts
  expect(getByText('Housing association')).toBeTruthy();
  expect(getByText('1 Mar 2027')).toBeTruthy();
  expect(getByText('30 Jan 2027')).toBeTruthy();
  expect(getByText('Fixed rate')).toBeTruthy();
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

test('Edit opens the candidate sheet', async () => {
  const { getByText } = await renderScreen(MODEL);
  await fireEvent.press(getByText('Edit'));
  expect(useOverlay.getState().sheet?.id).toBe('candidate');
  // Outside demo (the default here) the sheet edits this commitment, not the demo's Disney+.
  expect(useOverlay.getState().sheet?.props).toEqual({ ...MODEL.candidate, id: 1 });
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

test('Delete fixed cost asks first (Cancel is the safe default), then deletes, toasts and goes back', async () => {
  const { getByText } = await renderScreen(MODEL);
  await fireEvent.press(getByText('Delete fixed cost'));
  const dialog = useOverlay.getState().dialog;
  expect(dialog?.id).toBe('delete-fixed');
  const props = dialog?.props as { title: string; body: string; actions: { label: string; variant: string; autofocus?: boolean; onPress: () => void }[] };
  expect(props.title).toBe('Delete this fixed cost?');
  expect(props.body).toBe('It is removed from your plan and Kompas will not add it again. Earlier transactions stay.');
  expect(props.actions.map((a) => [a.label, a.variant, !!a.autofocus])).toEqual([['Cancel', 'secondary', true], ['Delete', 'danger', false]]);
  await act(async () => props.actions[0].onPress());
  expect(mockDelete).not.toHaveBeenCalled();
  await fireEvent.press(getByText('Delete fixed cost'));
  const again = useOverlay.getState().dialog?.props as typeof props;
  await act(async () => again.actions[1].onPress());
  expect(mockDelete).toHaveBeenCalledWith(1);
  expect(useOverlay.getState().toast?.text).toBe('Fixed cost deleted');
  expect(mockBack).toHaveBeenCalled();
});

// Tests that assert the demo's own toasts switch demo on; reset it so order never matters.
afterEach(() => useSession.setState({ demo: false }));

// Household sharing S2: the Household section.
const SHARED_COST = { attachedId: 1, label: 'Huur', amountCents: 115000, cadence: 'monthly' as const, dueDay: 24, dueMonth: null, categoryKey: 'wonen' };

test('with a household and no split, "Mark as shared" opens the split sheet for this cost', async () => {
  const { getByText, queryByText } = await renderScreen({ ...MODEL, household: { shared: null, cost: SHARED_COST } });
  expect(getByText('Household')).toBeTruthy();
  expect(queryByText('Your share')).toBeNull();
  await fireEvent.press(getByText('Mark as shared'));
  expect(useOverlay.getState().sheet).toMatchObject({ id: 'share-split', props: { cost: SHARED_COST } });
});

test('a shared cost shows your share, who it is shared with and the ratio; "Change the split" opens the sheet', async () => {
  const { getByText } = await renderScreen({ ...MODEL, household: { shared: { shareId: 'sh1', yourShareCents: 57500, ratio: '50 / 50', others: [{ name: 'Sara', hue: 'vers' }] }, cost: SHARED_COST } });
  expect(getByText('Your share')).toBeTruthy();
  expect(getByText('€575.00')).toBeTruthy();
  expect(getByText('Sara')).toBeTruthy();
  expect(getByText('50 / 50')).toBeTruthy();
  expect(getByText('Left to spend on Today uses your share.')).toBeTruthy();
  await fireEvent.press(getByText('Change the split'));
  expect(useOverlay.getState().sheet?.id).toBe('share-split');
});

test('a cost another member shared (no commitment here) cannot be split again, edited or set inactive', async () => {
  const { queryByText, getByText } = await renderScreen({ ...MODEL, household: { shared: { shareId: 'sh1', yourShareCents: 57500, ratio: '50 / 50', others: [{ name: 'Sara', hue: 'vers' }] }, cost: null } });
  expect(getByText('Your share')).toBeTruthy();
  expect(queryByText('Change the split')).toBeNull();
});

test('no household: no Household section', async () => {
  const { queryByText } = await renderScreen(MODEL);
  expect(queryByText('Household')).toBeNull();
});

test('Stop sharing asks first (safe choice focused), then removes the split and says so', async () => {
  const model = { ...MODEL, household: { shared: { shareId: 'sh1', yourShareCents: 57500, ratio: '50 / 50', others: [{ name: 'Sara', hue: 'vers' }] }, cost: SHARED_COST } };
  const { getByText } = await renderScreen(model);
  await fireEvent.press(getByText('Stop sharing'));
  const d = useOverlay.getState().dialog!;
  const props = d.props as { title: string; actions: { label: string; autofocus?: boolean; onPress: () => unknown }[] };
  expect(d.id).toBe('share-stop');
  expect(props.title.replace(/[⁨⁩]/g, '')).toBe('Stop sharing Rent?');
  expect(mockStop).not.toHaveBeenCalled();
  expect(props.actions[0]).toMatchObject({ label: 'Cancel', autofocus: true });
  await act(async () => { await props.actions[1].onPress(); });
  expect(mockStop).toHaveBeenCalledWith('sh1');
  expect(useOverlay.getState().toast?.text).toBe('Sharing stopped');
});

test('a cost another member shared has no Stop sharing', async () => {
  const { queryByText } = await renderScreen({ ...MODEL, household: { shared: { shareId: 'sh1', yourShareCents: 57500, ratio: '50 / 50', others: [{ name: 'Sara', hue: 'vers' }] }, cost: null } });
  expect(queryByText('Stop sharing')).toBeNull();
});

test('a fixed cost with no contract facts offers "Add contract details", which opens the edit sheet', async () => {
  const { getByText } = await renderScreen({ ...MODEL, contract: null });
  await fireEvent.press(getByText('Add contract details'));
  expect(useOverlay.getState().sheet?.id).toBe('candidate');
});

test('in demo a fixed cost with contract facts is the contract frame', async () => {
  useSession.setState({ demo: true });
  const { getByTestId } = await renderScreen(MODEL);
  expect(getByTestId('screen-plan-fixed-detail-contract')).toBeTruthy();
  useSession.setState({ demo: false });
});

// Clarity C6: a quarterly or yearly cost has a month it is due in and an amount set aside (Screen/PlanFixedDetail-Yearly, -NoMonth).
const HOLIDAY: FixedDetailModel = {
  ...MODEL, label: 'Holiday', initials: 'V', meta: 'yearly, July', amountCents: 120000, status: { text: '', tone: 'fine' }, categoryKey: 'overig', categoryLabel: 'Other', series: [], seriesCaption: '', history: [], contract: null,
  yearly: { dueMonth: 'July', reserveCents: 10000, calculated: true }, bankSeen: false,
  candidate: { ...MODEL.candidate, name: 'Vakantie', amountCents: 120000, cadence: 'yearly', day: 1, month: 7, reserveCents: null },
};

test('a yearly cost shows its month and what is set aside, which opens the sheet; nothing about a payment the bank has not shown', async () => {
  const { getByText, queryByText } = await renderScreen(HOLIDAY);
  expect(getByText('Due month')).toBeTruthy();
  expect(getByText('July')).toBeTruthy();
  expect(getByText('€100.00')).toBeTruthy();
  expect(getByText('Calculated automatically; adjust if you like')).toBeTruthy();
  for (const absent of ['This period', 'History', 'Seen']) expect(queryByText(absent)).toBeNull();
  await fireEvent.press(getByText('Set aside per month'));
  expect(useOverlay.getState().sheet).toMatchObject({ id: 'candidate', props: { id: 1, month: 7, reserveCents: null } });
});

test('an amount the owner typed is not called calculated', async () => {
  const { getByText, queryByText } = await renderScreen({ ...HOLIDAY, yearly: { dueMonth: 'July', reserveCents: 0, calculated: false } });
  expect(getByText('€0.00')).toBeTruthy();
  expect(queryByText('Calculated automatically; adjust if you like')).toBeNull();
});

test('without a month it says so, and the words open the sheet', async () => {
  const { getByText } = await renderScreen({ ...HOLIDAY, meta: 'yearly', yearly: { dueMonth: null, reserveCents: 10000, calculated: true }, candidate: { ...HOLIDAY.candidate, month: null } });
  await fireEvent.press(getByText('month unknown · Edit'));
  expect(useOverlay.getState().sheet).toMatchObject({ id: 'candidate', props: { id: 1, month: null } });
});

test('due or paid in this period, and seen at the bank: the status, History and Seen are there', async () => {
  const { getByText } = await renderScreen({ ...HOLIDAY, status: { text: 'paid 1 Sep', tone: 'fine' }, bankSeen: true });
  for (const text of ['This period', 'paid 1 Sep', 'History', 'Seen']) expect(getByText(text)).toBeTruthy();
});

test("another member's yearly cost opens no sheet: it is not on this phone to edit, so a missing month is a dash", async () => {
  useSession.setState({ lang: 'en' });
  useOverlay.setState({ sheet: null, dialog: null, toast: null });
  mockUseFixedDetail.mockReturnValue({ data: { ...HOLIDAY, meta: 'yearly', yearly: { dueMonth: null, reserveCents: 10000, calculated: true } } });
  const { getByText, queryByText } = await render(<PlanFixedDetail id={-2} />);
  await fireEvent.press(getByText('Set aside per month'));
  expect(useOverlay.getState().sheet).toBeNull();
  expect(getByText('—')).toBeTruthy();
  expect(queryByText(/month unknown/)).toBeNull();
});
