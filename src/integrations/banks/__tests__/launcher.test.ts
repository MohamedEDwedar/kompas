import { openBankApp } from '../launcher';

test('opens the bank app, falls back to its Play Store page when nothing handles the scheme', async () => {
  const opened: string[] = [];
  await openBankApp('abnamro', { opener: { open: async (u) => { opened.push(u); if (u === 'abnamro://') throw new Error('no handler'); }, canOpen: async () => false } });
  expect(opened).toEqual(['abnamro://', 'https://play.google.com/store/apps/details?id=com.abnamro.nl.mobile.payments']);
});

test('without a bank id it opens the pinned bank', async () => {
  const opened: string[] = [];
  await openBankApp(undefined, { opener: { open: async (u) => { opened.push(u); }, canOpen: async () => true } });
  expect(opened).toEqual(['abnamro://']);
});

test('a bank without app data throws a typed error instead of guessing a scheme', async () => {
  await expect(openBankApp('ing', { opener: { open: async () => {}, canOpen: async () => true } })).rejects.toThrow(/no app/i);
});

test('a bank added in config appears in the IBAN map and the import steps with no code', () => {
  jest.isolateModules(() => {
    jest.doMock('../../../../config/banks.json', () => ({ banks: [{ id: 'testbank', name: 'Test Bank', ibanCode: 'TEST', importSteps: ['Do x.'], pinFirst: true }] }));
    const r = require('../registry');
    expect(r.bankOfIban('NL00TEST0000000001')).toBe('Test Bank');
    expect(r.primaryBankId()).toBe('testbank');
    const b = require('../../import/banks');
    expect(b.IMPORT_BANKS.testbank.steps).toEqual(['Do x.']);
  });
});
