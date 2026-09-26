import { View, useWindowDimensions } from 'react-native';
import { LinearGradient } from 'expo-linear-gradient';
import Svg, { Circle, Defs, Line, Path, RadialGradient, Stop } from 'react-native-svg';
import { useTheme, tint } from '@/lib/theme';
import { boxShadow } from '@/lib/shadow';
import { color as palette } from '@theme';

// CSS `linear-gradient(<deg>deg, …)` on a w × h box as expo-linear-gradient start/end points: the
// gradient line runs through the centre at <deg> (0 = up, clockwise) with length |w sin| + |h cos|.
export function cssAngle(deg: number, w: number, h: number) {
  const a = (deg * Math.PI) / 180, s = Math.sin(a), c = -Math.cos(a);
  const half = (Math.abs(w * s) + Math.abs(h * c)) / 2;
  return { start: { x: 0.5 - (s * half) / w, y: 0.5 - (c * half) / h }, end: { x: 0.5 + (s * half) / w, y: 0.5 + (c * half) / h } };
}

// kompas-ui-spec.md §4 Sky (24 Sep 2026): the header surface of Today and its states — a 160° hero-1 →
// hero-2 gradient (hero-negative-1 → over when negative) ending `height` px down the scroll with a
// 32 px curved bottom and a soft shadow, a hero-glow glow top-trailing, a brand-deep glow bottom-leading,
// and the compass rose watermark (white 14 %, north in hero-glow). Drawn behind the scroll content.
export function Sky({ height, negative }: { height: number; negative?: boolean }) {
  const { color } = useTheme();
  const { width } = useWindowDimensions();
  const white = palette.light['on-brand'];
  const g = cssAngle(160, width || 412, height || 1);
  return (
    <View testID="sky" pointerEvents="none" style={[{ position: 'absolute', top: 0, left: 0, right: 0, height, borderBottomLeftRadius: 32, borderBottomRightRadius: 32, overflow: 'hidden' }, boxShadow([{ x: 0, y: 12, blur: 32, spread: 0, color: tint(palette.light.ink, 0.18) }])]}>
      <LinearGradient colors={negative ? [color['hero-negative-1'], color.over] : [color['hero-1'], color['hero-2']]} start={g.start} end={g.end} style={{ position: 'absolute', inset: 0 }} />
      <Glow id="sky-glow-a" size={300} color={negative ? white : color['hero-glow']} stopOpacity={negative ? 0.5 : 1} opacity={0.55} style={{ top: -120, end: -80 }} />
      <Glow id="sky-glow-b" size={320} color={color['brand-deep']} stopOpacity={1} opacity={0.6} style={{ bottom: -160, start: -100 }} />
      <View style={{ position: 'absolute', top: -36, end: -56, width: 250, height: 250, opacity: 0.14, direction: 'ltr' }}>
        <Rose on={white} north={color['hero-glow']} />
      </View>
    </View>
  );
}

function Glow({ id, size, color, stopOpacity, opacity, style }: { id: string; size: number; color: string; stopOpacity: number; opacity: number; style: object }) {
  return (
    <View style={[{ position: 'absolute', width: size, height: size, opacity }, style]}>
      <Svg width={size} height={size}>
        <Defs>
          <RadialGradient id={id} cx="50%" cy="50%" r="50%">
            <Stop offset="0" stopColor={color} stopOpacity={stopOpacity} />
            <Stop offset="0.7" stopColor={color} stopOpacity={0} />
          </RadialGradient>
        </Defs>
        <Circle cx={size / 2} cy={size / 2} r={size / 2} fill={`url(#${id})`} />
      </Svg>
    </View>
  );
}

// The compass rose (prototype roseSvg): two rings, 60 minor ticks, four cardinal ticks (north in
// hero-glow), the needle.
function Rose({ on, north }: { on: string; north: string }) {
  const cx = 100, R = 92, r = 74;
  return (
    <Svg width={250} height={250} viewBox="0 0 200 200" fill="none">
      <Circle cx={cx} cy={cx} r={R} stroke={on} strokeWidth={1.5} />
      <Circle cx={cx} cy={cx} r={r} stroke={on} strokeWidth={1} />
      {Array.from({ length: 60 }, (_, i) => {
        const a = ((i * 6 - 90) * Math.PI) / 180, card = i % 15 === 0, o1 = card ? R - 14 : R - 6;
        return <Line key={i} x1={cx + o1 * Math.cos(a)} y1={cx + o1 * Math.sin(a)} x2={cx + R * Math.cos(a)} y2={cx + R * Math.sin(a)} stroke={i === 0 ? north : on} strokeWidth={card ? 3 : 1.2} strokeLinecap="round" />;
      })}
      <Path d="M100 40 114 100 100 160 86 100Z" fill={on} opacity={0.9} />
    </Svg>
  );
}
