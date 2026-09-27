import { render, fireEvent } from '@testing-library/react-native';
import { Field } from '../Field';
import { KvRow } from '../KvRow';
import { Brand } from '../Brand';
import { StatusCard } from '../StatusCard';
import { SectionHeader } from '../SectionHeader';
import { radius } from '@theme';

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
