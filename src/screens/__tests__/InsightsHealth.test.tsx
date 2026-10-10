import { fireEvent, render } from '@testing-library/react-native';
import { InsightsHealth } from '../InsightsHealth';
import { useHealth, type HealthCardModel } from '@/hooks/useHealth';
import { useSession } from '@/state/session';
import { statusColor } from '@/lib/theme';

const mockPush = jest.fn();
const mockOpenSheet = jest.fn();
jest.mock('expo-router', () => ({ useRouter: () => ({ back: jest.fn(), push: mockPush, canGoBack: () => true }) }));
jest.mock('@/state/overlay', () => ({ useOverlay: (sel: (s: { openSheet: jest.Mock }) => unknown) => sel({ openSheet: mockOpenSheet }) }));
jest.mock('@/hooks/useHealth', () => ({ useHealth: jest.fn() }));
const mockUseHealth = useHealth as unknown as jest.Mock;

const CARDS: HealthCardModel[] = [
  { value: '6 %', label: 'Savings rate', meaning: 'share of income that went to savings', tone: 'up', glyph: 'up', series: [2, 3, 4, 5, 6], colorKey: 'inkomen' },
  { value: '0,4 mnd', label: 'Buffer', meaning: 'months of fixed costs your buffer covers', tone: 'up', glyph: 'up', series: [0, 0.1, 0.2, 0.3, 0.4], colorKey: 'sparen' },
  { value: '75 %', label: 'Fixed costs', meaning: 'share of income that is fixed', tone: 'flat', glyph: 'flat', series: [72, 74, 75, 75, 75], colorKey: 'wonen' },
  { value: '18 %', label: 'Discretionary', meaning: 'share of income spent freely', tone: 'up', glyph: 'down', series: [24, 22, 21, 19, 18], colorKey: 'uiteten' },
];

function renderScreen(data: { cards: HealthCardModel[]; empty: 'payday' | 'data' | null } = { cards: CARDS, empty: null }) {
  useSession.setState({ lang: 'en' });
  mockUseHealth.mockReturnValue({ data });
  return render(<InsightsHealth />);
}

afterEach(() => useSession.setState({ lang: 'en' }));

test('renders the four health blocks in the prototype order', async () => {
  const { getByTestId, getAllByText } = await renderScreen();
  expect(getByTestId('screen-insights-health')).toBeTruthy();
  // getAllByText walks the render tree in document order — a wrong block order fails here even
  // though every card renders the same set of testIDs (ruling 3: the pixel gate can't catch this).
  const found = getAllByText(/^(Savings rate|Buffer|Fixed costs|Discretionary)$/).map((el) => el.children[0]);
  expect(found).toEqual(['Savings rate', 'Buffer', 'Fixed costs', 'Discretionary']);
});

test('Discretionair keeps the down glyph but the fine (up) tone', async () => {
  const { getByText } = await renderScreen();
  const glyph = getByText('↓');
  // Arrow colours the glyph via `tone`, not `glyph` — fine (green), not over (red).
  expect(glyph.props.style).toEqual(expect.objectContaining({ color: statusColor('fine').fg }));
});

test('no payday: the sentence and one button to the payday setting, no cards', async () => {
  const { getByText, queryByText } = await renderScreen({ cards: [], empty: 'payday' });
  expect(getByText('Set your payday to see your financial health')).toBeTruthy();
  expect(queryByText('Savings rate')).toBeNull();
  fireEvent.press(getByText('Set your payday'));
  expect(mockOpenSheet).toHaveBeenCalledWith('income');
});

test('a payday and no booking yet: the sentence and one button to import', async () => {
  const { getByText } = await renderScreen({ cards: [], empty: 'data' });
  expect(getByText('Your health appears after your first bank import or sync.')).toBeTruthy();
  fireEvent.press(getByText('Import bank statement'));
  expect(mockPush).toHaveBeenCalledWith('/settings/sources/import');
});

test('Dutch', async () => {
  useSession.setState({ lang: 'nl' });
  mockUseHealth.mockReturnValue({ data: { cards: [], empty: 'payday' } });
  const { getByText } = await render(<InsightsHealth />);
  expect(getByText('Stel je salarisdag in om je financiële gezondheid te zien')).toBeTruthy();
});
