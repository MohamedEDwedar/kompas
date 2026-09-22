import { sessionFromParams, useSession } from '../session';

test('parses lang, demo and state from URL params', () => {
  expect(sessionFromParams({ lang: 'ar', demo: '1', state: 'setup' })).toEqual({ lang: 'ar', demo: true, state: 'setup' });
});
test('a present-but-empty state= clears the state; an absent one leaves it alone', () => {
  expect(sessionFromParams({ state: '' })).toEqual({ state: null });
  expect(sessionFromParams({ lang: 'nl' })).not.toHaveProperty('state');
});
test('ignores unknown lang and missing values', () => {
  expect(sessionFromParams({ lang: 'xx' })).toEqual({});
});
test('store defaults to en, light, no demo', () => {
  const s = useSession.getState();
  expect([s.lang, s.theme, s.demo, s.state]).toEqual(['en', 'light', false, null]);
});
