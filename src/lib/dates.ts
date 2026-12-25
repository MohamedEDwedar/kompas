import { t, tr } from '@/i18n';
import months from '@i18n/months.json';
import type { Lang, Digits } from '@/state/session';
import { toDigits } from './format';
import { currentDigits } from './money';
export { toIso, addDays } from './dateMath';
import { amsterdamDay, addDays } from './dateMath';
// English is the source language (English first): a day label is built in English and tr() translates it.
export const MONTH_ABBR = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'] as const;
// The full month names, the English source of i18n's month-name entries ("May" → "mei").
export const MONTH_NAMES = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'] as const;
// The raw English "D Mon" fragment, split out of formatDay so a caller composing a bigger sentence around a
// date (Task 10's cycleRange, e.g. "24 Aug – 23 Sep") can tr() the whole composed string once instead of
// pre-translating each side (which would double-translate — tr() only matches English source).
export function rawDayMonth(iso: string): string {
  const [, m, d] = iso.split('-').map(Number);
  return `${d} ${MONTH_ABBR[m - 1]}`;
}
// The raw English "Mon 'yy" of the month `monthsBack` months before the one `iso` falls in (e.g.
// rawMonthYear('2026-09-23') = "Sep '26", rawMonthYear('2026-09-23', 11) = "Oct '25"); tr() translates it
// through the month-year token pass in src/i18n/engine.ts.
export function rawMonthYear(iso: string, monthsBack = 0): string {
  const [y, m] = iso.split('-').map(Number);
  const idx = y * 12 + (m - 1) - monthsBack;
  return `${MONTH_ABBR[idx % 12]} '${String(Math.floor(idx / 12) % 100).padStart(2, '0')}`;
}
// A day in the language's own words and digits: "24 Sep" / "24 sep" / "٢٤ سبتمبر" (year: "24 Sep 2026" /
// "24 sep 2026" / "٢٤ سبتمبر ٢٠٢٦"). formatDay(iso, 'en') is also the English source label a composer puts in its sentence.
// Built straight from the months table (i18n/months.json, the prototype's NL_MONTHS / AR_MONTHS) and the digits: it reads
// as tr() of the English label did, without a pass over every pattern rule for each row (review M2, AGENTS.md §7).
const MONTHS = months as Record<'nl' | 'ar', Record<string, string>>;
export function formatDay(iso: string, lang: Lang, o: { year?: boolean; digits?: Digits } = {}): string {
  const [y, m, d] = iso.split('-');
  const abbr = MONTH_ABBR[Number(m) - 1];
  const label = `${Number(d)} ${lang === 'en' ? abbr : MONTHS[lang][abbr]}${o.year ? ` ${y}` : ''}`;
  return lang === 'en' ? label : toDigits(label, o.digits ?? currentDigits(lang));
}
// A month's full name in the language ("June" / "juni" / "يونيو"), month 1–12.
const MONTH_IDS = ['january', 'february', 'march', 'april', 'may', 'june', 'july', 'august', 'september', 'october', 'november', 'december'] as const;
export function monthName(month: number, lang: Lang): string {
  return t(MONTH_IDS[month - 1], lang);
}
// ReceiptReview's merchant-row date (prototype/parts/3-scan-plan.html "Mon 12 Sep" — a weekday
// abbreviation the other date labels above never show). This can't compute the weekday from the ISO
// date the way formatDay computes day/month: the demo's fictional 2026 calendar doesn't track real
// weekday math (12 Sep 2026 is actually a Saturday, not the "ma"/Monday the prototype hand-picked), so
// a real getDay() would just show a different, equally wrong, weekday. It only knows the demo's own
// hand-picked days (a dictionary entry, "Mon 12 Sep") and falls back to a plain
// formatDay (no weekday, but a correct day/month) for anything else.
const KNOWN_WEEKDAYS: Record<string, string> = { '2026-09-12': 'Mon' };
export function formatDayWithWeekday(iso: string, lang: Lang, digits?: Digits): string {
  const wd = KNOWN_WEEKDAYS[iso];
  if (!wd) return formatDay(iso, lang, { digits });
  const [, m, d] = iso.split('-').map(Number);
  return tr(`${wd} ${d} ${MONTH_ABBR[m - 1]}`, lang, digits);
}
// A day with its real weekday: "Thu 8 Oct" / "do 8 okt" / "الخميس ٨ أكتوبر". The weekday names are a fixed table (Sunday first, like Date.getUTCDay),
// next to the months', not Intl: ICU builds differ ("Thur"). The day and month come from formatDay, so the digits setting stays the app's own.
const WEEKDAYS: Record<Lang, readonly string[]> = {
  en: ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'],
  nl: ['zo', 'ma', 'di', 'wo', 'do', 'vr', 'za'],
  ar: ['الأحد', 'الاثنين', 'الثلاثاء', 'الأربعاء', 'الخميس', 'الجمعة', 'السبت'],
};
export function formatWeekdayDay(iso: string, lang: Lang, digits?: Digits, year?: boolean): string {
  const [y, m, d] = iso.split('-').map(Number);
  return `${WEEKDAYS[lang][new Date(Date.UTC(y, m - 1, d)).getUTCDay()]} ${formatDay(iso, lang, { digits, year })}`;
}
// `today` defaults to the host's calendar day of `now`, like every other date label; a caller that
// buckets by a fixed zone (useInbox's alertTime, Europe/Amsterdam) passes its own.
export function relativeDay(iso: string, now: Date, lang: Lang, today: string = amsterdamDay(now)): string {
  if (iso === today) return t('today-2', lang); // "today" (lower case; the id "today" is the tab's "Today")
  if (iso === addDays(today, -1)) return t('yesterday', lang);
  return formatDay(iso, lang);
}
// "14:02" in the language's digits ("١٤:٠٢" in Arabic unless Latin is chosen), the Europe/Amsterdam wall-clock time
// (ruling H, docs/DECISIONS.md) rather than the runtime's own zone. Times never mirror (AGENTS.md §3).
export function formatTime(iso: string, lang: Lang, digits?: Digits): string {
  return toDigits(amsterdamStamp(new Date(iso)).slice(11, 16), digits ?? currentDigits(lang));
}
export { amsterdamDay } from './dateMath'; // pure, so the engine can use it (src/engine/__tests__/boundary.test.ts)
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
