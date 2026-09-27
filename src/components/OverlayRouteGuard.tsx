import { useEffect, useRef } from 'react';
import { BackHandler } from 'react-native';
import { usePathname } from 'expo-router';
import { useOverlay } from '@/state/overlay';

/**
 * A sheet or dialog belongs to the screen it was opened on (owner report, 27 Sep): leaving that screen — the
 * header back, the system back, the browser back — closes it. One opened together with the navigation (a flow
 * that moves on and then asks something) stays. On Android the back button first closes the dialog, then the
 * sheet (or goes back to the sheet it came from), and only then leaves the screen.
 */
export function OverlayRouteGuard() {
  const pathname = usePathname();
  const sheet = useOverlay((s) => s.sheet);
  const dialog = useOverlay((s) => s.dialog);
  const last = useRef({ pathname, sheet, dialog });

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
      return false;
    });
    return () => sub.remove();
  }, []);

  return null;
}
