import { render } from '@testing-library/react-native';
import { NotificationTaps } from '../NotificationTaps';

const mockPush = jest.fn();
const mockAck = jest.fn();
let mockTap: (p: { route: string | null; alertId?: number | null }) => void;
jest.mock('expo-router', () => ({ useRouter: () => ({ push: mockPush }) }));
jest.mock('@/hooks/useAlertWrites', () => ({ useAcknowledgeAlert: () => ({ mutate: mockAck }) }));
jest.mock('@/platform/registry', () => ({ notifications: () => ({ onTap: (h: typeof mockTap) => { mockTap = h; return () => undefined; } }) }));

beforeEach(() => { mockPush.mockClear(); mockAck.mockClear(); });

test('a tap on an old route opens its new address and acknowledges the alert', async () => {
  await render(<NotificationTaps />);
  mockTap({ route: '/insights/leaks', alertId: 3 });
  expect(mockPush).toHaveBeenCalledWith('/money/leaks');
  expect(mockAck).toHaveBeenCalledWith(3, expect.anything());
});

test('a tap without a route pushes nothing', async () => {
  await render(<NotificationTaps />);
  mockTap({ route: null });
  expect(mockPush).not.toHaveBeenCalled();
  expect(mockAck).not.toHaveBeenCalled();
});
