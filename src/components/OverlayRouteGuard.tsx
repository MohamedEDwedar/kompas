import { useEffect, useRef } from 'react';
import { BackHandler } from 'react-native';
import { router, useGlobalSearchParams, usePathname, useSegments } from 'expo-router';
import { currentOrigin, isColdEntry, logicalParent, markBack, noteLocation, replaceWithParent } from '@/navigation/goBack';
import { encodedPath } from '@/navigation/pathParam';
import { useOverlay } from '@/state/overlay';

/**
 * A sheet or dialog belongs to the screen it was opened on (owner report, 27 Sep): leaving that screen — the
 * header back, the system back, the browser back — closes it. One opened together with the navigation (a flow
 * that moves on and then asks something) stays. On Android the back button first closes the dialog, then the
 * sheet (or goes back to the sheet it came from), and only then leaves the screen: back to the previous screen (the
 * navigators' own back), or, with no history (a cold deep link), to the screen's logical parent instead of closing the app.
 */
export function OverlayRouteGuard() {
  const pathname = usePathname();
  const sheet = useOverlay((s) => s.sheet);
  const dialog = useOverlay((s) => s.dialog);
  const last = useRef({ pathname, sheet, dialog });
  const segments = useSegments() as string[];
  // Back navigates to this, so a name in it (a product, a shop) stays encoded.
  const location = encodedPath(pathname, segments, useGlobalSearchParams());
  const here = useRef(location);
  here.current = location;

  // Before the navigator has a state the router reports a placeholder: '/' with no segments (a real route has at least its
  // group; the typed routes say never empty). On a native cold deep link that comes before the link; taken as a location,
  // it was a move from Today.
  const placeholder = segments.length === 0;
  useEffect(() => { if (!placeholder) noteLocation(location); }, [location, placeholder]);
  // The browser's back button and the swipe back move without our goBack: the next change of area is a return.
  useEffect(() => {
    if (typeof window === 'undefined' || !window.addEventListener) return;
    window.addEventListener('popstate', markBack);
    return () => window.removeEventListener('popstate', markBack);
  }, []);

  useEffect(() => {
    const was = last.current;
    if (was.pathname !== pathname) {
      const s = useOverlay.getState();
      if (s.sheet && s.sheet === was.sheet) s.closeSheet();
      if (s.dialog && s.dialog === was.dialog) s.closeDialog();
    }
    const now = useOverlay.getState();
    last.current = { pathname, sheet: now.sheet, dialog: now.dialog };
  }, [pathname, sheet, dialog]);

  useEffect(() => {
    const sub = BackHandler.addEventListener('hardwareBackPress', () => {
      const s = useOverlay.getState();
      if (s.dialog) { s.closeDialog(); return true; }
      if (s.sheet) {
        const onDismiss = s.sheet.props?.onDismiss as (() => void) | undefined;
        if (onDismiss) onDismiss(); else s.closeSheet();
        return true;
      }
      const origin = currentOrigin();
      if (origin) { markBack(); router.navigate(origin as never); return true; }
      const parent = logicalParent(here.current);
      // A cold entry has no history even when canGoBack() says so (the tabs' history holds the tab a parent was reached from).
      if (isColdEntry()) {
        if (parent) { replaceWithParent(router, parent); return true; }
        if (!router.canGoBack()) return false; // a plain cold start: the app closes as usual
        BackHandler.exitApp(); // Today reached by parents from another tab: the tabs' history would go back to that tab
        return true;
      }
      if (router.canGoBack()) { markBack(); return false; }
      if (!parent) return false;
      replaceWithParent(router, parent);
      return true;
    });
    return () => sub.remove();
  }, []);

  return null;
}
