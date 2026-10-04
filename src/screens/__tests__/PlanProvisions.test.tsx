import { render, fireEvent } from '@testing-library/react-native';
import { PlanProvisions } from '../PlanProvisions';
import { useProvisions, type ProvisionsModel } from '@/hooks/useProvisions';
import { useOverlay } from '@/state/overlay';
import { useSession } from '@/state/session';

const mockBack = jest.fn();
jest.mock('expo-router', () => ({ useRouter: () => ({ back: mockBack, canGoBack: () => true }) }));
jest.mock('@/hooks/useProvisions', () => ({ useProvisions: jest.fn() }));
const mockUseProvisions = useProvisions as unknown as jest.Mock;

const MODEL: ProvisionsModel = {
  meta: '€ 165 per month set aside',
  months: [
    { label: 'Jan', on: true, now: false }, { label: 'Feb', on: false, now: false }, { label: 'Mar', on: true, now: false },
    { label: 'Apr', on: true, now: false }, { label: 'May', on: true, now: false }, { label: 'Jun', on: false, now: false },
    { label: 'Jul', on: true, now: false }, { label: 'Aug', on: false, now: false }, { label: 'Sep', on: false, now: true },
    { label: 'Oct', on: false, now: false }, { label: 'Nov', on: true, now: false }, { label: 'Dec', on: true, now: false },
  ],
  rows: [
    { id: 1, label: 'Holiday', meta: 'July · € 1.200 per year', amountText: '€ 100 /mo', coveredLabel: 'covered', covered: true, income: false },
    { id: 2, label: 'Health excess', meta: 'January · € 385 per year', amountText: '€ 32 /mo', coveredLabel: 'covered', covered: true, income: false },
    { id: 3, label: 'MOT & maintenance', meta: 'April · € 400 per year', amountText: '€ 33 /mo', coveredLabel: 'not covered', covered: false, income: false },
    { id: 4, label: 'Holiday allowance', meta: 'May · income', amountText: '+ € 1.960', coveredLabel: null, covered: null, income: true },
  ],
};

// These tests pin the prototype's own wiring (only ids 1 and 3 open the sheet), which is the demo's.
function renderScreen(model: ProvisionsModel | undefined, demo = true) {
  useSession.setState({ lang: 'en', demo });
  useOverlay.setState({ sheet: null, dialog: null, toast: null });
  mockUseProvisions.mockReturnValue({ data: model });
  return render(<PlanProvisions />);
}

test('renders the title, meta, month strip and every row, in the prototype order', async () => {
  const { getByTestId, getByText, getAllByText, getAllByTestId } = await renderScreen(MODEL);
  expect(getByTestId('screen-plan-provisions')).toBeTruthy();
  expect(getByText('Provisions & calendar')).toBeTruthy();
  expect(getByText('€ 165 per month set aside')).toBeTruthy();
  expect(getAllByTestId('month-dot')).toHaveLength(12);
  const rowLabels = getAllByText(/Holiday$|Holiday allowance|Health excess|MOT & maintenance/).map((n) => n.props.children);
  expect(rowLabels).toEqual(['Holiday', 'Health excess', 'MOT & maintenance', 'Holiday allowance']);
  expect(getAllByText('covered')).toHaveLength(2);
  expect(getByText('not covered')).toBeTruthy();
  expect(getByText('+ € 1.960')).toBeTruthy();
});

test('Holiday (id 1) opens the provision sheet', async () => {
  const { getByText } = await renderScreen(MODEL);
  await fireEvent.press(getByText('Holiday', { exact: true }));
  expect(useOverlay.getState().sheet?.id).toBe('provision');
});

test('MOT & maintenance (id 3) opens the provision sheet', async () => {
  const { getByText } = await renderScreen(MODEL);
  await fireEvent.press(getByText('MOT & maintenance'));
  expect(useOverlay.getState().sheet?.id).toBe('provision');
});

test('Health excess (id 2, no onclick in the prototype) does not open a sheet', async () => {
  const { getByText } = await renderScreen(MODEL);
  await fireEvent.press(getByText('Health excess'));
  expect(useOverlay.getState().sheet).toBeNull();
});

test('the income row (Holiday allowance) does not open a sheet', async () => {
  const { getByText } = await renderScreen(MODEL);
  await fireEvent.press(getByText('Holiday allowance'));
  expect(useOverlay.getState().sheet).toBeNull();
});

// Phase 2: outside demo every potje opens the sheet on itself.
test('outside demo any potje opens the provision sheet with that row', async () => {
  const edit = { id: 2, label: 'Eigen risico', annualAmountCents: 38500, nextDue: '2027-01-01' };
  const model = { ...MODEL!, rows: MODEL!.rows.map((r) => (r.id === 2 && !r.income ? { ...r, edit } : r)) };
  const { getByText } = await renderScreen(model, false);
  await fireEvent.press(getByText('Health excess'));
  expect(useOverlay.getState().sheet).toEqual(expect.objectContaining({ id: 'provision', props: { edit } }));
});
