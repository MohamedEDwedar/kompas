import { render } from '@testing-library/react-native';
import { Dimensions, StyleSheet, type ViewStyle } from 'react-native';
import { Banner } from '../Banner';

// A warning has to be readable at the largest text size: the button goes under the text, not beside it.
const at = async (fontScale: number) => {
  const window = { width: 412, height: 915, scale: 2, fontScale };
  Dimensions.set({ window, screen: window });
  const r = await render(<Banner title="No names yet" sub="Add yourself." actions={[{ label: 'Add names', onPress: () => undefined }]} />);
  const box = r.toJSON() as unknown as { props: { style: object }; children: { props: { style: object } }[] };
  const out = [StyleSheet.flatten<ViewStyle>(box.props.style).flexWrap, StyleSheet.flatten<ViewStyle>(box.children[0].props.style).flexBasis];
  await r.unmount();
  return out;
};
const before = Dimensions.get('window');
afterAll(() => Dimensions.set({ window: before, screen: before }));

test('at the normal size the button stands beside the text, at 200 % under it', async () => {
  expect(await at(1)).toEqual(['nowrap', undefined]);
  expect(await at(2)).toEqual(['wrap', 200]);
});
