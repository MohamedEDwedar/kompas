import { render } from '@testing-library/react-native';
import { InsightsCategory } from '../InsightsCategory';
import { useCategory, type CategoryModel } from '@/hooks/useCategory';
import { useSession } from '@/state/session';
import { arText } from '@/test-utils/arabic';

jest.mock('expo-router', () => ({ useRouter: () => ({ back: jest.fn(), canGoBack: () => true, push: jest.fn() }) }));
jest.mock('@/hooks/useCategory', () => ({ useCategory: jest.fn() }));
const mockUseCategory = useCategory as unknown as jest.Mock;

function baseModel(overrides: Partial<CategoryModel> = {}): CategoryModel {
  return {
    label: 'Groceries',
    spentCents: 31200,
    limitCents: 48000,
    cycle: { elapsed: 21, days: 31 },
    series: [452, 489, 510, 533, 498, 571, 544, 520, 602, 556, 538, 312],
    seriesMax: 620,
    axisStart: "Oct '25",
    axisEnd: "Sep '26",
    medianCents: 54000,
    referenceCents: 42000,
    stores: [
      { name: 'Albert Heijn', visits: 5, cents: 16820 },
      { name: 'Lidl', visits: 4, cents: 11245 },
      { name: 'Jumbo', visits: 1, cents: 3135 },
    ],
    ...overrides,
  };
}

function renderScreen(model: CategoryModel, lang: 'en' | 'ar' = 'en') {
  useSession.setState({ lang });
  mockUseCategory.mockReturnValue({ data: model });
  return render(<InsightsCategory categoryKey="boodschappen" />);
}

afterEach(() => useSession.setState({ lang: 'en' }));

test('renders the shops list in fixture order (Albert Heijn, Lidl, Jumbo)', async () => {
  const { getByTestId, getAllByText } = await renderScreen(baseModel());
  expect(getByTestId('screen-insights-category')).toBeTruthy();
  const found = getAllByText(/^(Albert Heijn|Lidl|Jumbo)$/).map((el) => el.children[0]);
  expect(found).toEqual(['Albert Heijn', 'Lidl', 'Jumbo']);
});

test('ar: the Nibud chip isolates only the amount, the space stays outside (triage #13)', async () => {
  const { getByText } = await renderScreen(baseModel(), 'ar');
  expect(getByText(arText('Nibud ⁦٤٢٠ يورو⁩'))).toBeTruthy();
});

test('omits the median/reference caption when the category has neither', async () => {
  const { queryByText } = await renderScreen(baseModel({ medianCents: null, referenceCents: null }));
  expect(queryByText(/Solid line/)).toBeNull();
});

test('outside demo the legend is composed over the real median and Nibud reference', async () => {
  useSession.setState({ demo: false });
  const { getByText } = await renderScreen(baseModel({ medianCents: 31000, referenceCents: 40000 }));
  expect(getByText('Solid line: your median €310 · dashed: Nibud €400')).toBeTruthy();
});

test('in Arabic the composed legend is translated too', async () => {
  useSession.setState({ demo: false });
  const { queryByText } = await renderScreen(baseModel({ medianCents: 31000, referenceCents: 40000 }), 'ar');
  expect(queryByText(/Doorgetrokken/)).toBeNull();
});

// Redesign (prototype insights-category.html, 24 Sep 2026): the chart on a card with its median chip, and
// shop rows with an avatar and a share bar ("5 visits · 54 %").
test('shows the median chip and shop rows with avatars and their share of the category', async () => {
  const { getByText, getAllByTestId } = await renderScreen(baseModel());
  expect(getByText('median €540')).toBeTruthy();
  expect(getByText('AH')).toBeTruthy();
  expect(getByText('5 visits · 54 %')).toBeTruthy();
  expect(getByText('1 visit · 10 %')).toBeTruthy();
  expect(getAllByTestId('barshare-fill')).toHaveLength(3);
});

test('the back label reads Money', async () => {
  const { getByText } = await renderScreen(baseModel());
  expect(getByText('Money')).toBeTruthy();
});
