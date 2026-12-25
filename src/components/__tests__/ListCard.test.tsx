import { StyleSheet } from 'react-native';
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

test('in Arabic a Latin list name stays left-to-right, an Arabic one is left alone', async () => {
  useSession.setState({ lang: 'ar' });
  const latin = await render(withSafeArea(<ListCard v={view('Weekly 14')} onOpen={jest.fn()} />));
  expect(StyleSheet.flatten(latin.getByTestId('list-name').props.style).writingDirection).toBe('ltr');
  const arabic = await render(withSafeArea(<ListCard v={view('الأسبوع')} onOpen={jest.fn()} />));
  expect(StyleSheet.flatten(arabic.getAllByTestId('list-name').at(-1)!.props.style).writingDirection).not.toBe('ltr');
});
