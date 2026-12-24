import type { ComponentProps } from 'react';
import { StyleSheet } from 'react-native';
import { render } from '@testing-library/react-native';
import { Segmented } from '../Segmented';
import { TabBar } from '../TabBar';
import { withSafeArea } from '@/test-utils/safeArea';

// Android drops the radius of a highlight whose View was collapsed while it was transparent (see TabBar). Jest has no
// native views, so this only guards the cause: every transparent View with a radius keeps its native view. The round
// corners themselves are seen in the emulator smoke test's screenshots.
type Node = { type: string; props: Record<string, unknown>; children: (Node | string)[] | null };
function transparentWithRadius(n: Node | Node[] | string | null): Node[] {
  if (n === null || typeof n === 'string') return [];
  if (Array.isArray(n)) return n.flatMap(transparentWithRadius);
  const s = StyleSheet.flatten(n.props.style as object) as { borderRadius?: number; backgroundColor?: string } | undefined;
  return [...(s?.borderRadius && s.backgroundColor === 'transparent' ? [n] : []), ...(n.children ?? []).flatMap(transparentWithRadius)];
}

const names = ['index', 'money', 'plan', 'agenda', 'shopping'];
const routes = names.map((name) => ({ key: name, name }));
const props = { state: { index: 0, routes }, descriptors: {}, navigation: {}, insets: {} } as unknown as ComponentProps<typeof TabBar>;
const tabBar = <TabBar {...props} />;

test.each([
  ['the tab bar', withSafeArea(tabBar), 4],
  ['a segmented control', <Segmented key="s" options={['A', 'B', 'C']} value={0} onChange={() => {}} />, 2],
])('the unselected highlights of %s keep their native view', async (_name, ui, count) => {
  const found = transparentWithRadius((await render(ui)).toJSON() as never);
  expect(found.map((n) => n.props.collapsable)).toEqual(Array(count).fill(false));
});
