import { render } from '@testing-library/react-native';
import { Icon } from '../Icon';
import { ICONS } from '../icons.gen';
test('all 33 prototype icons exist', () => { expect(Object.keys(ICONS)).toHaveLength(33); expect(ICONS.bell.viewBox).toBe('0 0 24 24'); });
test('renders an svg with the requested size', async () => {
  const { getByTestId } = await render(<Icon name="bell" size={20} color="#000" />); // eslint-disable-line design
  expect(getByTestId('icon-bell').props.width).toBe(20);
});
