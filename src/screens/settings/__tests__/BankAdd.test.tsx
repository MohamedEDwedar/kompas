import { render, fireEvent } from '@testing-library/react-native';
import { BankAdd } from '../BankAdd';
import { useSession } from '@/state/session';
import { useOverlay } from '@/state/overlay';
import { withQueryClient } from '@/test-utils/query';

jest.mock('expo-router', () => ({ useRouter: () => ({ push: jest.fn(), replace: jest.fn(), back: jest.fn(), canGoBack: () => true }) }));
// Phase 5: outside demo the screen sets up the owner's Enable Banking application and connects through it.
const mockActions = { save: jest.fn(async () => {}), connect: jest.fn(async () => {}) };
const mockApp = jest.fn((): { data: { configured: boolean; appId: string; appIdShort: string } } => ({ data: { configured: true, appId: '3f9a1c2e-7b4d', appIdShort: '3f9a1c2e' } }));
const NOT = { data: { configured: false, appId: '', appIdShort: '' } };
const SET = { data: { configured: true, appId: '3f9a1c2e-7b4d', appIdShort: '3f9a1c2e' } };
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
    mockApp.mockReturnValue(NOT);
    const { getByText, getByLabelText } = await render(withQueryClient(<BankAdd />));
    expect(getByText('Set up Enable Banking')).toBeTruthy();
    expect(getByText('Create an application at Enable Banking with this redirect URL and paste its ID and key here.')).toBeTruthy();
    expect(getByText('https://mohamedrdwedar.github.io/kompas-bank/callback/').props.selectable).toBe(true);
    await fireEvent.changeText(getByLabelText('Application ID'), 'app-1');
    await fireEvent.changeText(getByLabelText('Private key (PEM)'), '-----BEGIN PRIVATE KEY-----');
    await fireEvent.press(getByText('Save'));
    expect(mockActions.save).toHaveBeenCalledWith({ applicationId: 'app-1', privateKeyPem: '-----BEGIN PRIVATE KEY-----' });
    expect(useOverlay.getState().toast?.text).toBe('Saved');
  });

  test('the key field takes a pasted multi-line PEM as is; a pasted id loses its spaces', async () => {
    mockApp.mockReturnValue(NOT);
    const { getByText, getByLabelText } = await render(withQueryClient(<BankAdd />));
    const pemField = getByLabelText('Private key (PEM)');
    expect([pemField.props.multiline, pemField.props.autoCorrect, pemField.props.autoCapitalize]).toEqual([true, false, 'none']);
    const pem = '-----BEGIN PRIVATE KEY-----\nMIIE\nAAAA\n-----END PRIVATE KEY-----\n';
    await fireEvent.changeText(getByLabelText('Application ID'), ' app-1 \n');
    await fireEvent.changeText(pemField, pem);
    await fireEvent.press(getByText('Save'));
    expect(mockActions.save).toHaveBeenCalledWith({ applicationId: 'app-1', privateKeyPem: pem });
  });

  test('a refused key says so', async () => {
    mockApp.mockReturnValue(NOT);
    mockActions.save.mockRejectedValueOnce(new Error('bad-key'));
    const { getByText, getByLabelText, findByText } = await render(withQueryClient(<BankAdd />));
    await fireEvent.changeText(getByLabelText('Application ID'), 'app-1');
    await fireEvent.press(getByText('Save'));
    expect(await findByText('Key not accepted.')).toBeTruthy();
  });

  test('with an application, going on from the consent dialog opens the bank', async () => {
    mockApp.mockReturnValue(SET);
    const { getByText, queryByText } = await render(withQueryClient(<BankAdd />));
    expect(queryByText('Set up Enable Banking')).toBeNull();
    await fireEvent.press(getByText('ING'));
    const props = useOverlay.getState().dialog?.props as { actions: { onPress: () => void }[] };
    await props.actions[1].onPress();
    expect(mockActions.connect).toHaveBeenCalledWith({ name: 'ING', country: 'NL' });
    expect(useOverlay.getState().toast?.text).toBe('Opens ING in the browser');
  });

  describe('configured: the setup stays visible as a card', () => {
    beforeEach(() => { mockApp.mockReturnValue(SET); });

    test('shows the card with the short id and Edit, and no form', async () => {
      const { getByText, queryByLabelText, queryByText } = await render(withQueryClient(<BankAdd />));
      expect(getByText('Enable Banking')).toBeTruthy();
      expect(getByText('Application 3f9a1c2e… · key saved')).toBeTruthy();
      expect(getByText('Edit')).toBeTruthy();
      expect(queryByLabelText('Application ID')).toBeNull();
      expect(queryByText('Set up Enable Banking')).toBeNull();
    });

    test('Edit shows the form prefilled with the id and an empty key; Cancel collapses', async () => {
      const { getByText, getByLabelText, getByPlaceholderText, queryByLabelText } = await render(withQueryClient(<BankAdd />));
      await fireEvent.press(getByText('Edit'));
      expect(getByLabelText('Application ID').props.value).toBe('3f9a1c2e-7b4d');
      expect(getByLabelText('Private key (PEM)').props.value).toBe('');
      expect(getByPlaceholderText('Paste the new key, or leave empty to keep the saved one')).toBeTruthy();
      await fireEvent.press(getByText('Cancel'));
      expect(queryByLabelText('Application ID')).toBeNull();
      expect(getByText('Edit')).toBeTruthy();
    });

    test('Save with an empty key sends the new id and an empty key, then collapses', async () => {
      const { getByText, getByLabelText, queryByLabelText } = await render(withQueryClient(<BankAdd />));
      await fireEvent.press(getByText('Edit'));
      await fireEvent.changeText(getByLabelText('Application ID'), 'new-app');
      await fireEvent.press(getByText('Save'));
      expect(mockActions.save).toHaveBeenCalledWith({ applicationId: 'new-app', privateKeyPem: '' });
      expect(useOverlay.getState().toast?.text).toBe('Saved');
      expect(queryByLabelText('Application ID')).toBeNull();
    });

    test('Save with a new key sends it', async () => {
      const { getByText, getByLabelText } = await render(withQueryClient(<BankAdd />));
      await fireEvent.press(getByText('Edit'));
      await fireEvent.changeText(getByLabelText('Private key (PEM)'), '-----BEGIN PRIVATE KEY-----');
      await fireEvent.press(getByText('Save'));
      expect(mockActions.save).toHaveBeenCalledWith({ applicationId: '3f9a1c2e-7b4d', privateKeyPem: '-----BEGIN PRIVATE KEY-----' });
    });

    test.each([['nl', 'Applicatie .*3f9a1c2e.*sleutel opgeslagen', 'Bewerken'], ['ar', 'التطبيق', 'تعديل']] as const)('%s', async (lang, sub, edit) => {
      useSession.setState({ lang });
      const { getByText, getAllByText } = await render(withQueryClient(<BankAdd />));
      expect(getAllByText(new RegExp(sub)).length).toBeGreaterThan(0);
      expect(getByText(edit)).toBeTruthy();
    });
  });
});
