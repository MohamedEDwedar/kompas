import { amsterdamDay, formatDay, formatTime } from '@/lib/dates';
import type { Lang } from '@/state/session';
import type { Marker } from './markers';

/** A marker in the words a row shows: "added by" + name + the time today, the day before. */
export interface MarkerView { kind: 'added' | 'ticked' | 'changed'; name: string; hue: string; time: string }

/** "10:24" for today, "12 Sep" for an earlier day (Amsterdam). */
export function whenOf(at: string, now: Date, lang: Lang): string {
  const day = amsterdamDay(new Date(at));
  return day === amsterdamDay(now) ? formatTime(at, lang) : formatDay(day, lang);
}

/** Null when the row is not shared, is private, or its author is not a known member. */
export function markerView(m: Marker | undefined, now: Date, lang: Lang): MarkerView | null {
  if (!m || !m.shared || !m.kind || !m.author || !m.at) return null;
  return { kind: m.kind, name: m.author, hue: m.hue ?? 'brand', time: whenOf(m.at, now, lang) };
}
