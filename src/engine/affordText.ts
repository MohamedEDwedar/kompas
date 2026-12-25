import { addDays, monthlyOn } from '@/lib/dateMath';
import { latinDigits, parseEndDate } from '@/lib/parseDay';

// "When?" on Can I afford it (Clarity C7): the day the owner types, in English, Dutch or Arabic whatever the app's language. Word tables, no AI
// call on a tap. A word that is not in them makes the whole text unreadable, so that a half-read date never gives an answer about another day. Pure.

/** Case, Arabic vowel marks, and the spellings typed without hamza, final ya or ta marbuta do not matter; nor do the marks a copied Arabic text brings along. */
const fold = (s: string) => s.toLowerCase().replace(/[\u064b-\u065f\u0640\u200e\u200f\u061c\u202a-\u202e\u2066-\u2069]/g, '')
  .replace(/[أإآ]/g, 'ا').replace(/ى/g, 'ي').replace(/ة/g, 'ه');
const set = (...words: string[]) => new Set(words.map(fold));
/** Each word → the number of its row. */
const rows = (...r: string[][]) => new Map(r.flatMap((words, i) => words.map((w) => [fold(w), i] as const)));

const WEEKDAYS = rows( // a week starts on Monday
  ['monday', 'maandag', 'الاثنين'], ['tuesday', 'dinsdag', 'الثلاثاء'], ['wednesday', 'woensdag', 'الأربعاء'], ['thursday', 'donderdag', 'الخميس'],
  ['friday', 'vrijdag', 'الجمعة'], ['saturday', 'zaterdag', 'السبت'], ['sunday', 'zondag', 'الأحد'],
);
const MONTHS = rows(
  ['january', 'januari', 'jan', 'يناير'], ['february', 'februari', 'feb', 'فبراير'], ['march', 'mar', 'maart', 'mrt', 'مارس'], ['april', 'apr', 'أبريل'],
  ['may', 'mei', 'مايو', 'ماي'], ['june', 'juni', 'jun', 'يونيو'], ['july', 'juli', 'jul', 'يوليو'], ['august', 'augustus', 'aug', 'أغسطس'],
  ['september', 'sept', 'sep', 'سبتمبر'], ['october', 'oct', 'oktober', 'okt', 'أكتوبر'], ['november', 'nov', 'نوفمبر'], ['december', 'dec', 'ديسمبر'],
);
const TODAY = set('today', 'vandaag', 'اليوم');
const TOMORROW = set('tomorrow', 'morgen', 'غدا');
const WEEK = set('week', 'الأسبوع');
const MONTH = set('month', 'maand', 'الشهر');
const WEEKEND_AR = new RegExp(`(?:${fold('عطلة')} )?${fold('نهاية الأسبوع')}`);
// With a week or a month all three say the next one. With a weekday only the first means next week (rulings C-5, C-6, C-10):
const NEXT = set('next', 'volgende', 'volgend'); // that day in next week
const COMING = set('coming', 'komende', 'komend', 'aankomende', 'aankomend', 'aanstaande', 'aanstaand'); // the first one after today; the word alone can be today
const NEXT_AR = set('القادم', 'القادمة', 'المقبل', 'المقبلة'); // the first one after today
const FILLER = set('this', 'on', 'in', 'at', 'the', 'of', 'op', 'dit', 'deze', 'de', 'het', 'هذا', 'هذه', 'يوم', 'في', 'من');

/** The day as written, today or not, or null. Every day of the calendar goes through parseEndDate, the reader of the app's other date fields. */
function readDay(text: string, today: string): string | null {
  const [y, m] = today.split('-').map(Number);
  const on = (year: number, month: number, day: number) => parseEndDate(`${day}-${month}-${String(year).padStart(4, '0')}`);
  // Without a year: the next time that day comes. 29 February may not come this year or the next.
  const nextTime = (month: number, day: number) => [on(y, month, day), on(y + 1, month, day)].find((d) => d != null && d >= today) ?? null;

  const words = text.split(/[\s,،]+/).filter((w) => w && !FILLER.has(w)).join(' ').replace(WEEKEND_AR, 'weekend');
  if (/^[\d\s./-]+$/.test(words)) {
    const short = /^(\d{1,2})[-/.](\d{1,2})$/.exec(words);
    return short ? nextTime(Number(short[2]), Number(short[1])) : parseEndDate(words);
  }

  const tokens = words.split(/[\s./-]+/).filter(Boolean);
  const core = tokens.filter((w) => !NEXT.has(w) && !COMING.has(w) && !NEXT_AR.has(w));
  const modifiers = tokens.length - core.length;
  if (modifiers > 1) return null;
  const has = (words: Set<string>) => tokens.some((w) => words.has(w));

  if (core.length === 1) {
    const [word] = core;
    const weekday = (new Date(`${today}T00:00:00Z`).getUTCDay() + 6) % 7; // 0 Monday … 6 Sunday
    if (!modifiers && TODAY.has(word)) return today;
    if (!modifiers && TOMORROW.has(word)) return addDays(today, 1);
    if (modifiers && WEEK.has(word)) return addDays(today, 7);
    if (modifiers && MONTH.has(word)) return monthlyOn(y, m + 1, 1);
    if (word === 'weekend') { // its Saturday; on Sunday that was yesterday, so this weekend is today. "Komend weekend" is after today
      const saturday = 5 - weekday;
      return addDays(today, Math.max(0, saturday + (has(COMING) ? (saturday <= 0 ? 7 : 0) : modifiers * 7)));
    }
    if (WEEKDAYS.has(word)) {
      const thisWeek = WEEKDAYS.get(word)! - weekday; // the days from today to that day of this week, below zero when it has passed
      if (has(NEXT)) return addDays(today, thisWeek + 7);
      return addDays(today, thisWeek > 0 || (thisWeek === 0 && !modifiers) ? thisWeek : thisWeek + 7);
    }
  }

  const months = core.filter((w) => MONTHS.has(w));
  const years = core.filter((w) => /^\d{4}$/.test(w));
  const days = core.filter((w) => /^\d{1,2}(st|nd|rd|th|e|ste|de)?$/.test(w));
  if (months.length !== 1 || years.length > 1 || days.length > 1 || 1 + years.length + days.length !== core.length) return null;
  if (modifiers && years.length + days.length) return null;
  const month = MONTHS.get(months[0])! + 1;
  if (days.length) return years.length ? on(Number(years[0]), month, parseInt(days[0], 10)) : nextTime(month, parseInt(days[0], 10));
  // A month alone is its first day, the next time it comes; the month that is running is today, but "next October" in October is not.
  const first = years.length ? on(Number(years[0]), month, 1) : monthlyOn(month > m || (month === m && !modifiers) ? y : y + 1, month, 1);
  return first?.slice(0, 7) === today.slice(0, 7) ? today : first;
}

/**
 * `on`: the day to answer for; a day that has passed stays as it was typed (the answer then starts today). Only an empty field is understood
 * without a day, and no day means this period. Not understood is no answer (P-7), so there is no `on` to read (C-9).
 * `tooFar`: the day that was read, further than a year from `today`: no answer either.
 */
export type When = { understood: true; on: string | null } | { understood: false; tooFar?: string };

/** `today`: an Amsterdam day. */
export function parseWhen(text: string, today: string): When {
  const typed = fold(latinDigits(text)).trim();
  if (!typed) return { on: null, understood: true };
  const day = readDay(typed, today);
  if (day?.length !== 10) return { understood: false }; // null, or a year like 0001
  const [y, m, d] = today.split('-').map(Number);
  return day <= monthlyOn(y, m + 12, d) ? { on: day, understood: true } : { understood: false, tooFar: day };
}

export const mentionsWhen = (_question: string): boolean => { throw new Error('not built yet'); };
export const mentionsSharing = (_question: string): boolean => { throw new Error('not built yet'); };
