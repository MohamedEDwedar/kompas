import { isColdEntry, currentOrigin, goBack, logicalParent, markBack, noteLocation, resetBackTrail } from '../goBack';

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
  expect(logicalParent('/settings/sources/banks')).toBe('/settings/sources');
  expect(logicalParent('/settings/sources/banks/demo-abnamro')).toBe('/settings/sources/banks');
  expect(logicalParent('/plan/fixed/demo-huur')).toBe('/plan/fixed');
  expect(logicalParent('/money/receipts/2')).toBe('/money');
  expect(logicalParent('/money/transactions/102')).toBe('/money/transactions');
  expect(logicalParent('/shopping/shops/albert%20heijn')).toBe('/shopping/shops');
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
  visit(['/', '/settings', '/settings/sources/banks']);
  markBack();
  visit(['/']); // popped all the way (area change)
  expect(currentOrigin()).toBeNull(); // Today is not "entered from Settings"
});

test('a back reported after a long stall is still a return (no clock)', () => {
  jest.useFakeTimers();
  try {
    visit(['/plan', '/inbox', '/plan/fixed']);
    expect(currentOrigin()).toBe('/inbox');
    markBack();
    jest.advanceTimersByTime(5000);
    clock += 5000;
    noteLocation('/inbox');
    visit(['/plan']); // the origin entry for Plan is gone: Fixed costs no longer remembers the Inbox
    visit(['/plan/fixed']);
    expect(currentOrigin()).toBeNull();
  } finally { jest.useRealTimers(); }
});

test('ping-pong: Inbox > Fixed costs, back to the Inbox, back again does not return to Fixed costs', () => {
  visit(['/plan', '/inbox', '/plan/fixed']);
  const r = mk(true);
  goBack(r, '/plan');
  expect(r.navigate).toHaveBeenLastCalledWith('/inbox');
  clock += 5000;
  noteLocation('/inbox');
  const r2 = mk(true);
  goBack(r2, '/');
  expect(r2.navigate).toHaveBeenLastCalledWith('/plan');
  expect(r2.navigate).not.toHaveBeenCalledWith('/plan/fixed');
});

test('a pending back is consumed by the next location change, whatever the area', () => {
  visit(['/', '/settings']);
  markBack();
  visit(['/settings/sources/banks']); // same area: consumed, no entry change
  visit(['/plan']);           // a forward move now is an entry again
  expect(currentOrigin()).toBe('/settings/sources/banks');
});

test('a cold entry replaces with the screen fallback even when canGoBack is true (native tab history)', () => {
  noteLocation('/money/changed');
  expect(isColdEntry()).toBe(true);
  const r = mk(true);
  goBack(r, '/money');
  expect(r.replace).toHaveBeenCalledWith('/money');
  expect(r.back).not.toHaveBeenCalled();
});

test('after one move goBack uses back()', () => {
  noteLocation('/money/changed');
  noteLocation('/money');
  expect(isColdEntry()).toBe(false);
  const r = mk(true);
  goBack(r, '/money');
  expect(r.back).toHaveBeenCalled();
  expect(r.replace).not.toHaveBeenCalled();
});

test('a cold start on Today has no parent to replace to', () => {
  noteLocation('/');
  const r = mk(true);
  goBack(r, '/');
  expect(r.replace).not.toHaveBeenCalledWith(expect.anything());
});

test('the header back to the logical parent is a return: the parent does not remember the child as its origin', () => {
  visit(['/settings']); // a cold link to Settings
  goBack(mk(false), '/');
  visit(['/']);
  expect(currentOrigin()).toBeNull();
});

test('the logical parent reached with no history has no history either: it stays a cold entry', () => {
  visit(['/settings/sources/banks']); // a cold link
  goBack(mk(true), '/settings/sources');
  visit(['/settings/sources']);
  expect(isColdEntry()).toBe(true);
  visit(['/settings/sources/banks']); // a real move ends it
  expect(isColdEntry()).toBe(false);
});
