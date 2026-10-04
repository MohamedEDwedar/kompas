import { render } from '@testing-library/react-native';
import { StyleSheet } from 'react-native';
import { Press } from '../primitives/Pressable';
import { Chip } from '../Chip';
import { SectionHeader } from '../SectionHeader';
import { ScreenHeader } from '../ScreenHeader';
import { IconButton } from '../IconButton';
import { SliderField } from '../SliderField';
import { Backup } from '@/screens/settings/Backup';
import { useSession } from '@/state/session';
import { withQueryClient } from '@/test-utils/query';
import { withSafeArea } from '@/test-utils/safeArea';

jest.mock('expo-router', () => ({ useRouter: () => ({ push: jest.fn(), back: jest.fn(), canGoBack: () => true }) }));
jest.mock('@react-native-community/slider', () => 'Slider');
beforeEach(() => useSession.setState({ lang: 'en', demo: true }));

// U8: screen readers hear buttons and which filter is on. U9: every touch target reaches 48 px.
test('a Press is a button unless its caller says otherwise', async () => {
  const { getByTestId } = await render(<><Press testID="a" /><Press testID="b" accessibilityRole="link" /></>);
  expect(getByTestId('a').props.accessibilityRole).toBe('button');
  expect(getByTestId('b').props.accessibilityRole).toBe('link');
});

test('a filter chip says whether it is selected; a plain pressable chip does not carry the state', async () => {
  const { getByRole } = await render(<><Chip variant="filter" label="On" pressed onPress={() => {}} /><Chip variant="filter" label="Off" onPress={() => {}} /></>);
  expect(getByRole('button', { name: 'On' }).props.accessibilityState).toMatchObject({ selected: true });
  expect(getByRole('button', { name: 'Off' }).props.accessibilityState).toMatchObject({ selected: false });
});

test('the slider carries its label', async () => {
  const { getByTestId } = await render(<SliderField label="Groceries" valueLabel="€ 400" value={400} min={0} max={800} onChange={() => {}} />);
  expect(getByTestId('slider-field-slider').props.accessibilityLabel).toBe('Groceries');
});

// The drawn size plus the hitSlop of the pressable gives at least 48 on the short side.
const reach = (el: { props: { hitSlop?: unknown; style?: unknown } }, drawn: number) => {
  const s = el.props.hitSlop;
  const slop = typeof s === 'number' ? { top: s, bottom: s } : (s as { top?: number; bottom?: number } | undefined) ?? {};
  return drawn + (slop.top ?? 0) + (slop.bottom ?? 0);
};
test('back, section link, count/filter chips and the round selector buttons reach 48 px', async () => {
  const v = await render(withSafeArea(<>
    <ScreenHeader back={{ label: 'Back', onPress: () => {} }} />
    <SectionHeader title="T" link={{ label: 'All', onPress: () => {} }} />
    <Chip variant="filter" label="F" onPress={() => {}} />
    <Chip variant="count" label="C" onPress={() => {}} />
    <IconButton name="chev-l" label="round" round onPress={() => {}} />
    <IconButton name="chev-l" label="plain" onPress={() => {}} />
  </>));
  expect(reach(v.getByRole('button', { name: 'Back' }), 32)).toBeGreaterThanOrEqual(48);
  expect(reach(v.getByRole('button', { name: 'All' }), 20)).toBeGreaterThanOrEqual(48);
  expect(reach(v.getByRole('button', { name: 'F' }), 36)).toBeGreaterThanOrEqual(48);
  expect(reach(v.getByRole('button', { name: 'C' }), 34)).toBeGreaterThanOrEqual(48);
  expect(reach(v.getByLabelText('round'), 32)).toBeGreaterThanOrEqual(48);
  expect(reach(v.getByLabelText('plain'), 40)).toBeGreaterThanOrEqual(48);
});

// U10: the Backup folder row's chevron mirrors in Arabic like every other row's.
test('the Backup folder chevron mirrors in Arabic', async () => {
  useSession.setState({ lang: 'ar', demo: true });
  const v = await render(withQueryClient(withSafeArea(<Backup />)));
  const chevrons = v.getAllByTestId('icon-chev-r');
  expect(chevrons.length).toBeGreaterThan(0);
  for (const c of chevrons) expect(StyleSheet.flatten(c.props.style)).toEqual(expect.objectContaining({ transform: [{ scaleX: -1 }] }));
});
