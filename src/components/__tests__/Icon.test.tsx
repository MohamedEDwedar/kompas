import { render } from '@testing-library/react-native';
import { Icon } from '../Icon';
import { ICONS } from '../icons.gen';
test('all 55 prototype icons exist (menu, calendar, flag, todo, and the side navigation\'s category rows)', () => { expect(Object.keys(ICONS)).toHaveLength(55); expect(ICONS).toEqual(expect.objectContaining({ menu: expect.anything(), calendar: expect.anything(), flag: expect.anything(), todo: expect.anything(), heart: expect.anything(), drop: expect.anything(), trend: expect.anything(), compare: expect.anything(), coins: expect.anything(), list: expect.anything(), store: expect.anything(), cart: expect.anything() })); expect(ICONS.bell.viewBox).toBe('0 0 24 24'); });
test('renders an svg with the requested size, viewBox, colour, stroke and body', async () => {
  const { getByTestId } = await render(<Icon name="bell" size={32} color="#000" strokeWidth={2} />); // eslint-disable-line design
  const { width, height, xml } = getByTestId('icon-bell').props;
  expect([width, height]).toEqual([32, 32]);
  expect(xml).toContain('viewBox="0 0 24 24"');
  expect(xml).toContain('stroke="#000"'); // eslint-disable-line design
  expect(xml).toContain('stroke-width="2"');
  expect(xml).toContain(ICONS.bell.body);
});
test('defaults to the size-icon token (20) and the prototype 1.75 stroke', async () => {
  const { getByTestId } = await render(<Icon name="bell" />);
  const { width, height, xml } = getByTestId('icon-bell').props;
  expect([width, height]).toEqual([20, 20]);
  expect(xml).toContain('stroke-width="1.75"');
});
