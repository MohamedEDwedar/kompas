import { sessionFromParams, useSession } from '../session';

test('parses lang, demo and state from URL params', () => {
  expect(sessionFromParams({ lang: 'ar', demo: '1', state: 'setup' })).toEqual({ lang: 'ar', demo: true, state: 'setup' });
});
test('state is per-route: a present-but-empty state= clears it, same as an absent one', () => {
  expect(sessionFromParams({ state: '' })).toEqual({ state: null });
  expect(sessionFromParams({ lang: 'nl' })).toEqual({ lang: 'nl', state: null });
});
test('ignores unknown lang and missing values, but state is still cleared (per-route)', () => {
  expect(sessionFromParams({ lang: 'xx' })).toEqual({ state: null });
});
test('store defaults to en, light, no demo', () => {
  const s = useSession.getState();
  expect([s.lang, s.theme, s.demo, s.state]).toEqual(['en', 'light', false, null]);
});
test('navigating from a state variant back to a route without ?state= clears it (root layout effect)', () => {
  const set = useSession.getState().set;
  set(sessionFromParams({ state: 'empty' }));
  expect(useSession.getState().state).toBe('empty');
  set(sessionFromParams({})); // back button pushes '/' — no ?state= param, unlike an in-app push
  expect(useSession.getState().state).toBeNull();
  useSession.setState({ state: null }); // leave the shared store clean for later tests/files
});
