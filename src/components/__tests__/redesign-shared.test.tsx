import { render } from '@testing-library/react-native';
import { StyleSheet } from 'react-native';
import { Chip } from '../Chip';
import { IconButton } from '../IconButton';
import { PaceRuler } from '../PaceRuler';
import { BarPair } from '../charts/BarPair';
import { Card } from '../Card';
import { Txt } from '../primitives/Txt';
import { mix } from '@/lib/theme';
import { color } from '@theme';

// Redesign (kompas-ui-spec.md §4, 24 Sep 2026): pill filter chips, a dashed review chip, hairline icon
// buttons, a diamond pace needle, a full-width BarPair with its own over chip.
type Obj = Record<string, unknown>;
const flat = (s: unknown) => StyleSheet.flatten(s as never) as Obj;

test('mix(a, b, w) blends two token colours: w=1 is a, w=0 is b', () => {
  expect(mix(color.light.brand, color.light.ink, 1).toUpperCase()).toBe(color.light.brand.toUpperCase());
  expect(mix(color.light.brand, color.light.ink, 0).toUpperCase()).toBe(color.light.ink.toUpperCase());
});

test('filter chip is a 36 px pill', async () => {
  const { getByTestId } = await render(<Chip testID="c" variant="filter" label="x" />);
  expect(flat(getByTestId('c').props.style)).toEqual(expect.objectContaining({ height: 36, borderRadius: 18 }));
});

test('a small chip is 22 px and grows with the text, so large text is not cut off', async () => {
  const { getByTestId } = await render(<Chip testID="c" sm label="Certain" />);
  const style = flat(getByTestId('c').props.style);
  expect([style.minHeight, style.height]).toEqual([22, undefined]);
});

test('review chip is 20 px with a dashed ink-3 hairline and no fill', async () => {
  const { getByTestId } = await render(<Chip testID="c" variant="review" label="?" />);
  expect(flat(getByTestId('c').props.style)).toEqual(expect.objectContaining({ height: 20, borderStyle: 'dashed', borderColor: color.light['ink-3'], backgroundColor: 'transparent' }));
});

test('icon button has a rule hairline, radius 13 and no shadow', async () => {
  const { getByLabelText } = await render(<IconButton name="bell" label="b" onPress={() => {}} />);
  const s = flat(getByLabelText('b').props.style);
  expect(s).toEqual(expect.objectContaining({ borderWidth: 1, borderColor: color.light.rule, borderRadius: 13 }));
  expect(s.boxShadow).toBeUndefined();
});

test('pace needle is the 9 x 18 diamond centred on the elapsed fraction', async () => {
  const { getByTestId } = await render(<PaceRuler categoryKey="boodschappen" label="Boodschappen" spentCents={31200} limitCents={48000} status="fine" elapsed={21 / 31} />);
  const s = flat(getByTestId('ruler-tick').props.style);
  expect(s).toEqual(expect.objectContaining({ width: 9, height: 18, start: '67.7%', marginStart: -4.5 }));
});

test('BarPair over budget shows the + € n chip and fills the planned track', async () => {
  const { getByText, getByTestId } = await render(<BarPair label="Uit eten" color={color.light.brand} plannedFraction={90 / 96} actualFraction={1} over overLabel="+ € 6" amount={null} />);
  expect(getByText('+ € 6')).toBeTruthy();
  expect(flat(getByTestId('barpair-actual').props.style)).toEqual(expect.objectContaining({ height: 10, backgroundColor: color.light.over }));
});

// Found by the visual gate: Card's own `paddingVertical: 0` outranked a caller's `padding: 6` (the more
// specific key wins in React Native), so CategoryTile and Breakdown lost their padding.
test('an unpadded Card leaves padding to the caller', async () => {
  const { getByTestId } = await render(<Card padded={false} testID="c" style={{ padding: 6 }}><Txt>x</Txt></Card>);
  const s = StyleSheet.flatten(getByTestId('c').props.style);
  expect(s.padding).toBe(6);
  expect(s.paddingVertical).toBeUndefined();
  expect(s.paddingHorizontal).toBeUndefined();
});
