import { fireEvent, render } from '@testing-library/react-native';
import type { ShownText } from '@/services/translate/read';
import { useSession } from '@/state/session';
import { OriginalLine } from '../OriginalLine';
import { OriginalToggle } from '../OriginalToggle';
import { ReceiptItemRow } from '../ReceiptItemRow';
import { TranslatedBy } from '../TranslatedBy';

const shown: ShownText = { text: 'Rent for September', original: 'Huur van september', by: 'google' };
beforeEach(() => useSession.setState({ lang: 'en', demo: false, theme: 'light' }));

test('the translation, and small under it what was received; the button shows only that', async () => {
  const r = await render(<OriginalLine shown={shown} original={false} />);
  expect(r.getByText('Rent for September')).toBeTruthy();
  expect(r.getByText('Huur van september').props.accessibilityLabel).toBe('As received: Huur van september');
  await r.rerender(<OriginalLine shown={shown} original />);
  expect(r.getAllByText('Huur van september')).toHaveLength(1);
  expect(r.queryByText('Rent for September')).toBeNull();
});
test('a text without a translation stands there once', async () => {
  const r = await render(<OriginalLine shown={{ text: 'Huur', original: null, by: null }} original={false} />);
  expect(r.getAllByText('Huur')).toHaveLength(1);
});
test('in Arabic what was received is one run of its own direction, alone too', async () => {
  useSession.setState({ lang: 'ar' });
  const r = await render(<OriginalLine shown={{ ...shown, text: 'إيجار سبتمبر' }} original={false} />);
  expect(r.getByText('\u2068Huur van september\u2069')).toBeTruthy();
  await r.rerender(<OriginalLine shown={{ text: 'Huur 12-09', original: null, by: null }} original={false} />);
  expect(r.getByText('\u2068Huur 12-09\u2069')).toBeTruthy();
});
test('at 200 % both can be read whole: neither is cut to one line, on a page or in a receipt', async () => {
  const r = await render(<><OriginalLine shown={shown} original={false} /><ReceiptItemRow name="Black leather coat, size XL" sub="Zwarte leren jas maat XL" /><ReceiptItemRow name="Cola" /></>);
  for (const text of ['Rent for September', 'Huur van september', 'Black leather coat, size XL', 'Zwarte leren jas maat XL']) expect([text, r.getByText(text).props.numberOfLines]).toEqual([text, undefined]);
  expect(r.getByText('Cola').props.numberOfLines).toBe(1);
});
test('the button says what a tap does', async () => {
  const onPress = jest.fn();
  const r = await render(<OriginalToggle on={false} onPress={onPress} />);
  await fireEvent.press(r.getByText('Original'));
  expect(onPress).toHaveBeenCalledTimes(1);
  await r.rerender(<OriginalToggle on onPress={onPress} />);
  expect(r.getByText('Translated')).toBeTruthy();
});
test('Google’s badge has its own size, a white one on dark, and a name a screen reader says in the language', async () => {
  const r = await render(<TranslatedBy by="google" />);
  const light = r.getByTestId('translated-by').props;
  expect([light.accessibilityLabel, light.style]).toEqual(['Translated by Google', expect.objectContaining({ width: 122, height: 16 })]);
  useSession.setState({ lang: 'nl', theme: 'dark' });
  const dark = (await render(<TranslatedBy by="google" />)).getByTestId('translated-by').props;
  expect(dark.accessibilityLabel).toBe('Vertaald door Google');
  expect(dark.source).not.toEqual(light.source);
});
test('what the owner’s own model translated says so in words, without Google’s badge', async () => {
  for (const [lang, said] of [['en', 'Translated by your AI model'], ['nl', 'Vertaald door je AI-model'], ['ar', undefined]] as const) {
    useSession.setState({ lang });
    const r = await render(<TranslatedBy by="model" />);
    const at = r.getByTestId('translated-by');
    if (said) expect(at.props.children).toBe(said);
    expect(at.props.source).toBeUndefined();
    await r.unmount();
  }
  useSession.setState({ lang: 'en' });
});
