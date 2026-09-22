import { render, fireEvent, act } from '@testing-library/react-native';
import { SafeAreaProvider } from 'react-native-safe-area-context';
import { ScanCamera } from '../ScanCamera';
import { ScanProcessing } from '../ScanProcessing';
import { useSession } from '@/state/session';
import { useOverlay } from '@/state/overlay';
import { color } from '@theme';

// testing-library/react-native v14 has no UNSAFE_getByType/role query for a bare RN <StatusBar>, so
// the mount is observed the same way expo-router mocks above do: replace expo-status-bar's export
// and record what it was called with.
const mockStatusBarCalls: Array<{ style?: string }> = [];
jest.mock('expo-status-bar', () => ({
  StatusBar: (props: { style?: string }) => {
    mockStatusBarCalls.push(props);
    return null;
  },
}));

// ScanCamera reads useSafeAreaInsets() (task-12c); zero inset here matches every other test in
// this file (not asserting the inset math, just camera behaviour) — same pattern as
// src/components/__tests__/overlay-ui.test.tsx.
function renderCamera(insets = { top: 0, left: 0, right: 0, bottom: 0 }) {
  return render(
    <SafeAreaProvider initialMetrics={{ frame: { x: 0, y: 0, width: 412, height: 915 }, insets }}>
      <ScanCamera />
    </SafeAreaProvider>
  );
}

const mockPush = jest.fn();
const mockBack = jest.fn();
// expo-router's Tabs keep a tab screen mounted (not unmounted) once visited, so ScanCamera can't rely
// on unmounting when the user leaves; it reads focus instead (task-12f fix round 1 — the status bar
// stayed light forever after leaving the camera on the emulator because the screen never unmounted).
let mockFocused = true;
jest.mock('expo-router', () => ({ useRouter: () => ({ push: mockPush, back: mockBack }), useIsFocused: () => mockFocused }));
// expo-camera's real module runs `requireNativeModule('ExpoCamera')` at import time, which throws
// outside a native app shell (task-10-brief's own warning) — demo mode never mounts it anyway
// (Controller ruling #2), so useScan's one hook call is mocked out rather than the whole package.
jest.mock('expo-camera', () => ({ useCameraPermissions: () => [null, jest.fn()] }));

beforeEach(() => {
  jest.useFakeTimers();
  mockPush.mockClear();
  mockBack.mockClear();
  mockFocused = true;
  useSession.setState({ lang: 'en', demo: true, state: null });
  useOverlay.setState({ sheet: null, dialog: null, toast: null });
});
afterEach(() => jest.useRealTimers());

describe('ScanCamera', () => {
  test('renders the full-bleed camera shell with the guide hint and controls', async () => {
    const { getByTestId, getByText, getByLabelText } = await renderCamera();
    expect(getByTestId('screen-scan-camera')).toBeTruthy();
    expect(getByText('Lay the receipt flat, all of it in view')).toBeTruthy();
    expect(getByText('Another photo (long receipt)')).toBeTruthy();
    expect(getByLabelText('Gallery')).toBeTruthy();
    expect(getByLabelText('Take photo')).toBeTruthy();
    expect(getByLabelText('Flash')).toBeTruthy();
  });

  test('the shutter navigates to the processing state in demo mode', async () => {
    const { getByLabelText } = await renderCamera();
    await fireEvent.press(getByLabelText('Take photo'));
    expect(mockPush).toHaveBeenCalledWith('/scan?state=processing');
  });

  test('the shutter does nothing outside demo mode (native capture lands in Phase 4)', async () => {
    useSession.setState({ demo: false });
    const { getByLabelText } = await renderCamera();
    await fireEvent.press(getByLabelText('Take photo'));
    expect(mockPush).not.toHaveBeenCalled();
  });

  test('close goes back; the second-photo chip toasts', async () => {
    const { getByLabelText, getByText } = await renderCamera();
    await fireEvent.press(getByLabelText('Close'));
    expect(mockBack).toHaveBeenCalled();
    await fireEvent.press(getByText('Another photo (long receipt)'));
    expect(useOverlay.getState().toast?.text).toBe('Second photo added');
  });

  // task-12f: Shell (AppProviders.tsx) pads every screen by insets.top in `color.paper` and sets
  // the status-bar glyph style from the theme. On the scan-camera screen this leaves a light band
  // with dark glyphs above the full-bleed dark camera reference. With a non-zero top inset, the
  // screen must paint its own camera-coloured band over that reserved strip and mount a light
  // StatusBar (expo-status-bar merges by mount order — last mounted wins).
  test('covers the top inset band in the camera colour and shows a light status bar', async () => {
    mockStatusBarCalls.length = 0;
    const { getByTestId } = await renderCamera({ top: 51.8, left: 0, right: 0, bottom: 0 });
    const band = getByTestId('scan-camera-status-band');
    const flatStyle = Array.isArray(band.props.style) ? Object.assign({}, ...band.props.style) : band.props.style;
    expect(flatStyle).toMatchObject({ top: -51.8, height: 51.8, backgroundColor: color.light.camera });
    expect(mockStatusBarCalls.at(-1)).toEqual({ style: 'light' });
  });

  // Root cause of the emulator bug (band stayed dark with light glyphs on Today after leaving the
  // camera): expo-router's Tabs never unmount a visited tab, only blur it, so a StatusBar left mounted
  // here would sit on top of expo-status-bar's mount-order stack forever. Dropping it when unfocused
  // is what lets Shell's own <StatusBar> (AppProviders.tsx) win again.
  test('drops the light status bar once the screen is no longer focused', async () => {
    mockStatusBarCalls.length = 0;
    const { rerender } = await renderCamera();
    expect(mockStatusBarCalls.at(-1)).toEqual({ style: 'light' });

    mockStatusBarCalls.length = 0;
    mockFocused = false;
    await act(async () => {
      rerender(
        <SafeAreaProvider initialMetrics={{ frame: { x: 0, y: 0, width: 412, height: 915 }, insets: { top: 0, left: 0, right: 0, bottom: 0 } }}>
          <ScanCamera />
        </SafeAreaProvider>
      );
    });
    expect(mockStatusBarCalls).toEqual([]);
  });
});

describe('ScanProcessing', () => {
  test('processing shows the current step spinner and the two pending steps', async () => {
    const { getByTestId, getByText, queryByText } = await render(<ScanProcessing />);
    expect(getByTestId('screen-scan-processing')).toBeTruthy();
    expect(getByText('Reading receipt…')).toBeTruthy();
    expect(getByText('Classifying items…')).toBeTruthy();
    expect(getByText('Linking to transaction…')).toBeTruthy();
    expect(queryByText("Couldn't read the receipt. Try a sharper photo.")).toBeNull();
  });

  test('cancel goes to the camera', async () => {
    const { getByText } = await render(<ScanProcessing />);
    await fireEvent.press(getByText('Cancel'));
    expect(mockPush).toHaveBeenCalledWith('/scan');
  });

  test('failed shows the done/failed steps, the error paragraph and both retry buttons', async () => {
    const { getByTestId, getByText } = await render(<ScanProcessing failed />);
    expect(getByTestId('screen-scan-failed')).toBeTruthy();
    expect(getByText("Couldn't read the receipt. Try a sharper photo.")).toBeTruthy();
    await fireEvent.press(getByText('Retry'));
    expect(mockPush).toHaveBeenCalledWith('/scan');
    await fireEvent.press(getByText('Enter manually'));
    expect(mockPush).toHaveBeenCalledWith('/scan/review/1');
  });
});
