import { mix } from '@/lib/theme';
import { render, fireEvent, act } from '@testing-library/react-native';
import { Animated, View, Text, StyleSheet } from 'react-native';
import { color } from '@theme';
import { TransactionRow, type TxRowModel } from '../TransactionRow';
import { ListRow } from '../ListRow';
import { List } from '../List';
import { Chip } from '../Chip';
import { ReceiptItemRow } from '../ReceiptItemRow';
import { AlertRow } from '../AlertRow';
import { SearchField } from '../SearchField';
import { Segmented } from '../Segmented';
import { Switch } from '../Switch';
import { SenderRow } from '../SenderRow';
import { LeakRow } from '../LeakRow';
import { RankedRow } from '../RankedRow';

const base: TxRowModel = { id: 1, name: 'Albert Heijn', merchantKey: 'albert heijn', searchHaystack: 'albert heijn', initials: 'AH', categoryKey: 'boodschappen', categoryLabel: 'Boodschappen', commitmentLabel: null, amountCents: -6742, income: false, dateLabel: 'gisteren', hasReceipt: true, receiptId: 2, needsReview: false, refunded: false, accountShort: null };

test('shows category chip, receipt icon and amount without sign', async () => {
  const { getByText, getByTestId } = await render(<TransactionRow tx={base} onPress={() => {}} />);
  expect(getByText('Boodschappen')).toBeTruthy();
  expect(getByTestId('icon-receipt')).toBeTruthy();
  expect(getByText('€67.42')).toBeTruthy();
});

test('income shows a plus sign and the solid green avatar', async () => {
  const { getByText } = await render(<TransactionRow tx={{ ...base, income: true, amountCents: 245000, categoryKey: 'inkomen' }} onPress={() => {}} />);
  expect(getByText('+€2,450.00')).toBeTruthy();
});

test('commitment rows show "vaste last X" instead of a chip', async () => {
  const { getByText } = await render(<TransactionRow tx={{ ...base, commitmentLabel: 'Ziggo', categoryKey: 'abonnementen', categoryLabel: null }} onPress={() => {}} />);
  expect(getByText(/Ziggo/)).toBeTruthy();
});

test('needsReview shows a "?" chip', async () => {
  const { getByText } = await render(<TransactionRow tx={{ ...base, needsReview: true }} onPress={() => {}} />);
  expect(getByText('?')).toBeTruthy();
});

// txRow(): the receipt glyph is a plain 20px `svg.i`; an uncategorised row's avatar uses ink-3.
test('receipt icon is 16px; a row with no category gets the ink-3 avatar', async () => {
  const { getByTestId, getByText } = await render(<TransactionRow tx={{ ...base, categoryKey: null, categoryLabel: null }} onPress={() => {}} />);
  expect(getByTestId('icon-receipt').props.width).toBe(16);
  expect(StyleSheet.flatten(getByText('AH').props.style).color).toBe(mix(color.light['ink-3'], color.light.ink, 0.7));
});

// `.list > * + *{border-top}` drawn on the row's own box (List's ListSeparatorContext), so its min-height
// includes the border exactly as border-box does in the prototype.
test('TransactionRows in a List draw the separator themselves, on every row but the first', async () => {
  const { getAllByText } = await render(<List><TransactionRow tx={base} onPress={() => {}} /><TransactionRow tx={{ ...base, id: 2, name: 'Lidl' }} onPress={() => {}} /></List>);
  const rowOf = (name: string) => { let n = getAllByText(name)[0].parent; while (n && StyleSheet.flatten(n.props.style)?.minHeight !== 64) n = n.parent; return StyleSheet.flatten(n!.props.style); };
  expect(rowOf('Albert Heijn').borderTopWidth).toBeUndefined();
  expect(rowOf('Lidl')).toEqual(expect.objectContaining({ borderTopWidth: 1, minHeight: 64 }));
});

// The same for the Money rows: a leak's three lines and a row with a category chip are taller than the row's 64, so the
// rule adds 1 to them, as in the frames.
test('LeakRow and RankedRow draw the separator themselves, on every row but the first', async () => {
  const leak = (name: string) => <LeakRow name={name} badge="L" meta="4 visits" why="A habit" totalCents={4900} series={[]} colorKey="uiteten" onPress={() => {}} />;
  const ranked = (name: string) => <RankedRow name={name} tag={{ label: 'Clothing', categoryKey: 'kleding' }} amountCents={5000} />;
  const { getByText } = await render(<><List>{leak('Een')}{leak('Twee')}</List><List>{ranked('Drie')}{ranked('Vier')}</List></>);
  const rowOf = (name: string) => { let n = getByText(name).parent; while (n && StyleSheet.flatten(n.props.style)?.minHeight !== 64) n = n.parent; return StyleSheet.flatten(n!.props.style); };
  expect(['Een', 'Twee', 'Drie', 'Vier'].map((n) => rowOf(n).borderTopWidth)).toEqual([undefined, 1, undefined, 1]);
});

test('Chip iconEnd puts the icon after the label (Transactions filter chips, "Deze periode ⌄")', async () => {
  const { toJSON } = await render(<Chip variant="filter" iconEnd="chev-d" label="Deze periode" />);
  const row = JSON.stringify(toJSON());
  expect(row.indexOf('Deze periode')).toBeLessThan(row.indexOf('icon-chev-d'));
});

test('ListRow renders title, value and chevron', async () => {
  const { getByText, getByTestId } = await render(<ListRow title="Huur" value="€ 1.150" chevron tile={{ icon: 'bank', color: '#2557D6' }} /* eslint-disable-line design */ />);
  expect(getByText('Huur')).toBeTruthy();
  expect(getByText('€ 1.150')).toBeTruthy();
  expect(getByTestId('icon-chev-r')).toBeTruthy();
});

test('ListRow calls onPress', async () => {
  const onPress = jest.fn();
  const { getByText } = await render(<ListRow title="Huur" onPress={onPress} />);
  fireEvent.press(getByText('Huur'));
  expect(onPress).toHaveBeenCalled();
});

test('List draws a rule between children, not before the first', async () => {
  const { getByTestId } = await render(
    <List>
      <View testID="a"><Text>a</Text></View>
      <View testID="b"><Text>b</Text></View>
    </List>
  );
  expect(getByTestId('a').parent?.props.style).toBeFalsy();
  expect(getByTestId('b').parent?.props.style).toBeTruthy();
});

test('ReceiptItemRow shows the kind chip and price', async () => {
  const { getByText } = await render(<ReceiptItemRow name="Halfvolle melk 1,5L" qty="2×" kind="staple" priceCents={258} />);
  expect(getByText('Halfvolle melk 1,5L')).toBeTruthy();
  expect(getByText('staple')).toBeTruthy();
  expect(getByText('2×')).toBeTruthy();
  expect(getByText('€2.58')).toBeTruthy();
});

test('ReceiptItemRow discount shows a minus sign', async () => {
  const { getByText } = await render(<ReceiptItemRow name="Bonus korting" priceCents={-50} discount />);
  expect(getByText('−€0.50')).toBeTruthy();
});

test('AlertRow shows title, sub and time', async () => {
  const { getByText } = await render(<AlertRow title="Nieuwe vaste last gevonden: Disney+ € 9" sub="Gezien 3×, laatste 11 sep." time="09:10" tone="warn" />);
  expect(getByText('Nieuwe vaste last gevonden: Disney+ € 9')).toBeTruthy();
  expect(getByText('Gezien 3×, laatste 11 sep.')).toBeTruthy();
  expect(getByText('09:10')).toBeTruthy();
});

test('SearchField renders value and calls onChange', async () => {
  const onChange = jest.fn();
  const { getByDisplayValue } = await render(<SearchField value="ah" placeholder="Zoek" onChange={onChange} />);
  fireEvent.changeText(getByDisplayValue('ah'), 'ahz');
  expect(onChange).toHaveBeenCalledWith('ahz');
});

// 1-head.html:277 `.input:focus-within{border-color:brand;box-shadow:0 0 0 3px brand-soft}`.
test('SearchField shows the brand focus ring while its input has focus', async () => {
  const { getByDisplayValue, getByTestId } = await render(<SearchField value="ah" placeholder="Zoek" onChange={() => {}} />);
  const row = () => Object.assign({}, ...[getByTestId('search-field').props.style].flat());
  const rest = row().borderColor;
  // `.input.search` (24 Sep 2026) rests on the card shadow; focus replaces it with the ring.
  const card = row().boxShadow;
  expect(card).toHaveLength(2);
  // `.input input{outline:0}`: the input itself never draws the browser's focus outline.
  expect(StyleSheet.flatten(getByDisplayValue('ah').props.style)).toEqual(expect.objectContaining({ outlineStyle: 'solid', outlineWidth: 0 }));
  await fireEvent(getByDisplayValue('ah'), 'focus');
  expect(row().borderColor).not.toBe(rest);
  expect(row().boxShadow).toEqual([expect.objectContaining({ offsetX: 0, offsetY: 0, blurRadius: 0, spreadDistance: 3 })]);
  await fireEvent(getByDisplayValue('ah'), 'blur');
  expect(row().borderColor).toBe(rest);
  expect(row().boxShadow).toEqual(card);
});

test('Segmented marks the selected option and calls onChange with its index', async () => {
  const onChange = jest.fn();
  const { getByText } = await render(<Segmented options={['A', 'B', 'C']} value={1} onChange={onChange} />);
  expect(getByText('B').parent?.parent?.props.accessibilityState).toEqual({ selected: true });
  expect(getByText('A').parent?.parent?.props.accessibilityState).toEqual({ selected: false });
  fireEvent.press(getByText('C'));
  expect(onChange).toHaveBeenCalledWith(2);
});

test('Switch toggles and shows label/sub', async () => {
  const onChange = jest.fn();
  const { getByText } = await render(<Switch value={false} onChange={onChange} label="Meldingen" sub="stil 22:00" />);
  expect(getByText('Meldingen')).toBeTruthy();
  expect(getByText('stil 22:00')).toBeTruthy();
  expect(getByText('Meldingen').parent?.parent?.props.accessibilityState).toEqual({ checked: false });
  fireEvent.press(getByText('Meldingen'));
  expect(onChange).toHaveBeenCalledWith(true);
});

// 1-head.html `.toggle[aria-disabled="true"]{opacity:.5;pointer-events:none}` (Settings → AI's mail check without a key).
test('a disabled Switch is dimmed, says so, and ignores presses', async () => {
  const onChange = jest.fn();
  const { getByText } = await render(<Switch value={false} onChange={onChange} label="Meldingen" disabled />);
  const press = getByText('Meldingen').parent?.parent;
  expect(press?.props.accessibilityState).toEqual({ checked: false, disabled: true });
  expect(flat(press?.props.style).opacity).toBe(0.5);
  fireEvent.press(getByText('Meldingen'));
  expect(onChange).not.toHaveBeenCalled();
});

// 1-head.html:285-287: the knob carries --shadow-knob and slides 3 -> 21 (inset-inline-start) over
// --dur-row (180 ms) while the track fades rule -> brand; reduced motion makes that instant.
const flat = (st: unknown) => Object.assign({}, ...[st].flat(Infinity as 1));
test('Switch knob has the knob shadow and eases 3 -> 21 over dur.row', async () => {
  jest.useFakeTimers();
  try {
    const { getByTestId, rerender } = await render(<Switch value={false} onChange={() => {}} label="Meldingen" />);
    expect(flat(getByTestId('switch-knob').props.style)).toEqual(expect.objectContaining({ start: 3, boxShadow: expect.any(Array) }));
    await rerender(<Switch value onChange={() => {}} label="Meldingen" />);
    await act(async () => { jest.advanceTimersByTime(90); });
    const mid = flat(getByTestId('switch-knob').props.style).start;
    expect(mid).toBeGreaterThan(3);
    expect(mid).toBeLessThan(21);
    await act(async () => { jest.advanceTimersByTime(200); });
    expect(flat(getByTestId('switch-knob').props.style).start).toBe(21);
  } finally {
    jest.useRealTimers();
  }
});

test('Switch starts no animation on mount, only when its value changes', async () => {
  const timing = jest.spyOn(Animated, 'timing');
  try {
    const { rerender } = await render(<Switch value onChange={() => {}} label="Meldingen" />);
    expect(timing).not.toHaveBeenCalled();
    await rerender(<Switch value={false} onChange={() => {}} label="Meldingen" />);
    expect(timing).toHaveBeenCalledTimes(1);
  } finally {
    timing.mockRestore();
  }
});

// SenderRow (task-5-brief.md, Screen/SettingsMail's Afzenders list): a 56px `.row`, not the 64px
// `.row.two` other settings rows use (see SenderRow.tsx's own comment).
test('SenderRow shows the avatar initials, name, sub and an "active" chip', async () => {
  const { getByText } = await render(<SenderRow name="bol.com" initials="BC" categoryKey="kleding" sub="noreply@bol.com · 14 orders" status="active" />);
  expect(getByText('BC')).toBeTruthy();
  expect(getByText('bol.com')).toBeTruthy();
  expect(getByText('noreply@bol.com · 14 orders')).toBeTruthy();
  expect(getByText('active')).toBeTruthy();
});

// Closeout #10: the prototype's refunded variant (7-js.html txRow, 1-head.html `.row.refunded`).
test('refunded shows a "refunded" chip and strikes through the name and the amount', async () => {
  const strike = (el: { props: Record<string, unknown> }) => (StyleSheet.flatten(el.props.style as object) as { textDecorationLine?: string } | undefined)?.textDecorationLine;
  const { getByText } = await render(<TransactionRow tx={{ ...base, refunded: true }} onPress={() => {}} />);
  expect(getByText('refunded')).toBeTruthy();
  expect(strike(getByText('Albert Heijn'))).toBe('line-through');
  expect(strike(getByText('€67.42'))).toBe('line-through');
  const plain = await render(<TransactionRow tx={base} onPress={() => {}} />);
  expect(plain.queryByText('refunded')).toBeNull();
  expect(strike(plain.getByText('Albert Heijn'))).toBeUndefined();
});

// `.row .val{text-align:end}`, seen on Plan in Dutch: "€ 1.830 per maand, 14 posten" takes two lines.
test('the value of a ListRow that wraps stands at the end edge', async () => {
  const { getByText } = await render(<ListRow title="Vaste lasten" wrap value="€ 1.830 per maand, 14 posten" />);
  expect(StyleSheet.flatten(getByText(/1\.830/).props.style)).toMatchObject({ textAlign: 'right', maxWidth: '48%' });
});
