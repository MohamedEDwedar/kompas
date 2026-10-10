import { render } from '@testing-library/react-native';
import { StyleSheet, Text } from 'react-native';
import { Toast } from '../Toast';
import { TabScreen } from '../TabScreen';
import { withSafeArea } from '@/test-utils/safeArea';
import { useSession } from '@/state/session';

let mockPath = '/';
jest.mock('expo-router', () => ({ usePathname: () => mockPath, useRouter: () => ({ push: jest.fn() }) }));
jest.mock('../AreaHeader', () => ({ AreaHeader: () => null }));

beforeEach(() => { mockPath = '/'; useSession.setState({ lang: 'en' }); });

const ROOTS = ['/', '/money', '/plan', '/agenda'];
const OTHERS = ['/shopping', '/money/transactions', '/settings'];

test.each([...ROOTS.map((p) => [p, 156]), ...OTHERS.map((p) => [p, 90])])('toast on %s sits %i above the bottom inset', async (p, bottom) => {
  mockPath = p as string;
  const r = await render(withSafeArea(<Toast text="Saved" />, { bottom: 10 }));
  expect(StyleSheet.flatten(r.getByText('Saved').parent!.props.style).bottom).toBe((bottom as number) + 10);
});

test.each([...ROOTS.map((p) => [p, true]), ...OTHERS.map((p) => [p, false])])('scroll padding on %s clears the + button: %s', async (p, fab) => {
  mockPath = p as string;
  const r = await render(withSafeArea(<TabScreen title="T"><Text>x</Text></TabScreen>));
  const pad = StyleSheet.flatten(r.getByTestId('tab-scroll').props.contentContainerStyle).paddingBottom;
  expect(pad).toBe(fab ? 56 + 32 : 24);
});
