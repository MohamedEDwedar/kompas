import type { Href } from 'expo-router';

// "Back" is the screen you came from. React Navigation alone gets two cases wrong here: back from a screen that opened an
// area from another area (Inbox > an alert > Fixed costs) pops that area's own stack to its overview instead of returning
// to the Inbox, and a hard-wired `router.push('/settings')` as a header's back stacks a new screen instead of returning.
// So the root layout reports every location (noteLocation); the first screen of an area remembers where it was opened from
// (its origin), and back from exactly that screen returns there. Anywhere else back is the navigators' own. Only with no
// history (a cold deep link, a notification tap) does it go to the area's logical parent: `replace`, so the parent does not
// sit on top of a history entry that was never there.
type BackRouter = { canGoBack: () => boolean; back: () => void; navigate: (href: Href) => void; replace: (href: Href) => void };

let last: string | null = null;
let pendingBack = false;
let cold = false; // true from the first reported location until a move that is not to a logical parent (replaceWithParent)
let toParent = false;
const entry = new Map<string, { path: string; origin: string}>();
const areaOf = (pathname: string) => '/' + (pathname.split('/')[1] ?? '');

// A back is on its way (header back, Android hardware back, web popstate): the next location change is a return, not an
// entry. A flag, not a clock: the location report may arrive seconds later when the JS thread is busy (a sync).
export function markBack() { pendingBack = true; }

export function noteLocation(pathname: string): void {
  const prev = last;
  last = pathname;
  if (prev == null) { cold = true; return; }
  if (prev === pathname) return;
  cold = toParent;
  toParent = false;
  const [from, to] = [areaOf(prev), areaOf(pathname)];
  if (pendingBack) entry.delete(from); // a return: the area we left forgets how it was entered
  else if (from !== to) entry.set(to, { path: pathname, origin: prev });
  pendingBack = false;
}

// Where back from the current screen returns to when it is the first screen of an area opened from another one.
export function currentOrigin(): string | null {
  const e = last ? entry.get(areaOf(last)) : undefined;
  return e && e.path === last ? e.origin : null;
}

// No history behind this screen: the app opened on it (a cold deep link, a notification tap), or back reached it as the
// logical parent of one. canGoBack() cannot tell: replacing with a parent in another tab is a tab jump, so the tabs' history
// holds the tab it came from.
export function isColdEntry(): boolean { return cold; }

export function goBack(router: BackRouter, fallback: Href): void {
  if (cold && last && logicalParent(last)) { replaceWithParent(router, fallback); return; }
  const origin = currentOrigin();
  if (origin) { markBack(); router.navigate(origin as Href); }
  else if (router.canGoBack()) { markBack(); router.back(); }
  else replaceWithParent(router, fallback);
}

// Back with no history: the logical parent replaces this screen. A return, so the parent does not remember this screen as
// its origin; and the parent has no history either, so it stays a cold entry (back from Today then leaves the app, even
// when the tabs' history holds the tab this came from).
export function replaceWithParent(router: Pick<BackRouter, 'replace'>, parent: Href): void {
  markBack();
  toParent = true;
  router.replace(parent);
}

// Test seam: forget every location.
export function resetBackTrail(): void { last = null; pendingBack = false; cold = false; toParent = false; entry.clear(); }

// The logical parent of a route, for the system back button when there is no history (a cold deep link, a notification
// tap): without it the app would close from a screen that has an obvious parent. null at the top (Today, a tab root).
const ROOTS = new Set(['/', '/money', '/plan', '/agenda', '/shopping', '/scan', '/settings', '/inbox', '/assistant']);
const ELSEWHERE: [RegExp, Href][] = [
  [/^\/money\/receipts\/[^/]+$/, '/money'],
  [/^\/money\/category\/[^/]+$/, '/money'],
  // A product name may hold a slash; a location is reported encoded (pathParam.ts), another caller may have it decoded.
  [/^\/money\/product\/.+$/, '/money'],
  [/^\/shopping\/lists\/[^/]+$/, '/shopping'],
  [/^\/settings\/sources\/shops\/login\/[^/]+$/, '/settings/sources/shops'],
];
export function logicalParent(pathname: string): Href | null {
  if (pathname === '/' || pathname === '') return null;
  const hit = ELSEWHERE.find(([re]) => re.test(pathname));
  if (hit) return hit[1];
  if (ROOTS.has(pathname)) return '/';
  return pathname.replace(/\/[^/]+$/, '') as Href;
}
