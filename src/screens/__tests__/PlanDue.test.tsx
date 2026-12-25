import { fireEvent, render } from '@testing-library/react-native';
import { PlanDue } from '../PlanDue';
import { useDue, type DueModel, type DueRowModel } from '@/hooks/useDue';
import { useToday } from '@/hooks/useToday';
import { FAB_ROOTS } from '@/navigation/fabRoots';
import { resetBackTrail } from '@/navigation/goBack';
import { useOverlay } from '@/state/overlay';
import { useSession } from '@/state/session';

// Clarity C6, Plan → Due (prototype Screen/PlanDue, -Short, -Empty).
const mockPush = jest.fn(), mockBack = jest.fn(), mockReplace = jest.fn();
let mockHistory = true;
jest.mock('expo-router', () => ({ useRouter: () => ({ push: mockPush, back: mockBack, navigate: jest.fn(), replace: mockReplace, canGoBack: () => mockHistory }) }));
jest.mock('@/hooks/useDue', () => ({ useDue: jest.fn() }));
jest.mock('@/hooks/useToday', () => ({ useToday: jest.fn() }));

const row = (o: Partial<DueRowModel> = {}): DueRowModel => ({
  id: 'a', kind: 'fixed_cost', title: 'Rent', dateLabel: '24 Sep', amountText: '€1,150.00', certainty: 'certain', certaintyLabel: 'Certain', leftAfterText: '€654.40', short: false, target: { type: 'commitment', id: 1 }, ...o,
});
const model = (o: Partial<DueModel> = {}): DueModel => ({ rows: [row()], totalCents: 115000, periodDueCents: 2700, hasBalance: true, ...o });

function show(due: DueModel | undefined, today: unknown = { hero: { safeCents: 30930, perDayEuros: 28, negative: false } }) {
  (useDue as unknown as jest.Mock).mockReturnValue({ data: due });
  (useToday as unknown as jest.Mock).mockReturnValue({ data: today });
  return render(<PlanDue />);
}

beforeEach(() => {
  mockHistory = true;
  for (const m of [mockPush, mockBack, mockReplace]) m.mockClear();
  useSession.setState({ lang: 'en', demo: false, state: null });
  useOverlay.setState({ sheet: null });
});
afterEach(() => { resetBackTrail(); useSession.setState({ lang: 'en', demo: false, state: null }); });

test('a payment shows its day, how certain it is, its amount and what is left after it; one the balance does not cover says so', async () => {
  const r = await show(model({ rows: [row(), row({ id: 'b', title: 'Netflix', dateLabel: '6 Oct', certainty: 'likely', certaintyLabel: 'Likely', amountText: '€12.00', leftAfterText: '−€12.00', short: true })] }));
  expect(r.getByTestId('screen-plan-due')).toBeTruthy();
  for (const s of ['Due', 'Rent', '24 Sep', 'Certain', '€1,150.00', 'Left after €654.40', 'Netflix', '6 Oct', 'Likely', '€12.00', 'Not enough']) expect(r.getByText(s)).toBeTruthy();
  expect(r.getAllByText(/Left after/)).toHaveLength(1); // the short row says Not enough instead
  expect(r.queryByText(/−€12\.00/)).toBeNull();
});

test('a row opens its own page: the fixed cost, Outstanding for an instalment, Shared costs for another member\'s cost', async () => {
  const r = await show(model({ rows: [row(), row({ id: 'k', kind: 'outstanding', title: 'Klarna', target: { type: 'liability', id: 1 } }), row({ id: 's', title: 'Water', target: { type: 'commitment', id: -7 } })] }));
  for (const name of ['Rent', 'Klarna', 'Water']) await fireEvent.press(r.getByText(name));
  expect(mockPush.mock.calls.map((c) => c[0])).toEqual(['/plan/fixed/1', '/plan/outstanding', '/plan/shared']);
});

test('without a known balance no row says what is left; a notice deadline names itself and has nothing at the end', async () => {
  const r = await show(model({ hasBalance: false, rows: [row({ leftAfterText: null }), row({ id: 'n', kind: 'contract_notice', title: 'Energy', dateLabel: '8 Oct', amountText: null, leftAfterText: null })] }));
  expect(r.queryByText(/Left after|Not enough/)).toBeNull();
  expect(r.getByText('8 Oct · Notice deadline')).toBeTruthy();
  expect(r.getAllByText(/€1,150/)).toHaveLength(1);
});

test('the card on top holds Due this period and Today\'s Left to spend, and opens the explanation of Due', async () => {
  const r = await show(model());
  expect(r.getByText('€27.00')).toBeTruthy();
  expect(r.getByText('Left to spend')).toBeTruthy();
  expect(r.getByText('€309.30')).toBeTruthy();
  await fireEvent.press(r.getByText('Due this period'));
  expect(useOverlay.getState().sheet).toMatchObject({ id: 'explain', props: { kind: 'due' } });
  expect(r.getAllByText(/^(Due|Due this period|Left to spend|Rent)$/).map((n) => n.children[0])).toEqual(['Due', 'Due this period', 'Left to spend', 'Rent']);
});

test('without a payday there is no Left to spend, so the card leaves it out', async () => {
  const r = await show(model(), { hero: null });
  expect(r.getByText('Due this period')).toBeTruthy();
  expect(r.queryByText('Left to spend')).toBeNull();
});

test('nor while Today is in its first run and withholds it (review of Task 11, M-1)', async () => {
  const r = await show(model(), { setup: true, hero: { safeCents: 313500, perDayEuros: 100, negative: false } });
  expect(r.getByText('Due this period')).toBeTruthy();
  expect(r.queryByText('Left to spend')).toBeNull();
});

test('the short frame brings the figure of the negative Today', async () => {
  const r = await show(model({ leftCents: -8410 }));
  expect(r.getByText('−€84.10')).toBeTruthy();
  expect(r.queryByText('€309.30')).toBeNull();
});

test('nothing due: one instruction with one button, no card', async () => {
  const r = await show(model({ rows: [], totalCents: 0, periodDueCents: 0 }));
  expect(r.getByText('Nothing due soon')).toBeTruthy();
  expect(r.queryByText('Due this period')).toBeNull();
  await fireEvent.press(r.getByText('To fixed costs'));
  expect(mockPush).toHaveBeenCalledWith('/plan/fixed');
});

test('Back returns to where the owner came from, and to Plan when there is no history', async () => {
  const r = await show(model());
  await fireEvent.press(r.getByText('Plan'));
  expect(mockBack).toHaveBeenCalledTimes(1);
  mockHistory = false;
  await fireEvent.press(r.getByText('Plan'));
  expect(mockReplace).toHaveBeenCalledWith('/plan');
});

test.each([[null, 'screen-plan-due'], ['short', 'screen-plan-due-short'], ['empty', 'screen-plan-due-empty']])('the demo state %s is the frame %s; outside the demo there is one', async (state, id) => {
  useSession.setState({ demo: true, state });
  expect((await show(model())).getByTestId(id)).toBeTruthy();
  useSession.setState({ demo: false, state });
  expect((await show(model())).getByTestId('screen-plan-due')).toBeTruthy();
});

test('two months of payments: only a screenful is mounted, and the + button is not on this page', async () => {
  const r = await show(model({ rows: Array.from({ length: 90 }, (_, i) => row({ id: `r${i}`, title: `Cost ${i}` })) }));
  const mounted = r.getAllByText(/^Cost \d+$/).length;
  expect(mounted).toBeGreaterThan(8);
  expect(mounted).toBeLessThanOrEqual(20);
  expect(FAB_ROOTS).not.toContain('/plan/due');
});

test('nothing is drawn while the list loads', async () => {
  expect((await show(undefined)).toJSON()).toBeNull();
});
