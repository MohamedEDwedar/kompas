import { act, render, within } from '@testing-library/react-native';
import { PaceRuler } from '../PaceRuler';
import { HeroNumber } from '../HeroNumber';
import { useSession } from '@/state/session';
import { arText } from '@/test-utils/arabic';

test('ruler fill width follows spent/limit and clamps at 100 % when over', async () => {
  const { getByTestId } = await render(<PaceRuler categoryKey="uiteten" label="Uit eten" spentCents={9600} limitCents={9000} status="over" elapsed={0.677} />);
  expect(getByTestId('ruler-fill').props.style).toEqual(expect.objectContaining({ width: '100%' }));
  expect(getByTestId('ruler-over')).toBeTruthy();
});

test('ruler tick sits at the elapsed fraction from the inline start', async () => {
  const { getByTestId } = await render(<PaceRuler categoryKey="boodschappen" label="Boodschappen" spentCents={31200} limitCents={48000} status="fine" elapsed={0.677} />);
  const style = getByTestId('ruler-tick').props.style;
  expect(style).toEqual(expect.objectContaining({ start: '67.7%' }));
  expect(style.left).toBeUndefined();
  expect(style.transform).toBeUndefined();
});

// 24 Sep 2026: the tick is the 9-px diamond needle, centred by a half-width negative marginStart, which RN
// applies on the inline start in both directions (the prototype's translateX(∓50%)).
test('in Arabic the needle is centred on the elapsed fraction the same way as in LTR', async () => {
  useSession.setState({ lang: 'ar' });
  try {
    const { getByTestId } = await render(<PaceRuler categoryKey="boodschappen" label="Boodschappen" spentCents={31200} limitCents={48000} status="fine" elapsed={0.677} />);
    expect(getByTestId('ruler-tick').props.style).toEqual(expect.objectContaining({ start: '67.7%', marginStart: -4.5 }));
    expect(getByTestId('ruler-tick').props.style.transform).toBeUndefined();
  } finally {
    // The tree is still mounted, so restoring the language re-renders it: inside act, or React warns.
    await act(async () => { useSession.setState({ lang: 'en' }); });
  }
});

test('hero shows an em dash when there is no figure', async () => {
  const { getByText } = await render(<HeroNumber safeCents={null} meta="x" />);
  expect(getByText('—')).toBeTruthy();
});

test('in Arabic the over-badge keeps "+ € 6" in reading order (LTR isolate), as ar/today.png', async () => {
  useSession.setState({ lang: 'ar' });
  try {
    const { getByTestId } = await render(<PaceRuler categoryKey="uiteten" label="Uit eten" spentCents={9600} limitCents={9000} status="over" elapsed={0.677} />);
    expect(within(getByTestId('ruler-over')).getByText(arText('⁦+٦ يورو⁩'))).toBeTruthy();
  } finally {
    // The tree is still mounted, so restoring the language re-renders it: inside act, or React warns.
    await act(async () => { useSession.setState({ lang: 'en' }); });
  }
});

// 1-head.html:162 `.hero::after`: radial-gradient(closest-side, hero-glow, transparent 72%) at opacity .45,
// painted last (over the label/amount/bar), not first.
type Node = { type: string; props: Record<string, unknown>; children: (Node | string)[] | null };
test('hero glow is the prototype ::after layer: last child, .45 opaque, glow to transparent at 72%', async () => {
  const { toJSON } = await render(<HeroNumber safeCents={41230} progress={{ fraction: 0.6, tick: 0.677, start: 'a', middle: 'b', end: 'c' }} />);
  const nodes: Node[] = [];
  const walk = (n: Node | string) => { if (typeof n === 'string') return; nodes.push(n); n.children?.forEach(walk); };
  walk(toJSON() as Node);
  const glow = nodes.find((n) => n.props.testID === 'hero-glow')!;
  expect(glow.props.style).toEqual(expect.objectContaining({ opacity: 0.45, end: -60, top: -70 }));
  // react-native-svg serialises stops as [offset, ARGB int, ...]: full hero-glow at 0, transparent at .72.
  const [o1, c1, o2, c2] = nodes.find((n) => n.type === 'RNSVGRadialGradient')!.props.gradient as number[];
  expect([o1, c1 >>> 24, o2, c2 >>> 24]).toEqual([0, 255, 0.72, 0]);
  const parent = nodes.find((n) => n.children?.includes(glow))!;
  expect(parent.children![parent.children!.length - 1]).toBe(glow);
});

// prototype 1-head.html `.phone[dir="rtl"] .t-hero{display:inline-block}`: in Arabic the flat hero's dash and
// the "set your payday" link share one line (Screen/Today-NoPayday ar); in LTR the link is its own line.
test('flat hero puts the dash and the payday link on one row only in Arabic', async () => {
  const link = { label: 'x', onPress: () => {} };
  useSession.setState({ lang: 'ar' });
  const ar = await render(<HeroNumber flat safeCents={null} metaLink={link} />);
  expect(ar.queryByTestId('hero-inline-link')).toBeTruthy();
  useSession.setState({ lang: 'en' });
  const en = await render(<HeroNumber flat safeCents={null} metaLink={link} />);
  expect(en.queryByTestId('hero-inline-link')).toBeNull();
});
