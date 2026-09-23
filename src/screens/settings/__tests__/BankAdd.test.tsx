import { render, fireEvent } from '@testing-library/react-native';
import { BankAdd } from '../BankAdd';
import { useSession } from '@/state/session';
import { useOverlay } from '@/state/overlay';
import { withQueryClient } from '@/test-utils/query';

jest.mock('expo-router', () => ({ useRouter: () => ({ push: jest.fn(), replace: jest.fn(), back: jest.fn() }) }));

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
