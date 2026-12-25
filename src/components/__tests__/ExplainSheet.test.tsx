import { StyleSheet } from 'react-native';
import { fireEvent, render } from '@testing-library/react-native';
import { ExplainSheet } from '../ExplainSheet';
import { Sheet } from '../Sheet';
import { withSafeArea } from '@/test-utils/safeArea';
import { useSession } from '@/state/session';
import type { ExplainModel } from '@/engine/explain';
import { arText } from '@/test-utils/arabic';

const part = (label: string, cents: number, key: string) => ({ label, cents, link: { route: `/money/category/${key}` } });
const model: ExplainModel = {
  title: 'How is this calculated?', period: '24 Aug – 23 Sep',
  lines: [
    { id: 'in', label: 'In', cents: 300000, sign: '+', link: { route: '/money/transactions' } },
    { id: 'fixed', label: 'Fixed costs', cents: 110000, sign: '−', link: { route: '/plan/fixed' }, parts: [part('Housing', 100000, 'wonen'), part('Insurance', 4000, 'a'), part('Gym', 3000, 'b'), part('Water', 2000, 'c'), part('Phone', 1000, 'd')] },
  ],
  total: { label: 'Kept', cents: 190000 },
  foot: { label: 'Saved to your own savings', cents: 25000 },
  note: 'Transfers between your own accounts are not counted',
};
const show = (m: ExplainModel | null, onLink = jest.fn(), onClose = jest.fn()) => render(withSafeArea(<Sheet onClose={onClose} instant><ExplainSheet model={m} onLink={onLink} onClose={onClose} /></Sheet>));
beforeEach(() => useSession.setState({ lang: 'en' }));

test('lines, four parts, "1 more", the total, the foot and the note are shown; only a minus is drawn', async () => {
  const { getByText, queryByText } = await show(model);
  expect(getByText('How is this calculated?')).toBeTruthy();
  expect(getByText('24 Aug – 23 Sep')).toBeTruthy();
  expect(getByText('In')).toBeTruthy();
  expect(getByText('€3,000.00')).toBeTruthy();
  expect(getByText('−')).toBeTruthy();
  expect(queryByText('+')).toBeNull();
  expect(getByText('Water')).toBeTruthy();
  expect(queryByText('Phone')).toBeNull();
  expect(getByText('1 more')).toBeTruthy();
  expect(getByText('Kept')).toBeTruthy();
  expect(getByText('Saved to your own savings')).toBeTruthy();
  expect(getByText('€250.00')).toBeTruthy();
  expect(getByText('Transfers between your own accounts are not counted')).toBeTruthy();
});

test('a line, a part and "more" open where the number comes from', async () => {
  const onLink = jest.fn();
  const { getByText } = await show(model, onLink);
  await fireEvent.press(getByText('In'));
  expect(onLink).toHaveBeenLastCalledWith({ route: '/money/transactions' });
  await fireEvent.press(getByText('Housing'));
  expect(onLink).toHaveBeenLastCalledWith({ route: '/money/category/wonen' });
  await fireEvent.press(getByText('1 more'));
  expect(onLink).toHaveBeenLastCalledWith({ route: '/plan/fixed' });
});

test('what is in no figure: under its line, and after the foot, each opening its page; two notes are two sentences', async () => {
  const onLink = jest.fn();
  const shared = { route: '/plan/shared' };
  const { getByText } = await show({
    ...model, lines: [{ ...model.lines[0], aside: [{ label: 'From Sara, not counted until you choose', cents: 50000, link: shared }] }, model.lines[1]],
    beside: { label: 'Paid for Sara', cents: 62066, link: shared }, note: ['Out counts only your share.', 'Transfers between your own accounts are not counted'],
  }, onLink);
  expect([getByText('€500.00'), getByText('€620.66'), getByText('Out counts only your share.'), getByText('Transfers between your own accounts are not counted')]).toHaveLength(4);
  for (const label of ['From Sara, not counted until you choose', 'Paid for Sara']) {
    onLink.mockClear();
    await fireEvent.press(getByText(label));
    expect(onLink).toHaveBeenCalledWith(shared);
  }
});

test('Close closes, and is there while the figures still load', async () => {
  const onClose = jest.fn();
  const { getByText } = await show(null, jest.fn(), onClose);
  await fireEvent.press(getByText('Close'));
  expect(onClose).toHaveBeenCalled();
});

test('in Arabic the rest of the parts is counted in Arabic', async () => {
  useSession.setState({ lang: 'ar' });
  const { getByText } = await show(model);
  expect(getByText(arText('١ أخرى'))).toBeTruthy();
});

// The rules of the frames (`.list > * + *`): a line that is the list's own child carries its rule inside its 48; a line with parts or
// a quiet line sits in a box that carries the rule.
test('a plain row carries its own rule, the first none; with a quiet line under it the box does', async () => {
  const lines: ExplainModel['lines'] = [
    { id: 'income', label: 'Income', cents: 330000, sign: '' },
    { id: 'instalments', label: 'Instalments due', cents: 0, sign: '', parts: [], details: [] },
    { id: 'klarna', label: 'Klarna', cents: 10300, sign: '', details: ['Klarna note'] },
  ];
  const { getByText } = await show({ ...model, lines });
  const row = (text: string) => { let n = getByText(text).parent; while (n && !StyleSheet.flatten(n.props.style)?.minHeight) n = n.parent; return n!; };
  const style = (n: { props: { style?: unknown } }) => (StyleSheet.flatten(n.props.style as never) ?? {}) as { borderTopWidth?: number };
  expect(style(row('Income'))).toMatchObject({ minHeight: 48 });
  expect(style(row('Income')).borderTopWidth).toBeUndefined();
  // Nothing under it: an empty list of parts or of quiet lines makes no box, and no blank under the row.
  expect(style(row('Instalments due'))).toMatchObject({ minHeight: 48, borderTopWidth: 1 });
  expect(style(row('Instalments due').parent!).borderTopWidth).toBeUndefined();
  expect(row('Instalments due').parent!.children).toHaveLength(1);
  expect(style(row('Klarna')).borderTopWidth).toBeUndefined();
  expect(style(row('Klarna').parent!)).toMatchObject({ borderTopWidth: 1 });
  const note = getByText('Klarna note').parent!;
  expect(style(note)).toMatchObject({ paddingBottom: 12 });
  expect(style(note).borderTopWidth).toBeUndefined();
});

test('a long name wraps and leaves the amount its place', async () => {
  const name = 'ABN AMRO Flexibel Krediet gezamenlijk';
  const { getByText } = await show({ title: 'How is this calculated?', lines: [{ id: 'a', label: name, cents: 100000, sign: '+' }] });
  expect(StyleSheet.flatten(getByText(name).props.style)).toMatchObject({ flexShrink: 1 });
});

test('a model without a total shows its lines and no total row', async () => {
  const { getByText, queryByText } = await show({ title: 'How is this calculated?', lines: [{ id: 'a', label: 'Income received', cents: 100000, sign: '' }] });
  expect(getByText('Income received')).toBeTruthy();
  expect(queryByText('Kept')).toBeNull();
});
