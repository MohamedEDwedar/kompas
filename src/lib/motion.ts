import { useSyncExternalStore } from 'react';
import { AccessibilityInfo } from 'react-native';
import { dur } from '@theme';

// The OS "reduce motion" flag, read once for the whole app: one isReduceMotionEnabled() query and one
// reduceMotionChanged subscription, started when this module loads, instead of one per animated component.
let reduce = false;
const listeners = new Set<() => void>();
function setReduce(v: boolean) {
  if (v === reduce) return;
  reduce = v;
  listeners.forEach((l) => l());
}
AccessibilityInfo.isReduceMotionEnabled().then(setReduce, () => {});
AccessibilityInfo.addEventListener('reduceMotionChanged', setReduce);
const subscribe = (l: () => void) => { listeners.add(l); return () => { listeners.delete(l); }; };
const getReduce = () => reduce;

// A motion duration token in ms (the prototype's --dur-*, theme/tokens.ts `dur`), or 0 while the OS asks
// for reduced motion — prototype/parts/1-head.html:46 `@media (prefers-reduced-motion: reduce)` sets every
// --dur-* to 0ms.
export function useDur(name: keyof typeof dur): number {
  return useSyncExternalStore(subscribe, getReduce, getReduce) ? 0 : dur[name];
}
