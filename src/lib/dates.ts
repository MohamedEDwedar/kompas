import { tr } from '@/i18n';
import type { Lang } from '@/state/session';
export { toIso, addDays } from './dateMath';
import { toIso, addDays } from './dateMath';
const NL_MONTHS = ['jan', 'feb', 'mrt', 'apr', 'mei', 'jun', 'jul', 'aug', 'sep', 'okt', 'nov', 'dec'];
// The raw "D mon" Dutch fragment, split out of formatDay so a caller composing a bigger Dutch sentence
// around a date (Task 10's cycleRange, e.g. "24 aug – 23 sep") can tr() the whole composed string once
// instead of pre-translating each side (which would double-translate — tr() only matches Dutch source).
export function rawDayMonth(iso: string): string {
  const [, m, d] = iso.split('-').map(Number);
  return `${d} ${NL_MONTHS[m - 1]}`;
}
// The raw Dutch "mon 'yy" of the month `monthsBack` months before the one `iso` falls in (e.g.
// rawMonthYear('2026-09-23') = "sep '26", rawMonthYear('2026-09-23', 11) = "okt '25"); tr() translates it
// through the month-year rule in src/i18n/index.ts.
export function rawMonthYear(iso: string, monthsBack = 0): string {
  const [y, m] = iso.split('-').map(Number);
  const idx = y * 12 + (m - 1) - monthsBack;
  return `${NL_MONTHS[idx % 12]} '${String(Math.floor(idx / 12) % 100).padStart(2, '0')}`;
}
export function formatDay(iso: string, lang: Lang): string {
  return tr(rawDayMonth(iso), lang);
}
// ReceiptReview's merchant-row date (prototype/parts/3-scan-plan.html:37 "ma 12 sep" — a weekday
// abbreviation the other date labels above never show). This can't compute the weekday from the ISO
// date the way formatDay computes day/month: the demo's fictional 2026 calendar doesn't track real
// weekday math (12 Sep 2026 is actually a Saturday, not the "ma"/Monday the prototype hand-picked), so
// a real getDay() would just show a different, equally wrong, weekday. It only knows the demo's own
// hand-picked days (a literal dictionary id, i18n/nl.json's "ma-12-sep") and falls back to a plain
// formatDay (no weekday, but a correct day/month) for anything else.
const KNOWN_WEEKDAYS: Record<string, string> = { '2026-09-12': 'ma' };
export function formatDayWithWeekday(iso: string, lang: Lang): string {
  const wd = KNOWN_WEEKDAYS[iso];
  if (!wd) return formatDay(iso, lang);
  const [, m, d] = iso.split('-').map(Number);
  return tr(`${wd} ${d} ${NL_MONTHS[m - 1]}`, lang);
}
// `today` defaults to the host's calendar day of `now`, like every other date label; a caller that
// buckets by a fixed zone (useInbox's alertTime, Europe/Amsterdam) passes its own.
export function relativeDay(iso: string, now: Date, lang: Lang, today: string = toIso(now)): string {
  if (iso === today) return tr('vandaag', lang);
  if (iso === addDays(today, -1)) return tr('gisteren', lang);
  return formatDay(iso, lang);
}
// Amounts, dates and times never mirror per language (AGENTS.md §3); "14:02" is the same in all three, so
// this needs no tr() — it fixes the IANA zone (ruling H, docs/DECISIONS.md) rather than the runtime's own.
export function formatTime(iso: string): string {
  return new Intl.DateTimeFormat('nl-NL', { hour: '2-digit', minute: '2-digit', hour12: false, timeZone: 'Europe/Amsterdam' }).format(new Date(iso));
}
// The Europe/Amsterdam calendar day ('YYYY-MM-DD') of an instant — the same zone formatTime shows
// the time in, so "is this today" and the clock time it prints can never disagree.
const AMS_DAY = new Intl.DateTimeFormat('nl-NL', { year: 'numeric', month: '2-digit', day: '2-digit', timeZone: 'Europe/Amsterdam' });
export function amsterdamDay(d: Date): string {
  const parts = Object.fromEntries(AMS_DAY.formatToParts(d).map((p) => [p.type, p.value]));
  return `${parts.year}-${parts.month}-${parts.day}`;
}
// Amsterdam wall-clock time of an instant, 'YYYY-MM-DDTHH:mm' — the format of tasks.starts_at.
const AMS_STAMP = new Intl.DateTimeFormat('nl-NL', { year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hourCycle: 'h23', timeZone: 'Europe/Amsterdam' });
export function amsterdamStamp(d: Date): string {
  const p = Object.fromEntries(AMS_STAMP.formatToParts(d).map((x) => [x.type, x.value]));
  return `${p.year}-${p.month}-${p.day}T${p.hour}:${p.minute}`;
}
// The instant of an Amsterdam wall-clock time 'YYYY-MM-DDTHH:mm' (CET or CEST, whichever applies then). A time
// in the skipped spring hour lands an hour later; the repeated autumn hour takes its second (CET) occurrence.
export function amsterdamInstant(local: string): Date {
  const asUtc = Date.parse(`${local.slice(0, 16)}:00Z`);
  const offset = (ms: number) => Date.parse(`${amsterdamStamp(new Date(ms))}:00Z`) - ms;
  const first = asUtc - offset(asUtc);
  return new Date(asUtc - offset(first));
}
