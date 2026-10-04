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
let backAt = 0;
const entry = new Map<string, { path: string; origin: string}>();
const areaOf = (pathname: string) => '/' + (pathname.split('/')[1] ?? '');

// A back that the navigators will perform (the system back, the browser back, a header back): the next change of area is a
// return, not an entry. ponytail: a 1.5 s window instead of reading the navigation action; a forward tap that quick after
// a back with no area change is the ceiling.
export function markBack() { backAt = Date.now(); }

export function noteLocation(pathname: string): void {
  const prev = last;
  last = pathname;
  if (prev == null || prev === pathname) return;
  const [from, to] = [areaOf(prev), areaOf(pathname)];
  if (from !== to) {
    if (Date.now() - backAt < 1500) entry.delete(from); // a return: the area we left forgets how it was entered
    else entry.set(to, { path: pathname, origin: prev });
  }
  backAt = 0;
}

// Where back from the current screen returns to when it is the first screen of an area opened from another one.
export function currentOrigin(): string | null {
  const e = last ? entry.get(areaOf(last)) : undefined;
  return e && e.path === last ? e.origin : null;
}

export function goBack(router: BackRouter, fallback: Href): void {
  const origin = currentOrigin();
  if (origin) { markBack(); router.navigate(origin as Href); }
  else if (router.canGoBack()) { markBack(); router.back(); }
  else router.replace(fallback);
}

// Test seam: forget every location.
export function resetBackTrail(): void { last = null; backAt = 0; entry.clear(); }

// The logical parent of a route, for the system back button when there is no history (a cold deep link, a notification
// tap): without it the app would close from a screen that has an obvious parent. null at the top (Today, a tab root).
const ROOTS = new Set(['/', '/transactions', '/plan', '/insights', '/scan', '/settings', '/inbox', '/chat', '/todo', '/stores', '/lists']);
const ELSEWHERE: [RegExp, Href][] = [[/^\/(receipts|purchases)\/[^/]+$/, '/transactions'], [/^\/scan\/.+/, '/scan']];
export function logicalParent(pathname: string): Href | null {
  if (pathname === '/' || pathname === '') return null;
  const hit = ELSEWHERE.find(([re]) => re.test(pathname));
  if (hit) return hit[1];
  if (ROOTS.has(pathname)) return '/';
  return pathname.replace(/\/[^/]+$/, '') as Href;
}
