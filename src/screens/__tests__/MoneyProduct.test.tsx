import { act, fireEvent, render } from '@testing-library/react-native';
import { MoneyProduct } from '../MoneyProduct';
import { useProductPrices, type ProductModel, type ProductShop } from '@/hooks/useProductPrices';
import { useSession } from '@/state/session';

const mockPush = jest.fn();
jest.mock('expo-router', () => ({ usePathname: () => '/money/x', useRouter: () => ({ push: mockPush, back: jest.fn(), canGoBack: () => true }), useLocalSearchParams: () => ({ key: 'Wasmiddel 100%25:boodschappen' }) }));
jest.mock('@/hooks/useProductPrices', () => ({ useProductPrices: jest.fn() }));
const mock = useProductPrices as unknown as jest.Mock;

const shop = (o: Partial<ProductShop> = {}): ProductShop => ({ key: 'albert heijn', name: 'Albert Heijn', badge: 'A', colorKey: 'boodschappen', cents: 86, unit: 'l', unitLabel: 'per litre', dateLabel: 'Price on 10 Sep', cheapest: true, fromMonth: "Apr '26", fromCents: 79, points: [79, 86], ...o });
const model = (o: Partial<ProductModel> = {}): ProductModel => ({
  title: 'Milk', categoryKey: 'boodschappen', categoryLabel: 'Groceries', boughtLabel: '4× per period',
  shops: [shop(), shop({ key: 'jumbo', name: 'Jumbo', badge: 'J', cents: 159, unit: null, unitLabel: null, dateLabel: 'Price on 8 Sep', cheapest: false, fromMonth: "Jul '26", fromCents: 149 })], ...o,
});
async function show(m: ProductModel = model()) {
  mock.mockReturnValue({ data: m });
  return render(<MoneyProduct />);
}
beforeEach(() => { jest.clearAllMocks(); useSession.setState({ lang: 'en', demo: false, state: null }); });

test('the price per shop, the cheapest now, over time, and how often it is bought', async () => {
  const r = await show();
  expect(r.getByTestId('screen-money-product')).toBeTruthy();
  for (const text of ['Money', 'Milk', 'Groceries', 'Price per shop', 'Price on 10 Sep', 'per litre', 'Price over time', "Apr '26", '€0.79', "Jul '26", '€1.49', 'Bought', '4× per period']) expect(r.getByText(text)).toBeTruthy();
  expect(r.getAllByText('Cheapest now')).toHaveLength(1);
  // A shop whose price has no unit says no unit word.
  expect(r.queryByText('per piece')).toBeNull();
  expect(r.getAllByTestId('sparkline')).toHaveLength(2);
  await act(async () => { fireEvent.press(r.getByText('Price on 8 Sep')); });
  expect(mockPush).toHaveBeenCalledWith('/shopping/shops/jumbo');
});

// expo-router has decoded the parameter; a second decode would change a name that holds a percent sign.
test('the route key reaches the hook as the router gives it', async () => {
  await show();
  expect(mock).toHaveBeenLastCalledWith('Wasmiddel 100%25:boodschappen');
});

test('no prices yet: one quiet line instead of the price cards, and no Bought when never counted', async () => {
  const r = await show(model({ shops: [], boughtLabel: null }));
  expect(r.getByText('No prices yet. They appear when a receipt lists this product.')).toBeTruthy();
  for (const text of ['Price per shop', 'Price over time', 'Bought']) expect(r.queryByText(text)).toBeNull();
});

test('a product without a category has no chip', async () => {
  expect((await show(model({ categoryKey: null, categoryLabel: null }))).queryByText('Groceries')).toBeNull();
});
