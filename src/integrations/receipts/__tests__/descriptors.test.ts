import { allDescriptors, descriptorOf, descriptors, isSourceId } from '../descriptors';

const withConfig = (sources: unknown[], f: (m: typeof import('../descriptors')) => void) =>
  jest.isolateModules(() => {
    jest.doMock('../../../../config/receipts.json', () => ({ sources }));
    f(require('../descriptors'));
  });

test('descriptors() is the enabled list in config order; allDescriptors() and descriptorOf() know every adapter', () => {
  expect(descriptors().map((d) => d.id)).toEqual(['photo', 'lidl', 'ah', 'jumbo', 'mail']);
  expect(allDescriptors().map((d) => d.id).sort()).toEqual(['ah', 'jumbo', 'lidl', 'mail', 'photo']);
  withConfig([{ id: 'photo' }, { id: 'lidl', enabled: false }, { id: 'ah' }], (m) => {
    expect(m.descriptors().map((d) => d.id)).toEqual(['photo', 'ah']);
    expect(m.descriptorOf('lidl')!.name).toBe('Lidl Plus'); // still known
    expect(m.isSourceId('lidl')).toBe(false); // but not an enabled source
    expect(m.isSourceId('ah')).toBe(true);
  });
  expect(isSourceId('plus')).toBe(false);
  expect(descriptorOf('nope')).toBeUndefined();
});

test('a duplicate id in config/receipts.json throws at load with a clear message', () => {
  expect(() => withConfig([{ id: 'photo' }, { id: 'lidl' }, { id: 'lidl' }], () => undefined)).toThrow('config/receipts.json: duplicate source "lidl"');
});

test('an id no adapter knows throws at load with a clear message', () => {
  expect(() => withConfig([{ id: 'photo' }, { id: 'plus' }], () => undefined)).toThrow('config/receipts.json: no adapter for "plus"');
});

// The Jumbo chain pattern is word-bounded: the chain, not any word that happens to contain it.
test('the Jumbo chain matches "JUMBO AMSTERDAM" but not "Jumbolino"', () => {
  const { pattern } = descriptorOf('jumbo')!.chain!;
  expect(pattern.test('JUMBO AMSTERDAM')).toBe(true);
  expect(pattern.test('Jumbolino')).toBe(false);
});

test('descriptors.ts imports no adapter, host or storage (pure data, safe for the data layer)', () => {
  const src = require('node:fs').readFileSync(require('node:path').join(__dirname, '..', 'descriptors.ts'), 'utf8') as string;
  const imports = [...src.matchAll(/from\s+'([^']+)'/g)].map((m) => m[1]);
  expect(imports.filter((i) => !/^\.\/(source|providers\/\w+\/descriptor)$|config\/receipts\.json$/.test(i))).toEqual([]);
});
