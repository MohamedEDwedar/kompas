import { color, category, space, radius, size, text, shadow, font, type ThemeName } from '@theme';
import { useSession } from '@/state/session';
export function useTheme() {
  const name = useSession((s) => s.theme);
  return { name, color: color[name], category: category[name], space, radius, size, text, shadow, font };
}
export function categoryColor(key: string, theme: ThemeName = useSession.getState().theme): string {
  const c = category[theme] as Record<string, string>;
  return c[key] ?? c.overig;
}
export function statusColor(status: 'fine' | 'tight' | 'over', theme: ThemeName = useSession.getState().theme) {
  const c = color[theme] as Record<string, string>;
  return { fg: c[status], bg: c[`${status}-bg`] };
}
