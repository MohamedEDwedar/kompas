import { currentOrigin, goBack, logicalParent, markBack, noteLocation, resetBackTrail } from '../goBack';

const mk = (canGoBack: boolean) => ({ canGoBack: jest.fn(() => canGoBack), back: jest.fn(), navigate: jest.fn(), replace: jest.fn() });
let clock = 0;
beforeEach(() => { resetBackTrail(); clock = 10_000; jest.spyOn(Date, 'now').mockImplementation(() => clock); });
afterEach(() => jest.restoreAllMocks());
// Locations a person reached one tap apart (a second), unless a step is given.
const visit = (paths: string[], stepMs = 1000) => paths.forEach((p) => { clock += stepMs; noteLocation(p); });

test('with history it goes back and never navigates forward to the fallback', () => {
  const r = mk(true);
  goBack(r, '/settings');
  expect(r.back).toHaveBeenCalledTimes(1);
  expect(r.replace).not.toHaveBeenCalled();
});

test('with no history it replaces with the logical parent', () => {
  const r = mk(false);
  goBack(r, '/settings');
  expect(r.replace).toHaveBeenCalledWith('/settings');
  expect(r.back).not.toHaveBeenCalled();
});

test('the logical parent of a route', () => {
  expect(logicalParent('/')).toBeNull();
  expect(logicalParent('/settings')).toBe('/');
  expect(logicalParent('/settings/banks')).toBe('/settings');
  expect(logicalParent('/settings/banks/demo-abnamro')).toBe('/settings/banks');
  expect(logicalParent('/plan/fixed/demo-huur')).toBe('/plan/fixed');
  expect(logicalParent('/receipts/2')).toBe('/transactions');
  expect(logicalParent('/transactions/102')).toBe('/transactions');
  expect(logicalParent('/stores/albert%20heijn')).toBe('/stores');
  expect(logicalParent('/scan/review/1')).toBe('/scan');
});

test('the first screen of an area opened from another area goes back to where it was opened from', () => {
  visit(['/plan', '/inbox', '/plan/fixed']); // Plan, then the Inbox, then an alert opens Fixed costs
  expect(currentOrigin()).toBe('/inbox');
  const r = mk(true);
  goBack(r, '/plan');
  expect(r.navigate).toHaveBeenCalledWith('/inbox');
  expect(r.back).not.toHaveBeenCalled();
});

test('deeper in the area, or after a plain in-area push, back is the the navigators own', () => {
  visit(['/', '/plan', '/plan/fixed', '/plan/fixed/huur']);
  expect(currentOrigin()).toBeNull();
  const r = mk(true);
  goBack(r, '/plan/fixed');
  expect(r.back).toHaveBeenCalled();
  expect(r.navigate).not.toHaveBeenCalled();
});

test('a return is not an entry: after going back to the origin, going on does not bounce back', () => {
  visit(['/plan', '/inbox', '/plan/fixed']);
  goBack(mk(true), '/plan'); // marks the back
  visit(['/inbox']);
  expect(currentOrigin()).toBe('/plan'); // the Inbox's own entry, from Plan
  markBack();
  visit(['/plan']);
  expect(currentOrigin()).toBeNull();
  visit(['/plan/fixed']); // an ordinary push inside Plan: no stale entry sends back to the Inbox
  expect(currentOrigin()).toBeNull();
});

test('the browser or system back between areas is a return, not an entry', () => {
  visit(['/', '/settings', '/settings/banks']);
  markBack();
  visit(['/']); // popped all the way (area change)
  expect(currentOrigin()).toBeNull(); // Today is not "entered from Settings"
});
