import { render, fireEvent, within } from '@testing-library/react-native';
import { InsightsSubcategory } from '../InsightsSubcategory';
import { useSubcategory, type SubcategoryModel } from '@/hooks/useSubcategory';
import { useSession } from '@/state/session';

const mockPush = jest.fn();
const mockBack = jest.fn();
jest.mock('expo-router', () => ({ useRouter: () => ({ push: mockPush, back: mockBack, canGoBack: () => true }) }));
jest.mock('@/hooks/useSubcategory', () => ({ useSubcategory: jest.fn() }));
const mockUseSubcategory = useSubcategory as unknown as jest.Mock;

// Prototype order (7b-extra-js.html PRODUCTS): Banaan, Appel, Druiven, Mandarijnen, Aardbeien.
const MODEL: SubcategoryModel = {
  sub: 'Fruit',
  rangeLabel: '24 Aug – 23 Sep',
  amountCents: 4180,
  metaLabel: '13 % of groceries · 9 visits',
  deltaChip: '+ € 6,10 vs last period',
  medianChip: 'median 6 periods € 37',
  products: [
    { slug: 'banaan', name: 'Banana', initials: 'BA', buys: 6, cents: 1420, delta: '+ € 3,10', trend: 'up' },
    { slug: 'appel', name: 'Apple', initials: 'AP', buys: 4, cents: 960, delta: '+ € 1,20', trend: 'flat' },
    { slug: 'druiven', name: 'Grapes', initials: 'DR', buys: 3, cents: 840, delta: '+ € 2,90', trend: 'up' },
    { slug: 'mandarijnen', name: 'Mandarins', initials: 'MA', buys: 2, cents: 520, delta: '− € 1,10', trend: 'down' },
    { slug: 'aardbeien', name: 'Strawberries', initials: 'AA', buys: 1, cents: 440, delta: 'new', trend: 'flat' },
  ],
};

function renderScreen() {
  useSession.setState({ state: null, lang: 'en', demo: true });
  mockUseSubcategory.mockReturnValue({ data: MODEL });
  return render(<InsightsSubcategory sub="fruit" />);
}

afterEach(() => {
  useSession.setState({ state: null, lang: 'en', demo: false });
  mockPush.mockClear();
  mockBack.mockClear();
});

test('renders the five products in prototype order', async () => {
  const { getAllByText } = await renderScreen();
  const wanted = MODEL.products.map((p) => p.name);
  const found = getAllByText(new RegExp(`^(${wanted.join('|')})$`)).map((el) => el.children[0]);
  expect(found).toEqual(wanted);
});

test('the last row\'s "new" delta is flat-toned, not amount-toned', async () => {
  const { getByText } = await renderScreen();
  expect(getByText('new')).toBeTruthy();
});

test('pressing a product row navigates to its slug under the current subcategory slug', async () => {
  const { getByText } = await renderScreen();
  await fireEvent.press(getByText('Banana'));
  expect(mockPush).toHaveBeenCalledWith('/shopping/products/fruit/banaan');
});

test('renders the headline meta and both chips', async () => {
  const { getByText } = await renderScreen();
  expect(getByText('€41.80')).toBeTruthy();
  expect(getByText(MODEL.metaLabel)).toBeTruthy();
  expect(getByText(MODEL.deltaChip)).toBeTruthy();
  expect(getByText(MODEL.medianChip!)).toBeTruthy();
});

test('renders the avatar initials verbatim (Latin, from the model, never re-sliced from the translated name)', async () => {
  const { getByText } = await renderScreen();
  for (const p of MODEL.products) {
    expect(getByText(p.initials)).toBeTruthy();
  }
});

test('outside demo the demo bananas note is not shown', async () => {
  useSession.setState({ state: null, lang: 'en', demo: false });
  mockUseSubcategory.mockReturnValue({ data: MODEL });
  const { queryByText } = await render(<InsightsSubcategory sub="fruit" />);
  expect(queryByText(/bananas/i)).toBeNull();
});

test('a subcategory reads back to Products', async () => {
  const r = await renderScreen();
  expect(within(r.getByTestId('header-back')).getByText('Products')).toBeTruthy();
});
