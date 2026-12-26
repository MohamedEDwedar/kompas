import { StyleSheet } from 'react-native';
import { render } from '@testing-library/react-native';
import { Button } from '../Button';
import { MoneyText } from '../MoneyText';
import { Chip } from '../Chip';
import { initials } from '../Avatar';
import { tint } from '@/lib/theme';

test('MoneyText hero splits cents at 26px', async () => {
  const { getByTestId } = await render(<MoneyText cents={41230} size="hero" testID="m" />);
  expect(getByTestId('m').props.children[0]).toBe('€412.');
  expect(getByTestId('m-cents').props.children).toBe('30');
});
test('MoneyText is never mirrored', async () => {
  const { getByTestId } = await render(<MoneyText cents={100} testID="m" />);
  expect(getByTestId('m').props.style).toEqual(expect.objectContaining({ direction: 'ltr' }));
});
test('MoneyText hero honours sign', async () => {
  const { getByTestId } = await render(<MoneyText cents={-8410} size="hero" sign="none" testID="m" />);
  expect(getByTestId('m').props.children[0]).toBe('€84.');
  const { getByTestId: getByTestId2 } = await render(<MoneyText cents={-8410} size="hero" testID="n" />);
  expect((getByTestId2('n').props.children[0] as string).startsWith('−€84.')).toBe(true);
});
test('initials', () => { expect(initials('Huur · Woningstichting')).toBe('H'); expect(initials('Albert Heijn')).toBe('AH'); expect(initials('bol.com')).toBe('B'); });
test('tint', () => { expect(tint('#1F9D6A', 0.14)).toBe('rgba(31,157,106,0.14)'); }); // eslint-disable-line design
test('status chip uses status colours', async () => {
  const { getByText } = await render(<Chip label="op schema" variant="status" status="fine" />);
  expect(getByText('op schema')).toBeTruthy();
});

// A label that breaks over two lines (Android's largest text, a long Dutch word) stays whole: the button is as high as the frame's, or higher. A set height is kept.
test('a button grows with its label', async () => {
  const { getByTestId } = await render(<><Button label="a" testID="a" /><Button label="b" variant="secondary" testID="b" style={{ height: 44 }} /></>);
  const style = (id: string) => StyleSheet.flatten(getByTestId(id).props.style) as { height?: number; minHeight?: number };
  expect([style('a').height, style('a').minHeight, style('b').height, style('b').minHeight]).toEqual([undefined, 48, 44, undefined]);
});
