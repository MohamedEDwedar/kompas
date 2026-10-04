import { color, category, space, radius, size, text, shadow, font, type ThemeName } from '@theme';
import { useSession, type Lang } from '@/state/session';
export function useTheme() {
  const name = useSession((s) => s.theme);
  return { name, color: color[name], category: category[name], space, radius, size, text, shadow: shadow[name], font };
}
export function categoryColor(key: string, theme: ThemeName = useSession.getState().theme): string {
  const c = category[theme] as Record<string, string>;
  return Object.hasOwn(c, key) ? c[key] : c.overig;
}
export function statusColor(status: 'fine' | 'tight' | 'over', theme: ThemeName = useSession.getState().theme) {
  const c = color[theme] as Record<string, string>;
  return { fg: c[status], bg: c[`${status}-bg`] };
}
// color-mix(in srgb, a w, b) for two #RRGGBB tokens — the prototype's chip/avatar labels mix the category
// colour 70 % with ink so lighter category blues stay readable on their tint (kompas-ui-spec.md §2.1).
// Performance A: every chip, avatar and ruler asks for these per render with the same few token colours; each result
// is made once per key (a handful of categories × statuses × two themes).
const mixes = new Map<string, string>();
export function mix(a: string, b: string, w: number): string {
  const key = `${a}${b}${w}`;
  let out = mixes.get(key);
  if (out === undefined) {
    const p = (h: string) => { const n = parseInt(h.slice(1, 7), 16); return [(n >> 16) & 255, (n >> 8) & 255, n & 255]; };
    const [x, y] = [p(a), p(b)];
    out = '#' + x.map((v, i) => Math.round(v * w + y[i] * (1 - w)).toString(16).padStart(2, '0')).join('');
    mixes.set(key, out);
  }
  return out;
}
const tints = new Map<string, string>();
export function tint(hex: string, alpha: number): string {
  const key = `${hex}${alpha}`;
  let out = tints.get(key);
  if (out === undefined) {
    const n = parseInt(hex.slice(1), 16);
    out = `rgba(${(n >> 16) & 255},${(n >> 8) & 255},${n & 255},${alpha})`; // eslint-disable-line design
    tints.set(key, out);
  }
  return out;
}
// ScanCamera's 35% black dim (prototype/parts/1-head.html:383's box-shadow trick, no RN equivalent —
// drawn as plain overlay Views instead) — a one-off the prototype never tokenized either (baked into
// that CSS rule, not a `--color-*` custom property). Shared here (task-12f) because Shell's full-bleed
// strip above scan-camera (AppProviders.tsx) composites this same overlay over `color.camera` so the
// strip reads as the screen's own dimmed top region, not the raw camera token.
export const DIM_35 = 'rgba(0,0,0,0.35)'; // eslint-disable-line design
// kompas-ui-spec.md §2.2 (identity refresh, 24 Sep 2026): display styles in font.display, the rest in
// font.family; Arabic words in font.displayArabic / font.familyArabic. Figures (numeric display text) keep
// font.display in every language — digits are Western and never mirror. The @expo-google-fonts asset
// names are the family with its spaces removed plus `_<weight><Style>` ("Noto Sans Arabic" →
// "NotoSansArabic_400Regular"), which is how AppProviders registers them.
export type FontRole = 'display' | 'sans';
export function fontFamily(lang: Lang, weight: '400' | '500' | '600' | '700', role: FontRole = 'sans', numeric = false): string {
  const ar = lang === 'ar';
  const family = role === 'display' ? (ar && !numeric ? font.displayArabic : font.display) : ar ? font.familyArabic : font.family;
  return `${family.replace(/\s+/g, '')}_${weight}${{ '400': 'Regular', '500': 'Medium', '600': 'SemiBold', '700': 'Bold' }[weight]}`;
}
