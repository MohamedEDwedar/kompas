import { render } from '@testing-library/react-native';
import { LogViewer } from '../LogViewer';

test('error lines are marked and the block is LTR', async () => {
  const { getByText, getByTestId } = await render(<LogViewer lines={[{ text: 'ok line', error: false }, { text: 'ERROR timeout', error: true }]} />);
  expect(getByText('ERROR timeout').props.style).toEqual(expect.arrayContaining([expect.objectContaining({ color: expect.any(String) })]));
  // Every line's piece of the card is LTR (Performance A: the lines are a virtualised list).
  expect(getByText('ok line').parent!.props.style).toEqual(expect.arrayContaining([expect.objectContaining({ direction: 'ltr' })]));
  expect(getByTestId('log-viewer')).toBeTruthy();
});

test('a long log mounts only the first lines', async () => {
  const lines = Array.from({ length: 2000 }, (_, i) => ({ text: `line ${i}`, error: false }));
  const { queryByText } = await render(<LogViewer lines={lines} />);
  expect(queryByText('line 0')).toBeTruthy();
  expect(queryByText('line 1999')).toBeNull();
});
