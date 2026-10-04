import { render, fireEvent } from '@testing-library/react-native';
import { BankAdd } from '../BankAdd';
import { useSession } from '@/state/session';
import { withQueryClient } from '@/test-utils/query';

// The setup form is drawn from the aggregator's credentialSpec: another aggregator's fields appear, Enable Banking's do not.
jest.mock('expo-router', () => ({ useRouter: () => ({ push: jest.fn(), replace: jest.fn(), back: jest.fn() }) }));
const mockActions = { save: jest.fn(async () => {}), connect: jest.fn(async () => {}) };
jest.mock('@/hooks/useBankConnect', () => ({ useBankActions: () => mockActions, useBankApp: () => ({ data: { configured: false, appId: '', appIdShort: '' } }) }));
jest.mock('@/integrations/bank/registry', () => ({
  bankConfig: { redirectUrl: 'https://example.invalid/cb' },
  defaultAggregator: () => ({ credentialSpec: { fields: [
    { id: 'clientId', key: 'clientId', label: 'application-id', secret: false },
    { id: 'clientSecret', key: 'clientSecret', label: 'private-key-pem', secret: true, testID: 'bank-secret' },
  ] } }),
}));

test('the form has the spec fields and saves their values by id', async () => {
  useSession.setState({ lang: 'en', theme: 'light', demo: false, state: null });
  const { getByText, getByLabelText, getByTestId } = await render(withQueryClient(<BankAdd />));
  await fireEvent.changeText(getByLabelText('Application ID'), ' c1 ');
  await fireEvent.changeText(getByTestId('bank-secret'), 's1');
  await fireEvent.press(getByText('Save'));
  expect(mockActions.save).toHaveBeenCalledWith({ clientId: 'c1', clientSecret: 's1' });
});
