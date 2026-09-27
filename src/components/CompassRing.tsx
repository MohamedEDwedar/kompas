import { View } from 'react-native';
import type { ReactNode } from 'react';
import Svg, { Circle, Line, Polygon } from 'react-native-svg';
import { useTheme, tint } from '@/lib/theme';
import { color as palette } from '@theme';

// kompas-ui-spec.md §4 CompassRing: an SVG progress ring (round caps, track = colour at 16 %) with the
// compass marks of the brand (§12 item 14): an optional pace `tick` (the logo's diamond needle in ink at a
// fraction of the ring), the `bezel` (36 ticks outside the ring, every ninth longer), the `north` tick in
// hero-glow and a hero-glow `needle` riding on the arc at `fraction`. `light` is the white-on-sky variant.
// The artwork never mirrors (direction ltr); children sit in the centre.
export function CompassRing({ fraction, color, size, stroke, tick, light, bezel, north, needle, children, testID }: { fraction: number; color: string; size: number; stroke: number; tick?: number; light?: boolean; bezel?: boolean; north?: boolean; needle?: boolean; children?: ReactNode; testID?: string }) {
  const { color: c } = useTheme();
  const white = palette.light['on-brand'];
  const pad = bezel ? 9 : 0, r = (size - stroke) / 2 - pad, C = 2 * Math.PI * r, cx = size / 2;
  const f = Math.max(0, Math.min(1, fraction));
  const at = (rad: number, a: number) => ({ x: cx + rad * Math.cos(a), y: cx + rad * Math.sin(a) });
  const angle = (fr: number) => ((fr * 360 - 90) * Math.PI) / 180;
  const diamond = (fr: number, len: number) => {
    const p = at(r, angle(fr)), w = len * 0.42, deg = fr * 360;
    return { points: `0,${-len} ${w},0 0,${len} ${-w},0`, transform: `translate(${p.x.toFixed(1)} ${p.y.toFixed(1)}) rotate(${deg.toFixed(1)})` };
  };
  const bezelColor = light ? white : c['ink-3'];
  return (
    <View testID={testID} style={{ width: size, height: size, direction: 'ltr' }} accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
      <Svg width={size} height={size} viewBox={`0 0 ${size} ${size}`}>
        {bezel && Array.from({ length: 36 }, (_, i) => {
          const o = r + stroke / 2 + 2, long = i % 9 === 0, a = angle(i / 36), p1 = at(o, a), p2 = at(o + (long ? 5 : 3), a);
          return <Line key={i} x1={p1.x} y1={p1.y} x2={p2.x} y2={p2.y} stroke={bezelColor} strokeWidth={long ? 1.25 : 1} strokeLinecap="round" opacity={long ? 0.45 : 0.28} />;
        })}
        <Circle cx={cx} cy={cx} r={r} fill="none" stroke={light ? tint(white, 0.22) : tint(color, 0.16)} strokeWidth={stroke} />
        <Circle testID="ring-fill" cx={cx} cy={cx} r={r} fill="none" stroke={color} strokeWidth={stroke} strokeLinecap="round" strokeDasharray={`${(C * f).toFixed(1)} ${C.toFixed(1)}`} transform={`rotate(-90 ${cx} ${cx})`} />
        {north && (() => { const o = r + stroke / 2 + 1.5, p1 = at(o, -Math.PI / 2), p2 = at(o + 7, -Math.PI / 2); return <Line testID="ring-north" x1={p1.x} y1={p1.y} x2={p2.x} y2={p2.y} stroke={c['hero-glow']} strokeWidth={3} strokeLinecap="round" />; })()}
        {tick != null && <Polygon testID="ring-tick" {...diamond(tick, stroke * 1.1 + 3)} fill={c.ink} />}
        {needle && <Polygon testID="ring-needle" {...diamond(f, stroke * 0.9 + 3)} fill={c['hero-glow']} />}
      </Svg>
      {children ? <View style={{ position: 'absolute', inset: 0, alignItems: 'center', justifyContent: 'center' }} pointerEvents="none">{children}</View> : null}
    </View>
  );
}
