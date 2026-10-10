import { render, fireEvent, act } from '@testing-library/react-native';
import { withSafeArea } from '@/test-utils/safeArea';
import { withQueryClient } from '@/test-utils/query';
import { useScanFlow } from '@/state/scanFlow';
import { ScanCamera } from '../ScanCamera';
import { ScanProcessing } from '../ScanProcessing';
import { useSession } from '@/state/session';
import { useOverlay } from '@/state/overlay';

// ScanCamera reads useSafeAreaInsets() (task-12c); zero inset — these tests assert camera behaviour,
// not the inset math.
function renderCamera() {
  return render(withSafeArea(<ScanCamera />));
}

const mockPush = jest.fn();
const mockBack = jest.fn();
const mockReplace = jest.fn();
jest.mock('expo-router', () => ({ useRouter: () => ({ push: mockPush, back: mockBack, canGoBack: () => true, replace: mockReplace }) }));
// expo-camera's real module runs `requireNativeModule('ExpoCamera')` at import time, which throws
// outside a native app shell (task-10-brief's own warning) — demo mode never mounts it anyway
// (Controller ruling #2), so useScan's one hook call is mocked out rather than the whole package.
jest.mock('expo-camera', () => ({ useCameraPermissions: () => [null, jest.fn()], CameraView: () => null }));
const mockRun = jest.fn(() => new Promise(() => {}));
jest.mock('@/services/receipts/ReceiptPipeline', () => ({ ...jest.requireActual('@/services/receipts/ReceiptPipeline'), runReceiptPipeline: (...a: unknown[]) => (mockRun as (...x: unknown[]) => unknown)(...a) }));
const mockDeletePhotos = jest.fn(async (..._p: string[]) => undefined);
jest.mock('@/integrations/images/registry', () => ({ ...jest.requireActual('@/integrations/images/registry'), deleteReceiptPhotos: (...p: string[]) => mockDeletePhotos(...p) }));
const mockManual = jest.fn();
jest.mock('@/data/repos/receipts', () => ({ ...jest.requireActual('@/data/repos/receipts'), insertManualReceipt: (...a: unknown[]) => mockManual(...a) }));
jest.mock('@/data/db', () => ({ ...jest.requireActual('@/data/db'), getDb: () => ({}) }));

beforeEach(() => {
  jest.useFakeTimers();
  mockPush.mockClear();
  mockBack.mockClear();
  mockReplace.mockClear();
  useScanFlow.getState().reset();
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

  test('outside demo without camera permission the shutter says so and starts nothing', async () => {
    useSession.setState({ demo: false });
    const { getByLabelText } = await renderCamera();
    await fireEvent.press(getByLabelText('Take photo'));
    expect(mockPush).not.toHaveBeenCalled();
    expect(useOverlay.getState().toast?.text).toBe('No camera access. Choose a photo from the gallery.');
    expect(useScanFlow.getState().phase).toBe('idle');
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
    const { getByTestId, getByText, queryByText } = await render(withQueryClient(<ScanProcessing />));
    expect(getByTestId('screen-scan-processing')).toBeTruthy();
    expect(getByText('Reading receipt…')).toBeTruthy();
    expect(getByText('Classifying items…')).toBeTruthy();
    expect(getByText('Linking to transaction…')).toBeTruthy();
    expect(queryByText("Couldn't read the receipt. Try a sharper photo.")).toBeNull();
  });

  test('cancel clears the processing state and goes to the camera', async () => {
    useSession.setState({ state: 'processing' });
    const { getByText } = await render(withQueryClient(<ScanProcessing />));
    await fireEvent.press(getByText('Cancel'));
    expect(useSession.getState().state).toBeNull();
    expect(mockPush).toHaveBeenCalledWith('/scan');
  });

  test('failed shows the done/failed steps, the error paragraph and both retry buttons', async () => {
    useSession.setState({ state: 'failed' });
    const { getByTestId, getByText } = await render(withQueryClient(<ScanProcessing failed />));
    expect(getByTestId('screen-scan-failed')).toBeTruthy();
    expect(getByText("Couldn't read the receipt. Try a sharper photo.")).toBeTruthy();
    await fireEvent.press(getByText('Retry'));
    expect(useSession.getState().state).toBeNull();
    expect(mockPush).toHaveBeenCalledWith('/scan');
    await fireEvent.press(getByText('Enter manually'));
    expect(mockPush).toHaveBeenCalledWith('/money/receipts/1');
  });

  // Phase 4: the live frame (outside demo) follows the scan store.
  const img = { uri: 'file:///r.jpg', path: 'receipts/2026/r.jpg', width: 1200, height: 1600 };
  test('live: the current step spins, earlier steps are done', async () => {
    useSession.setState({ demo: false });
    useScanFlow.setState({ phase: 'processing', step: 'classifying', images: [img] });
    const { getByTestId, getByText } = await render(withQueryClient(<ScanProcessing live />));
    expect(getByTestId('screen-scan-processing')).toBeTruthy();
    expect(getByText('Classifying items…')).toBeTruthy();
  });

  // U5: Retry runs the kept photos again (it does not send the owner back to retake them); Cancel stops and deletes them.
  test('live: retry runs the failed scan again over the same photos', async () => {
    useSession.setState({ demo: false });
    mockRun.mockClear();
    useScanFlow.setState({ phase: 'failed', step: 'reading', reason: 'provider-not-reachable', images: [img] });
    const { getByText } = await render(withQueryClient(<ScanProcessing live />));
    expect(getByText('Provider not reachable.')).toBeTruthy();
    await fireEvent.press(getByText('Retry'));
    expect(mockRun).toHaveBeenCalledTimes(1);
    expect((mockRun.mock.calls[0] as unknown[])[1]).toEqual([img]);
    expect(useScanFlow.getState()).toMatchObject({ phase: 'processing', images: [img] });
  });

  test('live: Cancel while it runs goes back to the camera and deletes the photos', async () => {
    useSession.setState({ demo: false });
    mockDeletePhotos.mockClear();
    useScanFlow.setState({ phase: 'processing', step: 'reading', images: [img] });
    const { getByText } = await render(withQueryClient(<ScanProcessing live />));
    await fireEvent.press(getByText('Cancel'));
    expect(useScanFlow.getState().phase).toBe('idle');
    expect(mockDeletePhotos).toHaveBeenCalledWith(img.path);
  });

  test('live: a failure shows its reason; by hand opens an empty receipt dated today', async () => {
    useSession.setState({ demo: false });
    jest.setSystemTime(new Date('2026-09-27T09:00:00+02:00'));
    mockManual.mockResolvedValueOnce(42);
    useScanFlow.setState({ phase: 'failed', step: 'reading', reason: 'set-up-a-provider-and-api-key-first', images: [img] });
    const { getByText, getByTestId } = await render(withQueryClient(<ScanProcessing live />));
    expect(getByTestId('screen-scan-failed')).toBeTruthy();
    expect(getByText('Set up a provider and API key first.')).toBeTruthy();
    await fireEvent.press(getByText('Enter manually'));
    expect(mockManual).toHaveBeenCalledWith({}, 'file:///r.jpg', '2026-09-27');
    expect(mockReplace).toHaveBeenCalledWith('/money/receipts/42');
    expect(useScanFlow.getState().phase).toBe('idle');
  });

  test('live: a finished scan replaces the frame with the receipt review', async () => {
    useSession.setState({ demo: false });
    useScanFlow.setState({ phase: 'review', receiptId: 7 });
    await render(withQueryClient(<ScanProcessing live />));
    expect(mockReplace).toHaveBeenCalledWith('/money/receipts/7');
    expect(useScanFlow.getState().phase).toBe('idle');
  });
});
