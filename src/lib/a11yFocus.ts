import { AccessibilityInfo, findNodeHandle, Platform } from 'react-native';

// Moves the screen reader's focus to a mounted component (the drawer's first row on open, the menu button on
// close). Native only, like Dialog's autofocus: findNodeHandle throws on web, where react-native-web hands refs
// straight to DOM nodes and AccessibilityInfo.setAccessibilityFocus has no equivalent. Best-effort: a node that
// has gone in the meantime is skipped.
export function a11yFocus(node: unknown): void {
  if (Platform.OS === 'web' || !node) return;
  try {
    const tag = findNodeHandle(node as Parameters<typeof findNodeHandle>[0]);
    if (tag != null) AccessibilityInfo.setAccessibilityFocus(tag);
  } catch {
    // unmounted
  }
}
