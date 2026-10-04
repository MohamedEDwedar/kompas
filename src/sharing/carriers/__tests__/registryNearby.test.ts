import { registry } from '../registry';

jest.mock('@/integrations/secrets/registry', () => ({ secretStore: () => ({ get: async () => null, set: async () => undefined, delete: async () => undefined }) }));
jest.mock('../../../../config/sharing.json', () => ({ ...jest.requireActual('../../../../config/sharing.json'), carriers: [{ id: 'file' }, { id: 'wifi', enabled: true }] }));
const mockApplied: { fire?: (a: Set<string>) => void } = {};
jest.mock('../wifi', () => ({ createWifiCarrier: (d: { onApplied: (a: Set<string>) => void }) => { mockApplied.fire = d.onApplied; return { id: 'wifi' }; } }));
jest.mock('../wifi/native', () => ({ nativeNet: () => ({}) }));

test('F8: two mounted listeners both hear a nearby exchange, and one leaving does not silence the other', () => {
  registry.nearby();
  const one = jest.fn(), two = jest.fn();
  const offOne = registry.onNearbyApplied(one);
  registry.onNearbyApplied(two);
  mockApplied.fire!(new Set(['plan']));
  expect(one).toHaveBeenCalledTimes(1);
  expect(two).toHaveBeenCalledTimes(1);
  offOne();
  mockApplied.fire!(new Set(['plan']));
  expect(one).toHaveBeenCalledTimes(1);
  expect(two).toHaveBeenCalledTimes(2);
});
