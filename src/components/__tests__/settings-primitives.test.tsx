import { render, fireEvent } from '@testing-library/react-native';
import { Field } from '../Field';
import { KvRow } from '../KvRow';
import { Brand } from '../Brand';

test('Field shows its label and forwards changes', async () => {
  const onChange = jest.fn();
  const { getByText, getByTestId } = await render(<Field label="Server-URL" value="https://x" onChange={onChange} testID="f" />);
  expect(getByText('Server-URL')).toBeTruthy();
  fireEvent.changeText(getByTestId('f-input'), 'https://y');
  expect(onChange).toHaveBeenCalledWith('https://y');
});

// Plan's KvRow test used kBold/k/value and two separate getByText lookups; adapted to D2's actual
// KvRow props (task-1-brief.md ruling 7: `bold` is the plan's `kBold`, value slot is `v` not
// `value`) AND to D2's actual render tree, where `bold` and `k` share one outer Txt (KvRow.tsx:13-16)
// rather than being separate Text nodes — so "gisteren" alone isn't a distinct queryable element.
// One getByText on the full concatenated string still proves both presence and order (bold before k).
test('KvRow renders the bold key part before the meta part', async () => {
  const { getByText } = await render(<KvRow bold="Saldo" k="gisteren" v={null} />);
  expect(getByText('Saldo gisteren')).toBeTruthy();
});

test('Brand is never mirrored', async () => {
  const { getByTestId } = await render(<Brand size={72} />);
  expect(getByTestId('brand-mark').props.style).toEqual(expect.arrayContaining([expect.objectContaining({ direction: 'ltr' })]));
});
