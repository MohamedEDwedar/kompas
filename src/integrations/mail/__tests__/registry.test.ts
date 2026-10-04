import { descriptors, isMailProviderId, mailProviderOf } from '../registry';

jest.mock('expo-web-browser', () => ({ maybeCompleteAuthSession: () => {} }));

afterEach(() => { jest.dontMock('../providers/graph'); jest.dontMock('../../../../config/mail.json'); }); // doMock outlives isolateModules

test('providers come in config order with names, oauth apps and URLs', () => {
  expect(descriptors().map((d) => [d.id, d.name])).toEqual([['gmail_api', 'Gmail'], ['graph', 'Outlook']]);
  expect(mailProviderOf('gmail_api')!.descriptor.oauth.redirect).toEqual({ scheme: 'nl.kompas.app', path: 'auth/mail-callback', native: 'nl.kompas.app:/auth/mail-callback' });
  expect(descriptors()[1].configured()).toBe(false); // no Entra client id yet (owner-blocked)
  expect(isMailProviderId('imap')).toBe(false);
  expect(isMailProviderId('graph')).toBe(true);
});

test('a mail provider added by config + one adapter shows up with no screen edit', () => {
  jest.isolateModules(() => {
    jest.doMock('../providers/graph', () => ({ provider: { id: 'fakemail', listHeaders: async () => [], getMessage: async () => { throw new Error('n/a'); }, profile: async () => ({ address: 'a@b.c' }) }, descriptor: { id: 'fakemail', name: 'FakeMail', oauth: {}, openMessageUrl: () => 'x://m', configured: () => true } }));
    jest.doMock('../../../../config/mail.json', () => ({ ...jest.requireActual('../../../../config/mail.json'), providers: [{ id: 'gmail_api' }, { id: 'fakemail' }] }));
    expect(require('../registry').descriptors().map((d: { id: string }) => d.id)).toEqual(['gmail_api', 'fakemail']);
  });
});

test('a disabled provider is hidden from the lists but still known; an unknown id in config throws', () => {
  jest.isolateModules(() => {
    jest.doMock('../../../../config/mail.json', () => ({ ...jest.requireActual('../../../../config/mail.json'), providers: [{ id: 'gmail_api' }, { id: 'graph', enabled: false }] }));
    const r = require('../registry');
    expect(r.descriptors().map((d: { id: string }) => d.id)).toEqual(['gmail_api']);
    expect(r.mailProviderOf('graph')).toBeDefined();
  });
  jest.isolateModules(() => {
    jest.doMock('../../../../config/mail.json', () => ({ ...jest.requireActual('../../../../config/mail.json'), providers: [{ id: 'imap' }] }));
    expect(() => require('../registry')).toThrow(/imap/);
  });
});
