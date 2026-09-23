import { color, category, space, radius, size, text, shadow, font, type ThemeName } from '@theme';
import { useSession, type Lang } from '@/state/session';
export function useTheme() {
  const name = useSession((s) => s.theme);
  return { name, color: color[name], category: category[name], space, radius, size, text, shadow: shadow[name], font };
}
export function categoryColor(key: string, theme: ThemeName = useSession.getState().theme): string {
  const c = category[theme] as Record<string, string>;
  return c[key] ?? c.overig;
}
export function statusColor(status: 'fine' | 'tight' | 'over', theme: ThemeName = useSession.getState().theme) {
  const c = color[theme] as Record<string, string>;
  return { fg: c[status], bg: c[`${status}-bg`] };
}
export function tint(hex: string, alpha: number): string {
  const n = parseInt(hex.slice(1), 16);
  return `rgba(${(n >> 16) & 255},${(n >> 8) & 255},${n & 255},${alpha})`; // eslint-disable-line design
}
// ScanCamera's 35% black dim (prototype/parts/1-head.html:383's box-shadow trick, no RN equivalent —
// drawn as plain overlay Views instead) — a one-off the prototype never tokenized either (baked into
// that CSS rule, not a `--color-*` custom property). Shared here (task-12f) because Shell's full-bleed
// strip above scan-camera (AppProviders.tsx) composites this same overlay over `color.camera` so the
// strip reads as the screen's own dimmed top region, not the raw camera token.
export const DIM_35 = 'rgba(0,0,0,0.35)'; // eslint-disable-line design
export function fontFamily(lang: Lang, weight: '400' | '500' | '600' | '700'): string {
  const base = lang === 'ar' ? 'IBMPlexSansArabic' : 'IBMPlexSans';
  return `${base}_${weight}${{ '400': 'Regular', '500': 'Medium', '600': 'SemiBold', '700': 'Bold' }[weight]}`;
}
