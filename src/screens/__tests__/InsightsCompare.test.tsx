import { render, fireEvent } from '@testing-library/react-native';
import { InsightsCompare } from '../InsightsCompare';
import { useCompare, type CompareModel } from '@/hooks/useCompare';
import { useSession } from '@/state/session';

const mockBack = jest.fn();
jest.mock('expo-router', () => ({ useRouter: () => ({ push: jest.fn(), back: mockBack, canGoBack: () => true }) }));
jest.mock('@/hooks/useCompare', () => ({ useCompare: jest.fn() }));
let mockNarration: { text: string; chip: string } | null = null;
jest.mock('@/hooks/useNarration', () => ({ useNarration: () => ({ data: mockNarration }) }));
const mockUseCompare = useCompare as unknown as jest.Mock;

const MODEL: CompareModel = {
  currentRangeLabel: '24 Aug – 23 Sep',
  previousRangeLabel: '24 Jul – 23 Aug',
  rows: [
    { key: 'boodschappen', label: 'Groceries', current: '€ 312', previous: '€ 308', delta: { text: '+ € 4', tone: 'tight' } },
    { key: 'uiteten', label: 'Eating out', current: '€ 96', previous: '€ 55', delta: { text: '+ € 41', tone: 'tight' } },
    { key: 'bezorgd', label: 'Delivered', current: '€ 44', previous: '€ 53', delta: { text: '− € 9', tone: 'fine' } },
  ],
  totals: { a: '€ 642', b: '€ 522', delta: { text: '+ € 120', tone: 'tight' } },
};

function renderScreen() {
  useSession.setState({ state: null, lang: 'en', demo: true });
  mockUseCompare.mockReturnValue({ data: MODEL });
  return render(<InsightsCompare />);
}

afterEach(() => {
  useSession.setState({ state: null, lang: 'en', demo: false });
  mockBack.mockClear();
  mockUseCompare.mockClear();
});

test('renders the category rows in order, then the bold Total row', async () => {
  const { getAllByText } = await renderScreen();
  const wanted = [...MODEL.rows.map((r) => r.label), 'Total'];
  const found = getAllByText(new RegExp(`^(${wanted.join('|')})$`)).map((el) => el.children[0]);
  expect(found).toEqual(wanted);
});

test('the table head uses the model\'s own current/previous range labels', async () => {
  const { getByText } = await renderScreen();
  expect(getByText(MODEL.currentRangeLabel)).toBeTruthy();
  expect(getByText(MODEL.previousRangeLabel)).toBeTruthy();
});

test('switching the Segmented control re-queries useCompare with the selected mode', async () => {
  const { getByText } = await renderScreen();
  await fireEvent.press(getByText('Median 6'));
  expect(mockUseCompare).toHaveBeenLastCalledWith('median');
});

test('outside demo the narration is "Nothing yet", never the demo sentence', async () => {
  useSession.setState({ state: null, lang: 'en', demo: false });
  mockUseCompare.mockReturnValue({ data: MODEL });
  const { getByText, queryByText } = await render(<InsightsCompare />);
  expect(queryByText(/Your variable spending was € 642/)).toBeNull();
  expect(getByText('Nothing yet')).toBeTruthy();
});

// Phase 8 Task 9: outside demo the model's checked narration shows, with the tools it was built from.
test('outside demo a checked narration shows with its source chip', async () => {
  mockNarration = { text: 'Je variabele uitgaven waren € 642.', chip: 'looked up: period overview, movers, compare periods' };
  useSession.setState({ demo: false, lang: 'en' });
  mockUseCompare.mockReturnValue({ data: MODEL });
  const { getByText, queryByText } = await render(<InsightsCompare />);
  expect(getByText('Je variabele uitgaven waren € 642.')).toBeTruthy();
  expect(getByText('looked up: period overview, movers, compare periods')).toBeTruthy();
  expect(queryByText('Nothing yet')).toBeNull();
  mockNarration = null;
});

test('the back label reads Money', async () => {
  const { getByText } = await renderScreen();
  expect(getByText('Money')).toBeTruthy();
});
