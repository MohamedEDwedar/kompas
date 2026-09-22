import { render, fireEvent, act } from '@testing-library/react-native';
import { SafeAreaProvider } from 'react-native-safe-area-context';
import { ScanCamera } from '../ScanCamera';
import { ScanProcessing } from '../ScanProcessing';
import { useSession } from '@/state/session';
import { useOverlay } from '@/state/overlay';

// ScanCamera reads useSafeAreaInsets() (task-12c); zero inset here matches every other test in
// this file (not asserting the inset math, just camera behaviour) — same pattern as
// src/components/__tests__/overlay-ui.test.tsx.
function renderCamera() {
  return render(
    <SafeAreaProvider initialMetrics={{ frame: { x: 0, y: 0, width: 412, height: 915 }, insets: { top: 0, left: 0, right: 0, bottom: 0 } }}>
      <ScanCamera />
    </SafeAreaProvider>
  );
}

const mockPush = jest.fn();
const mockBack = jest.fn();
jest.mock('expo-router', () => ({ useRouter: () => ({ push: mockPush, back: mockBack }) }));
// expo-camera's real module runs `requireNativeModule('ExpoCamera')` at import time, which throws
// outside a native app shell (task-10-brief's own warning) — demo mode never mounts it anyway
// (Controller ruling #2), so useScan's one hook call is mocked out rather than the whole package.
jest.mock('expo-camera', () => ({ useCameraPermissions: () => [null, jest.fn()] }));

beforeEach(() => {
  jest.useFakeTimers();
  mockPush.mockClear();
  mockBack.mockClear();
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

  test('cancel clears the processing state and goes to the camera', async () => {
    useSession.setState({ state: 'processing' });
    const { getByText } = await render(<ScanProcessing />);
    await fireEvent.press(getByText('Cancel'));
    expect(useSession.getState().state).toBeNull();
    expect(mockPush).toHaveBeenCalledWith('/scan');
  });

  test('failed shows the done/failed steps, the error paragraph and both retry buttons', async () => {
    useSession.setState({ state: 'failed' });
    const { getByTestId, getByText } = await render(<ScanProcessing failed />);
    expect(getByTestId('screen-scan-failed')).toBeTruthy();
    expect(getByText("Couldn't read the receipt. Try a sharper photo.")).toBeTruthy();
    await fireEvent.press(getByText('Retry'));
    expect(useSession.getState().state).toBeNull();
    expect(mockPush).toHaveBeenCalledWith('/scan');
    await fireEvent.press(getByText('Enter manually'));
    expect(mockPush).toHaveBeenCalledWith('/scan/review/1');
  });
});
