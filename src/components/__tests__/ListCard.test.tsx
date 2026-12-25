import { PixelRatio, StyleSheet } from 'react-native';
import { render } from '@testing-library/react-native';
import { ListCard, type ListCardView } from '../ListCard';
import { useSession } from '@/state/session';
import { withSafeArea } from '@/test-utils/safeArea';

const view = (name: string): ListCardView => ({ id: 1, name, chip: 'Weekly', period: '1-7 Sep', plannedCents: 1000, planned: 'planned', fraction: 0.5, progress: '1/2', ticked: '1 ticked', icon: 'cart', category: 'vers' });

test('a planned total goes before the cheapest shop found; without either there is a dash', async () => {
  useSession.setState({ lang: 'en' });
  const best = { cents: 7240, words: 'cheapest found, estimated', shop: 'Lidl' };
  const card = async (v: Partial<ListCardView>) => { const r = await render(withSafeArea(<ListCard v={{ ...view('L'), ...v }} onOpen={jest.fn()} />)); const seen = ['€10.00', 'planned', '€72.40', 'cheapest found, estimated', 'Lidl', '–'].filter((s) => r.queryByText(s)); await r.unmount(); return seen; };
  expect(await card({ best })).toEqual(['€10.00', 'planned']);
  expect(await card({ plannedCents: null, best })).toEqual(['€72.40', 'cheapest found, estimated', 'Lidl']);
  expect(await card({ plannedCents: null, best: null })).toEqual(['planned', '–']);
});

test('the words under the total never push the name away: they take 45 % at the most and wrap, and at large text they go under the name (S-66)', async () => {
  useSession.setState({ lang: 'nl' });
  const v = { ...view('Maandelijks Sep'), plannedCents: null, best: { cents: 7240, words: 'goedkoopst gevonden, geschat', shop: 'Albert Heijn' } };
  const styles = async () => { const r = await render(withSafeArea(<ListCard v={v} onOpen={jest.fn()} />)); const of = (id: string) => StyleSheet.flatten(r.getByTestId(id).props.style); const seen = [of('list-head'), of('list-text'), of('list-total')]; expect(r.getByText('goedkoopst gevonden, geschat').props.numberOfLines).toBeUndefined(); await r.unmount(); return seen; };
  const spy = jest.spyOn(PixelRatio, 'getFontScale').mockReturnValue(1); // React Native's own mock says 2
  const [head, text, total] = await styles();
  expect([head.flexWrap, text.flexBasis, text.flexShrink, total.maxWidth, total.flexShrink]).toEqual(['wrap', 88, 1, '45%', 1]);
  spy.mockReturnValue(2);
  // under the name it has the whole line, so that no amount breaks in two (re-review, point C)
  try { const big = await styles(); expect([big[1].flexBasis, big[2].maxWidth]).toEqual([176, '100%']); } finally { spy.mockRestore(); } // 40 for the tile, 176, and up to 45 % of 340: more than a line holds
});

test('in Arabic a Latin list name stays left-to-right, an Arabic one is left alone', async () => {
  useSession.setState({ lang: 'ar' });
  const latin = await render(withSafeArea(<ListCard v={view('Weekly 14')} onOpen={jest.fn()} />));
  expect(StyleSheet.flatten(latin.getByTestId('list-name').props.style).writingDirection).toBe('ltr');
  const arabic = await render(withSafeArea(<ListCard v={view('الأسبوع')} onOpen={jest.fn()} />));
  expect(StyleSheet.flatten(arabic.getAllByTestId('list-name').at(-1)!.props.style).writingDirection).not.toBe('ltr');
});
