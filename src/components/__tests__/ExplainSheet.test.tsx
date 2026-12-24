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
