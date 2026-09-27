import { View } from 'react-native';
import Svg, { Polygon, Polyline, Circle } from 'react-native-svg';
import { useTheme } from '@/lib/theme';

// prototype/parts/7-js.html:103-108 spark() — pure maths, kept separate so the exact dash/point
// arithmetic is unit-testable without mounting an SVG tree.
export function sparkPoints(pts: number[], w: number, h: number): { line: string; area: string; last: { x: number; y: number } } {
  const mn = Math.min(...pts), mx = Math.max(...pts) || 1;
  const span = mx - mn || 1;
  // Prototype defect inherited from spark() (7-js.html:103-108): with one point, `i/(pts.length-1)`
  // is 0/0 = NaN. Every series the prototype/demo actually draws (LEAKS, HEALTH, the design-system
  // spark() calls) has >=6 points, so this never affected a reference render — but the pure
  // function should still be well-defined. `|| 1` guards it the same way `span` already does two
  // lines up; for one point that makes i/(pts.length-1) always 0/1=0, i.e. x=2, the same left-edge
  // x every series' first point already lands on (picked over centring at w/2 to keep the single-
  // point case consistent with the multi-point formula rather than a special case).
  const p = pts.map((v, i) => [2 + (i / (pts.length - 1 || 1)) * (w - 4), h - 3 - ((v - mn) / span) * (h - 8)]);
  const line = p.map((a) => a.map((n) => n.toFixed(1)).join(',')).join(' ');
  const last = p[p.length - 1];
  return { line, area: `${p[0][0].toFixed(1)},${h} ${line} ${last[0].toFixed(1)},${h}`, last: { x: last[0], y: last[1] } };
}

// `box`: the displayed size when it differs from the drawing's own width × height — `.spark{width:80px;
// height:28px}` shows spark(pts,120,36) scaled into 80 × 28 (the SVG's default xMidYMid meet).
export function Sparkline({ points, width = 80, height = 28, color, fill = true, box }: { points: number[]; width?: number; height?: number; color: string; fill?: boolean; box?: { width: number; height: number } }) {
  const { color: c } = useTheme();
  // No series yet (non-demo, final review I2): draw nothing rather than index an empty point list.
  const shown = box ?? { width, height };
  if (!points.length) return <View style={{ width: shown.width, height: shown.height }} />;
  const { line, area, last } = sparkPoints(points, width, height);
  return (
    // direction: 'ltr' — a trend line reads left-to-right (oldest to newest) regardless of app
    // language, same reasoning as MoneyText's digit isolation.
    <View testID="sparkline" style={{ width: shown.width, height: shown.height, direction: 'ltr' }}>
      <Svg width="100%" height="100%" viewBox={`0 0 ${width} ${height}`}>
        {fill && <Polygon points={area} fill={color} opacity={0.14} />}
        <Polyline points={line} stroke={color} strokeWidth={1.75} fill="none" strokeLinecap="round" strokeLinejoin="round" />
        <Circle cx={last.x} cy={last.y} r={2.5} fill={color} stroke={c.sheet} strokeWidth={2} />
      </Svg>
    </View>
  );
}
