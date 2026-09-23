import { render } from '@testing-library/react-native';
import { InsightsHealth } from '../InsightsHealth';
import { useHealth, type HealthCardModel } from '@/hooks/useHealth';
import { useSession } from '@/state/session';
import { statusColor } from '@/lib/theme';

jest.mock('expo-router', () => ({ useRouter: () => ({ back: jest.fn() }) }));
jest.mock('@/hooks/useHealth', () => ({ useHealth: jest.fn() }));
const mockUseHealth = useHealth as unknown as jest.Mock;

const CARDS: HealthCardModel[] = [
  { value: '6 %', label: 'Savings rate', meaning: 'share of income that went to savings', tone: 'up', glyph: 'up', series: [2, 3, 4, 5, 6], colorKey: 'inkomen' },
  { value: '0,4 mnd', label: 'Buffer', meaning: 'months of fixed costs your buffer covers', tone: 'up', glyph: 'up', series: [0, 0.1, 0.2, 0.3, 0.4], colorKey: 'sparen' },
  { value: '75 %', label: 'Fixed costs', meaning: 'share of income that is fixed', tone: 'flat', glyph: 'flat', series: [72, 74, 75, 75, 75], colorKey: 'wonen' },
  { value: '18 %', label: 'Discretionary', meaning: 'share of income spent freely', tone: 'up', glyph: 'down', series: [24, 22, 21, 19, 18], colorKey: 'uiteten' },
];

function renderScreen() {
  useSession.setState({ lang: 'en' });
  mockUseHealth.mockReturnValue({ data: CARDS });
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
