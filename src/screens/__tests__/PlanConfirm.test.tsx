import { render, fireEvent, act } from '@testing-library/react-native';
import { PlanConfirm } from '../PlanConfirm';
import { useConfirmQueue, type ConfirmQueueModel, type SenderModel } from '@/hooks/useConfirmQueue';
import { useSession } from '@/state/session';
import { useOverlay } from '@/state/overlay';
import type { CandidateModel } from '@/components/ConfirmCard';
import { trStored } from '@/i18n';

const mockPush = jest.fn();
const mockBack = jest.fn();
let mockFilter: string | undefined;
jest.mock('expo-router', () => ({
  useRouter: () => ({ push: mockPush, back: mockBack }),
  useLocalSearchParams: () => ({ filter: mockFilter }),
}));
jest.mock('@/hooks/useConfirmQueue', () => ({ ...jest.requireActual('@/hooks/useConfirmQueue'), useConfirmQueue: jest.fn() }));
const mockUseConfirmQueue = useConfirmQueue as unknown as jest.Mock;
// Phase 2: outside demo the actions write through the plan mutations (tested on their own in planWrites).
const mockConfirm = jest.fn(async (_v: unknown) => undefined);
const mockDismiss = jest.fn(async (_v: unknown) => undefined);
const mockConfirmAll = jest.fn(async () => 3);
const mockConfirmSender = jest.fn(async (_id: number) => ({ parsed: 0 }));
const mockBlockSender = jest.fn(async (_id: number) => undefined);
jest.mock('@/hooks/usePlanWrites', () => ({
  useConfirmCandidate: () => ({ mutateAsync: mockConfirm }),
  useDismissCandidate: () => ({ mutateAsync: mockDismiss }),
  useConfirmAllSure: () => ({ mutateAsync: mockConfirmAll }),
  useConfirmSender: () => ({ mutateAsync: mockConfirmSender }),
  useBlockSender: () => ({ mutateAsync: mockBlockSender }),
}));

function candidate(overrides: Partial<CandidateModel> = {}): CandidateModel {
  return {
    id: 1, name: 'Disney+', initials: 'D', categoryKey: 'abonnementen', categoryLabel: 'Subscriptions',
    amountCents: 899, cadence: 'monthly', cadenceLabel: 'monthly', seenLabel: 'seen 3×, last 11 Sep',
    sure: true, day: 11, seen: [{ date: '2026-09-11', cents: 899 }], kind: 'commitment', key: `commitment:${overrides.id ?? 1}`,
    ...overrides,
  };
}

function sender(overrides: Partial<SenderModel> = {}): SenderModel {
  return { id: 1, name: 'bol.com', avatarKey: 'kleding', initials: 'BC', meta: "noreply@bol.com · 'Je bestelling 12345' · 11 sep", ordersRead: 6, ...overrides };
}

// Candidate rows in the prototype's own CANDIDATES order (3-scan-plan.html Screen/PlanConfirm).
function baseModel(overrides: Partial<ConfirmQueueModel> = {}): ConfirmQueueModel {
  return {
    filters: [{ key: 'fixed', label: 'Fixed costs', n: 12 }, { key: 'income', label: 'Income', n: 2 }],
    confirmAllLabel: 'Confirm all with high confidence (9)',
    rows: [
      candidate({ id: 1, name: 'Disney+', sure: true }),
      candidate({ id: 2, name: 'Odido', sure: true }),
      candidate({ id: 3, name: 'Gemeente Veghel', sure: false }),
      candidate({ id: 4, name: 'Sportschool BasicFit', sure: true }),
      candidate({ id: 5, name: 'Waterschap', sure: false }),
    ],
    empty: false,
    senders: [
      sender({ id: 1, name: 'bol.com', avatarKey: 'kleding', initials: 'BC', ordersRead: 6 }),
      sender({ id: 2, name: 'Thuisbezorgd', avatarKey: 'uiteten', initials: 'TB', meta: "no-reply@thuisbezorgd.nl · 'Bestelbevestiging #88213' · 9 sep", ordersRead: 3 }),
    ],
    ...overrides,
  };
}

function renderScreen(model: ConfirmQueueModel | undefined, filter?: string) {
  mockFilter = filter;
  useSession.setState({ state: null, lang: 'en' });
  mockUseConfirmQueue.mockReturnValue({ data: model });
  return render(<PlanConfirm />);
}

// ConfirmCard's collapse is an Animated.timing: fake timers let each test finish it inside act instead of
// it updating the view after the test (act warnings).
beforeEach(() => jest.useFakeTimers());
afterEach(async () => {
  await act(async () => { jest.runOnlyPendingTimers(); });
  jest.useRealTimers();
  useSession.setState({ state: null, lang: 'en' });
  useOverlay.setState({ toast: null, sheet: null });
  mockPush.mockClear();
  mockBack.mockClear();
  mockFilter = undefined;
});

test('renders the fixed/income queue: back header, title, filter chips, confirm-all button, cards in order', async () => {
  const { getByTestId, getByText, getAllByText } = await renderScreen(baseModel());
  expect(getByTestId('screen-plan-confirm')).toBeTruthy();
  expect(getByText('Plan')).toBeTruthy(); // back label
  expect(getByText('14 to confirm')).toBeTruthy();
  expect(getByText('Fixed costs · 12')).toBeTruthy();
  expect(getByText('Income · 2')).toBeTruthy();
  expect(getByText('Confirm all with high confidence (9)')).toBeTruthy();
  // ConfirmCard renders `trStored(c.name, lang)` — some of the fixture's stored Dutch names are, or contain,
  // dictionary values ("Gemeente", "Sportschool", "Waterschap") that trStored() translates, so the expected
  // text is computed through the same trStored() the component uses rather than assumed literal.
  const names = ['Disney+', 'Odido', 'Gemeente Veghel', 'Sportschool BasicFit', 'Waterschap'];
  const displayed = names.map((n) => trStored(n, 'en'));
  const escaped = displayed.map((s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'));
  const found = getAllByText(new RegExp(`^(${escaped.join('|')})$`)).map((el) => el.children[0]);
  expect(found).toEqual(displayed);
});

test('back navigates to Plan', async () => {
  const { getByText } = await renderScreen(baseModel());
  await fireEvent.press(getByText('Plan'));
  expect(mockBack).toHaveBeenCalled();
});

test('confirming a card toasts "Confirmed", dismissing toasts "Dismissed"', async () => {
  useSession.setState({ demo: true }); // the prototype's toast is the demo's; outside demo it says "Nog niet beschikbaar"
  const { getAllByText } = await renderScreen(baseModel());
  await fireEvent.press(getAllByText('Confirm')[0]);
  expect(useOverlay.getState().toast?.text).toBe('Confirmed');
  await fireEvent.press(getAllByText('Dismiss')[1]);
  expect(useOverlay.getState().toast?.text).toBe('Dismissed');
});

test('tapping a card name opens the candidate sheet with that row\'s data', async () => {
  const { getByText } = await renderScreen(baseModel());
  await fireEvent.press(getByText('Odido'));
  expect(useOverlay.getState().sheet?.id).toBe('candidate');
  expect(useOverlay.getState().sheet?.props).toMatchObject({ name: 'Odido' });
});

test('"Confirm all with high confidence" collapses the 3 sure rows and toasts once', async () => {
  useSession.setState({ demo: true }); // the prototype's toast is the demo's; outside demo it says "Nog niet beschikbaar"
  const { getByText, queryAllByText } = await renderScreen(baseModel());
  await fireEvent.press(getByText('Confirm all with high confidence (9)'));
  expect(useOverlay.getState().toast?.text).toBe('Confirmed');
  // The two not-sure rows (Gemeente Veghel, Waterschap) stay put; only their Confirm/Dismiss actions remain
  // meaningfully interactive, but every row is still rendered (ConfirmCard's own 180ms `gone` collapse,
  // not an unmount) — this asserts the toast/behaviour, not the animation itself.
  expect(queryAllByText(trStored('Gemeente Veghel', 'en'))).toHaveLength(1);
  expect(queryAllByText(trStored('Waterschap', 'en'))).toHaveLength(1);
});

test('once every row is confirmed or dismissed, the "all confirmed" empty state appears', async () => {
  useSession.setState({ demo: true }); // only the demo collapses rows; outside demo nothing is stored yet
  const { getAllByText, getByText } = await renderScreen(baseModel());
  // Every row's own Confirm button stays mounted (ConfirmCard's `gone` is a collapse animation, not an
  // unmount — see the "collapses" test above), so the 5 elements captured here each still belong to a
  // distinct row and can be pressed in turn.
  for (const btn of getAllByText('Confirm')) await fireEvent.press(btn);
  expect(getByText('All confirmed. New items will appear here by themselves.')).toBeTruthy();
});

test('outside demo Confirm and Dismiss store the choice for that row\'s table, collapse it and toast', async () => {
  const { getAllByText, getByText } = await renderScreen(baseModel({ rows: [candidate({ id: 7, kind: 'commitment', key: 'commitment:7' }), candidate({ id: 7, kind: 'income', key: 'income:7', name: 'Werkgever' })] }));
  await fireEvent.press(getAllByText('Confirm')[0]);
  expect(mockConfirm).toHaveBeenCalledWith({ kind: 'commitment', id: 7 });
  expect(useOverlay.getState().toast?.text).toBe('Confirmed');
  await fireEvent.press(getByText('Income · 2'));
  await fireEvent.press(getAllByText('Dismiss')[0]);
  expect(mockDismiss).toHaveBeenCalledWith({ kind: 'income', id: 7 });
  expect(useOverlay.getState().toast?.text).toBe('Dismissed');
});

test('outside demo "Confirm all" confirms the sure rows through the store', async () => {
  const { getByText } = await renderScreen(baseModel());
  await act(async () => { fireEvent.press(getByText('Confirm all with high confidence (9)')); });
  expect(mockConfirmAll).toHaveBeenCalled();
  expect(useOverlay.getState().toast?.text).toBe('Confirmed');
});

test('outside demo the filter chips switch between fixed costs and income', async () => {
  const { getByText, queryByText } = await renderScreen(baseModel({ rows: [candidate({ name: 'Disney+' }), candidate({ id: 2, kind: 'income', key: 'income:2', name: 'Werkgever' })] }));
  expect(queryByText('Werkgever')).toBeNull();
  await fireEvent.press(getByText('Income · 2'));
  expect(getByText('Werkgever')).toBeTruthy();
  expect(queryByText('Disney+')).toBeNull();
});

test('the candidate sheet gets the row\'s table and id', async () => {
  const { getByText } = await renderScreen(baseModel());
  await fireEvent.press(getByText('Odido'));
  expect(useOverlay.getState().sheet?.props).toMatchObject({ kind: 'commitment', id: 2 });
});

test('no candidates at all (real, non-demo) shows the "all confirmed" empty state immediately', async () => {
  const { getByText } = await renderScreen(baseModel({ rows: [], empty: true }));
  expect(getByText('All confirmed. New items will appear here by themselves.')).toBeTruthy();
});

test('mail senders: header count, filter chips, explanation line, sender cards in order', async () => {
  const { getByTestId, getByText, getAllByText } = await renderScreen(baseModel(), 'mail');
  expect(getByTestId('screen-plan-confirm-mail')).toBeTruthy();
  expect(getByText('2 senders found')).toBeTruthy();
  expect(getByText('Fixed costs · 12')).toBeTruthy();
  expect(getByText('Income · 2')).toBeTruthy();
  expect(getByText('E-mail · 2')).toBeTruthy();
  expect(getByText("Only subject and sender were read. On confirming, Kompas reads this sender's orders.")).toBeTruthy();
  const names = ['bol.com', 'Thuisbezorgd'];
  const escaped = names.map((s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'));
  const found = getAllByText(new RegExp(`^Add sender\\? (${escaped.join('|')})$`)).map((el) => (el.children[0] as string).replace('Add sender? ', ''));
  expect(found).toEqual(names);
});

test('the "Fixed costs" chip on the mail screen navigates to /plan/confirm; the other two are static', async () => {
  const { getByText } = await renderScreen(baseModel(), 'mail');
  await fireEvent.press(getByText('Fixed costs · 12'));
  expect(mockPush).toHaveBeenCalledWith('/plan/confirm');
});

test('adding a sender toasts "Sender added, N orders read", blocking toasts "Sender blocked"', async () => {
  useSession.setState({ demo: true }); // the prototype's toast is the demo's; outside demo it says "Nog niet beschikbaar"
  const { getAllByText } = await renderScreen(baseModel(), 'mail');
  await fireEvent.press(getAllByText('Add')[0]);
  expect(useOverlay.getState().toast?.text).toBe('Sender added, 6 orders read');
  await fireEvent.press(getAllByText('Block')[1]);
  expect(useOverlay.getState().toast?.text).toBe('Sender blocked');
});

test('outside demo Add confirms that sender and Block blocks it, each through the store with its toast', async () => {
  const { getAllByText } = await renderScreen(baseModel(), 'mail');
  await act(async () => { fireEvent.press(getAllByText('Add')[1]); });
  expect(mockConfirmSender).toHaveBeenCalledWith(2);
  expect(useOverlay.getState().toast?.text).toBe('Sender added, 0 orders read');
  await act(async () => { fireEvent.press(getAllByText('Block')[0]); });
  expect(mockBlockSender).toHaveBeenCalledWith(1);
  expect(useOverlay.getState().toast?.text).toBe('Sender blocked');
});

// Tests that assert the demo's own toasts switch demo on; reset it so order never matters.
afterEach(() => useSession.setState({ demo: false }));
