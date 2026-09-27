import { StyleSheet } from 'react-native';
import { tint } from '@/lib/theme';
import { render } from '@testing-library/react-native';
import { sparkPoints } from '../Sparkline';
import { Donut } from '../Donut';
import { CycleBars } from '../CycleBars';
import { BarPair } from '../BarPair';
import { BarShare } from '../BarShare';
import { ProgressBar } from '../ProgressBar';
import { MonthStrip } from '../MonthStrip';
import { Txt } from '../../primitives/Txt';
import { processColor } from 'react-native';
import { color, category } from '@theme';

test('sparkPoints matches the prototype spark() maths', () => {
  const r = sparkPoints([3, 5, 4, 6, 7, 9], 80, 28);
  // x: 2 + i/5*76 ; y: 25 - (v-3)/6*20
  expect(r.line.split(' ')[0]).toBe('2.0,25.0');
  expect(r.line.split(' ')[5]).toBe('78.0,5.0');
  expect(r.last).toEqual({ x: 78, y: 5 });
  expect(r.area.startsWith('2.0,28 ')).toBe(true);
});
test('sparkPoints with a flat series does not divide by zero', () => {
  expect(() => sparkPoints([5, 5, 5], 80, 28)).not.toThrow();
});
test('sparkPoints with a single point does not divide by zero (0/0 in the prototype spark())', () => {
  const r = sparkPoints([5], 80, 28);
  expect(r.last).toEqual({ x: 2, y: 25 });
  expect(Number.isNaN(r.last.x)).toBe(false);
  expect(Number.isNaN(r.last.y)).toBe(false);
  expect(r.line).toBe('2.0,25.0');
});
test('donut slices sum to 100 and leave 1.2 gaps', async () => {
  const { getAllByTestId } = await render(<Donut slices={[{ key: 'a', label: 'a', cents: 12800, color: '#000' }, { key: 'b', label: 'b', cents: 7400, color: '#000' }]} centerTop="€ 312" centerBottom="7 bonnen" />); // eslint-disable-line design
  // react-native-svg normalizes the strokeDasharray prop into an array of the same tokens
  // (extractStroke.ts's extractLengthList) before it reaches the host node jest inspects here.
  const dash = getAllByTestId('donut-slice').map((el) => (el.props.strokeDasharray as string[]).join(' '));
  expect(dash[0]).toBe(`${(12800 / 20200 * 100 - 1.2).toFixed(4)} ${(100 - 12800 / 20200 * 100 + 1.2).toFixed(4)}`);
});
test('the donut ring never mirrors in RTL', async () => {
  const { getByTestId } = await render(<Donut slices={[{ key: 'a', label: 'a', cents: 100, color: '#000' }]} centerTop="€ 1" centerBottom="1" />); // eslint-disable-line design
  expect(getByTestId('donut-ring').props.style.direction).toBe('ltr');
});
test('cycle bars scale heights against max and mark the current cycle', async () => {
  const { getAllByTestId } = await render(<CycleBars values={[310, 620]} max={620} currentIndex={1} currentColor="#000" />); // eslint-disable-line design
  const bars = getAllByTestId('cycle-bar');
  expect(StyleSheet.flatten(bars[0].props.style)).toEqual(expect.objectContaining({ height: '50%', backgroundColor: tint(color.light.brand, 0.24) }));
  expect(StyleSheet.flatten(bars[1].props.style)).toEqual(expect.objectContaining({ height: '100%' }));
});
test('the current cycle bar draws its two-stop gradient; the others are flat brand at 24 %', async () => {
  const { getAllByTestId } = await render(<CycleBars values={[310, 620]} max={620} currentIndex={1} currentColor={category.light.boodschappen} currentColorEnd={category.light['boodschappen-deep']} />);
  const bars = getAllByTestId('cycle-bar');
  expect(bars[1].props.colors).toEqual([category.light.boodschappen, category.light['boodschappen-deep']].map((x) => processColor(x)));
  expect(bars[0].props.colors).toBeUndefined();
});
test('cycle bars render the median and reference lines when given', async () => {
  const { getByTestId } = await render(
    <CycleBars values={[310, 620]} max={620} currentIndex={1} currentColor="#000" median={540} reference={{ value: 420, label: 'Nibud € 420' }} /> // eslint-disable-line design
  );
  expect(getByTestId('cycle-median').props.style.bottom).toBe(`${(540 / 620) * 100}%`);
  expect(getByTestId('cycle-reference').props.style.bottom).toBe(`${(420 / 620) * 100}%`);
});
test('BarPair switches the actual bar to the over colour', async () => {
  const { getByTestId } = await render(<BarPair label="Boodschappen" color="#111111" actualFraction={1.1} over amount={<Txt>x</Txt>} />); // eslint-disable-line design
  expect(getByTestId('barpair-actual').props.style.backgroundColor).not.toBe('#111111'); // eslint-disable-line design
});
test('BarPair clamps the actual/planned bar width to 0-100%', async () => {
  const { getByTestId } = await render(<BarPair label="X" color="#111111" plannedFraction={-1} actualFraction={2} amount={<Txt>x</Txt>} />); // eslint-disable-line design
  expect(getByTestId('barpair-planned').props.style.width).toBe('0%');
  expect(getByTestId('barpair-actual').props.style.width).toBe('100%');
});
test('BarShare clamps fraction to 0-100%', async () => {
  const { getByTestId, rerender } = await render(<BarShare fraction={-0.5} />);
  expect(getByTestId('barshare-fill').props.style.width).toBe('0%');
  await rerender(<BarShare fraction={1.5} />);
  expect(getByTestId('barshare-fill').props.style.width).toBe('100%');
});
test('ProgressBar clamps fraction to 0-100%', async () => {
  const { getByTestId, rerender } = await render(<ProgressBar fraction={-0.5} />);
  expect(getByTestId('progress-fill').props.style.width).toBe('0%');
  await rerender(<ProgressBar fraction={1.5} />);
  expect(getByTestId('progress-fill').props.style.width).toBe('100%');
});
test('MonthStrip colours the dot by on/income, and leaves off months on the rule colour', async () => {
  const { getAllByTestId } = await render(<MonthStrip months={[{ label: 'jan', on: false }, { label: 'feb', on: true }, { label: 'mrt', on: true, income: true }]} />);
  const dots = getAllByTestId('month-dot').map((el) => el.props.style.backgroundColor);
  expect(new Set(dots).size).toBe(3); // off, on, on+income are all visually distinct
});

// `.bar-share{width:64px}` since the 24 Sep 2026 redesign.
test('BarShare is a 64 px track', async () => {
  const { getByTestId } = await render(<BarShare fraction={0.5} />);
  expect(StyleSheet.flatten(getByTestId('barshare-fill').parent!.props.style).width).toBe(64);
});
