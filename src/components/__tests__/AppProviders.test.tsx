import { render } from '@testing-library/react-native';
import { View } from 'react-native';
import { SafeAreaProvider } from 'react-native-safe-area-context';
import { Shell } from '../AppProviders';
import { useSession } from '@/state/session';
import { DIM_35 } from '@/lib/theme';
import { color } from '@theme';

// testing-library/react-native v14 has no UNSAFE_getByType/role query for a bare RN <StatusBar>, so
// the mount is observed by replacing expo-status-bar's export and recording what it was called with
// (same approach as src/screens/__tests__/Scan.test.tsx used for the task-12f round-1 attempt).
const mockStatusBarCalls: Array<{ style?: string }> = [];
jest.mock('expo-status-bar', () => ({
  StatusBar: (props: { style?: string }) => {
    mockStatusBarCalls.push(props);
    return null;
  },
}));

let mockPathname = '/';
jest.mock('expo-router', () => ({ usePathname: () => mockPathname }));

// A mocked non-zero top inset — the Shell comment's own measured Pixel 7 value.
const TOP_INSET = { top: 51.8, left: 0, right: 0, bottom: 0 };

function renderShell(insets = { top: 0, left: 0, right: 0, bottom: 0 }) {
  return render(
    <SafeAreaProvider initialMetrics={{ frame: { x: 0, y: 0, width: 412, height: 915 }, insets }}>
      <Shell dir="ltr">
        <View testID="child" />
      </Shell>
    </SafeAreaProvider>
  );
}

beforeEach(() => {
  mockStatusBarCalls.length = 0;
  mockPathname = '/';
  useSession.setState({ lang: 'en', theme: 'light', demo: false, state: null });
});

// task-12f: scan-camera (design/reference/en/scan-camera.png) is full-bleed dark to the top edge with
// light status-bar glyphs, unlike every other screen (padded paper, dark glyphs on the light theme). A
// ScanCamera-local fix that paints past its own top edge doesn't work on native — react-native-screens
// clips each tab's scene view to its own bounds — so Shell (which owns the padding) has to recolour it
// itself, keyed on the route (`/scan`) and session.state via `isScanCameraState` (`/scan` also serves
// the processing/failed states, which stay normal light screens). `paddingTop` always stays
// `insets.top` — only the background colour (and, on scan-camera, a DIM_35 overlay) changes — because
// zeroing it drags the screen's own controls (its Close button) up into the same top strip as the
// status bar / punch-hole camera, a zone that didn't take taps on the Pixel 7 profile this app targets
// (round-1 fix, caught on-device). The raw `color.camera` token alone isn't enough either: the strip
// must composite the same DIM_35 ScanCamera's own top region sits under, or a seam shows against the
// screen below it (round-2 fix, also caught on-device by pixel-sampling).
describe('Shell', () => {
  test('pads an ordinary screen by the top inset in paper with dark glyphs (light theme)', async () => {
    const { getByTestId, queryByTestId } = await renderShell(TOP_INSET);
    const flatStyle = getByTestId('shell').props.style;
    expect(flatStyle).toMatchObject({ paddingTop: 51.8, backgroundColor: color.light.paper });
    expect(mockStatusBarCalls.at(-1)).toEqual({ style: 'dark' });
    expect(queryByTestId('shell-camera-dim')).toBeNull();
  });

  test('goes full-bleed camera colour dimmed to match the screen, top inset padding unchanged, with light glyphs on /scan', async () => {
    mockPathname = '/scan';
    const { getByTestId } = await renderShell(TOP_INSET);
    const flatStyle = getByTestId('shell').props.style;
    expect(flatStyle).toMatchObject({ paddingTop: 51.8, backgroundColor: color.light.camera });
    expect(mockStatusBarCalls.at(-1)).toEqual({ style: 'light' });
    // The dim overlay is what makes the strip match the reference/screen instead of showing the raw
    // camera token — asserting the composite (both layers), not just the base colour underneath it.
    const dimStyle = getByTestId('shell-camera-dim').props.style;
    expect(dimStyle).toMatchObject({ top: 0, height: 51.8, backgroundColor: DIM_35 });
  });

  test('stays a normal padded paper screen on /scan while processing', async () => {
    mockPathname = '/scan';
    useSession.setState({ state: 'processing' });
    const { getByTestId, queryByTestId } = await renderShell(TOP_INSET);
    const flatStyle = getByTestId('shell').props.style;
    expect(flatStyle).toMatchObject({ paddingTop: 51.8, backgroundColor: color.light.paper });
    expect(mockStatusBarCalls.at(-1)).toEqual({ style: 'dark' });
    expect(queryByTestId('shell-camera-dim')).toBeNull();
  });

  test('stays a normal padded paper screen on /scan while failed', async () => {
    mockPathname = '/scan';
    useSession.setState({ state: 'failed' });
    const { getByTestId, queryByTestId } = await renderShell(TOP_INSET);
    const flatStyle = getByTestId('shell').props.style;
    expect(flatStyle).toMatchObject({ paddingTop: 51.8, backgroundColor: color.light.paper });
    expect(mockStatusBarCalls.at(-1)).toEqual({ style: 'dark' });
    expect(queryByTestId('shell-camera-dim')).toBeNull();
  });

  test('reverts to padded paper with dark glyphs once navigation leaves /scan', async () => {
    mockPathname = '/scan';
    const { getByTestId, queryByTestId, rerender } = await renderShell(TOP_INSET);
    expect(mockStatusBarCalls.at(-1)).toEqual({ style: 'light' });

    mockPathname = '/';
    await rerender(
      <SafeAreaProvider initialMetrics={{ frame: { x: 0, y: 0, width: 412, height: 915 }, insets: TOP_INSET }}>
        <Shell dir="ltr">
          <View testID="child" />
        </Shell>
      </SafeAreaProvider>
    );
    const flatStyle = getByTestId('shell').props.style;
    expect(flatStyle).toMatchObject({ paddingTop: 51.8, backgroundColor: color.light.paper });
    expect(mockStatusBarCalls.at(-1)).toEqual({ style: 'dark' });
    expect(queryByTestId('shell-camera-dim')).toBeNull();
  });
});
