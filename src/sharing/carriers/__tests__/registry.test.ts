import { carrierInfo, registry } from '../registry';

jest.mock('@/integrations/secrets/registry', () => ({ secretStore: () => ({ get: async () => null, set: async () => undefined, delete: async () => undefined }) }));

test('one lookup for a carrier row: label, icon, hue and sub come from config', () => {
  expect(carrierInfo('file')).toMatchObject({ label: 'Share file', icon: 'file', chip: 'first' });
  expect(carrierInfo('drive')).toMatchObject({ label: 'Google Drive', hue: 'koffie', rowHue: 'bezorgd' });
  expect(carrierInfo('onedrive')?.label).toBe('OneDrive');
  expect(carrierInfo('wifi')?.label).toBe('Same Wi-Fi'); // the demo's design preview
  expect(carrierInfo('nope')).toBeUndefined();
});

test('the default carrier is the first enabled one and a disabled carrier mounts no host', () => {
  expect(registry.defaultCarrier()?.id).toBe('file');
  expect(registry.carrierById('drive')).toBeUndefined();
  expect(registry.hosts()).toEqual([]);
});

test('Same Wi-Fi is never a storage carrier, and its nearby action is off until the two-phone check', () => {
  expect(registry.carriers().map((c) => c.id)).not.toContain('wifi');
  expect(registry.carrierById('wifi')).toBeUndefined();
  expect(registry.nearby()).toBeNull();
});
