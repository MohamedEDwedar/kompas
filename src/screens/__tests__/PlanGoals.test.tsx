import { render, fireEvent } from '@testing-library/react-native';
import { PlanGoals } from '../PlanGoals';
import { useGoals, type GoalsModel } from '@/hooks/useGoals';
import { useOverlay } from '@/state/overlay';
import { useSession } from '@/state/session';

const mockBack = jest.fn();
jest.mock('expo-router', () => ({ useRouter: () => ({ back: mockBack, canGoBack: () => true }) }));
jest.mock('@/hooks/useGoals', () => ({ useGoals: jest.fn() }));
const mockUseGoals = useGoals as unknown as jest.Mock;

const MODEL: GoalsModel = {
  buffer: { label: 'Buffer', valueText: '€ 960', meta: 'of € 3.000 · 32 %', pct: 32, note: '€ 250 per month · on track' },
  afterBuffer: [{ id: 2, label: 'New laptop', sub: '€ 1.400 · after buffer', valueCents: 0 }],
};

function renderScreen(model: GoalsModel | undefined) {
  useSession.setState({ lang: 'en' });
  useOverlay.setState({ sheet: null, dialog: null, toast: null });
  mockUseGoals.mockReturnValue({ data: model });
  return render(<PlanGoals />);
}

test('renders the title, buffer (value/meta/progress/note) and the after-buffer row, in the prototype order', async () => {
  const { getByTestId, getByText, getAllByText } = await renderScreen(MODEL);
  expect(getByTestId('screen-plan-goals')).toBeTruthy();
  expect(getByText('Savings goals')).toBeTruthy();
  const sectionTitles = getAllByText(/^Buffer$|^After buffer$/).map((n) => n.props.children);
  expect(sectionTitles).toEqual(['Buffer', 'After buffer']);
  expect(getByText('€ 960')).toBeTruthy();
  expect(getByText('of € 3.000 · 32 %')).toBeTruthy();
  expect(getByText('€ 250 per month · on track')).toBeTruthy();
  expect(getByText(/Set up a standing order in the ABN AMRO app/)).toBeTruthy();
  expect(getByText('New laptop')).toBeTruthy();
  expect(getByText('€ 1.400 · after buffer')).toBeTruthy();
  expect(getByText('€0')).toBeTruthy();
});

test('Edit opens the goal sheet; back returns to Plan', async () => {
  const { getByText } = await renderScreen(MODEL);
  await fireEvent.press(getByText('Edit'));
  expect(useOverlay.getState().sheet?.id).toBe('goal');
  await fireEvent.press(getByText('Plan'));
  expect(mockBack).toHaveBeenCalled();
});

test('no buffer goal: the Buffer section and its content are skipped', async () => {
  const { queryByText, getByText } = await renderScreen({ buffer: null, afterBuffer: MODEL.afterBuffer });
  expect(queryByText('Buffer')).toBeNull();
  expect(queryByText('€ 960')).toBeNull();
  expect(getByText('After buffer')).toBeTruthy();
  expect(getByText('New laptop')).toBeTruthy();
});

test('renders nothing while the model is still loading', async () => {
  const { queryByTestId } = await renderScreen(undefined);
  expect(queryByTestId('screen-plan-goals')).toBeNull();
});

// Gate fix R-H (U6): a shared goal below the buffer opens its own goal sheet from Edit, like the buffer.
test('a shared goal row after the buffer carries its own edit target', async () => {
  const edit = { id: 2, label: 'New laptop', targetCents: 140000, monthlyContributionCents: 0, deadline: null, manualBalanceCents: null };
  const { getByText } = await renderScreen({ ...MODEL, afterBuffer: [{ id: 2, label: 'New laptop', sub: '€ 1.400', valueCents: 0, priv: true, edit }] });
  await fireEvent.press(getByText('New laptop'));
  expect(useOverlay.getState().sheet).toMatchObject({ id: 'share-item', props: { type: 'goal', localId: 2, edit: { sheet: 'goal', props: { edit } } } });
});
