import { render, screen } from '@testing-library/react-native';
import { arText } from '@/test-utils/arabic';
import { withSafeArea } from '@/test-utils/safeArea';
import { useSession } from '@/state/session';
import { ShopTotals, type ShopTotalView } from '../ShopTotals';

// Clarity C11 step 8 (prototype `[data-component=ShopTotals]`): the whole list at each shop.
const ROWS: ShopTotalView[] = [
  { store: 'jumbo', name: 'Jumbo', cents: 4070, best: true, estimated: 1, missing: 0 }, { store: 'ah', name: 'Albert Heijn', cents: 4195, best: false, estimated: 0, missing: 0 },
  { store: 'lidl', name: 'Lidl', cents: 3446, best: false, estimated: 0, missing: 2 }, { store: 'aldi', name: 'Aldi', cents: null, best: false, estimated: 0, missing: 0 },
];
afterAll(() => useSession.setState({ lang: 'en' }));

test('every shop with its total or that it has no price, a guess and a gap marked, the cheapest found once; what is said below; where the prices come from', async () => {
  useSession.setState({ lang: 'en' });
  await render(withSafeArea(<ShopTotals rows={ROWS} says={['One reason.', 'Another.']} split="Lidl + Albert Heijn" />));
  for (const s of ['The whole list per shop', 'Jumbo', '€40.70', 'Albert Heijn', '€41.95', 'Lidl', '€34.46', 'Cheapest found', '1 estimated', '2 items without a price', 'Aldi', 'no price', '–', 'One reason.', 'Another.', 'Cheaper at two shops: Lidl + Albert Heijn', 'From the prices Kompas found.']) expect(screen.getAllByText(s)).toHaveLength(1);
});

test('nothing is said that is not given', async () => {
  useSession.setState({ lang: 'en' });
  await render(withSafeArea(<ShopTotals rows={ROWS.map((r) => ({ ...r, best: false }))} says={[]} />));
  for (const s of ['Cheapest found', /two shops/]) expect(screen.queryByText(s)).toBeNull();
});

test.each([
  ['nl', ['De hele lijst per winkel', 'Goedkoopst gevonden', '1 geschat', '2 producten zonder prijs', 'geen prijs', 'Goedkoper bij twee winkels: Lidl + Albert Heijn', 'Op basis van de prijzen die Kompas vond.']],
  ['ar', ['القائمة كاملة لكل متجر', 'الأرخص مما وُجد', '١ تقديري', 'منتجان بلا سعر', 'أرخص في متجرين: Lidl + Albert Heijn', 'بناءً على الأسعار التي وجدها Kompas.']],
] as const)('%s', async (lang, words) => {
  useSession.setState({ lang });
  await render(withSafeArea(<ShopTotals rows={ROWS} says={[]} split="Lidl + Albert Heijn" />));
  for (const w of words) expect(screen.getAllByText(lang === 'ar' ? arText(w) : w)).toHaveLength(1);
});
