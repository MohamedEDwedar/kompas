// Review C1: the Today hero drew "٤١٢٫يورو ٣٠" in Arabic — the euros and the cents were two sibling paragraphs, so the bidi
// algorithm ordered each on its own and يورو landed between the euros and the cents. The hero is now one paragraph (one
// host Text) with the cents as a nested Text inside it, as the prototype's localizeHero lays it out
// ("€ 412,<span class=cents>30</span>"): the logical string is the whole amount, marks included, in reading order, and bidi
// orders it as one run. These tests read the rendered tree, not a string: one Text, its children in reading order.
import { render, act } from '@testing-library/react-native';
import { MoneyText } from '../MoneyText';
import { HeroNumber } from '../HeroNumber';
import { formatCents } from '@/lib/money';
import { useSession, type Digits } from '@/state/session';

const ALM = '\u061c';
afterEach(() => act(() => { useSession.setState({ lang: 'en', digits: 'auto' }); }));

// The text a Text node shows, in logical order, and the Text nodes under it.
type Host = { type: unknown; props: Record<string, unknown>; children: (Host | string)[] };
const textOf = (n: Host | string): string => (typeof n === 'string' ? n : n.children.map(textOf).join(''));
const isText = (x: Host) => x.type === 'Text';
const hosts = (n: Host): Host[] => [n, ...n.children.flatMap((c) => (typeof c === 'string' ? [] : hosts(c)))];
const texts = (n: Host): Host[] => hosts(n).filter(isText);

const CASES = [
  ['en', 'auto'], ['nl', 'auto'], ['ar', 'arab'], ['ar', 'latn'],
] as const;

describe.each(CASES)('%s (%s digits)', (lang, digits) => {
  test.each([41230, -8410])('hero %p is one paragraph: the cents nested in it, the whole amount in reading order', async (cents) => {
    await act(async () => { useSession.setState({ lang, digits }); });
    const { getByTestId } = await render(<MoneyText cents={cents} size="hero" testID="m" />);
    const root = getByTestId('m') as unknown as Host;
    // One paragraph: the testID sits on the outer Text, and no other Text is its sibling.
    expect(isText(root)).toBe(true);
    expect(texts(root)).toHaveLength(2); // itself and the nested cents
    const cents$ = getByTestId('m-cents') as unknown as Host;
    expect(isText(cents$)).toBe(true);
    // The euros first, the cents (with يورو in Arabic) nested after them, nothing after the cents.
    const kids = root.children;
    expect(kids).toHaveLength(2);
    expect(typeof kids[0]).toBe('string');
    expect(kids[1]).toBe(cents$);
    // The logical string is the one-piece amount, marks and all.
    expect(textOf(root)).toBe(formatCents(cents, { lang, digits: (lang === 'ar' ? digits : 'latn') as Digits, sign: 'auto' }));
    if (lang === 'ar') {
      expect(textOf(root).startsWith(ALM)).toBe(true); // one right-to-left run: number, then يورو to its left
      expect(textOf(root).endsWith('يورو')).toBe(true);
      expect(textOf(cents$).endsWith('يورو')).toBe(true);
    }
    // The cents keep their smaller size.
    const flat = (s: unknown) => Object.assign({}, ...[s].flat(Infinity as 1).filter(Boolean)) as { fontSize?: number };
    expect(flat(cents$.props.style).fontSize).toBe(28);
    expect(flat(root.props.style).fontSize).toBeGreaterThan(28);
  });
});

test('the flat Today hero is one paragraph too (negative, 46/30)', async () => {
  await act(async () => { useSession.setState({ lang: 'ar', digits: 'arab' }); });
  const { toJSON } = await render(<HeroNumber flat safeCents={-8410} negative />);
  const json = JSON.stringify(toJSON());
  // The whole amount is in one Text: its euros and its cents are never two sibling Texts.
  const all: string[] = [];
  const walk = (n: unknown, inText: boolean) => {
    if (!n || typeof n !== 'object') return;
    const node = n as { type: string; children?: unknown[] };
    if (node.type === 'Text' && !inText) all.push(JSON.stringify(node));
    (node.children ?? []).forEach((c) => walk(c, inText || node.type === 'Text'));
  };
  walk(toJSON(), false);
  const amount = formatCents(-8410, { lang: 'ar', digits: 'arab', sign: 'auto' });
  expect(json).toContain('يورو');
  expect(all.filter((p) => p.includes('يورو'))).toHaveLength(1);
  const para = JSON.parse(all.find((p) => p.includes('يورو'))!);
  const flatText = (n: unknown): string => (typeof n === 'string' ? n : ((n as { children?: unknown[] }).children ?? []).map(flatText).join(''));
  expect(flatText(para)).toBe(amount);
});
