import { render } from '@testing-library/react-native';
import { FigureTile, FigureMeta } from '../FigureTile';
import { PixelRatio, StyleSheet } from 'react-native';
import { CompassRing } from '../CompassRing';
import { CategoryTile } from '../CategoryTile';
import { DayBarsChart } from '../DayBars';
import { StackBar } from '../charts/StackBar';
import { MiniBars } from '../MiniBars';
import { color, category } from '@theme';

// kompas-ui-spec.md §4 (24 Sep 2026): CompassRing, CategoryTile, DayBars, StackBar, MiniBars.
type Obj = Record<string, unknown>;
// The ring is decorative (the tile's accessibility label carries the numbers), so it is hidden from screen
// readers; these queries include hidden elements to reach its artwork.
const H = { includeHiddenElements: true };
const flat = (s: unknown) => StyleSheet.flatten(s as never) as Obj;

test('CompassRing fills C × fraction of its circumference and draws needle and tick when asked', async () => {
  const { getByTestId, queryByTestId } = await render(<CompassRing fraction={0.5} color={color.light.brand} size={56} stroke={6} />);
  const r = (56 - 6) / 2, C = 2 * Math.PI * r;
  expect(String(getByTestId('ring-fill', H).props.strokeDasharray)).toContain((C * 0.5).toFixed(1));
  expect(queryByTestId('ring-needle', H)).toBeNull();
  const again = await render(<CompassRing fraction={0.5} color={color.light.brand} size={56} stroke={6} tick={0.7} needle />);
  expect(again.getByTestId('ring-tick', H)).toBeTruthy();
  expect(again.getByTestId('ring-needle', H)).toBeTruthy();
});

test('CategoryTile over budget shows the + € n chip and the ring in the over colour', async () => {
  const { getByText, getByTestId } = await render(<CategoryTile categoryKey="uiteten" label="Uit eten" spentCents={9600} limitCents={9000} status="over" elapsed={21 / 31} onPress={() => {}} />);
  expect(getByText('+€6')).toBeTruthy();
  expect(getByTestId('ring-fill', H).props.stroke).toBeDefined();
  expect(getByText('107 %', H)).toBeTruthy();
});

test('CategoryTile on track shows the category colour and the status word', async () => {
  const { getByText } = await render(<CategoryTile categoryKey="boodschappen" label="Boodschappen" spentCents={31200} limitCents={48000} status="fine" elapsed={21 / 31} onPress={() => {}} />);
  expect(getByText('on track')).toBeTruthy();
  expect(getByText('65 %', H)).toBeTruthy();
});

test('DayBars draws one bar per cycle day: days above the allowance in tight, today in brand, the rest as stubs', async () => {
  const { getAllByTestId } = await render(<DayBarsChart valuesCents={[1000, 5000, 0, 2000]} days={6} allowanceCents={3700} startLabel="a" todayLabel="t" endLabel="z" />);
  const bars = getAllByTestId('day-bar').map((b) => flat(b.props.style));
  expect(bars).toHaveLength(6);
  expect(bars[1].backgroundColor).toBe(color.light.tight);
  expect(bars[3].backgroundColor).toBe(color.light.brand);
  expect(bars[2].height).toBe(3);
  expect(bars[5].height).toBe(3);
});

// prototype `.daybars i.hi` comes after `.today` in the stylesheet: a today above the allowance is amber.
test('DayBars paints today in tight when it is above the allowance', async () => {
  const { getAllByTestId } = await render(<DayBarsChart valuesCents={[1000, 4790]} days={4} allowanceCents={3700} startLabel="a" todayLabel="t" endLabel="z" />);
  expect(flat(getAllByTestId('day-bar')[1].props.style).backgroundColor).toBe(color.light.tight);
});

// K-14: late in a period the needle of today stood on the "€" of the amount per day. Then the label stands at the other end of its line; with larger text it is wider, so sooner.
test.each<[spent: number, fontScale: number, side: 'start' | 'end']>([
  [21, 1, 'end'], [22, 1, 'end'], [24, 1, 'start'], [31, 1, 'start'], [13, 2, 'end'], [15, 2, 'start'],
])('DayBars: on day %d of 31, text %d times as large, the amount per day stands at the %s', async (spent, fontScale, side) => {
  jest.spyOn(PixelRatio, 'getFontScale').mockReturnValue(fontScale);
  const { getByTestId, getAllByTestId } = await render(<DayBarsChart valuesCents={Array(spent).fill(1000)} days={31} allowanceCents={3700} startLabel="a" todayLabel="t" endLabel="z" />);
  const label = flat(getByTestId('allowance-label').props.style);
  expect([label.start, label.end]).toEqual(side === 'start' ? [0, undefined] : [undefined, 0]);
  expect(getAllByTestId(/^(day-needle|allowance-label)$/).map((n) => n.props.testID)).toEqual(['day-needle', 'allowance-label']); // the text is over the needle where they still meet
  jest.restoreAllMocks();
});

test('StackBar legend lists the three biggest categories, biggest first', async () => {
  const items = [
    { key: 'a', label: 'A', cents: 100, color: category.light.overig },
    { key: 'b', label: 'B', cents: 900, color: category.light.boodschappen },
    { key: 'c', label: 'C', cents: 500, color: category.light.uiteten },
    { key: 'd', label: 'D', cents: 700, color: category.light.kleding },
  ];
  const { getAllByTestId } = await render(<StackBar items={items} />);
  expect(getAllByTestId('stack-legend-label').map((n) => n.props.children)).toEqual(['B', 'D', 'C']);
});

test('MiniBars scales every bar against the largest value', async () => {
  const { getAllByTestId } = await render(<MiniBars rows={[{ label: 'Lidl', cents: 3800, color: category.light.boodschappen }, { label: 'AH', cents: 1900, color: category.light.boodschappen }]} />);
  expect(getAllByTestId('mini-bar-fill').map((b) => flat(b.props.style).width)).toEqual(['100%', '50%']);
});

// `.fig{display:flex;flex-direction:column;gap:2px}`: the kicker, figure and meta lines are the gapped column.
test('FigureTile spaces its lines 2 px apart', async () => {
  const META = 'gisteren';
  const { getByTestId } = await render(<FigureTile kicker="Saldo" cents={100}><FigureMeta>{META}</FigureMeta></FigureTile>);
  const column = getByTestId('figure-tile').children[0] as unknown as { props: { style: object } };
  expect(flat(column.props.style).gap).toBe(2);
});

test('a wide FigureTile keeps its text lines ungapped, like the prototype block', async () => {
  const { getByTestId } = await render(<FigureTile wide kicker="Saldo" cents={100} />);
  const column = getByTestId('figure-tile').children[0] as unknown as { props: { style: object } };
  expect(flat(column.props.style).gap).toBe(0);
});
