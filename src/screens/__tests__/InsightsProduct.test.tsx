import { render, fireEvent, within } from '@testing-library/react-native';
import { StyleSheet } from 'react-native';
import { color } from '@theme';
import { InsightsProduct } from '../InsightsProduct';
import { useProduct, type ProductModel } from '@/hooks/useProduct';
import { useSession } from '@/state/session';
import { useOverlay } from '@/state/overlay';
import { categoryColor } from '@/lib/theme';
import { Sparkline } from '@/components/charts/Sparkline';

const mockBack = jest.fn();
jest.mock('expo-router', () => ({ useRouter: () => ({ push: jest.fn(), back: mockBack, canGoBack: () => true }) }));
jest.mock('@/hooks/useProduct', () => ({ useProduct: jest.fn() }));
const mockUseProduct = useProduct as unknown as jest.Mock;
jest.mock('@/components/charts/Sparkline', () => ({ Sparkline: jest.fn(() => null) }));
const mockSparkline = Sparkline as unknown as jest.Mock;

const MODEL: ProductModel = {
  name: 'Banana',
  sub: 'Fruit',
  cents: 1420,
  delta: '+ € 3,10 vs last period · rising',
  series: [9.8, 10.4, 11.4, 10.9, 12.1, 11.6, 12.8, 12.2, 13.4, 11.1, 13.9, 14.2],
  pattern: [
    ['Bought', '6× this period · usually Saturday'],
    ['Per purchase', '1.1 kg · € 2.37'],
    ['Kilo price now', '€ 2.15'],
    ['Kilo price 6 periods ago', '€ 1.89 · + 14 %'],
    ['Same month last year', '€ 11.40'],
  ],
  kiloprijsNuCents: 215,
  stores: [
    { name: 'Lidl', fraction: 1, perKg: '€ 1,99', colorKey: 'boodschappen' },
    { name: 'Jumbo', fraction: 0.92, perKg: '€ 2,19', colorKey: 'vers' },
    { name: 'Albert Heijn', fraction: 0.85, perKg: '€ 2,35', colorKey: 'vervoer' },
  ],
  latestItem: null,
};

function renderScreen() {
  useSession.setState({ state: null, lang: 'en' });
  mockUseProduct.mockReturnValue({ data: MODEL });
  return render(<InsightsProduct sub="fruit" product="banaan" />);
}

afterEach(() => {
  useSession.setState({ state: null, lang: 'en' });
  useOverlay.setState({ sheet: null });
  mockBack.mockClear();
});

test('renders the pattern rows in order, "Kilo price now" as its own MoneyText not the plain string', async () => {
  const { getAllByText, queryByText, getByText } = await renderScreen();
  const wanted = MODEL.pattern.map(([k]) => k);
  const found = getAllByText(new RegExp(`^(${wanted.join('|')})$`)).map((el) => el.children[0]);
  expect(found).toEqual(wanted);
  // pattern[2][1] ("€ 2.15") is not rendered as plain text — it's replaced by MoneyText(kiloprijsNuCents).
  expect(queryByText('€ 2.15')).toBeNull();
  expect(getByText('€2.15')).toBeTruthy();
});

test('renders the three stores in order', async () => {
  const { getAllByText } = await renderScreen();
  const wanted = MODEL.stores.map((s) => s.name);
  const found = getAllByText(new RegExp(`^(${wanted.join('|')})$`)).map((el) => el.children[0]);
  expect(found).toEqual(wanted);
});

test('the text link opens the item-edit sheet, not a Button (controller ruling 4)', async () => {
  const { getByText } = await renderScreen();
  await fireEvent.press(getByText('Correct product or subcategory'));
  expect(useOverlay.getState().sheet).toEqual({ id: 'item-edit', props: undefined, instant: undefined });
});

test('the sparkline is pinned to the boodschappen category colour (ruling AD: prototype spark() dedupe fix)', async () => {
  await renderScreen();
  expect(mockSparkline.mock.calls[0][0]).toEqual(expect.objectContaining({ color: categoryColor('boodschappen') }));
});

// prototype `.kv .k` is ink-2 and the `.t-meta` value ink; `.barpair .amt b` is 14 px (redesign, 24 Sep 2026).
test('pattern keys are ink-2 with ink values, and store prices are 14 px', async () => {
  const { getByText } = await renderScreen();
  const style = (t: string) => StyleSheet.flatten(getByText(t).props.style);
  expect(style('Bought').color).toBe(color.light['ink-2']);
  expect(style('6× this period · usually Saturday').color).toBe(color.light.ink);
  expect(style('€ 1,99').fontSize).toBe(14);
});

// Windows visual gate (insights-product): `.kv{align-items:baseline}` puts the sm chips 10 px (title row) and
// 11 px (amount row) below their row tops, and the correction link is a 48 px `.btn.text` with centred text.
test('header chips sit on their text baselines; the correction link is a 48 px button', async () => {
  const { getByTestId } = await renderScreen();
  const off = (id: string) => (StyleSheet.flatten((getByTestId(id).props as { style: object }).style) as { marginTop?: number }).marginTop;
  expect(off('product-sub-chip')).toBe(10);
  expect(off('product-delta-chip')).toBe(11);
  expect((StyleSheet.flatten(getByTestId('product-correct').props.style) as { minHeight?: number }).minHeight).toBe(48);
});

// Phase 4: outside demo the correction link edits the product's most recent receipt line.
test('outside demo "correct product" opens ItemEdit on the latest line of this product', async () => {
  useSession.setState({ state: null, lang: 'en', demo: false });
  useOverlay.setState({ sheet: null, dialog: null, toast: null });
  mockUseProduct.mockReturnValue({ data: { ...MODEL, latestItem: { id: 31, receiptId: 9, name: 'BANANEN', priceCents: 204, product: 'banaan' } } });
  const { getByTestId } = await render(<InsightsProduct sub="fruit" product="banaan" />);
  await fireEvent.press(getByTestId('product-correct'));
  expect(useOverlay.getState().sheet).toMatchObject({ id: 'item-edit', props: { itemId: 31, receiptId: 9, name: 'BANANEN', priceCents: 204, product: 'banaan' } });
});

test('a product reads back to its subcategory', async () => {
  const r = await renderScreen();
  expect(within(r.getByTestId('header-back')).getByText('Fruit')).toBeTruthy();
});
