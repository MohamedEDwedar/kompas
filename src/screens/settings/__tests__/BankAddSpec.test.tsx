import { render, fireEvent } from '@testing-library/react-native';
import { BankAdd } from '../BankAdd';
import { useSession } from '@/state/session';
import { withQueryClient } from '@/test-utils/query';

// The setup form is drawn from the aggregator's credentialSpec: another aggregator's fields appear, Enable Banking's do not.
jest.mock('expo-router', () => ({ useRouter: () => ({ push: jest.fn(), replace: jest.fn(), back: jest.fn(), canGoBack: () => true }) }));
const mockActions = { save: jest.fn(async () => {}), connect: jest.fn(async () => {}) };
jest.mock('@/hooks/useBankConnect', () => ({ useBankActions: () => mockActions, useBankApp: () => ({ data: { configured: false, appId: '', appIdShort: '' } }) }));
jest.mock('@/integrations/bank/registry', () => ({
  bankConfig: { redirectUrl: 'https://example.invalid/cb' },
  defaultAggregator: () => ({ credentialSpec: { copy: { title: 'application-id', cardTitle: 'banks', help: 'private-key-pem' }, fields: [
    { id: 'clientId', key: 'clientId', label: 'application-id', secret: false },
    { id: 'clientSecret', key: 'clientSecret', label: 'private-key-pem', secret: true, testID: 'bank-secret' },
  ] } }),
}));

test('the form has the spec fields and saves their values by id', async () => {
  useSession.setState({ lang: 'en', theme: 'light', demo: false, state: null });
  const { getByText, getAllByText, queryByText, getByLabelText, getByTestId } = await render(withQueryClient(<BankAdd />));
  await fireEvent.changeText(getByLabelText('Application ID'), ' c1 ');
  await fireEvent.changeText(getByTestId('bank-secret'), 's1');
  await fireEvent.press(getByText('Save'));
  // The section title and help text come from the spec's copy ids, not from Enable Banking strings.
  expect(queryByText('Set up Enable Banking')).toBeNull();
  expect(getAllByText('Application ID').length).toBeGreaterThan(1);
  expect(mockActions.save).toHaveBeenCalledWith({ clientId: 'c1', clientSecret: 's1' });
});
