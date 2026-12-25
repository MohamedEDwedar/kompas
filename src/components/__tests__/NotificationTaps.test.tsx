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
  expect(mockPush).toHaveBeenCalledWith('/money/changed');
  expect(mockAck).toHaveBeenCalledWith(3, expect.anything());
});

// Alerts already stored on a phone name the pages What changed replaced.
test.each(['/money/leaks', '/money/compare', '/money/rising'])('a tap on a stored %s opens What changed', async (route) => {
  await render(<NotificationTaps />);
  mockTap({ route, alertId: 4 });
  expect(mockPush).toHaveBeenCalledWith('/money/changed');
});

// Clarity C6: "set money aside" and "savings not moved" named the goals page, a yearly cost the page of the old yearly costs.
test.each([['/plan/goals', '/plan/savings'], ['/plan/provisions', '/plan/fixed?filter=yearly'], ['/plan/health', '/plan/savings']])('a tap on a stored %s opens %s', async (route, to) => {
  await render(<NotificationTaps />);
  mockTap({ route, alertId: 6 });
  expect(mockPush).toHaveBeenCalledWith(to);
});

test('a tap on "Period closed" keeps the period in its link', async () => {
  await render(<NotificationTaps />);
  mockTap({ route: '/money/changed?period=2026-07-24', alertId: 5 });
  expect(mockPush).toHaveBeenCalledWith('/money/changed?period=2026-07-24');
});

test('a tap without a route pushes nothing', async () => {
  await render(<NotificationTaps />);
  mockTap({ route: null });
  expect(mockPush).not.toHaveBeenCalled();
  expect(mockAck).not.toHaveBeenCalled();
});
