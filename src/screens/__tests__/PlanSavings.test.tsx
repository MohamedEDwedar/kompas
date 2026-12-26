import { StyleSheet } from 'react-native';
import { render, fireEvent } from '@testing-library/react-native';
import { PlanSavings } from '../PlanSavings';
import { useGoals, type GoalsModel } from '@/hooks/useGoals';
import { useHealth, type HealthCardModel, type HealthModel } from '@/hooks/useHealth';
import { statusColor } from '@/lib/theme';
import { useOverlay } from '@/state/overlay';
import { useSession, type Lang } from '@/state/session';

// Clarity C6: Savings holds the Buffer, the goals and, under them, the financial health. The cases of the old Goals and Health pages moved here.
const mockBack = jest.fn();
const mockPush = jest.fn();
jest.mock('expo-router', () => ({ useRouter: () => ({ back: mockBack, push: mockPush, canGoBack: () => true }) }));
jest.mock('@/hooks/useGoals', () => ({ useGoals: jest.fn() }));
jest.mock('@/hooks/useHealth', () => ({ useHealth: jest.fn() }));
const mockUseGoals = useGoals as unknown as jest.Mock;
const mockUseHealth = useHealth as unknown as jest.Mock;

const MODEL: GoalsModel = {
  buffer: { label: 'Buffer', valueText: '€ 960', meta: 'of € 3.000 · 32 %', pct: 32, note: '€ 250 per month · on track' },
  afterBuffer: [{ id: 2, label: 'New laptop', sub: '€ 1.400 · after buffer', valueCents: 0 }],
};
const CARDS: HealthCardModel[] = [
  { value: '8 %', label: 'Savings rate', meaning: 'share of your income that went to savings', tone: 'up', glyph: 'up', series: [2, 3, 4, 5, 8], colorKey: 'inkomen' },
  { value: '0.4 mo', label: 'Buffer months', meaning: 'months of usual costs your buffer covers', tone: 'up', glyph: 'up', series: [0, 0.1, 0.2, 0.3, 0.4], colorKey: 'sparen' },
  { value: '55 %', label: 'Fixed costs', meaning: 'share of your income that is fixed', tone: 'up', glyph: 'down', series: [72, 74, 75, 75, 55], colorKey: 'wonen' },
  { value: '9 %', label: 'Discretionary', meaning: 'share of your income spent freely', tone: 'up', glyph: 'down', series: [24, 22, 21, 19, 9], colorKey: 'uiteten' },
];
const HEALTH: HealthModel = { cards: CARDS, empty: null };

function renderScreen(model: GoalsModel | undefined, health: HealthModel | undefined = HEALTH, lang: Lang = 'en') {
  useSession.setState({ lang });
  useOverlay.setState({ sheet: null, dialog: null, toast: null });
  mockUseGoals.mockReturnValue({ data: model });
  mockUseHealth.mockReturnValue({ data: health });
  return render(<PlanSavings />);
}
beforeEach(() => { mockBack.mockClear(); mockPush.mockClear(); });
afterEach(() => useSession.setState({ lang: 'en', demo: false, state: null }));

test('renders the title, buffer (value/meta/progress/note), the after-buffer row and Health, in the prototype order', async () => {
  const { getByTestId, getByText, getAllByText } = await renderScreen(MODEL);
  expect(getByTestId('screen-plan-savings')).toBeTruthy();
  expect(getByText('Savings')).toBeTruthy();
  const sectionTitles = getAllByText(/^Buffer$|^After buffer$|^Health$/).map((n) => n.props.children);
  expect(sectionTitles).toEqual(['Buffer', 'After buffer', 'Health']);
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
  expect(queryByTestId('screen-plan-savings')).toBeNull();
});

// Gate fix R-H (U6): a shared goal below the buffer opens its own goal sheet from Edit, like the buffer.
test('a shared goal row after the buffer carries its own edit target', async () => {
  const edit = { id: 2, label: 'New laptop', targetCents: 140000, monthlyContributionCents: 0, deadline: null, manualBalanceCents: null };
  const { getByText } = await renderScreen({ ...MODEL, afterBuffer: [{ id: 2, label: 'New laptop', sub: '€ 1.400', valueCents: 0, priv: true, edit }] });
  await fireEvent.press(getByText('New laptop'));
  expect(useOverlay.getState().sheet).toMatchObject({ id: 'share-item', props: { type: 'goal', localId: 2, edit: { sheet: 'goal', props: { edit } } } });
});

test('a shared Buffer keeps its marker, the line on what is shared and its sharing sheet', async () => {
  const marker = { kind: 'changed' as const, name: 'Sara', hue: 'vers', time: '12 Sep' };
  const { getByText, getAllByTestId, queryByText } = await renderScreen({ ...MODEL, sharedWith: ['Sara'], standingOrder: false, buffer: { ...MODEL.buffer!, id: 1, marker } });
  expect(getAllByTestId('shared-marker')).toHaveLength(1);
  expect(getByText(/^Only the goal, its target and its amounts are shared/)).toBeTruthy();
  expect(queryByText(/Set up a standing order/)).toBeNull();
  await fireEvent.press(getByText('Shared'));
  expect(useOverlay.getState().sheet).toMatchObject({ id: 'share-item', props: { type: 'goal', localId: 1, edit: { sheet: 'goal' } } });
});

// ---- Health ----

test('the four health blocks in the prototype order', async () => {
  const { getAllByText } = await renderScreen(MODEL);
  const found = getAllByText(/^(Savings rate|Buffer months|Fixed costs|Discretionary)$/).map((el) => el.children[0]);
  expect(found).toEqual(['Savings rate', 'Buffer months', 'Fixed costs', 'Discretionary']);
});

// The frame's gap under the heading is 16 (its 10 and the card's 16 collapse), not 26; the pixel gate lets the difference through.
test('the first health block stands 16 px under the heading, the others 16 px apart', async () => {
  const { getAllByTestId } = await renderScreen(MODEL);
  expect(getAllByTestId('health-block').map((b) => StyleSheet.flatten(b.props.style).marginTop)).toEqual([6, 16, 16, 16]);
});

test('a falling share keeps the down glyph but the fine (up) tone', async () => {
  const { getAllByText } = await renderScreen(MODEL);
  for (const glyph of getAllByText('↓')) expect(glyph.props.style).toEqual(expect.objectContaining({ color: statusColor('fine').fg }));
});

test('"How is this calculated?" opens the explanation of Health', async () => {
  const { getByText } = await renderScreen(MODEL);
  await fireEvent.press(getByText('How is this calculated?'));
  expect(useOverlay.getState().sheet).toMatchObject({ id: 'explain', props: { kind: 'health' } });
});

test('no payday: Health says why it is empty, with one button to the payday setting; no cards and no explanation', async () => {
  const { getByText, queryByText } = await renderScreen(MODEL, { cards: [], empty: 'payday' });
  expect(getByText('Health')).toBeTruthy();
  expect(getByText('Set your payday to see your financial health')).toBeTruthy();
  expect(queryByText('Savings rate')).toBeNull();
  expect(queryByText('How is this calculated?')).toBeNull();
  await fireEvent.press(getByText('Set your payday'));
  expect(useOverlay.getState().sheet?.id).toBe('income');
  expect(getByText('New laptop')).toBeTruthy(); // the goals stand
});

// The frame's button (Screen/PlanSavings-Empty): the sentence names an import and a sync, and Sources offers both.
test('a payday and no booking yet: Health says why, with one button to the sources', async () => {
  const { getByText, queryByText } = await renderScreen(MODEL, { cards: [], empty: 'data' });
  expect(getByText('Your health appears after your first bank import or sync.')).toBeTruthy();
  expect(queryByText('How is this calculated?')).toBeNull();
  await fireEvent.press(getByText('Add a source'));
  expect(mockPush).toHaveBeenCalledWith('/settings/sources');
});

test('while Health loads the goals stand, without a Health heading over nothing', async () => {
  const { getByText, queryByText } = await renderScreen(MODEL, null as unknown as undefined);
  expect(getByText('New laptop')).toBeTruthy();
  expect(queryByText('Health')).toBeNull();
});

test('Dutch', async () => {
  const { getByText } = await renderScreen(MODEL, { cards: [], empty: 'payday' }, 'nl');
  expect(getByText('Financiële gezondheid')).toBeTruthy();
  expect(getByText('Stel je salarisdag in om je financiële gezondheid te zien')).toBeTruthy();
});

test.each([[null, 'screen-plan-savings'], ['shared', 'screen-plan-savings-shared'], ['nopayday', 'screen-plan-savings-nopayday'], ['empty', 'screen-plan-savings-empty']])('the demo state %s is the frame %s; outside the demo there is one', async (state, id) => {
  useSession.setState({ demo: true, state });
  expect((await renderScreen(MODEL)).getByTestId(id)).toBeTruthy();
  useSession.setState({ demo: false, state });
  expect((await renderScreen(MODEL)).getByTestId('screen-plan-savings')).toBeTruthy();
});

// Clarity C7: the goal of a saving plan ends with its wish, so its row opens Wishes, where it can be stopped.
test('the row of a saving plan opens Wishes', async () => {
  const { getByText } = await renderScreen({ ...MODEL, afterBuffer: [{ id: 90, label: 'Rome', sub: 'Saving € 334 a period, ready on 24 Feb', valueCents: 33400, plan: true }] });
  await fireEvent.press(getByText('Rome'));
  expect(mockPush).toHaveBeenCalledWith('/plan/wishlist');
  expect(useOverlay.getState().sheet).toBeNull();
});
