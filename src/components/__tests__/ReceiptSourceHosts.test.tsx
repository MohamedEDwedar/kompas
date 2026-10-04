import { Text } from 'react-native';
import { render } from '@testing-library/react-native';
import { ReceiptSourceHosts } from '../ReceiptSourceHosts';

const mockDescriptors = jest.fn();
jest.mock('@/integrations/receipts/registry', () => ({ descriptors: () => mockDescriptors() }));

const Host = () => <Text testID="host">hosted</Text>;

test('a descriptor with a host renders it, one without renders nothing', async () => {
  mockDescriptors.mockReturnValue([{ id: 'a', host: Host }, { id: 'b' }]);
  const r = await render(<ReceiptSourceHosts />);
  expect(r.getAllByTestId('host')).toHaveLength(1);
});

test('a disabled source (not in descriptors()) has no host mounted', async () => {
  mockDescriptors.mockReturnValue([{ id: 'b' }]);
  const r = await render(<ReceiptSourceHosts />);
  expect(r.queryByTestId('host')).toBeNull();
});
