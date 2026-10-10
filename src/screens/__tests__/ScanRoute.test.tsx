import { render, act } from '@testing-library/react-native';
import Screen from '../../../app/(tabs)/scan/index';
import { withQueryClient } from '@/test-utils/query';
import { withSafeArea } from '@/test-utils/safeArea';
import { useScanFlow } from '@/state/scanFlow';
import { useSession } from '@/state/session';

const mockReplace = jest.fn();
jest.mock('expo-router', () => ({ useRouter: () => ({ push: jest.fn(), back: jest.fn(), canGoBack: () => true, replace: mockReplace }) }));
jest.mock('expo-camera', () => ({ useCameraPermissions: () => [null, jest.fn()], CameraView: () => null }));

// Final review: the /scan route itself (not ScanProcessing alone) must carry a finished scan to its review.
test('a scan that finishes while the processing frame shows opens the receipt review', async () => {
  useSession.setState({ lang: 'en', demo: false, state: null });
  useScanFlow.getState().reset();
  const img = { uri: 'file:///r.jpg', path: 'receipts/2026/r.jpg', width: 1200, height: 1600 };
  useScanFlow.setState({ phase: 'processing', step: 'linking', images: [img] });
  const r = await render(withQueryClient(withSafeArea(<Screen />)));
  expect(r.getByTestId('screen-scan-processing')).toBeTruthy();
  await act(async () => useScanFlow.setState({ phase: 'review', receiptId: 5 }));
  expect(mockReplace).toHaveBeenCalledWith('/money/receipts/5');
  expect(useScanFlow.getState().phase).toBe('idle');
});
