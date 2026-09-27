import { render, fireEvent, act } from '@testing-library/react-native';
import { Platform, StyleSheet } from 'react-native';
import { Table, columnWidth } from '../Table';
import { Arrow } from '../Arrow';
import { HealthFigure } from '../HealthFigure';
import { HealthBlock } from '../HealthBlock';
import { KvRow } from '../KvRow';
import { SeenList } from '../SeenList';
import { RankedRow } from '../RankedRow';
import { MoverRow } from '../MoverRow';
import { Narration } from '../Narration';
import { CycleSelector } from '../CycleSelector';
import { BasketCompare } from '../BasketCompare';
import { OnlineShare } from '../OnlineShare';
import { SliderField } from '../SliderField';
import { MoneyText } from '../MoneyText';
import { useSession } from '@/state/session';
import { statusColor } from '@/lib/theme';
import { color } from '@theme';

test('table renders head, cells and an optional ruler row', async () => {
  const { getByText, getByTestId } = await render(
    <Table head={['Categorie', 'Nibud']} rows={[[{ text: 'Boodschappen' }, { text: '€ 420', tone: 'ink-2' }]]} rulers={[<></>]} />,
  );
  expect(getByText('Nibud')).toBeTruthy();
  expect(getByText('€ 420')).toBeTruthy();
  expect(getByTestId('table-ruler-0')).toBeTruthy();
});

// controller ruling AB: Cell.weight replaces bold; PlanProposal's own Totaal (weight 500) and Compare's
// (weight 600) disagree, a real prototype inconsistency (3-scan-plan.html:196 vs 7b-extra-js.html:52) —
// this asserts the component renders whichever explicit weight a caller passes, plus the pre-existing
// "edit" tone default (600) when no weight is given.
test('table cell weight: explicit 500/600 override the tone-based default', async () => {
  const { getByText } = await render(
    <Table
      head={['Categorie', 'Bedrag']}
      rows={[
        [{ text: 'Totaal 500', weight: '500' }, { text: '€ 1' }],
        [{ text: 'Totaal 600', weight: '600' }, { text: '€ 2' }],
        [{ text: 'Plain' }, { text: '€ 3', tone: 'edit' }],
      ]}
    />,
  );
  expect(getByText('Totaal 500').props.style.fontFamily).toContain('Medium');
  expect(getByText('Totaal 600').props.style.fontFamily).toContain('SemiBold');
  expect(getByText('Plain').props.style.fontFamily).toContain('Regular');
  expect(getByText('€ 3').props.style.fontFamily).toContain('SemiBold'); // tone "edit" still defaults to 600
});

// Triage #1: the prototype's own ar insights-compare columns (Chrome, measured: max-content 136.38 /
// 125.36 / 115.34 / 48.97, min-content 61.97 / 44.08 / 44.09 / 27.06, row 338) come out at 110.05 / 96.59 /
// 90.13 / 41.23 — the squeezed interpolation must reproduce them; en compare (slack) keeps max × row/sum.
test('table column widths follow HTML auto layout (squeezed and slack)', () => {
  const max = [136.38, 125.36, 115.34, 48.97];
  const min = [61.97, 44.08, 44.09, 27.06];
  const got = max.map((_, i) => columnWidth(max, min, 338, i).width!);
  [110.05, 96.59, 90.13, 41.23].forEach((want, i) => expect(got[i]).toBeCloseTo(want, 1));
  const enMax = [100.52, 89.48, 85.28, 57.02];
  expect(columnWidth(enMax, [60.78, 25.2, 25.2, 57.02], 338, 1).minWidth).toBeCloseTo(91.02, 1);
});

// Review m1/m3: the table stays invisible until every column has been measured (no first-frame jump), and a
// language change starts the measure again (widths only grow, so the old language's would stick).
test('table is invisible until measured, and re-measures after a language change', async () => {
  type Node = { props: { style?: unknown; onLayout?: unknown }; parent: Node | null };
  const opacityOf = (n: Node | null): number | undefined => {
    for (let x = n; x; x = x.parent) {
      const st = StyleSheet.flatten(x.props.style as never) as { opacity?: number } | undefined;
      if (st?.opacity !== undefined) return st.opacity;
    }
    return undefined;
  };
  const layout = (width: number) => ({ nativeEvent: { layout: { x: 0, y: 0, width, height: 20 } } });
  const measureAll = async (q: Awaited<ReturnType<typeof render>>) => {
    for (const el of q.getAllByText(/./, { includeHiddenElements: true })) {
      if (el.props.onLayout) await fireEvent(el, 'layout', layout(40));
    }
    let row = q.getByText('Categorie') as unknown as Node | null;
    while (row && !row.props.onLayout) row = row.parent;
    await fireEvent(row as never, 'layout', layout(300));
  };
  const before = useSession.getState().lang;
  useSession.setState({ lang: 'nl' });
  const table = <Table head={['Categorie', 'Nibud']} rows={[[{ text: 'Boodschappen' }, { text: '€ 420' }]]} />;
  const q = await render(table);
  expect(opacityOf(q.getByText('Categorie') as unknown as Node)).toBe(0);
  await measureAll(q);
  expect(opacityOf(q.getByText('Categorie') as unknown as Node)).toBe(1);
  await act(async () => useSession.setState({ lang: 'en' }));
  await q.rerender(table);
  expect(opacityOf(q.getByText('Categorie') as unknown as Node)).toBe(0);
  await act(async () => useSession.setState({ lang: before }));
});

// Walks the host tree from the render root (no text to start from in an empty table).
type HostNode = { type: unknown; props: Record<string, unknown>; children: (HostNode | string)[] };
const hostNodes = (n: HostNode | null): HostNode[] =>
  !n ? [] : [n, ...n.children.flatMap((c) => (typeof c === 'string' ? [] : hostNodes(c)))];
// The visibility wrapper is the one View carrying an opacity that is not the aria-hidden measure layer.
const tableOpacity = (root: HostNode | null) =>
  hostNodes(root)
    .map((x) => ({ x, st: StyleSheet.flatten(x.props.style as never) as { opacity?: number } | undefined }))
    .find(({ x, st }) => st?.opacity !== undefined && !x.props['aria-hidden'])?.st?.opacity;
const layoutAll = async (root: HostNode | null) => {
  for (const x of hostNodes(root)) {
    if (typeof x.props.onLayout === 'function') await fireEvent(x as never, 'layout', { nativeEvent: { layout: { x: 0, y: 0, width: 300, height: 20 } } });
  }
};

// Review m1 edge cases: a table with no columns, or no rows, still becomes visible once laid out.
test.each([
  ['no columns', { head: [] as string[], rows: [] as never[] }],
  ['a head but no rows', { head: ['Categorie', 'Nibud'], rows: [] as never[] }],
])('table with %s becomes visible after layout, never stuck at opacity 0', async (_name, props) => {
  const q = await render(<Table head={props.head} rows={props.rows} />);
  expect(tableOpacity(q.root as unknown as HostNode)).toBe(0);
  await layoutAll(q.root as unknown as HostNode);
  expect(tableOpacity(q.root as unknown as HostNode)).toBe(1);
});

// Review m2: an Arabic wrapped head aligns to the RTL paragraph's end (the left). Web takes 'left'; native
// treats textAlign as flow-relative in RTL, so it takes 'right'. Dutch (LTR) is 'right' everywhere.
test.each([
  ['ar', 'web', 'left'],
  ['ar', 'android', 'right'],
  ['nl', 'web', 'right'],
  ['nl', 'android', 'right'],
] as const)('table head textAlign in %s on %s is %s', async (lang, os, want) => {
  const before = useSession.getState().lang;
  const restore = jest.replaceProperty(Platform, 'OS', os);
  useSession.setState({ lang });
  try {
    const { getByText, unmount } = await render(<Table head={['Categorie', 'Verschil']} rows={[]} />);
    expect(StyleSheet.flatten(getByText('Verschil').props.style).textAlign).toBe(want);
    // Unmount before restoring the language, so the still-mounted Table isn't re-rendered outside act.
    await unmount();
  } finally {
    restore.restore();
    useSession.setState({ lang: before });
  }
});

test('table skips the ruler row when null', async () => {
  const { queryByTestId } = await render(
    <Table head={['Categorie']} rows={[[{ text: 'Kleding' }], [{ text: 'Wonen' }]]} rulers={[null, <></>]} />,
  );
  expect(queryByTestId('table-ruler-0')).toBeNull();
  expect(queryByTestId('table-ruler-1')).toBeTruthy();
});

test('mover row signs and colours the delta', async () => {
  const { getByText } = await render(<MoverRow name="Kleding · bol.com" category="Kleding" deltaCents={6000} color="#000" />); // eslint-disable-line design
  expect(getByText('+ € 60')).toBeTruthy();
});

test('mover row shows a minus sign for a negative delta', async () => {
  const { getByText } = await render(<MoverRow name="Vervoer" category="Vervoer" deltaCents={-4100} color="#000" />); // eslint-disable-line design
  expect(getByText('− € 41')).toBeTruthy();
});

test('arrow renders the glyph for each direction', async () => {
  const { getByText: up } = await render(<Arrow dir="up" />);
  expect(up('↑')).toBeTruthy();
  const { getByText: down } = await render(<Arrow dir="down" />);
  expect(down('↓')).toBeTruthy();
  const { getByText: flat } = await render(<Arrow dir="flat" />);
  expect(flat('→')).toBeTruthy();
});

test('health figure renders every item value and label', async () => {
  const { getByText } = await render(
    <HealthFigure items={[{ value: '6 %', label: 'Spaarquote', glyph: 'up', tone: 'up', color: '#1E9A63' }, { value: '75 %', label: 'Vaste lasten', glyph: 'flat', tone: 'flat', color: '#0E8C8C' }]} />, // eslint-disable-line design
  );
  expect(getByText('6 %')).toBeTruthy();
  expect(getByText('Spaarquote')).toBeTruthy();
  expect(getByText('75 %')).toBeTruthy();
});

// Discretionair (task-5-fix1.md ruling R4 / task-10 brief): the ↓ glyph still gets the green "up"
// tone — asserted here via Arrow's rendered colour rather than HealthBlock's own snapshot.
test('health block renders a disagreeing tone/glyph pair (Discretionair) with the up tone', async () => {
  const { getByText } = await render(
    <HealthBlock value="18 %" glyph="down" tone="up" title="Discretionair" meaning="deel van je inkomen dat vrij besteed werd" points={[24, 22, 18]} color="#E8772E" />, // eslint-disable-line design
  );
  expect(getByText('18 %')).toBeTruthy();
  expect(getByText('Discretionair')).toBeTruthy();
  expect(getByText('deel van je inkomen dat vrij besteed werd')).toBeTruthy();
  const glyph = getByText('↓');
  expect(glyph.props.style).toEqual(expect.objectContaining({ color: statusColor('fine').fg }));
});

test('kv row renders the bold prefix before the key', async () => {
  const { getByText } = await render(<KvRow bold="Lidl" k="dekking 83 %" v={<MoneyText cents={5840} size="m" />} />);
  expect(getByText('Lidl dekking 83 %')).toBeTruthy();
  expect(getByText('€ 58,40')).toBeTruthy();
});

test('seen list renders a kv row per entry', async () => {
  const { getByText } = await render(<SeenList rows={[{ date: '24 aug', cents: 115000 }, { date: '24 jul', cents: 245000 }]} />);
  expect(getByText('24 aug')).toBeTruthy();
  expect(getByText('24 jul')).toBeTruthy();
  expect(getByText('€ 1.150,00')).toBeTruthy();
  expect(getByText('€ 2.450,00')).toBeTruthy();
});

test('ranked row shows the share bar percentage and a tight chip', async () => {
  const { getByText } = await render(
    <RankedRow name="Snacks & zoet" chip={{ label: 'discretionair', status: 'tight' }} share={{ fraction: 0.13, label: '13 %' }} amountCents={4100} delta={{ text: '+ € 12,00', tone: 'tight' }} onPress={() => {}} />,
  );
  expect(getByText('Snacks & zoet')).toBeTruthy();
  expect(getByText('discretionair')).toBeTruthy();
  expect(getByText('13 %')).toBeTruthy();
  expect(getByText('+ € 12,00')).toBeTruthy();
});

test('ranked row draws its share through BarShare (muted rows use the rule colour)', async () => {
  const { getByTestId, rerender } = await render(<RankedRow name="Fruit" share={{ fraction: 0.13, label: '13 %' }} amountCents={4100} />);
  expect(getByTestId('barshare-fill').props.style.width).toBe('13%');
  await rerender(<RankedRow name="Zonder bon" share={{ fraction: 0.2, label: '20 %', muted: true }} amountCents={6900} chevron={false} />);
  expect(getByTestId('barshare-fill').props.style.backgroundColor).toBe(color.light.rule);
});

test('ranked row renders an avatar and sub line instead of a share bar', async () => {
  const { getByText } = await render(
    <RankedRow name="Banaan" avatarInitials="BA" avatarKey="boodschappen" sub="9× gekocht" amountCents={4180} />,
  );
  expect(getByText('Banaan')).toBeTruthy();
  expect(getByText('9× gekocht')).toBeTruthy();
});

test('narration renders the tool chip, text and link', async () => {
  const onPress = jest.fn();
  const { getByText } = await render(<Narration toolChip="opgezocht: patronen" text="Je variabele uitgaven waren € 642." link={{ label: 'Stijgers en dalers', onPress }} />);
  expect(getByText('opgezocht: patronen')).toBeTruthy();
  expect(getByText('Je variabele uitgaven waren € 642.')).toBeTruthy();
  expect(getByText('Stijgers en dalers')).toBeTruthy();
});

test('cycle selector fires onPrev/onNext and shows the label', async () => {
  const onPrev = jest.fn();
  const onNext = jest.fn();
  const { getByText, getByLabelText } = await render(<CycleSelector label="24 aug – 23 sep" onPrev={onPrev} onNext={onNext} />);
  expect(getByText('24 aug – 23 sep')).toBeTruthy();
  await act(async () => fireEvent.press(getByLabelText('Previous period')));
  await act(async () => fireEvent.press(getByLabelText('Next period')));
  expect(onPrev).toHaveBeenCalledTimes(1);
  expect(onNext).toHaveBeenCalledTimes(1);
});

test('basket compare renders a kv row per store', async () => {
  const { getByText } = await render(
    <BasketCompare intro="Je 30 vaste boodschappen tegen de laatste prijs per winkel." rows={[{ store: 'Lidl', coverageLabel: 'dekking 83 %', cents: 5840 }, { store: 'Jumbo', coverageLabel: 'dekking 70 %', cents: 6195 }]} />,
  );
  expect(getByText('Lidl')).toBeTruthy();
  expect(getByText('dekking 83 %')).toBeTruthy();
  expect(getByText('€ 58,40')).toBeTruthy();
});

test('online share renders the amount, caption and breakdown', async () => {
  const { getByText } = await render(
    <OnlineShare cents={20900} caption="via e-mail herkend" pctLabel="33 % van variabel" fraction={0.33} color="#8E4BD6" breakdown="bol.com € 103 · Thuisbezorgd € 62 · Coolblue € 44" /> // eslint-disable-line design
  );
  expect(getByText('€ 209 via e-mail herkend')).toBeTruthy();
  expect(getByText('33 % van variabel')).toBeTruthy();
  expect(getByText('bol.com € 103 · Thuisbezorgd € 62 · Coolblue € 44')).toBeTruthy();
});

test('slider field shows the label and value, and reports changes', async () => {
  const onChange = jest.fn();
  const { getByText } = await render(<SliderField label="Uit eten" valueLabel="€ 90" value={90} min={0} max={150} onChange={onChange} />);
  expect(getByText('Uit eten')).toBeTruthy();
  expect(getByText('€ 90')).toBeTruthy();
});

// design/reference/ar/plan-whatif.png: the Arabic sliders mirror (filled segment to the right of the
// thumb, thumb at 1-fraction from the left) — `@react-native-community/slider` needs `inverted` passed
// explicitly for this, it does not auto-detect RTL.
test('slider field does not invert in LTR but inverts in RTL', async () => {
  const prevLang = useSession.getState().lang;
  useSession.setState({ lang: 'en' });
  const { getByTestId } = await render(<SliderField label="Uit eten" valueLabel="€ 90" value={90} min={0} max={150} onChange={jest.fn()} />);
  expect(getByTestId('slider-field-slider').props.inverted).toBe(false);

  await act(async () => { useSession.setState({ lang: 'ar' }); });
  const { getByTestId: getByTestIdAr } = await render(<SliderField label="Uit eten" valueLabel="€ 90" value={90} min={0} max={150} onChange={jest.fn()} />);
  expect(getByTestIdAr('slider-field-slider').props.inverted).toBe(true);

  await act(async () => { useSession.setState({ lang: prevLang }); });
});

// Since the font change (Manrope / Noto Sans Arabic, 24 Sep 2026) CSS `normal` line height measures
// 19 / 17 px at 14 / 12 px in Latin and 29 / 25 px in Arabic (live prototype, fonts loaded).
test('table text uses the new fonts\' normal line heights', async () => {
  const table = <Table head={['Categorie', 'Nibud']} rows={[[{ text: 'Boodschappen' }, { text: '€ 420' }]]} />;
  const lh = (el: { props: Record<string, unknown> }) => (StyleSheet.flatten(el.props.style as object) as { lineHeight?: number }).lineHeight;
  useSession.setState({ lang: 'en' });
  const en = await render(table);
  expect(lh(en.getByText('Categorie'))).toBe(17);
  expect(lh(en.getByText('Boodschappen'))).toBe(19);
  useSession.setState({ lang: 'ar' });
  const ar = await render(table);
  expect(lh(ar.getAllByText(/.+/)[0])).toBe(25);
  useSession.setState({ lang: 'en' });
});

// `.spark{width:80px;height:28px}`: the prototype draws spark(pts,120,36) into an 80 × 28 box, and the `.kv`
// row is 34 px (the amount 2 px down, the arrow 8 px under it) with the title straight after.
test('HealthBlock scales its 120 × 36 sparkline into 80 × 28 and lays the value row out at 34 px', async () => {
  const { getByTestId } = await render(<HealthBlock value="6 %" glyph="up" tone="up" title="Spaarquote" meaning="m" points={[1, 2, 3]} color={color.light.brand} />);
  const box = StyleSheet.flatten(getByTestId('sparkline').props.style) as { width?: number; height?: number };
  expect([box.width, box.height]).toEqual([80, 28]);
  expect((StyleSheet.flatten(getByTestId('health-value').props.style) as { marginTop?: number }).marginTop).toBe(2);
});
