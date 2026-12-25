import { render, fireEvent, act } from '@testing-library/react-native';
import { withQueryClient } from '@/test-utils/query';
import { Today } from '../Today';
import { useToday, type TodayModel } from '@/hooks/useToday';
import { useSession } from '@/state/session';
import { useOverlay } from '@/state/overlay';

jest.mock('expo-router', () => ({ usePathname: () => '/', useRouter: () => ({ push: jest.fn() }) }));
jest.mock('@/hooks/useToday', () => ({ useToday: jest.fn() }));
jest.mock('@/hooks/useUnreadAlertCount', () => ({ useUnreadAlertCount: () => 0 }));
jest.mock('@/hooks/useAgenda', () => ({ useComingUp: () => [] }));
jest.mock('@/data/db', () => ({ getDb: () => ({}) }));
jest.mock('@/services/sync/appSync', () => {
  const { create } = require('zustand');
  return { runAppSync: jest.fn(), useSyncState: create(() => ({ running: false, last: null })) };
});
let mockDone: () => void = () => {};
const mockRenew = jest.fn((_id: number, _b: unknown) => new Promise<void>((resolve) => { mockDone = resolve; }));
jest.mock('@/hooks/useBankConnect', () => ({ useBankActions: () => ({ renew: mockRenew, hasApplication: async () => true }) }));

const model: TodayModel = {
  setup: false, payday: 24, cycle: null, hero: null, balance: null, fixed: { remainingCents: 0, foundCents: 0, next: null },
  liabilitiesCents: 0, liabilitiesUnknown: false, unknownLiability: null, rulers: [], daily: null, balanceSeries: [], liabilityParts: [], categories: [], explain: null, latest: [],
  sync: { state: 'ok', text: 'updated 14:02' }, showReview: false, setupChecklist: null, paydayBanner: false,
  banners: [{ tone: 'tight', title: 'ABN AMRO consent ends on 14 Oct (9 days)', action: 'Reconnect', renew: { connectionId: 3, name: 'ABN AMRO', country: 'NL' } }],
};
const show = async (demo: boolean) => {
  useSession.setState({ lang: 'en', state: null, demo });
  (useToday as unknown as jest.Mock).mockReturnValue({ data: model });
  return render(withQueryClient(<Today />));
};
beforeEach(() => { mockRenew.mockClear(); useOverlay.setState({ toast: null }); });
afterAll(() => useSession.setState({ demo: false }));

test('one tap on Reconnect renews that connection; a second tap while it runs does nothing', async () => {
  const r = await show(false);
  await act(async () => { fireEvent.press(r.getByText('Reconnect')); });
  await act(async () => { fireEvent.press(r.getByText('Reconnect')); });
  expect(mockRenew).toHaveBeenCalledTimes(1);
  expect(mockRenew).toHaveBeenCalledWith(3, { name: 'ABN AMRO', country: 'NL' });
  // Once the browser is open (or the consent could not start) the button works again.
  await act(async () => { mockDone(); });
  await act(async () => { fireEvent.press(r.getByText('Reconnect')); });
  expect(mockRenew).toHaveBeenCalledTimes(2);
  await act(async () => { mockDone(); });
});

test('demo: Reconnect only toasts, like the other demo banners', async () => {
  const r = await show(true);
  await act(async () => { fireEvent.press(r.getByText('Reconnect')); });
  expect(mockRenew).not.toHaveBeenCalled();
  expect(useOverlay.getState().toast).toBeTruthy();
});
