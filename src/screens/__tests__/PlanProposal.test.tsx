import { render, fireEvent, act } from '@testing-library/react-native';
import { PlanProposal } from '../PlanProposal';
import { useProposal, type ProposalModel } from '@/hooks/useProposal';
import { useSession } from '@/state/session';
import { useOverlay } from '@/state/overlay';

const mockPush = jest.fn();
const mockBack = jest.fn();
jest.mock('expo-router', () => ({ useRouter: () => ({ push: mockPush, back: mockBack, canGoBack: () => true }) }));
const mockApply = jest.fn(async (_c: unknown) => undefined);
let mockProse: string | null = null;
jest.mock('@/hooks/useProposal', () => ({ useProposal: jest.fn(), useApplyProposal: () => ({ mutateAsync: mockApply, isPending: false }), useProposalProse: () => ({ data: mockProse }) }));
const mockUseProposal = useProposal as unknown as jest.Mock;

const MODEL: ProposalModel = {
  narration: 'Your variable spending is € 120 above your limits.',
  rows: [
    { key: 'boodschappen', label: 'Groceries', current: '€ 480', proposed: '€ 480', delta: { text: '—', tone: 'ink-2' }, sub: 'of which snacks/drink € 71' },
    { key: 'uiteten', label: 'Eating out', current: '€ 90', proposed: '€ 70', delta: { text: '− € 20', tone: 'tight' } },
    { key: 'bezorgd', label: 'Delivery', current: '€ 60', proposed: '€ 40', delta: { text: '− € 20', tone: 'tight' } },
    { key: 'koffie', label: 'Coffee & snacks', current: '€ 40', proposed: '€ 40', delta: { text: '—', tone: 'ink-2' } },
    { key: 'vervoer', label: 'Transport', current: '€ 120', proposed: '€ 120', delta: { text: '—', tone: 'ink-2' } },
    { key: 'kleding', label: 'Clothing', current: '€ 150', proposed: '€ 100', delta: { text: '− € 50', tone: 'tight' } },
    { key: 'overig', label: 'Other', current: '€ 80', proposed: '€ 80', delta: { text: '—', tone: 'ink-2' } },
  ],
  totalCurrent: '€ 1.020',
  totalProposed: '€ 930',
  totalDelta: '− € 90',
};

function renderScreen() {
  useSession.setState({ state: null, lang: 'en' });
  mockUseProposal.mockReturnValue({ data: MODEL });
  return render(<PlanProposal />);
}

afterEach(() => {
  useSession.setState({ state: null, lang: 'en' });
  useOverlay.setState({ toast: null });
  mockPush.mockClear();
  mockBack.mockClear();
});

// Order test (controller ruling 3), plus the Total row landing last.
test('renders the proposal rows in model order, ending with Total', async () => {
  const { getByTestId, getAllByText } = await renderScreen();
  expect(getByTestId('screen-plan-proposal')).toBeTruthy();
  const labels = [...MODEL.rows.map((r) => r.label), 'Total'];
  const escaped = labels.map((s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'));
  const found = getAllByText(new RegExp(`^(${escaped.join('|')})$`)).map((el) => el.children[0]);
  expect(found).toEqual(labels);
});

test('only Groceries shows the snacks/drink sub-line', async () => {
  const { getByText, queryByText } = await renderScreen();
  expect(getByText('of which snacks/drink € 71')).toBeTruthy();
  expect(queryByText(/waarvan/)).toBeNull();
});

test('Apply navigates to Budgets and shows a toast', async () => {
  useSession.setState({ demo: true }); // the prototype's toast is the demo's; outside demo it says "Nog niet beschikbaar"
  const { getByText } = await renderScreen();
  await fireEvent.press(getByText('Apply'));
  expect(mockPush).toHaveBeenCalledWith('/plan/budgets');
  expect(useOverlay.getState().toast?.text).toBe('Proposal applied');
});

test('Not now goes back', async () => {
  const { getByText } = await renderScreen();
  await fireEvent.press(getByText('Not now'));
  expect(mockBack).toHaveBeenCalled();
});

// Tests that assert the demo's own toasts switch demo on; reset it so order never matters.
afterEach(() => useSession.setState({ demo: false }));

// Phase 8 Task 8: outside demo, Toepassen writes the proposed limits first; the model's paragraph, once it
// arrives, replaces the template.
test('outside demo Apply writes the proposal, then opens Budgets with the toast', async () => {
  useSession.setState({ demo: false });
  const changes = [{ key: 'uiteten', limitCents: 7000 }];
  mockUseProposal.mockReturnValue({ data: { ...MODEL, changes } });
  const { getByText } = await render(<PlanProposal />);
  await act(async () => { await fireEvent.press(getByText('Apply')); });
  expect(mockApply).toHaveBeenCalledWith(changes);
  expect(mockPush).toHaveBeenCalledWith('/plan/budgets');
  expect(useOverlay.getState().toast?.text).toBe('Proposal applied');
});

test('the model\'s paragraph replaces the template when it arrives', async () => {
  mockProse = 'Your medians are € 46 above what is left.';
  const { getByText, queryByText } = await renderScreen();
  expect(getByText('Your medians are € 46 above what is left.')).toBeTruthy();
  expect(queryByText(MODEL.narration!)).toBeNull();
  mockProse = null;
});
