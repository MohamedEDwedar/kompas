import { redirectFor } from '../oauth';

jest.mock('expo-web-browser', () => ({ maybeCompleteAuthSession: () => {} }));

test('redirect URIs the Google and Microsoft clients are registered with', () => {
  expect(redirectFor('gmail_api')).toEqual({ native: 'nl.kompas.app:/auth/mail-callback', scheme: 'nl.kompas.app', path: 'auth/mail-callback' });
  expect(redirectFor('graph')).toEqual({ scheme: 'kompas', path: 'auth/mail-callback' });
});
