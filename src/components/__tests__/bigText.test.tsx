import { render } from '@testing-library/react-native';
import { PixelRatio, StyleSheet, View, type ViewStyle } from 'react-native';
import { HeroNumber } from '../HeroNumber';
import { IconButton } from '../IconButton';
import { MoneyText } from '../MoneyText';
import { TileRow } from '../TileRow';

// K-15, seen on a phone at 200 % text: "€1,150.|00", "يور|و" and "Zal|ando" broke inside a number or a word, and "How is this calculated?" was cut off. The pictures of
// the emulator show the result; these hold the rules.
const scale = (n: number) => jest.spyOn(PixelRatio, 'getFontScale').mockReturnValue(n);
afterEach(() => jest.restoreAllMocks());
const style = (n: { props: { style?: unknown } }) => StyleSheet.flatten(n.props.style as ViewStyle);

test.each(['hero', 'xl', 'l', 'figure', 'm', 'meta'] as const)('an amount (%s) never breaks: with larger text it gets smaller where it does not fit, at the normal size nothing changes', async (size) => {
  const fit = { numberOfLines: 1, adjustsFontSizeToFit: true, minimumFontScale: 0.5 };
  scale(2);
  expect((await render(<MoneyText cents={115000} size={size} testID="m" />)).getByTestId('m').props).toMatchObject(fit);
  scale(1);
  const plain = (await render(<MoneyText cents={115000} size={size} testID="m" />)).getByTestId('m').props;
  for (const k of Object.keys(fit)) expect(plain[k]).toBeUndefined();
});

test('tiles beside each other stand below each other from 130 % on: a column of one has room for an amount and a name', async () => {
  const row = async (n: number) => { scale(n); const r = await render(<TileRow testID="row"><View /><View /></TileRow>); return [style(r.getByTestId('row')).flexDirection, r.getByTestId('row').children.length]; };
  expect(await row(1)).toEqual(['row', 2]);
  expect(await row(1.29)).toEqual(['row', 2]);
  expect(await row(1.3)).toEqual(['column', 2]);
});

test('the pill grows with its text', async () => {
  const { getByTestId } = await render(<HeroNumber flat safeCents={30930} meta="x" ring={{ fraction: 0.5, days: 11, daysLabel: 'days', caption: 'day 21 of 31' }} />);
  expect(style(getByTestId('hero-pill'))).toMatchObject({ minHeight: 24, paddingVertical: 4, flexShrink: 1 });
  expect(style(getByTestId('hero-pill')).height).toBeUndefined();
});

test('text in a round shape of a fixed size grows with it only so far', async () => {
  const { getByText } = await render(<><HeroNumber flat safeCents={30930} meta="x" ring={{ fraction: 0.5, days: 11, daysLabel: 'days', caption: 'day 21 of 31' }} /><IconButton name="bell" count={7} label="Inbox" onPress={() => {}} /></>);
  const H = { includeHiddenElements: true };
  for (const text of ['11', 'days', '7']) expect(getByText(text, H).props.maxFontSizeMultiplier).toBeLessThanOrEqual(1.3);
  expect(getByText('7', H).props.allowFontScaling).toBe(false); // its line height neither
});
