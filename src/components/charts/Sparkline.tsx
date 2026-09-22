import { View } from 'react-native';
import Svg, { Polygon, Polyline, Circle } from 'react-native-svg';
import { useTheme } from '@/lib/theme';

// prototype/parts/7-js.html:103-108 spark() — pure maths, kept separate so the exact dash/point
// arithmetic is unit-testable without mounting an SVG tree.
export function sparkPoints(pts: number[], w: number, h: number): { line: string; area: string; last: { x: number; y: number } } {
  const mn = Math.min(...pts), mx = Math.max(...pts) || 1;
  const span = mx - mn || 1;
  const p = pts.map((v, i) => [2 + (i / (pts.length - 1)) * (w - 4), h - 3 - ((v - mn) / span) * (h - 8)]);
  const line = p.map((a) => a.map((n) => n.toFixed(1)).join(',')).join(' ');
  const last = p[p.length - 1];
  return { line, area: `${p[0][0].toFixed(1)},${h} ${line} ${last[0].toFixed(1)},${h}`, last: { x: last[0], y: last[1] } };
}

export function Sparkline({ points, width = 80, height = 28, color, fill = true }: { points: number[]; width?: number; height?: number; color: string; fill?: boolean }) {
  const { color: c } = useTheme();
  const { line, area, last } = sparkPoints(points, width, height);
  return (
    // direction: 'ltr' — a trend line reads left-to-right (oldest to newest) regardless of app
    // language, same reasoning as MoneyText's digit isolation.
    <View style={{ width, height, direction: 'ltr' }}>
      <Svg width="100%" height="100%" viewBox={`0 0 ${width} ${height}`}>
        {fill && <Polygon points={area} fill={color} opacity={0.14} />}
        <Polyline points={line} stroke={color} strokeWidth={1.75} fill="none" strokeLinecap="round" strokeLinejoin="round" />
        <Circle cx={last.x} cy={last.y} r={2.5} fill={color} stroke={c.sheet} strokeWidth={2} />
      </Svg>
    </View>
  );
}
