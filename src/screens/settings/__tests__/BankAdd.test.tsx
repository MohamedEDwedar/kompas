import { render, fireEvent } from '@testing-library/react-native';
import { BankAdd } from '../BankAdd';
import { useSession } from '@/state/session';
import { useOverlay } from '@/state/overlay';
import { withQueryClient } from '@/test-utils/query';

jest.mock('expo-router', () => ({ useRouter: () => ({ push: jest.fn(), replace: jest.fn(), back: jest.fn() }) }));
// Phase 5: outside demo the screen sets up the owner's Enable Banking application and connects through it.
const mockActions = { save: jest.fn(async () => {}), connect: jest.fn(async () => {}) };
const mockApp = jest.fn(() => ({ data: true }));
jest.mock('@/hooks/useBankConnect', () => ({ useBankActions: () => mockActions, useBankApp: () => mockApp() }));

beforeEach(() => {
  useSession.setState({ lang: 'en', theme: 'light', demo: true, state: null });
  useOverlay.setState({ sheet: null, dialog: null, toast: null });
});

// The pixel gate can't see a search filter's runtime behaviour (controller ruling 3) — this pins
// task-4-brief.md's "SearchField ... filtering the list by name" for the AspspPicker.
test('search field filters the bank list by name', async () => {
  const { getByPlaceholderText, getByText, queryByText } = await render(withQueryClient(<BankAdd />));
  expect(getByText('ABN AMRO')).toBeTruthy();
  expect(getByText('ING')).toBeTruthy();
  expect(getByText('Rabobank')).toBeTruthy();

  await fireEvent.changeText(getByPlaceholderText('Search a bank in the Netherlands'), 'ing');

  expect(getByText('ING')).toBeTruthy();
  expect(queryByText('ABN AMRO')).toBeNull();
  expect(queryByText('Rabobank')).toBeNull();
});

test('opens the consent dialog for the picked bank', async () => {
  const { getByText } = await render(withQueryClient(<BankAdd />));
  await fireEvent.press(getByText('Rabobank'));
  expect(useOverlay.getState().dialog?.id).toBe('consent');
  const props = useOverlay.getState().dialog?.props as { title?: string; body?: string };
  expect(props.title).toBe('To Rabobank');
});

describe('outside demo (Phase 5)', () => {
  beforeEach(() => { useSession.setState({ demo: false }); mockActions.save.mockClear(); mockActions.connect.mockClear(); });

  test('without an application the screen asks for its id and key and saves them', async () => {
    mockApp.mockReturnValue({ data: false });
    const { getByText, getByLabelText } = await render(withQueryClient(<BankAdd />));
    expect(getByText('Set up Enable Banking')).toBeTruthy();
    expect(getByText('Create an application at Enable Banking with this redirect URL and paste its ID and key here.')).toBeTruthy();
    expect(getByText('https://mohamedrdwedar.github.io/kompas-bank/callback/').props.selectable).toBe(true);
    await fireEvent.changeText(getByLabelText('Application ID'), 'app-1');
    await fireEvent.changeText(getByLabelText('Private key (PEM)'), '-----BEGIN PRIVATE KEY-----');
    await fireEvent.press(getByText('Save'));
    expect(mockActions.save).toHaveBeenCalledWith('app-1', '-----BEGIN PRIVATE KEY-----');
    expect(useOverlay.getState().toast?.text).toBe('Saved');
  });

  test('the key field takes a pasted multi-line PEM as is; a pasted id loses its spaces', async () => {
    mockApp.mockReturnValue({ data: false });
    const { getByText, getByLabelText } = await render(withQueryClient(<BankAdd />));
    const pemField = getByLabelText('Private key (PEM)');
    expect([pemField.props.multiline, pemField.props.autoCorrect, pemField.props.autoCapitalize]).toEqual([true, false, 'none']);
    const pem = '-----BEGIN PRIVATE KEY-----\nMIIE\nAAAA\n-----END PRIVATE KEY-----\n';
    await fireEvent.changeText(getByLabelText('Application ID'), ' app-1 \n');
    await fireEvent.changeText(pemField, pem);
    await fireEvent.press(getByText('Save'));
    expect(mockActions.save).toHaveBeenCalledWith('app-1', pem);
  });

  test('a refused key says so', async () => {
    mockApp.mockReturnValue({ data: false });
    mockActions.save.mockRejectedValueOnce(new Error('bad-key'));
    const { getByText, getByLabelText, findByText } = await render(withQueryClient(<BankAdd />));
    await fireEvent.changeText(getByLabelText('Application ID'), 'app-1');
    await fireEvent.press(getByText('Save'));
    expect(await findByText('Key not accepted.')).toBeTruthy();
  });

  test('with an application, going on from the consent dialog opens the bank', async () => {
    mockApp.mockReturnValue({ data: true });
    const { getByText, queryByText } = await render(withQueryClient(<BankAdd />));
    expect(queryByText('Set up Enable Banking')).toBeNull();
    await fireEvent.press(getByText('ING'));
    const props = useOverlay.getState().dialog?.props as { actions: { onPress: () => void }[] };
    await props.actions[1].onPress();
    expect(mockActions.connect).toHaveBeenCalledWith({ name: 'ING', country: 'NL' });
    expect(useOverlay.getState().toast?.text).toBe('Opens ING in the browser');
  });
});
