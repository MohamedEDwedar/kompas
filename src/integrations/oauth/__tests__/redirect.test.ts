import { buildAuthUrl, parseRedirect } from '../redirect';

test('parseRedirect reads code/state/error only from the redirect prefix', () => {
  expect(parseRedirect('appie://login-exit?code=abc&state=s%201', 'appie://login-exit')).toEqual({ code: 'abc', state: 's 1' });
  expect(parseRedirect('https://elsewhere/?code=x', 'appie://login-exit')).toBeNull();
  expect(buildAuthUrl('https://a/b', { x: '1 2' })).toBe('https://a/b?x=1%202');
});
