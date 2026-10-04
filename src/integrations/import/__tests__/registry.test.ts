import { importerFor, importerOf, importers } from '../registry';

test('importers in config order; sniff picks by content; forced id wins', () => {
  expect(importers().map((i) => i.id)).toEqual(['camt053', 'mt940', 'csv']);
  expect(importerFor('<Document xmlns="urn:iso:std:iso:20022:tech:xsd:camt.053.001.02"><BkToCstmrStmt/></Document>')!.id).toBe('camt053');
  expect(importerFor(':20:STARTUMS\n:25:NL00ABNA0000001234')!.id).toBe('mt940');
  expect(importerFor('nothing a bank would write')).toBeNull();
  expect(importerFor('anything', 'csv')!.id).toBe('csv');
  expect(importerOf('mt940')!.descriptor.extensions).toContain('sta');
});
test('a fourth format is one adapter plus config', () => {
  jest.isolateModules(() => {
    jest.doMock('../providers/mt940', () => ({ importer: { id: 'fake', descriptor: { id: 'fake', name: 'Fake', extensions: ['fk'], priority: 0 }, sniff: (h: string) => h.startsWith('FAKE'), parse: () => [] } }));
    jest.doMock('../../../../config/import.json', () => ({ importers: [{ id: 'fake' }, { id: 'camt053' }, { id: 'csv' }] }));
    expect(require('../registry').importerFor('FAKE...')!.id).toBe('fake');
  });
});
