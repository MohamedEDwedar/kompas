import { render, fireEvent } from '@testing-library/react-native';
import { SelectField } from '../Field';

test('SelectField announces the current value alongside its label, and fires onPress', async () => {
  const onPress = jest.fn();
  const { getByRole } = await render(<SelectField label="Category (optional)" valueLabel="Clothing" onPress={onPress} />);
  const field = getByRole('button');
  expect(field.props.accessibilityLabel).toBe('Category (optional)');
  expect(field.props.accessibilityValue).toEqual({ text: 'Clothing' });
  await fireEvent.press(field);
  expect(onPress).toHaveBeenCalled();
});
