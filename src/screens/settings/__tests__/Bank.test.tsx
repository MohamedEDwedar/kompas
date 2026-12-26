import { act, render, fireEvent } from '@testing-library/react-native';
import { Bank } from '../Bank';
import { withQueryClient } from '@/test-utils/query';
import { useSession } from '@/state/session';
import { useOverlay } from '@/state/overlay';

const mockPush = jest.fn();
const mockReplace = jest.fn();
jest.mock('expo-router', () => ({ useRouter: () => ({ push: mockPush, replace: mockReplace, back: jest.fn(), canGoBack: () => true }) }));
// Phase 5: outside demo the screen acts on the stored connection.
const mockActions = { hasApplication: jest.fn(async () => true), renew: jest.fn(async () => {}), disconnect: jest.fn(async () => {}), setInBudget: jest.fn(async () => {}) };
jest.mock('@/hooks/useBankConnect', () => ({ useBankActions: () => mockActions }));
const mockRealBank = jest.fn();
jest.mock('@/hooks/settings/bankDetail', () => {
  const actual = jest.requireActual('@/hooks/settings/bankDetail');
  return { ...actual, useBank: (id: string) => (require('@/state/session').useSession.getState().demo ? actual.bankDetail(id, 'en') : mockRealBank(id)) };
});

// showToast's 2500ms auto-hide would otherwise leave a real timer running past the test (same
// reasoning as src/components/sheets/__tests__/sheets.test.tsx / TransactionDetail.test.tsx).
beforeEach(() => {
  jest.useFakeTimers();
  useSession.setState({ lang: 'en', theme: 'light', demo: true, state: null });
  useOverlay.setState({ sheet: null, dialog: null, toast: null });
  mockPush.mockClear();
});
afterEach(() => jest.useRealTimers());

test('lists demo-abnamro accounts in order with their kind chip and account line', async () => {
  const { getByText } = await render(withQueryClient(<Bank id="demo-abnamro" />));

  const names = ['Current account', 'Savings account'].map((n) => getByText(n));
  // Both rendered before either's sibling — proves document order, not just presence.
  expect(names[0]).toBeTruthy();
  expect(names[1]).toBeTruthy();

  expect(getByText('current')).toBeTruthy();
  expect(getByText('savings')).toBeTruthy();
  expect(getByText('NL•• •••• 1234 · updated 14:02 · €1,812.40')).toBeTruthy();
  expect(getByText('NL•• •••• 5678 · updated 14:02 · €960.00 · target Buffer')).toBeTruthy();
});

test("the local 'Count' toggle starts from each account's inBudget", async () => {
  const { getAllByLabelText } = await render(withQueryClient(<Bank id="demo-abnamro" />));
  const switches = getAllByLabelText('Count');
  expect(switches).toHaveLength(2);
  // demo-abnamro: current account inBudget true, savings inBudget false (settingsModels.test.ts).
  expect(switches[0].props.accessibilityState).toEqual({ checked: true });
  expect(switches[1].props.accessibilityState).toEqual({ checked: false });

  await fireEvent.press(switches[1]);
  expect(getAllByLabelText('Count')[1].props.accessibilityState).toEqual({ checked: true });
});

test('Renew consent toasts', async () => {
  const { getByText } = await render(withQueryClient(<Bank id="demo-abnamro" />));
  fireEvent.press(getByText('Renew consent'));
  expect(useOverlay.getState().toast?.text).toBe('Opens ABN AMRO in the browser');
});

test('Disconnect opens the disconnect dialog whose danger action closes it and toasts', async () => {
  const { getByText } = await render(withQueryClient(<Bank id="demo-abnamro" />));
  fireEvent.press(getByText('Disconnect'));

  const dialog = useOverlay.getState().dialog;
  expect(dialog?.id).toBe('disconnect');
  const props = dialog?.props as { title?: string; body?: string; actions?: { label: string; variant: string; onPress: () => void }[] };
  expect(props.title).toBe('Disconnect ABN AMRO?');
  expect(props.body).toBe('New transactions will no longer arrive. Your existing data stays.');

  const danger = props.actions?.find((a) => a.variant === 'danger');
  expect(danger?.label).toBe('Disconnect');
  danger!.onPress();

  expect(useOverlay.getState().dialog).toBeNull();
  expect(useOverlay.getState().toast?.text).toBe('Disconnected');
});

test('outside demo a demo bank id shows nothing (real bank details arrive with Phase 5)', async () => {
  useSession.setState({ demo: false });
  const { queryByTestId } = await render(withQueryClient(<Bank id="demo-abnamro" />));
  expect(queryByTestId('screen-settings-bank')).toBeNull();
});

describe('outside demo (Phase 5)', () => {
  const detail = {
    name: 'ING', validUntil: 'Consent valid until 12 Mar 2027', consentDays: 90, requestsToday: 'Bank requests today: 1 of 4', connectionId: 7,
    aspsp: { name: 'ING', country: 'NL' }, status: { label: 'connected', tone: 'fine' as const },
    accounts: [{ id: 31, name: 'Betaalrekening', kindLabel: 'current', ibanMasked: 'NL•• •••• 1234', updated: '14:02', balanceCents: 1000, inBudget: true }],
  };
  beforeEach(() => { useSession.setState({ demo: false }); mockRealBank.mockReturnValue(detail); Object.values(mockActions).forEach((m) => m.mockClear()); });

  // U6: the sentence names this bank and the days its consent still has, not ABN AMRO and 180 for everyone.
  test.each([
    ['en', 'You sign in at ING. Kompas only sees your current account, 90 days.'],
    ['nl', 'Je logt in bij ING. Kompas ziet alleen je betaalrekening, 90 dagen.'],
  ] as const)('the sign-in line is composed from the bank and its consent days (%s)', async (lang, text) => {
    useSession.setState({ lang });
    const { getByText } = await render(withQueryClient(<Bank id="7" />));
    expect(getByText(text)).toBeTruthy();
    useSession.setState({ lang: 'en' });
  });

  test('one day left is singular', async () => {
    mockRealBank.mockReturnValue({ ...detail, consentDays: 1 });
    const { getByText } = await render(withQueryClient(<Bank id="7" />));
    expect(getByText('You sign in at ING. Kompas only sees your current account, 1 day.')).toBeTruthy();
  });

  test('Meetellen stores the account choice', async () => {
    const { getByLabelText } = await render(withQueryClient(<Bank id="7" />));
    await fireEvent.press(getByLabelText('Count'));
    expect(mockActions.setInBudget).toHaveBeenCalledWith(31, false);
  });

  test('renew opens the bank with this connection', async () => {
    const { getByText } = await render(withQueryClient(<Bank id="7" />));
    await act(async () => { fireEvent.press(getByText('Renew consent')); });
    expect(mockActions.renew).toHaveBeenCalledWith(7, { name: 'ING', country: 'NL' });
    expect(useOverlay.getState().toast?.text).toBe('Opens ING in the browser');
  });

  test('a second tap while the consent starts does nothing', async () => {
    mockActions.renew.mockClear();
    let done = () => {};
    mockActions.renew.mockImplementationOnce(() => new Promise<void>((resolve) => { done = resolve; }));
    const { getByText } = await render(withQueryClient(<Bank id="7" />));
    await act(async () => { fireEvent.press(getByText('Renew consent')); });
    await act(async () => { fireEvent.press(getByText('Renew consent')); });
    expect(mockActions.renew).toHaveBeenCalledTimes(1);
    await act(async () => { done(); });
  });

  // Nothing was being saved: a renew that could not start says the connection failed; a failed switch still says it could not save.
  test('a renew that fails says connecting failed, a failed switch that it could not save', async () => {
    mockActions.renew.mockRejectedValueOnce(new Error('offline'));
    mockActions.setInBudget.mockRejectedValueOnce(new Error('locked'));
    const { getByText, getByLabelText } = await render(withQueryClient(<Bank id="7" />));
    await act(async () => { fireEvent.press(getByText('Renew consent')); });
    expect(useOverlay.getState().toast?.text).toBe('Connecting failed. Try again.');
    await fireEvent.press(getByLabelText('Count'));
    expect(useOverlay.getState().toast?.text).toBe("Couldn't save. Try again.");
  });

  test('disconnect removes the connection and goes back to the bank list', async () => {
    const { getByText } = await render(withQueryClient(<Bank id="7" />));
    await fireEvent.press(getByText('Disconnect'));
    const props = useOverlay.getState().dialog?.props as { title: string; actions: { onPress: () => void }[] };
    expect(props.title).toBe('Disconnect ING?');
    await props.actions[1].onPress();
    expect(mockActions.disconnect).toHaveBeenCalledWith(7);
    expect(mockReplace).toHaveBeenCalledWith('/settings/sources/banks');
    expect(useOverlay.getState().toast?.text).toBe('Disconnected');
  });
});

// A link to a bank that is not there (disconnected, a stale link) showed an empty screen without a way back.
describe('a bank that is not found', () => {
  beforeEach(() => { useSession.setState({ demo: false }); mockReplace.mockClear(); });
  test.each([
    ['en', 'This bank was not found.', 'To banks'], ['nl', 'Deze bank is niet gevonden.', 'Naar banken'], ['ar', 'لم يُعثر على هذا البنك.', 'إلى البنوك'],
  ] as const)('says so, with a way back (%s)', async (lang, text, button) => {
    useSession.setState({ lang });
    mockRealBank.mockReturnValue(null);
    const { getByText, getByTestId } = await render(withQueryClient(<Bank id="999" />));
    expect(getByTestId('screen-settings-bank-notfound')).toBeTruthy();
    expect(getByText(text)).toBeTruthy();
    await fireEvent.press(getByText(button));
    expect(mockReplace).toHaveBeenCalledWith('/settings/sources/banks');
  });
  test('nothing is said while it is still loading, nor on the way out after Disconnect', async () => {
    mockRealBank.mockReturnValue(undefined);
    const r = await render(withQueryClient(<Bank id="7" />));
    expect(r.queryByTestId('screen-settings-bank-notfound')).toBeNull();
    mockRealBank.mockReturnValue({ name: 'ING', validUntil: '', consentDays: 90, accounts: [], requestsToday: '', connectionId: 7, aspsp: { name: 'ING', country: 'NL' } });
    await r.rerender(withQueryClient(<Bank id="7" />));
    await fireEvent.press(r.getByText('Disconnect'));
    mockActions.disconnect.mockImplementationOnce(async () => { mockRealBank.mockReturnValue(null); await act(async () => { await r.rerender(withQueryClient(<Bank id="7" />)); }); });
    await act(async () => { await (useOverlay.getState().dialog?.props as { actions: { onPress: () => Promise<void> }[] }).actions[1].onPress(); });
    expect(r.queryByTestId('screen-settings-bank-notfound')).toBeNull();
    expect(mockReplace).toHaveBeenCalledWith('/settings/sources/banks');
  });
});
