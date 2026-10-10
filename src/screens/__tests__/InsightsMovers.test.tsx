import { render } from '@testing-library/react-native';
import { InsightsMovers } from '../InsightsMovers';
import { useMovers, type MoversModel } from '@/hooks/useMovers';
import { useSession } from '@/state/session';

const mockBack = jest.fn();
jest.mock('expo-router', () => ({ useRouter: () => ({ push: jest.fn(), back: mockBack, canGoBack: () => true }) }));
jest.mock('@/hooks/useMovers', () => ({ useMovers: jest.fn() }));
const mockUseMovers = useMovers as unknown as jest.Mock;

// Prototype order (7b-extra-js.html MOVERS_UP/MOVERS_DOWN).
const MODEL: MoversModel = {
  rangeLabel: '24 Aug – 23 Sep against the previous period',
  up: [
    { name: 'Clothing · bol.com', category: 'Clothing', deltaCents: 6000, colorKey: 'kleding' },
    { name: 'Eating out · Restaurant', category: 'Eating out', deltaCents: 4100, colorKey: 'uiteten' },
    { name: 'Snacks & sweets', category: 'Groceries', deltaCents: 1200, colorKey: 'boodschappen' },
    { name: 'Fruit', category: 'Groceries', deltaCents: 610, colorKey: 'boodschappen' },
  ],
  down: [
    { name: 'Transport · OV', category: 'Transport', deltaCents: -3800, colorKey: 'vervoer' },
    { name: 'Meat & fish', category: 'Groceries', deltaCents: -420, colorKey: 'boodschappen' },
    { name: 'Delivered', category: 'Home delivery', deltaCents: -900, colorKey: 'bezorgd' },
  ],
};

function renderScreen() {
  useSession.setState({ state: null, lang: 'en' });
  mockUseMovers.mockReturnValue({ data: MODEL });
  return render(<InsightsMovers />);
}

afterEach(() => {
  useSession.setState({ state: null, lang: 'en' });
  mockBack.mockClear();
});

test('renders "more spent" then "less spent" rows, each in prototype order', async () => {
  const { getAllByText } = await renderScreen();
  const wanted = [...MODEL.up.map((r) => r.name), ...MODEL.down.map((r) => r.name)];
  const found = getAllByText(new RegExp(`^(${wanted.map((s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).join('|')})$`)).map((el) => el.children[0]);
  expect(found).toEqual(wanted);
});

test('renders the range meta', async () => {
  const { getByText } = await renderScreen();
  expect(getByText(MODEL.rangeLabel)).toBeTruthy();
});

test('the back label reads Money', async () => {
  const { getByText } = await renderScreen();
  expect(getByText('Money')).toBeTruthy();
  expect(getByText('Rising')).toBeTruthy();
});
