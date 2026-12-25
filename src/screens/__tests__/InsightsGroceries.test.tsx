import { render, fireEvent, within } from '@testing-library/react-native';
import { InsightsGroceries } from '../InsightsGroceries';
import { useGroceries, type GroceriesModel } from '@/hooks/useGroceries';
import { useSession } from '@/state/session';

const mockPush = jest.fn();
const mockBack = jest.fn();
jest.mock('expo-router', () => ({ useRouter: () => ({ push: mockPush, back: mockBack, canGoBack: () => true }) }));
jest.mock('@/hooks/useGroceries', () => ({ useGroceries: jest.fn() }));
const mockUseGroceries = useGroceries as unknown as jest.Mock;

// Prototype order (7b-extra-js.html SUBCATS): Fruit, Zuivel & eieren, Snacks & zoet, Vlees & vis, Brood,
// Groente, Dranken, Kant-en-klaar, Huishouden, then the static "Zonder bon" row.
const MODEL: GroceriesModel = {
  rangeLabel: '24 Aug – 23 Sep',
  spentCents: 31200,
  limitCents: 48000,
  status: 'fine',
  rows: [
    { slug: 'fruit', name: 'Fruit', cents: 4180, pct: 13, delta: '+ € 6,10', trend: 'up', discretionary: false },
    { slug: 'zuivel-eieren', name: 'Dairy & eggs', cents: 3820, pct: 12, delta: '+ € 1,40', trend: 'flat', discretionary: false },
    { slug: 'snacks-zoet', name: 'Snacks & sweets', cents: 4100, pct: 13, delta: '+ € 12,00', trend: 'up', discretionary: true },
    { slug: 'vlees-vis', name: 'Meat & fish', cents: 3650, pct: 12, delta: '− € 4,20', trend: 'down', discretionary: false },
    { slug: 'brood', name: 'Bread', cents: 2210, pct: 7, delta: '± 0', trend: 'flat', discretionary: false },
    { slug: 'groente', name: 'Vegetables', cents: 2740, pct: 9, delta: '− € 2,10', trend: 'flat', discretionary: false },
    { slug: 'dranken', name: 'Drinks', cents: 3000, pct: 10, delta: '+ € 3,50', trend: 'up', discretionary: true },
    { slug: 'kant-en-klaar', name: 'Ready-made', cents: 2200, pct: 7, delta: '+ € 5,00', trend: 'up', discretionary: true },
    { slug: 'huishouden', name: 'Household', cents: 1700, pct: 5, delta: '− € 1,00', trend: 'flat', discretionary: false },
  ],
  withoutReceipt: { cents: 6900, pct: 22 },
  coveragePct: 78,
  basket: [
    { store: 'Lidl', coverage: 83, cents: 5840 },
    { store: 'Jumbo', coverage: 70, cents: 6195 },
    { store: 'Albert Heijn', coverage: 90, cents: 6620 },
  ],
};

function renderScreen() {
  useSession.setState({ state: null, lang: 'en', demo: true });
  mockUseGroceries.mockReturnValue({ data: MODEL });
  return render(<InsightsGroceries />);
}

afterEach(() => {
  useSession.setState({ state: null, lang: 'en', demo: false });
  mockPush.mockClear();
  mockBack.mockClear();
});

test('renders the nine subcategories in prototype order, then the static "Without receipt" row', async () => {
  const { getAllByText } = await renderScreen();
  const wanted = [...MODEL.rows.map((r) => r.name), 'Without receipt'];
  const escaped = wanted.map((s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'));
  const found = getAllByText(new RegExp(`^(${escaped.join('|')})$`)).map((el) => el.children[0]);
  expect(found).toEqual(wanted);
});

test('in a household it says that the total counts your share and the rows the whole amount (G-5)', async () => {
  const note = 'The total counts your share. The rows show the whole amount.';
  expect((await renderScreen()).queryByText(note)).toBeNull();
  mockUseGroceries.mockReturnValue({ data: { ...MODEL, shares: true } });
  expect((await render(<InsightsGroceries />)).getByText(note)).toBeTruthy();
});

test('pressing a subcategory row navigates to its slug', async () => {
  const { getByText } = await renderScreen();
  await fireEvent.press(getByText('Fruit'));
  expect(mockPush).toHaveBeenCalledWith('/shopping/products/fruit');
});

test('the headline and CoverageBar render the model\'s own numbers', async () => {
  const { getByText } = await renderScreen();
  expect(getByText('€312')).toBeTruthy();
  expect(getByText('78 %')).toBeTruthy();
});

test('renders the three basket-compare stores in prototype order (Lidl, Jumbo, Albert Heijn)', async () => {
  const { getAllByText } = await renderScreen();
  const wanted = MODEL.basket.map((b) => b.store);
  const found = getAllByText(new RegExp(`^(${wanted.join('|')})$`)).map((el) => el.children[0]);
  expect(found).toEqual(wanted);
});

test('outside demo without enough prices the basket section is "Nothing yet", with no "30 staples" intro', async () => {
  useSession.setState({ state: null, lang: 'en', demo: false });
  mockUseGroceries.mockReturnValue({ data: { ...MODEL, basket: [] } });
  const { getByText, queryByText } = await render(<InsightsGroceries />);
  expect(queryByText(/staple groceries/)).toBeNull();
  expect(getByText('Nothing yet')).toBeTruthy();
});

// Phase 9 Task 3: outside demo the basket comes from the owner's own receipts (engine/basket.ts).
test('outside demo the basket shows the stores the owner\'s receipts price', async () => {
  useSession.setState({ state: null, lang: 'en', demo: false });
  mockUseGroceries.mockReturnValue({ data: { ...MODEL, basketStaples: 12, basket: [{ store: 'Lidl', coverage: 100, cents: 308 }, { store: 'Albert Heijn', coverage: 80, cents: 354 }] } });
  const { getByText, queryByText } = await render(<InsightsGroceries />);
  expect(getByText('Your 12 staple groceries at the latest price per shop.')).toBeTruthy(); // deferred item 6
  expect(getByText('Lidl')).toBeTruthy();
  expect(getByText('Albert Heijn')).toBeTruthy();
  expect(queryByText('Nothing yet')).toBeNull();
});

test('Products reads back to Shopping, its link says Rising, and the basket says N % priced', async () => {
  const r = await renderScreen();
  expect(within(r.getByTestId('header-back')).getByText('Shopping')).toBeTruthy();
  expect(r.getByText('Products')).toBeTruthy();
  expect(r.getByText('83 % priced')).toBeTruthy();
  fireEvent.press(r.getByText('Rising'));
  expect(mockPush).toHaveBeenCalledWith('/money/changed');
});
