import { useMemo } from 'react';
import { View } from 'react-native';
import Svg, { Path } from 'react-native-svg';
import { toQR } from 'toqr';
import { useTheme } from '@/lib/theme';

// A QR code as one SVG path (`.qr` in 1-head.html: ink on the plate, a one-module quiet border from the viewBox). `rows` is a
// grid of '0'/'1' strings; without it `value` is encoded. `dim` is the expired invite (`.qr.dim`, 18 % opacity).
function gridOf(value: string): string[] {
  const flat = toQR(value);
  const n = Math.round(Math.sqrt(flat.length));
  return Array.from({ length: n }, (_, y) => Array.from(flat.subarray(y * n, (y + 1) * n), (b) => (b ? '1' : '0')).join(''));
}

// Horizontal runs of dark modules, one rectangle each.
export function qrPath(rows: string[]): string {
  let d = '';
  rows.forEach((row, y) => {
    for (const run of row.matchAll(/1+/g)) d += `M${run.index} ${y}h${run[0].length}v1h-${run[0].length}z`;
  });
  return d;
}

export function QrCode({ value, rows, dim, label }: { value?: string; rows?: string[]; dim?: boolean; label: string }) {
  const { color } = useTheme();
  const grid = useMemo(() => rows ?? gridOf(value ?? ''), [rows, value]);
  const n = grid.length;
  const d = useMemo(() => qrPath(grid), [grid]);
  return (
    <View accessibilityRole="image" accessibilityLabel={label} style={{ width: '100%', height: '100%', opacity: dim ? 0.18 : 1 }}>
      <Svg width="100%" height="100%" viewBox={`-1 -1 ${n + 2} ${n + 2}`}>
        <Path d={d} fill={color.ink} />
      </Svg>
    </View>
  );
}
