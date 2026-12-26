import { render, fireEvent, act } from '@testing-library/react-native';
import { StyleSheet } from 'react-native';
import { AmountInput } from '../AmountInput';
import { Verdict } from '../Verdict';
import { useSession } from '@/state/session';
import { color } from '@theme';

const prevLang = useSession.getState().lang;
beforeAll(() => useSession.setState({ lang: 'en' }));
afterAll(() => useSession.setState({ lang: prevLang }));

// English first (Task 5 follow-up): the seeded value is in the owner's notation, without the currency or grouping.
test.each([
  ['en', 'auto', 'Amount', '80.00'],
  ['nl', 'auto', 'Bedrag', '80,00'],
  ['ar', 'auto', 'المبلغ', '٨٠٫٠٠'],
  ['ar', 'latn', 'المبلغ', '80٫00'],
] as const)('AmountInput shows the seeded cents value in the owner\'s notation (%s, %s digits)', async (lang, digits, label, text) => {
  await act(async () => { useSession.setState({ lang, digits }); });
  const { getByLabelText } = await render(<AmountInput valueCents={8000} onChange={jest.fn()} />);
  expect(getByLabelText(label).props.value).toBe(text);
  await act(async () => { useSession.setState({ lang: 'en', digits: 'auto' }); });
});

test('AmountInput typing digits reports cents (and the typed text) to onChange', async () => {
  const onChange = jest.fn();
  const { getByLabelText } = await render(<AmountInput valueCents={null} onChange={onChange} />);
  await fireEvent.changeText(getByLabelText('Amount'), '80');
  expect(onChange).toHaveBeenCalledWith(8000, '80');
  await fireEvent.changeText(getByLabelText('Amount'), '12,5');
  expect(onChange).toHaveBeenCalledWith(1250, '12,5');
});

test('AmountInput clears to null', async () => {
  const onChange = jest.fn();
  const { getByLabelText } = await render(<AmountInput valueCents={8000} onChange={onChange} />);
  await fireEvent.changeText(getByLabelText('Amount'), '');
  expect(onChange).toHaveBeenCalledWith(null, '');
});

test('AmountInput never mirrors in Arabic: row and text stay LTR, left-anchored', async () => {
  await act(async () => { useSession.setState({ lang: 'ar' }); });
  const { getByTestId } = await render(<AmountInput valueCents={8000} onChange={jest.fn()} testID="amt" />);
  expect(StyleSheet.flatten(getByTestId('amt').props.style)).toEqual(expect.objectContaining({ direction: 'ltr' }));
  expect(StyleSheet.flatten(getByTestId('amt-input').props.style)).toEqual(expect.objectContaining({ writingDirection: 'ltr', textAlign: 'left' }));
  await act(async () => { useSession.setState({ lang: 'en' }); });
});

// Review M4: Fraunces has no Arabic-Indic figures, so an amount typed in Arabic-Indic digits takes the Arabic display face,
// as Txt and MoneyText do; Latin digits (English, Dutch, Arabic with Latin chosen) keep Fraunces.
test.each([
  ['en', 'auto', 'Fraunces_600SemiBold'],
  ['nl', 'auto', 'Fraunces_600SemiBold'],
  ['ar', 'latn', 'Fraunces_600SemiBold'],
  ['ar', 'auto', 'NotoNaskhArabic_600SemiBold'],
  ['ar', 'arab', 'NotoNaskhArabic_600SemiBold'],
] as const)('AmountInput digits take a face that has them (%s, %s digits)', async (lang, digits, face) => {
  await act(async () => { useSession.setState({ lang, digits }); });
  const { getByTestId } = await render(<AmountInput valueCents={8000} onChange={jest.fn()} testID="amt" />);
  expect(StyleSheet.flatten(getByTestId('amt-input').props.style).fontFamily).toBe(face);
  await act(async () => { useSession.setState({ lang: 'en', digits: 'auto' }); });
});

test('Verdict shows the word and every line; how it was worked out is quiet', async () => {
  for (const [word, said] of [['yes', 'Yes, you can.'], ['notYet', 'Not yet.'], ['no', 'No, not now.']] as const) {
    const { getByText, unmount } = await render(<Verdict word={word} lines={[{ text: 'It fits on 24 Oct.', quiet: false }, { text: 'The sum', quiet: true }]} />);
    expect(getByText(said)).toBeTruthy();
    const ink = (text: string) => StyleSheet.flatten(getByText(text).props.style).color;
    expect([ink('It fits on 24 Oct.'), ink('The sum')]).toEqual([color.light.ink, color.light['ink-2']]);
    await unmount();
  }
});

test('Verdict is announced as a live region', async () => {
  const { getByTestId } = await render(<Verdict word="yes" lines={[{ text: 'x', quiet: false }]} />);
  const verdict = getByTestId('verdict');
  expect(verdict.props.accessibilityRole).toBe('alert');
  expect(verdict.props.accessibilityLiveRegion).toBe('polite');
});
