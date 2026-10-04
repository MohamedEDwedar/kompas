import { renderHook } from '@testing-library/react-native';
import { useTheme } from '../theme';
import { useSession } from '@/state/session';
import tokens from '../../../design/tokens.json';

// Final review #12: the prototype's dark theme has its own shadows (design/tokens.json keeps them in
// `$extensions.dark`); useTheme().shadow must follow the active theme, and the light ones stay `$value`.
type Layer = { offsetX: string; offsetY: string; blur: string; spread: string; color: string };
const px = (v: string) => parseFloat(v);
const layers = (ls: Layer[]) => ls.map((s) => ({ x: px(s.offsetX), y: px(s.offsetY), blur: px(s.blur), spread: px(s.spread), color: s.color }));
const effect = tokens.effect as Record<string, { $value: Layer[]; $extensions?: { dark?: Layer[] } }>;

afterEach(() => useSession.setState({ theme: 'light' }));

test.each(['light', 'dark'] as const)('useTheme().shadow is the %s theme\'s shadow for every effect token', async (theme) => {
  useSession.setState({ theme });
  const { result } = await renderHook(() => useTheme());
  for (const [name, token] of Object.entries(effect)) {
    const want = theme === 'dark' ? token.$extensions?.dark ?? token.$value : token.$value;
    expect(result.current.shadow[name as keyof typeof result.current.shadow]).toEqual(layers(want));
  }
});

test('S12: categoryColor falls back for a prototype key such as constructor or toString', () => {
  const { categoryColor } = require('../theme');
  expect(categoryColor('constructor', 'light')).toBe(categoryColor('overig', 'light'));
  expect(typeof categoryColor('toString', 'dark')).toBe('string');
  expect(categoryColor('__proto__', 'light')).toBe(categoryColor('overig', 'light'));
});
