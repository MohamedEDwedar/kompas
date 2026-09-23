import { render } from '@testing-library/react-native';
import { LogViewer } from '../LogViewer';

test('error lines are marked and the block is LTR', async () => {
  const { getByText, getByTestId } = await render(<LogViewer lines={[{ text: 'ok line', error: false }, { text: 'ERROR timeout', error: true }]} />);
  expect(getByText('ERROR timeout').props.style).toEqual(expect.arrayContaining([expect.objectContaining({ color: expect.any(String) })]));
  expect(getByTestId('log-viewer').props.style).toEqual(expect.arrayContaining([expect.objectContaining({ direction: 'ltr' })]));
});
