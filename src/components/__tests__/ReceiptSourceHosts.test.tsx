import { View } from 'react-native';
import { render } from '@testing-library/react-native';

const Host = () => <View testID="host" />;
const load = (sources: { id: string; enabled?: boolean }[]) => {
  jest.resetModules();
  jest.doMock('../../../config/receipts.json', () => ({ sources }));
  jest.doMock('@/integrations/receipts/hosts', () => ({ HOSTS: { lidl: Host } }));
  return require('../ReceiptSourceHosts').ReceiptSourceHosts;
};

test('an enabled source with a host renders it, one without renders nothing', async () => {
  const ReceiptSourceHosts = load([{ id: 'lidl' }, { id: 'ah' }]);
  const r = await render(<ReceiptSourceHosts />);
  expect(r.getAllByTestId('host')).toHaveLength(1);
});

test('a disabled source has no host mounted', async () => {
  const ReceiptSourceHosts = load([{ id: 'lidl', enabled: false }, { id: 'ah' }]);
  const r = await render(<ReceiptSourceHosts />);
  expect(r.queryByTestId('host')).toBeNull();
});
