import type { Lang } from '@/state/session';
import { currentDigits } from './money';
import { relativeDay } from './dates';

/*
 * Performance A: labels a list shows on every row — a day ("yesterday", "12 Sep"), a category, a translated name — are
 * made once per language and digits and then looked up, instead of per row per page. The inputs are data (a date, a
 * stored name), the outputs pure functions of them and the language, so the cache never goes stale; it is bounded and
 * simply starts over when full.
 */
const MAX = 4000;
const cache = new Map<string, string>();

export function cachedLabel(key: string, make: () => string): string {
  let v = cache.get(key);
  if (v === undefined) {
    if (cache.size >= MAX) cache.clear();
    v = make();
    cache.set(key, v);
  }
  return v;
}

/** relativeDay(), cached per language, digits and today. */
export function dayLabel(iso: string, now: Date, lang: Lang, today: string): string {
  return cachedLabel(`d\u0000${lang}\u0000${currentDigits(lang)}\u0000${today}\u0000${iso}`, () => relativeDay(iso, now, lang, today));
}
