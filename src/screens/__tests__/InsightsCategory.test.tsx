import { fireEvent, render } from '@testing-library/react-native';
import { InsightsCategory } from '../InsightsCategory';
import { useCategory, type CategoryModel } from '@/hooks/useCategory';
import { useSession } from '@/state/session';
import { t } from '@/i18n';
import { arText } from '@/test-utils/arabic';

const mockReplace = jest.fn();
jest.mock('expo-router', () => ({ useRouter: () => ({ back: jest.fn(), canGoBack: () => true, push: jest.fn(), replace: mockReplace }) }));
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

function renderScreen(model: CategoryModel, lang: 'en' | 'nl' | 'ar' = 'en') {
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

test('ar: the Typical chip isolates only the amount, the space stays outside (triage #13)', async () => {
  const { getByText } = await renderScreen(baseModel(), 'ar');
  expect(getByText(arText('المعتاد ⁦٤٢٠ يورو⁩'))).toBeTruthy();
});

test('omits the median/reference caption when the category has neither', async () => {
  const { queryByText } = await renderScreen(baseModel({ medianCents: null, referenceCents: null }));
  expect(queryByText(/Solid line/)).toBeNull();
});

test('outside demo the legend is composed over the real median and typical reference', async () => {
  useSession.setState({ demo: false });
  const { getByText } = await renderScreen(baseModel({ medianCents: 31000, referenceCents: 40000 }));
  expect(getByText('Solid line: your median €310 · dashed: Typical €400')).toBeTruthy();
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

// Clarity C6 (Screen/InsightsCategory-Differs): the budget and the Money row count differently; one quiet line says so, only when they differ.
test.each([
  ['en', /^This budget counts cash, and what you still owe in full on the day you bought it\. Money shows what left your account\.$/],
  ['nl', /^Dit budget telt ook contant geld mee/], ['ar', /[\u0600-\u06FF]/],
] as const)('a budget that differs from its Money row says why (%s)', async (lang, text) => {
  const line = t('this-budget-counts-cash-and-what-you-still-owe-i', lang);
  expect(line).toMatch(text);
  expect((await renderScreen(baseModel({ differs: true }), lang)).getByText(line)).toBeTruthy();
  expect((await renderScreen(baseModel(), lang)).queryAllByText(line)).toHaveLength(0);
});

test('the back label reads Money', async () => {
  const { getByText } = await renderScreen(baseModel());
  expect(getByText('Money')).toBeTruthy();
});

test.each([
  [true, 'en', 'Typical'], [true, 'nl', 'Gebruikelijk'], [true, 'ar', 'المعتاد'],
  [false, 'en', 'Typical'], [false, 'nl', 'Gebruikelijk'], [false, 'ar', 'المعتاد'],
] as const)('the legend reads Typical, never Nibud (demo=%s, %s)', async (demo, lang, word) => {
  useSession.setState({ demo });
  const r = await renderScreen(baseModel({ medianCents: 31000, referenceCents: 40000 }), lang);
  expect(r.queryAllByText(/Nibud/).length).toBe(0);
  expect(r.getAllByText(new RegExp(word)).length).toBeGreaterThan(0); // the legend line
});

test('a category with no shops has no "Shops this period" section', async () => {
  const r = await renderScreen(baseModel({ stores: [] }));
  expect(r.queryByText('Shops this period')).toBeNull();
});

// A link to a category that is not there (a merged one, a stale link) showed an empty screen without a way back.
test.each([
  ['en', 'This category was not found.', 'To Money'], ['nl', 'Deze categorie is niet gevonden.', 'Naar Geld'], ['ar', 'لم يُعثر على هذه الفئة.', 'إلى المال'],
] as const)('a category that is not found says so, with a way back (%s)', async (lang, text, button) => {
  useSession.setState({ lang });
  mockUseCategory.mockReturnValue({ data: null });
  const { getByText, getByTestId } = await render(<InsightsCategory categoryKey="weg" />);
  expect(getByTestId('screen-insights-category-notfound')).toBeTruthy();
  expect(getByText(text)).toBeTruthy();
  await fireEvent.press(getByText(button));
  expect(mockReplace).toHaveBeenCalledWith('/money');
});

test('nothing is said while the category is still loading', async () => {
  mockUseCategory.mockReturnValue({ data: undefined });
  expect((await render(<InsightsCategory categoryKey="boodschappen" />)).toJSON()).toBeNull();
});
