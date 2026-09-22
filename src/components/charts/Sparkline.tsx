import { View } from 'react-native';

// TEMP stub — replaced by Task 1 at integration. Task 1 (Stage D2) builds the real Sparkline
// (prototype/parts/1-head.html:353-356 `.spark`/`polyline`/`polygon`/`circle`) in parallel with this
// task. This stub exists only so HealthBlock (this task) satisfies its `tsc --noEmit` gate before
// Task 1 lands; it renders an empty box of the requested size and draws nothing.
export function Sparkline({ width = 80, height = 28 }: { points: number[]; width?: number; height?: number; color: string; fill?: boolean }) {
  return <View style={{ width, height }} />;
}
