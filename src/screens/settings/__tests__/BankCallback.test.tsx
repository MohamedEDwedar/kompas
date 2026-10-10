import { render, fireEvent } from '@testing-library/react-native';
import { BankCallback } from '../BankCallback';
import { useSession } from '@/state/session';
import { useOverlay } from '@/state/overlay';
import { withQueryClient } from '@/test-utils/query';

const mockReplace = jest.fn();
jest.mock('expo-router', () => ({ useRouter: () => ({ replace: mockReplace }) }));
const mockComplete = jest.fn();
jest.mock('@/hooks/useBankConnect', () => ({ useBankActions: () => ({ complete: (u: string) => mockComplete(u) }) }));

beforeEach(() => { useSession.setState({ lang: 'en', demo: false }); useOverlay.setState({ toast: null }); mockReplace.mockClear(); });

test('the bank sends the owner back: the connection is completed and the bank list shows', async () => {
  mockComplete.mockResolvedValueOnce({ connectionId: 1, accounts: 2, aspspName: 'ABN AMRO' });
  await render(withQueryClient(<BankCallback code="c1" state="s1" />));
  await new Promise((r) => setImmediate(r));
  expect(mockComplete).toHaveBeenCalledWith('kompas://bank/callback?code=c1&state=s1');
  expect(mockReplace).toHaveBeenCalledWith('/settings/sources/banks');
  expect(useOverlay.getState().toast?.text).toBe('ABN AMRO connected, 2 accounts');
});

test('a refused or broken consent says so and returns to the bank list', async () => {
  mockComplete.mockRejectedValueOnce(new Error('consent refused: access_denied'));
  await render(withQueryClient(<BankCallback state="s1" error="access_denied" />));
  await new Promise((r) => setImmediate(r));
  expect(mockComplete).toHaveBeenCalledWith('kompas://bank/callback?state=s1&error=access_denied');
  expect(mockReplace).toHaveBeenCalledWith('/settings/sources/banks');
  expect(useOverlay.getState().toast?.text).toBe('Connecting failed. Try again.');
});

// U14: not a blank screen while the connection is finished.
test('shows the title and a progress line while the connection is finished, with a way back', async () => {
  mockComplete.mockReturnValueOnce(new Promise(() => {})); // still working
  const { getByText } = await render(withQueryClient(<BankCallback code="c1" state="s1" />));
  expect(getByText('Connecting your bank')).toBeTruthy();
  expect(getByText('Finishing the connection…')).toBeTruthy();
  await fireEvent.press(getByText('Banks'));
  expect(mockReplace).toHaveBeenCalledWith('/settings/sources/banks');
});

test('the demo shows the frame and finishes nothing', async () => {
  useSession.setState({ demo: true });
  mockComplete.mockClear();
  const { getByText } = await render(withQueryClient(<BankCallback />));
  expect(getByText('Finishing the connection…')).toBeTruthy();
  expect(mockComplete).not.toHaveBeenCalled();
  useSession.setState({ demo: false });
});
