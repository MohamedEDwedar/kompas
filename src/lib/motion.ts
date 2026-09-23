import { useEffect, useState } from 'react';
import { AccessibilityInfo } from 'react-native';
import { dur } from '@theme';

// A motion duration token in ms (the prototype's --dur-*, theme/tokens.ts `dur`), or 0 while the OS asks
// for reduced motion — prototype/parts/1-head.html:46 `@media (prefers-reduced-motion: reduce)` sets every
// --dur-* to 0ms.
export function useDur(name: keyof typeof dur): number {
  const [reduce, setReduce] = useState(false);
  useEffect(() => {
    let live = true;
    AccessibilityInfo.isReduceMotionEnabled().then((v) => { if (live) setReduce(v); }, () => {});
    const sub = AccessibilityInfo.addEventListener('reduceMotionChanged', setReduce);
    return () => { live = false; sub.remove(); };
  }, []);
  return reduce ? 0 : dur[name];
}
