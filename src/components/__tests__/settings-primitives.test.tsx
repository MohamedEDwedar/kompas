import { render, fireEvent } from '@testing-library/react-native';
import { TextField } from '../primitives/Field';
import { KvRow } from '../KvRow';
import { Brand } from '../Brand';
import { StatusCard } from '../StatusCard';
import { SectionHeader } from '../SectionHeader';
import { radius } from '@theme';

test('TextField shows its label, names its input for screen readers and forwards changes', async () => {
  const onChange = jest.fn();
  const { getByText, getByTestId } = await render(<TextField label="Server-URL" value="https://x" onChangeText={onChange} testID="f-input" ltr />);
  expect(getByText('Server-URL')).toBeTruthy();
  expect(getByTestId('f-input').props.accessibilityLabel).toBe('Server-URL');
  fireEvent.changeText(getByTestId('f-input'), 'https://y');
  expect(onChange).toHaveBeenCalledWith('https://y');
});

// A9: the one text field also does what the settings' old Field did: secure, read-only, a trailing node, an inline error.
test('TextField: secure masks, readOnly shows static text, error and trailing render', async () => {
  const { getByTestId, getByText, queryByTestId } = await render(<><TextField label="Key" value="k" onChangeText={() => {}} secure error="Too short." trailing={<TextField label="x" value="t" readOnly />} testID="s-input" /><TextField label="Url" value="https://z" readOnly testID="ro-input" /></>);
  expect(getByTestId('s-input').props.secureTextEntry).toBe(true);
  expect(getByText('Too short.')).toBeTruthy();
  expect(getByText('https://z')).toBeTruthy();
  expect(queryByTestId('ro-input')).toBeNull(); // read-only has no input to type in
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

// Controller ruling: StatusCard's 'block' variant (default, Bank screen) is radius.input/padding 14 16
// with no shadow; 'card' (Server/Telegram) is radius.card/padding 12 16 with shadow.card.
test('StatusCard block variant uses radius.input, padding 14 16, no shadow', async () => {
  const { getByTestId, getByText } = await render(
    <StatusCard testID="sc" title="ABN AMRO" chip={{ label: 'verbonden', status: 'fine' }} meta="Toestemming geldig tot 12 mrt 2027" />
  );
  expect(getByText('ABN AMRO')).toBeTruthy();
  const style = getByTestId('sc').props.style[0];
  expect(style).toEqual(expect.objectContaining({ borderRadius: radius.input, paddingVertical: 14, paddingHorizontal: 16 }));
  expect(style.boxShadow).toBeUndefined();
});

test('StatusCard card variant uses radius.card, padding 12 16, shadow.card', async () => {
  const { getByTestId } = await render(
    <StatusCard testID="sc" variant="card" title="Verbinding" chip={{ label: 'ok · 42 ms', status: 'fine' }} meta="Kompas.Api 0.8 · laatste sync 14:02" />
  );
  const style = getByTestId('sc').props.style[0];
  expect(style).toEqual(expect.objectContaining({ borderRadius: radius.card, paddingVertical: 12, paddingHorizontal: 16 }));
  expect(style.boxShadow).toBeDefined();
});

// task-5-brief.md: SectionHeader's new `meta` prop (SettingsMail's "Afzenders" · "12 actief").
test('SectionHeader shows a plain meta string on the right when there is no link', async () => {
  const { getByText } = await render(<SectionHeader title="Afzenders" meta="12 actief" />);
  expect(getByText('Afzenders')).toBeTruthy();
  expect(getByText('12 actief')).toBeTruthy();
});

// Review of Task 12, M-8: the row is drawn 32 px high and reaches the 48 px target through hitSlop, like the chips.
test('a KvRow that opens something has a touch area of 48 px', async () => {
  const onPress = jest.fn();
  const { getByRole } = await render(<KvRow k="Set aside per month" v={null} onPress={onPress} />);
  expect(getByRole('button').props.hitSlop).toEqual({ top: 8, bottom: 8 });
  await fireEvent.press(getByRole('button'));
  expect(onPress).toHaveBeenCalledTimes(1);
});
